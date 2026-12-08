import * as THREE from 'three';
import { MediaPipeLandmark, MediaPipeResults, SensorStatus } from '../types/game';

export interface TrackedHandLocal {
  detected: boolean;
  localPos: THREE.Vector3; // relative to head/camera space
  lastSeenMs: number;
}

const _zee = new THREE.Vector3(0, 0, 1);
const _euler = new THREE.Euler();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
const _yawOnlyEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export class VRSensorManager {
  public headQuat = new THREE.Quaternion();
  public hasGyroData = false;
  public leftHand: TrackedHandLocal = {
    detected: false,
    localPos: new THREE.Vector3(-0.34, -0.35, -0.55),
    lastSeenMs: 0,
  };
  public rightHand: TrackedHandLocal = {
    detected: false,
    localPos: new THREE.Vector3(0.34, -0.35, -0.55),
    lastSeenMs: 0,
  };

  private rawQuat = new THREE.Quaternion();
  private recenterOffsetQuat = new THREE.Quaternion();
  private screenAngleRad = 0;

  private status: SensorStatus = {
    gyroSupported: typeof window !== 'undefined' && 'DeviceOrientationEvent' in window,
    gyroPermission: 'prompt',
    cameraStatus: 'idle',
    cameraError: null,
    handsDetected: 0,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : true,
  };

  private onStatusCb: ((s: SensorStatus) => void) | null = null;

  private orientationBound = false;

  // MediaPipe objects
  private videoEl: HTMLVideoElement | null = null;
  private debugCanvas: HTMLCanvasElement | null = null;
  private handsInstance: InstanceType<NonNullable<typeof window.Hands>> | null = null;
  private cameraInstance: InstanceType<NonNullable<typeof window.Camera>> | null = null;
  private streamRef: MediaStream | null = null;
  private mpRunning = false;
  private mpBusy = false;
  private mpRafId = 0;

  constructor() {
    this.updateScreenOrientation();
    if (typeof window !== 'undefined') {
      window.addEventListener('orientationchange', this.updateScreenOrientation);
      if (screen.orientation) {
        screen.orientation.addEventListener('change', this.updateScreenOrientation);
      }
    }
  }

  public setStatusCallback(onStatus: (s: SensorStatus) => void): void {
    this.onStatusCb = onStatus;
    this.emitStatus();
  }

  public setDebugCanvas(canvas: HTMLCanvasElement | null): void {
    this.debugCanvas = canvas;
  }

  public getStatus(): SensorStatus {
    return { ...this.status };
  }

  private emitStatus(): void {
    if (this.onStatusCb) {
      this.onStatusCb({ ...this.status });
    }
  }

  private updateScreenOrientation = (): void => {
    const angle =
      (screen.orientation && typeof screen.orientation.angle === 'number'
        ? screen.orientation.angle
        : (window as unknown as { orientation?: number }).orientation) || 0;
    this.screenAngleRad = THREE.MathUtils.degToRad(angle);
  };

  /**
   * Requests iOS/Android permission for DeviceOrientation (Gyroscope head rotation only).
   */
  public async requestMotionPermissions(): Promise<boolean> {
    let granted = false;

    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      this.status.cameraError =
        'Sensores e câmera exigem HTTPS ou localhost no navegador.';
    }

    try {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE !== 'undefined' && typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        this.status.gyroPermission = res;
        if (res === 'granted') {
          this.bindOrientation();
          granted = true;
        }
      } else if ('DeviceOrientationEvent' in window) {
        this.status.gyroPermission = 'granted';
        this.bindOrientation();
        granted = true;
      } else {
        this.status.gyroPermission = 'unsupported';
      }
    } catch {
      this.status.gyroPermission = 'denied';
    }

    this.emitStatus();
    return granted;
  }

  public startPassiveListenersIfAllowed(): void {
    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<string>;
    };
    if (
      'DeviceOrientationEvent' in window &&
      typeof DOE?.requestPermission !== 'function'
    ) {
      this.status.gyroPermission = 'granted';
      this.bindOrientation();
    }
    this.emitStatus();
  }

  private bindOrientation(): void {
    if (this.orientationBound) return;
    this.orientationBound = true;
    window.addEventListener('deviceorientation', this.handleOrientation, true);
  }

  private handleOrientation = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const alpha = THREE.MathUtils.degToRad(e.alpha);
    const beta = THREE.MathUtils.degToRad(e.beta);
    const gamma = THREE.MathUtils.degToRad(e.gamma);

    // Standard Three.js DeviceOrientationControls quaternion math (head rotation only)
    _euler.set(beta, alpha, -gamma, 'YXZ');
    this.rawQuat.setFromEuler(_euler);
    this.rawQuat.multiply(_q1);
    this.rawQuat.multiply(_q0.setFromAxisAngle(_zee, -this.screenAngleRad));

    if (!this.hasGyroData) {
      this.hasGyroData = true;
      this.recenter();
    }

    this.headQuat.copy(this.recenterOffsetQuat).multiply(this.rawQuat);
  };

  /**
   * Recenters the VR camera yaw to face straight ahead in the forest.
   */
  public recenter(): void {
    if (!this.hasGyroData) return;
    _yawOnlyEuler.setFromQuaternion(this.rawQuat, 'YXZ');
    this.recenterOffsetQuat.setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -_yawOnlyEuler.y,
    );
    this.headQuat.copy(this.recenterOffsetQuat).multiply(this.rawQuat);
  }

  /**
   * Starts rear camera + MediaPipe Hands tracking via CDN.
   */
  public async startHandCamera(): Promise<void> {
    if (this.mpRunning) return;

    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      this.status.cameraStatus = 'error';
      this.status.cameraError =
        'A câmera para rastrear as mãos exige conexão HTTPS ou localhost.';
      this.emitStatus();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.status.cameraStatus = 'error';
      this.status.cameraError =
        'API de câmera indisponível neste navegador.';
      this.emitStatus();
      return;
    }

    if (!window.Hands) {
      this.status.cameraStatus = 'error';
      this.status.cameraError =
        'MediaPipe Hands não carregou via CDN. Verifique a conexão com a internet.';
      this.emitStatus();
      return;
    }

    this.status.cameraStatus = 'starting';
    this.status.cameraError = null;
    this.emitStatus();

    try {
      if (!this.videoEl) {
        this.videoEl = document.createElement('video');
        this.videoEl.setAttribute('playsinline', 'true');
        this.videoEl.muted = true;
        this.videoEl.style.display = 'none';
        document.body.appendChild(this.videoEl);
      }

      // Request rear camera (`environment`), fallback to any available camera
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 320 },
            height: { ideal: 240 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 } },
          audio: false,
        });
      }

      this.streamRef = stream;
      this.videoEl.srcObject = stream;
      await this.videoEl.play();

      const hands = new window.Hands({
        locateFile: (file: string) =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });
      hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 0, // Fastest for mobile 60 FPS
        minDetectionConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
      hands.onResults(this.handleMediaPipeResults);
      this.handsInstance = hands;
      this.mpRunning = true;

      if (window.Camera) {
        const cam = new window.Camera(this.videoEl, {
          onFrame: async () => {
            if (!this.mpRunning || !this.handsInstance || !this.videoEl || this.mpBusy) {
              return;
            }
            this.mpBusy = true;
            try {
              await this.handsInstance.send({ image: this.videoEl });
            } finally {
              this.mpBusy = false;
            }
          },
          width: 320,
          height: 240,
          facingMode: 'environment',
        });
        await cam.start();
        this.cameraInstance = cam;
      } else {
        // Manual rAF frame loop fallback if camera_utils didn't load
        const pump = async () => {
          if (!this.mpRunning) return;
          if (
            this.videoEl &&
            this.videoEl.readyState >= 2 &&
            this.handsInstance &&
            !this.mpBusy
          ) {
            this.mpBusy = true;
            try {
              await this.handsInstance.send({ image: this.videoEl });
            } finally {
              this.mpBusy = false;
            }
          }
          this.mpRafId = requestAnimationFrame(pump);
        };
        this.mpRafId = requestAnimationFrame(pump);
      }

      this.status.cameraStatus = 'active';
      this.emitStatus();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Permissão de câmera negada.';
      this.status.cameraStatus = 'error';
      this.status.cameraError = `Falha na câmera: ${msg}. Certifique-se de usar HTTPS e permitir acesso.`;
      this.stopHandCamera(false);
      this.emitStatus();
    }
  }

  public stopHandCamera(resetStatus = true): void {
    this.mpRunning = false;
    cancelAnimationFrame(this.mpRafId);

    if (this.cameraInstance) {
      try {
        this.cameraInstance.stop();
      } catch {
        // ignore
      }
      this.cameraInstance = null;
    }

    if (this.handsInstance) {
      try {
        this.handsInstance.close();
      } catch {
        // ignore
      }
      this.handsInstance = null;
    }

    if (this.streamRef) {
      this.streamRef.getTracks().forEach((t) => t.stop());
      this.streamRef = null;
    }

    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }

    this.leftHand.detected = false;
    this.rightHand.detected = false;
    this.status.handsDetected = 0;

    if (resetStatus) {
      this.status.cameraStatus = 'idle';
      this.status.cameraError = null;
    }
    this.emitStatus();
  }

  private handleMediaPipeResults = (results: MediaPipeResults): void => {
    const now = performance.now();
    const landmarksList = results.multiHandLandmarks || [];
    const handednessList = results.multiHandedness || [];

    this.status.handsDetected = landmarksList.length;

    let updatedLeft = false;
    let updatedRight = false;

    if (landmarksList.length === 2) {
      // Disambiguate cleanly by X coordinate in rear-camera view (left side = left hand)
      const h0 = landmarksList[0];
      const h1 = landmarksList[1];
      const leftIdx = h0[9].x <= h1[9].x ? 0 : 1;
      const rightIdx = leftIdx === 0 ? 1 : 0;
      this.applyLandmarksToHand(landmarksList[leftIdx], this.leftHand, now);
      this.applyLandmarksToHand(landmarksList[rightIdx], this.rightHand, now);
      updatedLeft = true;
      updatedRight = true;
    } else if (landmarksList.length === 1) {
      const lm = landmarksList[0];
      const label = handednessList[0]?.label;
      // Rear camera view: physical left hand appears on left (x < 0.5)
      const isLeft =
        label === 'Left' ? true : label === 'Right' ? false : lm[9].x < 0.5;
      if (isLeft) {
        this.applyLandmarksToHand(lm, this.leftHand, now);
        updatedLeft = true;
      } else {
        this.applyLandmarksToHand(lm, this.rightHand, now);
        updatedRight = true;
      }
    }

    if (!updatedLeft && now - this.leftHand.lastSeenMs > 450) {
      this.leftHand.detected = false;
    }
    if (!updatedRight && now - this.rightHand.lastSeenMs > 450) {
      this.rightHand.detected = false;
    }

    this.drawDebugOverlay(landmarksList);
  };

  private applyLandmarksToHand(
    lm: MediaPipeLandmark[],
    target: TrackedHandLocal,
    now: number,
  ): void {
    const palmCenter = lm[9]; // middle finger MCP
    const wrist = lm[0];
    const indexMcp = lm[5];
    const pinkyMcp = lm[17];

    // Apparent palm size in normalized image space -> estimate depth!
    const len1 = Math.hypot(palmCenter.x - wrist.x, palmCenter.y - wrist.y);
    const len2 = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
    const palmSize = Math.max(0.055, (len1 + len2) * 0.5);

    // Smaller apparent palm -> hand extended further forward into the 3D scene
    const depth = THREE.MathUtils.clamp(0.24 / palmSize, 0.45, 1.55);
    const localX = THREE.MathUtils.clamp((palmCenter.x - 0.5) * 1.85, -1.05, 1.05);
    const localY = THREE.MathUtils.clamp((0.52 - palmCenter.y) * 1.45 - 0.12, -0.9, 0.85);

    target.localPos.set(localX, localY, -depth);
    target.detected = true;
    target.lastSeenMs = now;
  }

  private drawDebugOverlay(landmarksList: MediaPipeLandmark[][]): void {
    if (!this.debugCanvas || !this.videoEl) return;
    const ctx = this.debugCanvas.getContext('2d');
    if (!ctx) return;

    const w = this.debugCanvas.width;
    const h = this.debugCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.videoEl.readyState >= 2) {
      ctx.drawImage(this.videoEl, 0, 0, w, h);
    }

    // Draw detected hand skeletons
    for (let i = 0; i < landmarksList.length; i++) {
      const lm = landmarksList[i];
      ctx.fillStyle = i === 0 ? '#34d399' : '#fbbf24';
      for (let j = 0; j < lm.length; j++) {
        ctx.beginPath();
        ctx.arc(lm[j].x * w, lm[j].y * h, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  public dispose(): void {
    this.stopHandCamera();
    if (typeof window !== 'undefined') {
      window.removeEventListener('orientationchange', this.updateScreenOrientation);
      window.removeEventListener('deviceorientation', this.handleOrientation, true);
      if (screen.orientation) {
        screen.orientation.removeEventListener('change', this.updateScreenOrientation);
      }
    }
    if (this.videoEl && this.videoEl.parentNode) {
      this.videoEl.parentNode.removeChild(this.videoEl);
      this.videoEl = null;
    }
  }
}
