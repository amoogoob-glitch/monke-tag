import * as THREE from 'three';

const _shoulderL = new THREE.Vector3();
const _shoulderR = new THREE.Vector3();
const _armDir = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

function createNameplateTexture(name: string, isLava: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 64);

  // Clean dark background capsule
  ctx.fillStyle = isLava ? 'rgba(153, 27, 27, 0.88)' : 'rgba(15, 23, 18, 0.82)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 40, 12);
  ctx.fill();

  ctx.strokeStyle = isLava ? '#fb923c' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = isLava ? '#ffedd5' : '#f5f5f4';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = isLava ? `LAVA · ${name.slice(0, 12)}` : name.slice(0, 14);
  ctx.fillText(label, 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class MonkeyAvatar {
  public readonly group = new THREE.Group();
  public readonly bodyGroup = new THREE.Group();
  public readonly headGroup = new THREE.Group();
  public readonly leftArmGroup = new THREE.Group();
  public readonly rightArmGroup = new THREE.Group();

  private furMat: THREE.MeshStandardMaterial;
  private skinMat: THREE.MeshStandardMaterial;
  private eyeWhiteMat: THREE.MeshStandardMaterial;
  private pupilMat: THREE.MeshStandardMaterial;
  private nameplateSprite: THREE.Sprite;
  private nameplateMat: THREE.SpriteMaterial;
  private nameplateTex: THREE.CanvasTexture;

  private baseColorHex: string;
  private currentName: string;
  private currentIsLava = false;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(name: string, colorHex: string) {
    this.currentName = name || 'Monke';
    this.baseColorHex = colorHex || '#7c4a2d';

    this.furMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.baseColorHex),
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xd8b494,
      roughness: 0.62,
      metalness: 0.02,
      flatShading: true,
    });
    this.eyeWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xfafaf9,
      roughness: 0.25,
      metalness: 0.0,
    });
    this.pupilMat = new THREE.MeshStandardMaterial({
      color: 0x111111,
      roughness: 0.15,
      metalness: 0.1,
    });
    this.disposables.push(this.furMat, this.skinMat, this.eyeWhiteMat, this.pupilMat);

    // 1. Torso (primary silhouette)
    const torsoGeo = new THREE.DodecahedronGeometry(0.38, 1);
    const bellyGeo = new THREE.SphereGeometry(0.27, 8, 8);
    this.disposables.push(torsoGeo, bellyGeo);

    const torsoMesh = new THREE.Mesh(torsoGeo, this.furMat);
    torsoMesh.scale.set(1.05, 1.18, 0.88);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;

    const bellyMesh = new THREE.Mesh(bellyGeo, this.skinMat);
    bellyMesh.position.set(0, -0.02, 0.16);
    bellyMesh.scale.set(0.95, 1.1, 0.65);

    this.bodyGroup.add(torsoMesh, bellyMesh);
    this.group.add(this.bodyGroup);

    // 2. Head Assembly (cranium, brow, muzzle, ears, eyes)
    this.headGroup.position.set(0, 0.56, 0.04);
    const craniumGeo = new THREE.DodecahedronGeometry(0.29, 1);
    const snoutGeo = new THREE.SphereGeometry(0.17, 8, 8);
    const browGeo = new THREE.BoxGeometry(0.36, 0.09, 0.14);
    const earGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 8);
    const eyeGeo = new THREE.SphereGeometry(0.055, 8, 8);
    const pupilGeo = new THREE.SphereGeometry(0.032, 6, 6);
    this.disposables.push(craniumGeo, snoutGeo, browGeo, earGeo, eyeGeo, pupilGeo);

    const cranium = new THREE.Mesh(craniumGeo, this.furMat);
    cranium.castShadow = true;

    const snout = new THREE.Mesh(snoutGeo, this.skinMat);
    snout.position.set(0, -0.07, 0.22);
    snout.scale.set(1.1, 0.82, 0.85);

    const brow = new THREE.Mesh(browGeo, this.furMat);
    brow.position.set(0, 0.09, 0.22);

    const earL = new THREE.Mesh(earGeo, this.skinMat);
    earL.rotation.z = Math.PI / 2;
    earL.position.set(-0.29, 0.03, 0);

    const earR = new THREE.Mesh(earGeo, this.skinMat);
    earR.rotation.z = Math.PI / 2;
    earR.position.set(0.29, 0.03, 0);

    const eyeL = new THREE.Mesh(eyeGeo, this.eyeWhiteMat);
    eyeL.position.set(-0.095, 0.04, 0.24);
    const pupilL = new THREE.Mesh(pupilGeo, this.pupilMat);
    pupilL.position.set(-0.095, 0.04, 0.278);

    const eyeR = new THREE.Mesh(eyeGeo, this.eyeWhiteMat);
    eyeR.position.set(0.095, 0.04, 0.24);
    const pupilR = new THREE.Mesh(pupilGeo, this.pupilMat);
    pupilR.position.set(0.095, 0.04, 0.278);

    this.headGroup.add(cranium, snout, brow, earL, earR, eyeL, pupilL, eyeR, pupilR);
    this.bodyGroup.add(this.headGroup);

    // 3. Articulated Gorilla Arms (stretch cleanly from shoulder to world hand pos)
    const armGeo = new THREE.CylinderGeometry(0.09, 0.11, 1, 7);
    armGeo.translate(0, 0.5, 0); // pivot at shoulder
    const handGeo = new THREE.DodecahedronGeometry(0.145, 0);
    const palmGeo = new THREE.SphereGeometry(0.11, 7, 7);
    this.disposables.push(armGeo, handGeo, palmGeo);

    const buildArm = (armGroup: THREE.Group) => {
      const shaft = new THREE.Mesh(armGeo, this.furMat);
      shaft.castShadow = true;
      shaft.name = 'shaft';
      const fist = new THREE.Mesh(handGeo, this.furMat);
      fist.name = 'fist';
      fist.castShadow = true;
      const palm = new THREE.Mesh(palmGeo, this.skinMat);
      palm.name = 'palm';
      palm.position.set(0, -0.04, 0.04);
      fist.add(palm);
      armGroup.add(shaft, fist);
    };

    buildArm(this.leftArmGroup);
    buildArm(this.rightArmGroup);
    this.group.add(this.leftArmGroup, this.rightArmGroup);

    // 4. Floating Nametag Sprite
    this.nameplateTex = createNameplateTexture(this.currentName, false);
    this.nameplateMat = new THREE.SpriteMaterial({
      map: this.nameplateTex,
      transparent: true,
      depthTest: true,
    });
    this.nameplateSprite = new THREE.Sprite(this.nameplateMat);
    this.nameplateSprite.position.set(0, 1.18, 0);
    this.nameplateSprite.scale.set(1.5, 0.38, 1);
    this.bodyGroup.add(this.nameplateSprite);
    this.disposables.push(this.nameplateTex, this.nameplateMat);
  }

  public setIdentity(name: string, colorHex: string, isLava: boolean): void {
    const cleanName = name || 'Monke';
    const needsNameplateUpdate =
      cleanName !== this.currentName || isLava !== this.currentIsLava;

    this.currentName = cleanName;
    this.baseColorHex = colorHex || '#7c4a2d';
    this.currentIsLava = isLava;

    if (isLava) {
      this.furMat.color.setHex(0xff4d0a);
      this.furMat.emissive.setHex(0xff2a00);
      this.furMat.emissiveIntensity = 0.85;
      this.skinMat.color.setHex(0xffb38a);
      this.skinMat.emissive.setHex(0x8a1c00);
      this.skinMat.emissiveIntensity = 0.35;
    } else {
      this.furMat.color.set(this.baseColorHex);
      this.furMat.emissive.setHex(0x000000);
      this.furMat.emissiveIntensity = 0;
      this.skinMat.color.setHex(0xd8b494);
      this.skinMat.emissive.setHex(0x000000);
      this.skinMat.emissiveIntensity = 0;
    }

    if (needsNameplateUpdate) {
      this.nameplateTex.dispose();
      this.nameplateTex = createNameplateTexture(this.currentName, this.currentIsLava);
      this.nameplateMat.map = this.nameplateTex;
      this.nameplateMat.needsUpdate = true;
    }
  }

  /**
   * Positions the monkey body, rotates head, and stretches arms cleanly from shoulders
   * to the left and right hand world coordinates.
   */
  public updatePose(
    bodyPos: THREE.Vector3,
    yaw: number,
    pitch: number,
    leftHandWorld: THREE.Vector3,
    rightHandWorld: THREE.Vector3,
  ): void {
    this.bodyGroup.position.copy(bodyPos);
    this.bodyGroup.rotation.y = yaw;
    this.headGroup.rotation.x = THREE.MathUtils.clamp(-pitch * 0.85, -1.1, 1.1);

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    // Shoulder offsets in world space (local -0.40, +0.26, 0 and +0.40, +0.26, 0)
    _shoulderL.set(
      bodyPos.x - cosY * 0.4,
      bodyPos.y + 0.26,
      bodyPos.z + sinY * 0.4,
    );
    _shoulderR.set(
      bodyPos.x + cosY * 0.4,
      bodyPos.y + 0.26,
      bodyPos.z - sinY * 0.4,
    );

    this.aimArm(this.leftArmGroup, _shoulderL, leftHandWorld);
    this.aimArm(this.rightArmGroup, _shoulderR, rightHandWorld);
  }

  private aimArm(
    armGroup: THREE.Group,
    shoulder: THREE.Vector3,
    handWorld: THREE.Vector3,
  ): void {
    armGroup.position.copy(shoulder);
    _armDir.subVectors(handWorld, shoulder);
    const len = Math.max(0.18, Math.min(2.2, _armDir.length()));
    _armDir.normalize();
    _quat.setFromUnitVectors(_upVec, _armDir);
    armGroup.quaternion.copy(_quat);

    const shaft = armGroup.children[0] as THREE.Mesh;
    const fist = armGroup.children[1] as THREE.Mesh;
    shaft.scale.set(1, len, 1);
    fist.position.set(0, len, 0);
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}

