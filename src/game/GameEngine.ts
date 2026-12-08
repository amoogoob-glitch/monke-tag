import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { soundEngine } from '../audio/soundEngine';
import { BotEntity, createBots, TargetableActor, updateBots } from './botAI';
import { buildForestMap, ForestWorld } from './forestMap';
import { FirstPersonArmsRig, MonkeyAvatar } from './monkeyModel';
import {
  CollisionHit,
  isSurfaceWithinReach,
  resolveSphereWorldCollision,
} from './physics';
import { PeerMultiplayerManager, RoundEventPayload } from '../network/peerManager';
import {
  GameSettings,
  NetworkPlayerState,
  PlayerHudSnapshot,
  RoundPhase,
  SurfaceMaterialType,
} from '../types/game';
import { VRSensorManager } from '../vr/vrSensors';

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _reachDir = new THREE.Vector3();
const _handDesiredL = new THREE.Vector3();
const _handDesiredR = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _handHitL: CollisionHit = {
  hit: false,
  grounded: false,
  surface: 'grass',
  normal: new THREE.Vector3(),
};
const _handHitR: CollisionHit = {
  hit: false,
  grounded: false,
  surface: 'grass',
  normal: new THREE.Vector3(),
};
const _bodyHit: CollisionHit = {
  hit: false,
  grounded: false,
  surface: 'grass',
  normal: new THREE.Vector3(),
};

interface ParticleBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface RemoteAvatarEntry {
  avatar: MonkeyAvatar;
  targetPos: THREE.Vector3;
  currentPos: THREE.Vector3;
  targetLeft: THREE.Vector3;
  currentLeft: THREE.Vector3;
  targetRight: THREE.Vector3;
  currentRight: THREE.Vector3;
  yaw: number;
  pitch: number;
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private mainCamera: THREE.PerspectiveCamera;
  private leftEyeCamera: THREE.PerspectiveCamera;
  private rightEyeCamera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  private forest: ForestWorld;
  private localArms: FirstPersonArmsRig;
  private bots: BotEntity[] = [];
  private remoteAvatars = new Map<string, RemoteAvatarEntry>();
  private particles: ParticleBurst[] = [];
  private particleGeo: THREE.BufferGeometry;

  private vrSensors: VRSensorManager;
  private peerManager: PeerMultiplayerManager;
  private settings: GameSettings;

  // Player state
  private isPlaying = false;
  private isPointerLocked = false;
  private playerPos = new THREE.Vector3(0, 2.2, 14);
  private playerVel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private grounded = false;
  private localIsLava = false;
  private localTagImmunity = 0;

  // Hand state
  private leftMouseDown = false;
  private rightMouseDown = false;
  private leftHandWorld = new THREE.Vector3();
  private rightHandWorld = new THREE.Vector3();
  private prevLeftTarget = new THREE.Vector3();
  private prevRightTarget = new THREE.Vector3();
  private leftTouching = false;
  private rightTouching = false;
  private leftWasTouching = false;
  private rightWasTouching = false;
  private leftSlapCooldown = 0;
  private rightSlapCooldown = 0;
  private handReachTarget = false;

  // Round / Infection state
  private phase: RoundPhase = 'waiting';
  private roundTimeSeconds = 0;
  private victoryCountdown = 0;
  private lastSurvivorName = '';
  private lastCountdownInt = -1;

  // Network & HUD throttling
  private netSyncAccum = 0;
  private hudSyncAccum = 0;
  private onHudUpdate: (snap: PlayerHudSnapshot) => void;
  private onEscUnlock: () => void;

  // Reusable actor list for bot AI
  private actorScratch: TargetableActor[] = [];

  // Fallback VR mouse/touch look for desktop preview
  private vrDragActive = false;
  private lastTouchX = 0;
  private lastTouchY = 0;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    vrSensors: VRSensorManager,
    peerManager: PeerMultiplayerManager,
    onHudUpdate: (snap: PlayerHudSnapshot) => void,
    onEscUnlock: () => void,
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.vrSensors = vrSensors;
    this.peerManager = peerManager;
    this.onHudUpdate = onHudUpdate;
    this.onEscUnlock = onEscUnlock;

    // Software WebGL Guard (detect SwiftShader / llvmpipe / WARP)
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene & Horizon-matched atmospheric sky
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x9bd2e6);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0x9bd2e6, 0.0115);

    // Studio PMREM Environment Map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Cameras (Main + Stereo Left/Right)
    this.mainCamera = new THREE.PerspectiveCamera(78, width / height, 0.08, 220);
    this.leftEyeCamera = new THREE.PerspectiveCamera(84, (width * 0.5) / height, 0.08, 220);
    this.rightEyeCamera = new THREE.PerspectiveCamera(84, (width * 0.5) / height, 0.08, 220);

    // Three-Point Forest Daylight Rig (Warm Sun Key + Cool Sky/Ground Hemisphere + Rim)
    const hemi = new THREE.HemisphereLight(0xbce8ff, 0x3b4d2b, 0.78);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d4, 1.65);
    sun.position.set(28, 42, 22);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 110;
    const d = 38;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x8be9fd, 0.35);
    rim.position.set(-25, 18, -28);
    this.scene.add(rim);

    // Build Low-Poly Forest World
    this.forest = buildForestMap(this.renderer);
    this.scene.add(this.forest.group);

    // Local 1st-person gorilla arms
    this.localArms = new FirstPersonArmsRig(this.settings.furColor);
    this.localArms.group.visible = false;
    this.scene.add(this.localArms.group);

    this.particleGeo = new THREE.DodecahedronGeometry(0.08, 0);

    // Pre-warm shaders on GPU devices
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.mainCamera);
    }

    // Spawn initial preview bots
    this.rebuildBots();

    // Wire PeerJS callbacks
    this.peerManager.setCallbacks({
      onRemotePlayersChange: (players) => this.syncRemoteAvatarInstances(players),
      onTagEvent: (victimId) => this.handleRemoteTagEvent(victimId),
      onRoundEvent: (payload) => this.handleRemoteRoundEvent(payload),
    });

    this.bindEvents();
    this.clock.start();
    this.tick();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.renderer.domElement.addEventListener('contextmenu', this.preventContext);
    this.renderer.domElement.addEventListener('touchstart', this.handleTouchStart, {
      passive: true,
    });
    this.renderer.domElement.addEventListener('touchmove', this.handleTouchMove, {
      passive: true,
    });
    this.renderer.domElement.addEventListener('touchend', this.handleTouchEnd);
  }

  private preventContext = (e: Event): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.mainCamera.aspect = w / h;
    this.mainCamera.updateProjectionMatrix();
    const halfAspect = Math.max(0.5, w * 0.5) / Math.max(1, h);
    this.leftEyeCamera.aspect = halfAspect;
    this.leftEyeCamera.updateProjectionMatrix();
    this.rightEyeCamera.aspect = halfAspect;
    this.rightEyeCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.isPointerLocked = locked;
    if (!locked && this.isPlaying && this.settings.controlMode === 'pc') {
      this.leftMouseDown = false;
      this.rightMouseDown = false;
      this.onEscUnlock();
    }
    this.emitHud();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.isPlaying) return;
    if (this.settings.controlMode === 'pc' && this.isPointerLocked) {
      const sens = 0.0022;
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * sens,
        -1.42,
        1.42,
      );
    } else if (
      this.settings.controlMode === 'vr' &&
      this.vrDragActive &&
      !this.vrSensors.hasGyroData
    ) {
      this.yaw -= e.movementX * 0.003;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * 0.003,
        -1.42,
        1.42,
      );
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.isPlaying) return;
    soundEngine.unlock();

    if (this.settings.controlMode === 'pc') {
      if (!this.isPointerLocked && e.target === this.renderer.domElement) {
        this.requestPointerLock();
        return;
      }
      if (this.isPointerLocked) {
        if (e.button === 0) this.leftMouseDown = true;
        if (e.button === 2) this.rightMouseDown = true;
      }
    } else if (e.target === this.renderer.domElement) {
      this.vrDragActive = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.leftMouseDown = false;
    if (e.button === 2) this.rightMouseDown = false;
    this.vrDragActive = false;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    soundEngine.unlock();
    if (e.touches.length === 1) {
      this.lastTouchX = e.touches[0].clientX;
      this.lastTouchY = e.touches[0].clientY;
    }
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.isPlaying || this.settings.controlMode !== 'vr') return;
    if (this.vrSensors.hasGyroData || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - this.lastTouchX;
    const dy = e.touches[0].clientY - this.lastTouchY;
    this.lastTouchX = e.touches[0].clientX;
    this.lastTouchY = e.touches[0].clientY;
    this.yaw -= dx * 0.004;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, -1.42, 1.42);
  };

  private handleTouchEnd = (): void => {
    this.vrDragActive = false;
  };

  public requestPointerLock(): void {
    if (this.settings.controlMode !== 'pc') return;
    try {
      this.renderer.domElement.requestPointerLock();
    } catch {
      // ignore
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public updateSettings(next: GameSettings): void {
    const prevPlayMode = this.settings.playMode;
    const prevBotCount = this.settings.botCount;
    const prevControl = this.settings.controlMode;
    this.settings = { ...next };

    soundEngine.setEnabled(next.soundEnabled);
    this.localArms.setAppearance(next.furColor, this.localIsLava);
    this.peerManager.updateLocalMeta(next.nickname, next.furColor, this.localIsLava);

    if (prevPlayMode !== next.playMode || prevBotCount !== next.botCount) {
      this.rebuildBots();
      if (this.isPlaying) {
        this.startNewRound();
      }
    }

    if (this.isPlaying && prevControl !== next.controlMode) {
      if (next.controlMode === 'vr') {
        this.exitPointerLock();
        this.vrSensors.startPassiveListenersIfAllowed();
        if (next.vrHandTrackingEnabled) {
          this.vrSensors.startHandCamera();
        }
      } else {
        this.vrSensors.stopHandCamera();
      }
    } else if (this.isPlaying && next.controlMode === 'vr') {
      if (next.vrHandTrackingEnabled) {
        this.vrSensors.startHandCamera();
      } else {
        this.vrSensors.stopHandCamera();
      }
    }

    this.emitHud();
  }

  public startGame(): void {
    soundEngine.unlock();
    this.isPlaying = true;
    this.localArms.group.visible = true;
    this.respawnLocalPlayer();
    this.rebuildBots();
    this.startNewRound();

    if (this.settings.controlMode === 'pc') {
      this.requestPointerLock();
    } else {
      this.vrSensors.startPassiveListenersIfAllowed();
      if (this.settings.vrHandTrackingEnabled) {
        this.vrSensors.startHandCamera();
      }
    }
    this.emitHud();
  }

  public stopToLobby(): void {
    this.isPlaying = false;
    this.localArms.group.visible = false;
    this.leftMouseDown = false;
    this.rightMouseDown = false;
    this.exitPointerLock();
    this.vrSensors.stopHandCamera();
    this.emitHud();
  }

  private respawnLocalPlayer(): void {
    const sp = this.forest.spawnPoints[0];
    this.playerPos.copy(sp);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;

    // Reset hand positions cleanly
    this.leftHandWorld.copy(this.playerPos).add(new THREE.Vector3(-0.35, -0.2, -0.45));
    this.rightHandWorld.copy(this.playerPos).add(new THREE.Vector3(0.35, -0.2, -0.45));
    this.prevLeftTarget.set(-0.35, -0.56, -0.45);
    this.prevRightTarget.set(0.35, -0.56, -0.45);
  }

  private rebuildBots(): void {
    // Clear existing bots
    for (const b of this.bots) {
      this.scene.remove(b.avatar.group);
      b.avatar.dispose();
    }
    this.bots = [];

    if (this.settings.playMode === 'offline') {
      this.bots = createBots(
        this.settings.botCount,
        this.forest.spawnPoints,
        this.scene,
      );
    }
  }

  private syncRemoteAvatarInstances(players: Map<string, NetworkPlayerState>): void {
    // Remove disconnected players
    for (const [id, entry] of this.remoteAvatars.entries()) {
      if (!players.has(id)) {
        this.scene.remove(entry.avatar.group);
        entry.avatar.dispose();
        this.remoteAvatars.delete(id);
      }
    }

    // Add or update active players
    players.forEach((p, id) => {
      let entry = this.remoteAvatars.get(id);
      if (!entry) {
        const avatar = new MonkeyAvatar(p.name, p.color);
        this.scene.add(avatar.group);
        entry = {
          avatar,
          targetPos: new THREE.Vector3(...p.pos),
          currentPos: new THREE.Vector3(...p.pos),
          targetLeft: new THREE.Vector3(...p.leftHand),
          currentLeft: new THREE.Vector3(...p.leftHand),
          targetRight: new THREE.Vector3(...p.rightHand),
          currentRight: new THREE.Vector3(...p.rightHand),
          yaw: p.yaw,
          pitch: p.pitch,
        };
        this.remoteAvatars.set(id, entry);
      }
      entry.avatar.setIdentity(p.name, p.color, p.isLava);
    });

    // If host and round was waiting, start as soon as >= 2 players exist
    if (
      this.isPlaying &&
      this.settings.playMode === 'online' &&
      this.peerManager.getStatus().isHost &&
      this.phase === 'waiting' &&
      players.size >= 1
    ) {
      this.startNewRound();
    }
    this.emitHud();
  }

  public startNewRound(): void {
    this.roundTimeSeconds = 0;
    this.victoryCountdown = 0;
    this.lastSurvivorName = '';
    this.lastCountdownInt = -1;

    // Reset infection states
    this.localIsLava = false;
    this.localTagImmunity = 0;
    for (const b of this.bots) {
      b.isLava = false;
      b.tagImmunityTimer = 0;
      b.avatar.setIdentity(b.name, b.color, false);
    }
    this.peerManager.getRemotePlayers().forEach((p) => {
      p.isLava = false;
    });

    if (this.settings.playMode === 'offline') {
      const total = 1 + this.bots.length;
      if (total < 2) {
        this.phase = 'waiting';
      } else {
        this.phase = 'playing';
        const pick = Math.floor(Math.random() * total);
        if (pick === 0) {
          this.localIsLava = true;
        } else {
          const b = this.bots[pick - 1];
          b.isLava = true;
          b.avatar.setIdentity(b.name, b.color, true);
        }
      }
    } else {
      const status = this.peerManager.getStatus();
      const remotes = Array.from(this.peerManager.getRemotePlayers().values());
      if (remotes.length === 0) {
        this.phase = 'waiting';
      } else if (status.isHost) {
        this.phase = 'playing';
        const allIds = [this.peerManager.getLocalId(), ...remotes.map((r) => r.id)];
        const pickedId = allIds[Math.floor(Math.random() * allIds.length)];
        if (pickedId === this.peerManager.getLocalId()) {
          this.localIsLava = true;
        } else {
          const rem = this.peerManager.getRemotePlayers().get(pickedId);
          if (rem) rem.isLava = true;
        }
        this.peerManager.sendRoundEvent({
          phase: 'playing',
          infectedIds: [pickedId],
          lastSurvivorName: '',
          victoryCountdown: 0,
          roundTimeSeconds: 0,
        });
      }
    }

    this.localArms.setAppearance(this.settings.furColor, this.localIsLava);
    this.peerManager.updateLocalMeta(
      this.settings.nickname,
      this.settings.furColor,
      this.localIsLava,
    );
    this.emitHud();
  }

  private handleRemoteTagEvent(victimId: string): void {
    if (victimId === this.peerManager.getLocalId() && !this.localIsLava) {
      this.localIsLava = true;
      this.localArms.setAppearance(this.settings.furColor, true);
      this.peerManager.updateLocalMeta(this.settings.nickname, this.settings.furColor, true);
      soundEngine.playTag();
      this.spawnBurst(this.playerPos, 0xff5500, 12);
    } else {
      const rem = this.peerManager.getRemotePlayers().get(victimId);
      if (rem) {
        rem.isLava = true;
        soundEngine.playTag();
        const entry = this.remoteAvatars.get(victimId);
        if (entry) {
          entry.avatar.setIdentity(rem.name, rem.color, true);
          this.spawnBurst(entry.currentPos, 0xff5500, 12);
        }
      }
    }
    this.checkRoundVictory();
  }

  private handleRemoteRoundEvent(payload: RoundEventPayload): void {
    this.phase = payload.phase;
    this.victoryCountdown = payload.victoryCountdown;
    this.lastSurvivorName = payload.lastSurvivorName;
    this.roundTimeSeconds = payload.roundTimeSeconds;

    const myId = this.peerManager.getLocalId();
    this.localIsLava = payload.infectedIds.includes(myId);
    this.localArms.setAppearance(this.settings.furColor, this.localIsLava);
    this.peerManager.updateLocalMeta(
      this.settings.nickname,
      this.settings.furColor,
      this.localIsLava,
    );

    this.peerManager.getRemotePlayers().forEach((p, id) => {
      p.isLava = payload.infectedIds.includes(id);
      const entry = this.remoteAvatars.get(id);
      entry?.avatar.setIdentity(p.name, p.color, p.isLava);
    });

    if (payload.phase === 'victory') {
      soundEngine.playVictory();
    }
    this.emitHud();
  }

  private spawnBurst(pos: THREE.Vector3, colorHex: number, count = 8): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          1.5 + Math.random() * 4.5,
          (Math.random() - 0.5) * 6,
        ),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        if (i === 0 || this.particles[i - 1]?.mesh.material !== p.mesh.material) {
          (p.mesh.material as THREE.Material).dispose();
        }
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 12 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        const s = 1 - p.life / p.maxLife;
        p.mesh.scale.setScalar(s);
      }
    }
  }

  private updateLocalPlayer(dt: number): void {
    if (this.localTagImmunity > 0) {
      this.localTagImmunity = Math.max(0, this.localTagImmunity - dt);
    }
    if (this.leftSlapCooldown > 0) {
      this.leftSlapCooldown = Math.max(0, this.leftSlapCooldown - dt);
    }
    if (this.rightSlapCooldown > 0) {
      this.rightSlapCooldown = Math.max(0, this.rightSlapCooldown - dt);
    }

    // 1. Update Camera Orientation
    if (this.settings.controlMode === 'vr' && this.vrSensors.hasGyroData) {
      this.mainCamera.quaternion.copy(this.vrSensors.headQuat);
      _euler.setFromQuaternion(this.mainCamera.quaternion, 'YXZ');
      this.yaw = _euler.y;
      this.pitch = _euler.x;
    } else {
      _euler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.mainCamera.quaternion.setFromEuler(_euler);
    }

    // 2. Gravity & Drag
    const gravity = -19.5;
    this.playerVel.y += gravity * dt;

    if (this.grounded && !this.leftTouching && !this.rightTouching) {
      const groundDrag = Math.exp(-5.5 * dt);
      this.playerVel.x *= groundDrag;
      this.playerVel.z *= groundDrag;
    } else {
      const airDrag = Math.exp(-0.42 * dt);
      this.playerVel.x *= airDrag;
      this.playerVel.z *= airDrag;
    }

    // Clamp max velocity so Gorilla Tag leaps feel fast & controllable
    const maxSpeed = 14.5;
    const spdSq = this.playerVel.lengthSq();
    if (spdSq > maxSpeed * maxSpeed) {
      this.playerVel.multiplyScalar(maxSpeed / Math.sqrt(spdSq));
    }

    // Integrate body position & collide against world
    this.playerPos.addScaledVector(this.playerVel, dt);
    resolveSphereWorldCollision(
      this.playerPos,
      0.46,
      this.forest.boxColliders,
      this.forest.cylinderColliders,
      _bodyHit,
    );
    this.grounded = _bodyHit.grounded;
    if (_bodyHit.hit) {
      const vn = this.playerVel.dot(_bodyHit.normal);
      if (vn < 0) {
        this.playerVel.addScaledVector(_bodyHit.normal, -vn);
      }
    }

    // Camera eye position sits slightly above body center
    this.mainCamera.position.set(
      this.playerPos.x,
      this.playerPos.y + 0.36,
      this.playerPos.z,
    );

    // 3. Hand Target Calculation (PC Mouse vs VR MediaPipe)
    this.mainCamera.getWorldDirection(_forward);
    _right.set(1, 0, 0).applyQuaternion(this.mainCamera.quaternion);

    // Check if climbable surface is in reach for PC crosshair indicator
    this.handReachTarget =
      this.settings.controlMode === 'pc' &&
      isSurfaceWithinReach(
        this.mainCamera.position,
        _forward,
        1.85,
        this.forest.boxColliders,
        this.forest.cylinderColliders,
      );

    const restL = _v1
      .copy(this.mainCamera.position)
      .addScaledVector(_forward, 0.55)
      .addScaledVector(_right, -0.35);
    restL.y -= 0.34;

    const restR = _v2
      .copy(this.mainCamera.position)
      .addScaledVector(_forward, 0.55)
      .addScaledVector(_right, 0.35);
    restR.y -= 0.34;

    if (this.settings.controlMode === 'pc') {
      if (this.leftMouseDown) {
        _handDesiredL
          .copy(this.mainCamera.position)
          .addScaledVector(_forward, 1.72)
          .addScaledVector(_right, -0.22);
      } else {
        _handDesiredL.copy(restL);
      }

      if (this.rightMouseDown) {
        _handDesiredR
          .copy(this.mainCamera.position)
          .addScaledVector(_forward, 1.72)
          .addScaledVector(_right, 0.22);
      } else {
        _handDesiredR.copy(restR);
      }
    } else {
      // VR Mode: MediaPipe 3D hands or resting pose
      if (this.settings.vrHandTrackingEnabled && this.vrSensors.leftHand.detected) {
        _handDesiredL
          .copy(this.vrSensors.leftHand.localPos)
          .applyQuaternion(this.mainCamera.quaternion)
          .add(this.mainCamera.position);
      } else {
        _handDesiredL.copy(restL);
      }

      if (this.settings.vrHandTrackingEnabled && this.vrSensors.rightHand.detected) {
        _handDesiredR
          .copy(this.vrSensors.rightHand.localPos)
          .applyQuaternion(this.mainCamera.quaternion)
          .add(this.mainCamera.position);
      } else {
        _handDesiredR.copy(restR);
      }
    }

    // 4. Solve Gorilla Hand Collisions & Push Impulses
    this.leftWasTouching = this.leftTouching;
    this.rightWasTouching = this.rightTouching;

    const leftActive =
      this.settings.controlMode === 'pc'
        ? this.leftMouseDown
        : this.vrSensors.leftHand.detected;
    const rightActive =
      this.settings.controlMode === 'pc'
        ? this.rightMouseDown
        : this.vrSensors.rightHand.detected;

    this.leftTouching = this.solveGorillaHand(
      this.leftHandWorld,
      _handDesiredL,
      this.prevLeftTarget,
      this.leftWasTouching,
      leftActive,
      this.leftSlapCooldown,
      (cd) => {
        this.leftSlapCooldown = cd;
      },
      _handHitL,
      dt,
    );

    this.rightTouching = this.solveGorillaHand(
      this.rightHandWorld,
      _handDesiredR,
      this.prevRightTarget,
      this.rightWasTouching,
      rightActive,
      this.rightSlapCooldown,
      (cd) => {
        this.rightSlapCooldown = cd;
      },
      _handHitR,
      dt,
    );

    this.prevLeftTarget.subVectors(_handDesiredL, this.mainCamera.position);
    this.prevRightTarget.subVectors(_handDesiredR, this.mainCamera.position);

    this.localArms.updateHands(
      this.mainCamera.position,
      this.yaw,
      this.leftHandWorld,
      this.rightHandWorld,
      this.leftTouching,
      this.rightTouching,
      leftActive,
      rightActive,
    );
  }

  private solveGorillaHand(
    handWorld: THREE.Vector3,
    desiredTarget: THREE.Vector3,
    prevLocalOffset: THREE.Vector3,
    wasTouching: boolean,
    isActive: boolean,
    cooldown: number,
    setCooldown: (v: number) => void,
    hitOut: CollisionHit,
    dt: number,
  ): boolean {
    const smooth = 1 - Math.exp(-26 * dt);
    handWorld.lerp(desiredTarget, smooth);

    if (!isActive) {
      return false;
    }

    resolveSphereWorldCollision(
      handWorld,
      0.16,
      this.forest.boxColliders,
      this.forest.cylinderColliders,
      hitOut,
    );

    if (!hitOut.hit) {
      return false;
    }

    // Current hand offset relative to player head/camera (independent of body travel)
    _v3.subVectors(desiredTarget, this.mainCamera.position).sub(prevLocalOffset);

    // Hand touched solid surface!
    if (!wasTouching && cooldown <= 0) {
      // Fresh Gorilla Tag slap impulse opposite to reach direction + upward climb lift
      _reachDir.subVectors(desiredTarget, this.mainCamera.position);
      if (_reachDir.lengthSq() > 0.001) {
        _reachDir.normalize();
      } else {
        _reachDir.set(0, -1, 0);
      }

      const isWall = hitOut.normal.y < 0.45;
      const pushStrength = isWall ? 7.6 : 8.2;

      // Reaction force opposite to hand reach + surface normal bounce
      const reaction = _v1
        .copy(_reachDir)
        .multiplyScalar(-pushStrength * 0.72)
        .addScaledVector(hitOut.normal, pushStrength * 0.55);

      if (isWall) {
        reaction.y = Math.max(reaction.y, 6.4);
      } else {
        reaction.y = Math.max(reaction.y, 5.2);
      }

      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, reaction.x, 0.82);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, reaction.z, 0.82);
      this.playerVel.y = Math.max(this.playerVel.y, reaction.y);
      this.grounded = false;

      setCooldown(0.15);
      soundEngine.playSlap(hitOut.surface, 0.9);
      this.spawnBurst(handWorld, this.surfaceDustColor(hitOut.surface), 5);
    } else if (wasTouching) {
      // Continuous reaction force when pushing hand backward/downward against surface
      const dragLen = _v3.length();
      if (dragLen > 0.002 && dt > 0.001) {
        const pushVelScale = Math.min(18, 0.9 / dt);
        this.playerVel.addScaledVector(_v3, -pushVelScale * dt * 11);
        this.grounded = false;
      }
      // Subtle grip friction when holding vertical walls/trunks
      if (hitOut.normal.y < 0.45 && this.playerVel.y < 0) {
        this.playerVel.y *= Math.exp(-8 * dt);
      }
    }

    return true;
  }

  private surfaceDustColor(surface: SurfaceMaterialType): number {
    switch (surface) {
      case 'wood':
        return 0xd6a674;
      case 'stone':
        return 0xb4bab8;
      case 'bark':
        return 0x8b6245;
      default:
        return 0x76b85c;
    }
  }

  private updateInfectionGameplay(dt: number): void {
    if (this.phase === 'waiting') {
      return;
    }

    if (this.phase === 'victory') {
      this.victoryCountdown -= dt;
      const secInt = Math.ceil(Math.max(0, this.victoryCountdown));
      if (secInt !== this.lastCountdownInt && secInt > 0 && secInt <= 5) {
        this.lastCountdownInt = secInt;
        soundEngine.playTick(secInt === 1);
      }
      if (this.victoryCountdown <= 0) {
        if (
          this.settings.playMode === 'offline' ||
          this.peerManager.getStatus().isHost
        ) {
          this.startNewRound();
        }
      }
      return;
    }

    this.roundTimeSeconds += dt;

    // 1. Offline Tag Detection (Player <-> Bots and Bot <-> Bot)
    if (this.settings.playMode === 'offline') {
      const tagRadiusSq = 1.08 * 1.08;
      const handTagRadiusSq = 0.85 * 0.85;

      // Local Lava Monke tagging bots
      if (this.localIsLava) {
        for (const b of this.bots) {
          if (b.isLava || b.tagImmunityTimer > 0) continue;
          const hitBody = this.playerPos.distanceToSquared(b.pos) < tagRadiusSq;
          const hitLeft =
            this.leftHandWorld.distanceToSquared(b.pos) < handTagRadiusSq;
          const hitRight =
            this.rightHandWorld.distanceToSquared(b.pos) < handTagRadiusSq;
          if (hitBody || hitLeft || hitRight) {
            this.infectBot(b);
          }
        }
      }

      // Lava Bots tagging Local Player or other Bots
      for (const tagger of this.bots) {
        if (!tagger.isLava) continue;

        if (!this.localIsLava && this.localTagImmunity <= 0) {
          const hitBody = tagger.pos.distanceToSquared(this.playerPos) < tagRadiusSq;
          const hitHands =
            tagger.leftHand.distanceToSquared(this.playerPos) < handTagRadiusSq ||
            tagger.rightHand.distanceToSquared(this.playerPos) < handTagRadiusSq;
          if (hitBody || hitHands) {
            this.localIsLava = true;
            this.localArms.setAppearance(this.settings.furColor, true);
            soundEngine.playTag();
            this.spawnBurst(this.playerPos, 0xff5500, 12);
            this.checkRoundVictory(this.settings.nickname);
          }
        }

        for (const victim of this.bots) {
          if (victim.isLava || victim.tagImmunityTimer > 0) continue;
          if (tagger.pos.distanceToSquared(victim.pos) < tagRadiusSq) {
            this.infectBot(victim);
          }
        }
      }
    } else {
      // 2. Online Tag Detection (Local Lava Monke tags Remote Players)
      if (this.localIsLava) {
        const myId = this.peerManager.getLocalId();
        this.remoteAvatars.forEach((entry, remoteId) => {
          const rState = this.peerManager.getRemotePlayers().get(remoteId);
          if (!rState || rState.isLava) return;
          const dBody = this.playerPos.distanceToSquared(entry.currentPos);
          const dL = this.leftHandWorld.distanceToSquared(entry.currentPos);
          const dR = this.rightHandWorld.distanceToSquared(entry.currentPos);
          if (dBody < 1.15 * 1.15 || dL < 0.9 * 0.9 || dR < 0.9 * 0.9) {
            rState.isLava = true;
            entry.avatar.setIdentity(rState.name, rState.color, true);
            soundEngine.playTag();
            this.spawnBurst(entry.currentPos, 0xff5500, 12);
            this.peerManager.sendTagEvent(remoteId, myId);
            this.checkRoundVictory(rState.name);
          }
        });
      }
    }
  }

  private infectBot(bot: BotEntity): void {
    bot.isLava = true;
    bot.tagImmunityTimer = 0.5;
    bot.avatar.setIdentity(bot.name, bot.color, true);
    soundEngine.playTag();
    this.spawnBurst(bot.pos, 0xff5500, 12);
    this.checkRoundVictory(bot.name);
  }

  private checkRoundVictory(lastTaggedName = ''): void {
    if (this.phase !== 'playing') return;

    if (this.settings.playMode === 'offline') {
      const survivors = [
        ...(this.localIsLava ? [] : [this.settings.nickname]),
        ...this.bots.filter((b) => !b.isLava).map((b) => b.name),
      ];
      if (survivors.length === 0) {
        this.phase = 'victory';
        this.victoryCountdown = 5.0;
        this.lastSurvivorName = lastTaggedName || this.settings.nickname;
        soundEngine.playVictory();
        this.emitHud();
      }
    } else {
      const remotes = Array.from(this.peerManager.getRemotePlayers().values());
      const survivors = [
        ...(this.localIsLava ? [] : [this.settings.nickname]),
        ...remotes.filter((r) => !r.isLava).map((r) => r.name),
      ];
      if (survivors.length === 0 && remotes.length >= 1) {
        this.phase = 'victory';
        this.victoryCountdown = 5.0;
        this.lastSurvivorName = lastTaggedName || this.settings.nickname;
        soundEngine.playVictory();
        if (this.peerManager.getStatus().isHost) {
          const allInfected = [
            this.peerManager.getLocalId(),
            ...remotes.map((r) => r.id),
          ];
          this.peerManager.sendRoundEvent({
            phase: 'victory',
            infectedIds: allInfected,
            lastSurvivorName: this.lastSurvivorName,
            victoryCountdown: 5.0,
            roundTimeSeconds: this.roundTimeSeconds,
          });
        }
        this.emitHud();
      }
    }
  }

  private updateRemoteAvatars(dt: number): void {
    const remotes = this.peerManager.getRemotePlayers();
    const damp = 1 - Math.exp(-16 * dt);
    this.remoteAvatars.forEach((entry, id) => {
      const state = remotes.get(id);
      if (!state) return;
      entry.targetPos.set(state.pos[0], state.pos[1], state.pos[2]);
      entry.targetLeft.set(state.leftHand[0], state.leftHand[1], state.leftHand[2]);
      entry.targetRight.set(state.rightHand[0], state.rightHand[1], state.rightHand[2]);

      entry.currentPos.lerp(entry.targetPos, damp);
      entry.currentLeft.lerp(entry.targetLeft, damp);
      entry.currentRight.lerp(entry.targetRight, damp);

      let dyaw = state.yaw - entry.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      entry.yaw += dyaw * damp;
      entry.pitch = THREE.MathUtils.lerp(entry.pitch, state.pitch, damp);

      entry.avatar.updatePose(
        entry.currentPos,
        entry.yaw,
        entry.pitch,
        entry.currentLeft,
        entry.currentRight,
      );
    });
  }

  private renderScene(): void {
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;

    if (this.isPlaying && this.settings.controlMode === 'vr') {
      // Stereoscopic Split-Screen (Left Eye / Right Eye with 0.064m IPD)
      const halfIpD = 0.032;
      _right.set(1, 0, 0).applyQuaternion(this.mainCamera.quaternion);

      this.leftEyeCamera.position
        .copy(this.mainCamera.position)
        .addScaledVector(_right, -halfIpD);
      this.leftEyeCamera.quaternion.copy(this.mainCamera.quaternion);

      this.rightEyeCamera.position
        .copy(this.mainCamera.position)
        .addScaledVector(_right, halfIpD);
      this.rightEyeCamera.quaternion.copy(this.mainCamera.quaternion);

      const halfW = Math.floor(w * 0.5);
      this.renderer.setScissorTest(true);

      // Left Eye Viewport
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.leftEyeCamera);

      // Right Eye Viewport
      this.renderer.setViewport(halfW, 0, w - halfW, h);
      this.renderer.setScissor(halfW, 0, w - halfW, h);
      this.renderer.render(this.scene, this.rightEyeCamera);
    } else {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, this.mainCamera);
    }
  }

  private emitHud(): void {
    const participants: PlayerHudSnapshot['participants'] = [
      {
        id: this.peerManager.getLocalId(),
        name: this.settings.nickname || 'Monke',
        color: this.settings.furColor,
        isLava: this.localIsLava,
        isLocal: true,
        isBot: false,
      },
    ];

    if (this.settings.playMode === 'offline') {
      for (const b of this.bots) {
        participants.push({
          id: b.id,
          name: b.name,
          color: b.color,
          isLava: b.isLava,
          isLocal: false,
          isBot: true,
        });
      }
    } else {
      this.peerManager.getRemotePlayers().forEach((r) => {
        participants.push({
          id: r.id,
          name: r.name,
          color: r.color,
          isLava: r.isLava,
          isLocal: false,
          isBot: false,
        });
      });
    }

    const infectedCount = participants.filter((p) => p.isLava).length;

    this.onHudUpdate({
      isPlaying: this.isPlaying,
      isPointerLocked: this.isPointerLocked,
      phase: this.phase,
      localIsLava: this.localIsLava,
      infectedCount,
      totalCount: participants.length,
      roundTimeSeconds: this.roundTimeSeconds,
      victoryCountdown: this.victoryCountdown,
      lastSurvivorName: this.lastSurvivorName,
      handReachTarget: this.handReachTarget,
      speedMps: this.playerVel.length(),
      leftHandTouching: this.leftTouching,
      rightHandTouching: this.rightTouching,
      participants,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    if (this.isPlaying) {
      this.updateLocalPlayer(dt);
      this.updateInfectionGameplay(dt);
    } else {
      // Smooth orbital scenic preview of the forest cabin & trees behind Lobby
      const orbitAngle = elapsed * 0.14;
      this.mainCamera.position.set(
        Math.sin(orbitAngle) * 21,
        8.5 + Math.sin(elapsed * 0.4) * 1.1,
        Math.cos(orbitAngle) * 21,
      );
      this.mainCamera.lookAt(0, 3.2, 0);
    }

    // Update bots
    if (this.bots.length > 0) {
      this.actorScratch.length = 0;
      if (this.isPlaying) {
        this.actorScratch.push({
          id: this.peerManager.getLocalId(),
          pos: this.playerPos,
          isLava: this.localIsLava,
        });
      }
      for (const b of this.bots) {
        this.actorScratch.push({ id: b.id, pos: b.pos, isLava: b.isLava });
      }
      updateBots(
        this.bots,
        this.actorScratch,
        dt,
        elapsed,
        this.forest.boxColliders,
        this.forest.cylinderColliders,
        this.isPlaying,
      );
    }

    // Update remote multiplayer avatars
    if (this.settings.playMode === 'online') {
      this.updateRemoteAvatars(dt);
      this.netSyncAccum += dt;
      if (this.isPlaying && this.netSyncAccum >= 0.036) {
        this.netSyncAccum = 0;
        this.peerManager.sendLocalState({
          name: this.settings.nickname,
          color: this.settings.furColor,
          isLava: this.localIsLava,
          pos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
          yaw: this.yaw,
          pitch: this.pitch,
          leftHand: [
            this.leftHandWorld.x,
            this.leftHandWorld.y,
            this.leftHandWorld.z,
          ],
          rightHand: [
            this.rightHandWorld.x,
            this.rightHandWorld.y,
            this.rightHandWorld.z,
          ],
        });
      }
    }

    this.updateParticles(dt);
    this.renderScene();

    // Throttled HUD updates (~10Hz) so React UI never causes frame jitter
    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= 0.1) {
      this.hudSyncAccum = 0;
      if (this.isPlaying) {
        this.emitHud();
      }
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.preventContext);
    this.renderer.domElement.removeEventListener('touchstart', this.handleTouchStart);
    this.renderer.domElement.removeEventListener('touchmove', this.handleTouchMove);
    this.renderer.domElement.removeEventListener('touchend', this.handleTouchEnd);

    this.exitPointerLock();
    this.forest.dispose();
    this.localArms.dispose();
    this.particleGeo.dispose();
    for (const b of this.bots) b.avatar.dispose();
    this.remoteAvatars.forEach((e) => e.avatar.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