/**
 * First-person visible gorilla arms/hands for the local player.
 */
export class FirstPersonArmsRig {
  public readonly group = new THREE.Group();
  private leftGroup = new THREE.Group();
  private rightGroup = new THREE.Group();
  private furMat: THREE.MeshStandardMaterial;
  private skinMat: THREE.MeshStandardMaterial;
  private ringMatL: THREE.MeshStandardMaterial;
  private ringMatR: THREE.MeshStandardMaterial;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(colorHex: string) {
    this.furMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.76,
      metalness: 0.04,
      flatShading: true,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xd8b494,
      roughness: 0.62,
      metalness: 0.02,
      flatShading: true,
    });
    this.ringMatL = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    this.ringMatR = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    this.disposables.push(this.furMat, this.skinMat, this.ringMatL, this.ringMatR);

    const forearmGeo = new THREE.CylinderGeometry(0.082, 0.098, 1, 7);
    forearmGeo.translate(0, 0.5, 0);
    const handGeo = new THREE.DodecahedronGeometry(0.13, 0);
    const palmGeo = new THREE.SphereGeometry(0.095, 7, 7);
    const thumbGeo = new THREE.CapsuleGeometry(0.032, 0.06, 4, 5);
    const bandGeo = new THREE.CylinderGeometry(0.102, 0.102, 0.06, 8);
    this.disposables.push(forearmGeo, handGeo, palmGeo, thumbGeo, bandGeo);

    const buildHand = (armGroup: THREE.Group, isLeft: boolean, ringMat: THREE.MeshStandardMaterial) => {
      const shaft = new THREE.Mesh(forearmGeo, this.furMat);
      const handAnchor = new THREE.Group();
      const fist = new THREE.Mesh(handGeo, this.furMat);
      const palm = new THREE.Mesh(palmGeo, this.skinMat);
      palm.position.set(0, -0.02, 0.05);
      const thumb = new THREE.Mesh(thumbGeo, this.skinMat);
      thumb.position.set(isLeft ? 0.095 : -0.095, 0.02, 0.03);
      thumb.rotation.z = isLeft ? -0.6 : 0.6;
      const band = new THREE.Mesh(bandGeo, ringMat);
      band.position.set(0, -0.14, 0);

      handAnchor.add(fist, palm, thumb, band);
      armGroup.add(shaft, handAnchor);
    };

    buildHand(this.leftGroup, true, this.ringMatL);
    buildHand(this.rightGroup, false, this.ringMatR);
    this.group.add(this.leftGroup, this.rightGroup);
  }

  public setAppearance(colorHex: string, isLava: boolean): void {
    if (isLava) {
      this.furMat.color.setHex(0xff4d0a);
      this.furMat.emissive.setHex(0xff2200);
      this.furMat.emissiveIntensity = 0.8;
      this.skinMat.color.setHex(0xffb38a);
      this.skinMat.emissive.setHex(0x7a1700);
      this.skinMat.emissiveIntensity = 0.3;
    } else {
      this.furMat.color.set(colorHex);
      this.furMat.emissive.setHex(0x000000);
      this.furMat.emissiveIntensity = 0;
      this.skinMat.color.setHex(0xd8b494);
      this.skinMat.emissive.setHex(0x000000);
      this.skinMat.emissiveIntensity = 0;
    }
  }

  public updateHands(
    cameraPos: THREE.Vector3,
    yaw: number,
    leftHandWorld: THREE.Vector3,
    rightHandWorld: THREE.Vector3,
    leftTouching: boolean,
    rightTouching: boolean,
    leftActive: boolean,
    rightActive: boolean,
  ): void {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    // Shoulder origin tucked below & slightly behind camera for natural 1st-person look
    _shoulderL.set(
      cameraPos.x - cosY * 0.38 + sinY * 0.05,
      cameraPos.y - 0.34,
      cameraPos.z + sinY * 0.38 + cosY * 0.05,
    );
    _shoulderR.set(
      cameraPos.x + cosY * 0.38 + sinY * 0.05,
      cameraPos.y - 0.34,
      cameraPos.z - sinY * 0.38 + cosY * 0.05,
    );

    this.aimArm(this.leftGroup, _shoulderL, leftHandWorld);
    this.aimArm(this.rightGroup, _shoulderR, rightHandWorld);

    this.updateRing(this.ringMatL, leftTouching, leftActive);
    this.updateRing(this.ringMatR, rightTouching, rightActive);
  }

  private updateRing(mat: THREE.MeshStandardMaterial, touching: boolean, active: boolean): void {
    if (touching) {
      mat.color.setHex(0x22c55e);
      mat.emissive.setHex(0x16a34a);
      mat.emissiveIntensity = 1.2;
    } else if (active) {
      mat.color.setHex(0xf59e0b);
      mat.emissive.setHex(0xd97706);
      mat.emissiveIntensity = 0.7;
    } else {
      mat.color.setHex(0x38bdf8);
      mat.emissive.setHex(0x0284c7);
      mat.emissiveIntensity = 0.25;
    }
  }

  private aimArm(
    armGroup: THREE.Group,
    shoulder: THREE.Vector3,
    handWorld: THREE.Vector3,
  ): void {
    armGroup.position.copy(shoulder);
    _armDir.subVectors(handWorld, shoulder);
    const len = Math.max(0.15, Math.min(2.1, _armDir.length()));
    _armDir.normalize();
    _quat.setFromUnitVectors(_upVec, _armDir);
    armGroup.quaternion.copy(_quat);

    const shaft = armGroup.children[0] as THREE.Mesh;
    const handAnchor = armGroup.children[1] as THREE.Group;
    shaft.scale.set(1, len, 1);
    handAnchor.position.set(0, len, 0);
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
