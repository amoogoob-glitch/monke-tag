import * as THREE from 'three';
import { ColliderBox, ColliderCylinder, SurfaceMaterialType } from '../types/game';

export const ARENA_RADIUS = 33;

/**
 * Deterministic rolling forest ground elevation.
 * Keeps center clearing around the cabin mostly level, gently undulating outward,
 * and rising into natural perimeter ridges beyond ARENA_RADIUS.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const clearingBlend = THREE.MathUtils.smoothstep(dist, 7.5, 16);
  const hills =
    (Math.sin(x * 0.14) * Math.cos(z * 0.14) * 1.15 +
      Math.sin((x + z) * 0.09) * 0.65) *
    clearingBlend;
  const perimeterRise =
    dist > ARENA_RADIUS - 3
      ? Math.pow(Math.max(0, dist - (ARENA_RADIUS - 3)), 1.45) * 0.38
      : 0;
  return hills + Math.min(perimeterRise, 14);
}

function createCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = 256,
  repeat = 1,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ForestWorld {
  group: THREE.Group;
  boxColliders: ColliderBox[];
  cylinderColliders: ColliderCylinder[];
  spawnPoints: THREE.Vector3[];
  dispose: () => void;
}

export function buildForestMap(renderer: THREE.WebGLRenderer): ForestWorld {
  const group = new THREE.Group();
  const boxColliders: ColliderBox[] = [];
  const cylinderColliders: ColliderCylinder[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);

  // Procedural Textures (Zero external files)
  const grassTex = createCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#4f8642';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1600; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const y = (Math.sin(i * 78.233) * 19341.123) % 1;
        const px = Math.abs(x) * s;
        const py = Math.abs(y) * s;
        ctx.fillStyle = i % 3 === 0 ? '#5d994c' : i % 3 === 1 ? '#427337' : '#64a150';
        ctx.fillRect(px, py, 3, 5);
      }
    },
    256,
    24,
    maxAniso,
  );
  disposables.push(grassTex);

  const barkTex = createCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#5c3f2b';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 80; i++) {
        const x = ((i * 37) % s);
        ctx.fillStyle = i % 2 === 0 ? '#4a3120' : '#6d4c35';
        ctx.fillRect(x, 0, 5 + (i % 6), s);
      }
    },
    128,
    2,
    maxAniso,
  );
  disposables.push(barkTex);

  const woodTex = createCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#8b5e3c';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 32) {
        ctx.fillStyle = '#734b2e';
        ctx.fillRect(0, y, s, 2);
        ctx.fillStyle = '#9c6c47';
        ctx.fillRect(0, y + 4, s, 4);
      }
    },
    256,
    2,
    maxAniso,
  );
  disposables.push(woodTex);

  const stoneTex = createCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#6f7775';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 400; i++) {
        const px = Math.abs((Math.sin(i * 31.7) * 9187.3) % 1) * s;
        const py = Math.abs((Math.sin(i * 19.3) * 6131.9) % 1) * s;
        ctx.fillStyle = i % 2 === 0 ? '#7e8684' : '#5e6563';
        ctx.fillRect(px, py, 8, 6);
      }
    },
    128,
    3,
    maxAniso,
  );
  disposables.push(stoneTex);

  // Materials
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.92,
    metalness: 0.0,
    vertexColors: true,
    flatShading: true,
  });
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.72,
    metalness: 0.04,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0x6c482e,
    roughness: 0.78,
    metalness: 0.05,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x9c462d,
    roughness: 0.65,
    metalness: 0.08,
    flatShading: true,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.85,
    metalness: 0.06,
    flatShading: true,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x458b3c,
    roughness: 0.78,
    metalness: 0.0,
    flatShading: true,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    color: 0x5c9b47,
    roughness: 0.88,
    metalness: 0.0,
    flatShading: true,
  });

  disposables.push(
    grassMat,
    barkMat,
    woodMat,
    darkWoodMat,
    roofMat,
    stoneMat,
    leafMat,
    mossMat,
  );

  // 1. Continuous Undulating Low-Poly Terrain (extends far beyond arena to blend with fog)
  const terrainSize = 180;
  const segs = 72;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0x88b874);
  const cPath = new THREE.Color(0xb89c72);
  const cCliff = new THREE.Color(0x6e736f);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const dist = Math.hypot(x, z);
    if (dist > ARENA_RADIUS - 1.5) {
      tmpColor.copy(cCliff);
    } else if (Math.abs(x) < 3.2 && Math.abs(z) < 16) {
      tmpColor.copy(cGrass).lerp(cPath, 0.55);
    } else {
      tmpColor.copy(cGrass);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const terrainMesh = new THREE.Mesh(terrainGeo, grassMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Helper to register axis-aligned box meshes + physics colliders
  const addBoxColliderMesh = (
    parent: THREE.Object3D,
    id: string,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    surface: SurfaceMaterialType,
    climbable = true,
    castShadow = true,
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);

    // Get world center so parent group offset is respected
    parent.updateMatrixWorld(true);
    const worldCenter = new THREE.Vector3(cx, cy, cz).applyMatrix4(parent.matrixWorld);

    boxColliders.push({
      id,
      minX: worldCenter.x - w / 2,
      maxX: worldCenter.x + w / 2,
      minY: worldCenter.y - h / 2,
      maxY: worldCenter.y + h / 2,
      minZ: worldCenter.z - d / 2,
      maxZ: worldCenter.z + d / 2,
      surface,
      climbable,
    });
    return mesh;
  };

  // Helper for stepped ramps (approximated cleanly by overlapping stair-step colliders + sloped visual plank)
  const addClimbableRamp = (
    id: string,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    width: number,
    mat: THREE.Material,
    surface: SurfaceMaterialType = 'wood',
  ) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const horizLen = Math.hypot(dx, dz);
    const totalLen = Math.hypot(horizLen, dy);
    const pitch = Math.atan2(dy, horizLen);
    const yaw = Math.atan2(dx, dz);

    const rampGeo = new THREE.BoxGeometry(width, 0.28, totalLen);
    disposables.push(rampGeo);
    const rampMesh = new THREE.Mesh(rampGeo, mat);
    rampMesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    rampMesh.rotation.order = 'YXZ';
    rampMesh.rotation.y = yaw;
    rampMesh.rotation.x = -pitch;
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    group.add(rampMesh);

    // Sub-divide into smooth stepping collider boxes along the slope for crisp hand/foot physics
    const steps = Math.max(5, Math.ceil(totalLen / 0.9));
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sx = THREE.MathUtils.lerp(x1, x2, t);
      const sy = THREE.MathUtils.lerp(y1, y2, t);
      const sz = THREE.MathUtils.lerp(z1, z2, t);
      const stepSpan = totalLen / steps + 0.35;
      const isXMajor = Math.abs(dx) > Math.abs(dz);
      const bw = isXMajor ? stepSpan : width;
      const bd = isXMajor ? width : stepSpan;
      boxColliders.push({
        id: `${id}_step_${i}`,
        minX: sx - bw / 2,
        maxX: sx + bw / 2,
        minY: sy - 0.3,
        maxY: sy + 0.16,
        minZ: sz - bd / 2,
        maxZ: sz + bd / 2,
        surface,
        climbable: true,
      });
    }
  };

  // 2. Central Climbable Wooden Cabin / Gazebo (Composite Multi-Part Group)
  const cabinGroup = new THREE.Group();
  const cabinBaseY = groundHeightAt(0, 0);
  cabinGroup.position.set(0, cabinBaseY, 0);
  group.add(cabinGroup);

  const deckY = 3.2;
  // Main elevated deck
  addBoxColliderMesh(cabinGroup, 'cabin_deck', 0, deckY, 0, 7.6, 0.42, 7.6, woodMat, 'wood');
  // Four corner climbable timber posts
  const postOffsets = [
    [-3.3, -3.3],
    [3.3, -3.3],
    [-3.3, 3.3],
    [3.3, 3.3],
  ];
  postOffsets.forEach(([px, pz], idx) => {
    addBoxColliderMesh(
      cabinGroup,
      `cabin_post_${idx}`,
      px,
      3.1,
      pz,
      0.65,
      6.4,
      0.65,
      darkWoodMat,
      'wood',
    );
  });

  // Low guard rails with climb gaps
  addBoxColliderMesh(cabinGroup, 'cabin_rail_l', -3.55, deckY + 0.7, 0, 0.28, 0.9, 5.2, darkWoodMat, 'wood');
  addBoxColliderMesh(cabinGroup, 'cabin_rail_r', 3.55, deckY + 0.7, 0, 0.28, 0.9, 5.2, darkWoodMat, 'wood');

  // Cabin upper roof platform + pyramidal pitched roof
  addBoxColliderMesh(cabinGroup, 'cabin_roof_base', 0, 6.25, 0, 8.4, 0.4, 8.4, darkWoodMat, 'wood');
  addBoxColliderMesh(cabinGroup, 'cabin_roof_tier1', 0, 6.85, 0, 6.2, 0.8, 6.2, roofMat, 'wood');
  addBoxColliderMesh(cabinGroup, 'cabin_roof_tier2', 0, 7.55, 0, 3.8, 0.75, 3.8, roofMat, 'wood');

  // Decorative central lantern post on roof
  const lanternPoleGeo = new THREE.CylinderGeometry(0.12, 0.16, 1.3, 6);
  const lanternGlowGeo = new THREE.OctahedronGeometry(0.32, 0);
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });
  disposables.push(lanternPoleGeo, lanternGlowGeo, lanternMat);
  const lPole = new THREE.Mesh(lanternPoleGeo, darkWoodMat);
  lPole.position.set(0, 8.4, 0);
  const lGlow = new THREE.Mesh(lanternGlowGeo, lanternMat);
  lGlow.position.set(0, 9.1, 0);
  cabinGroup.add(lPole, lGlow);

  // Front & Back Ramps up to the Cabin Deck
  addClimbableRamp(
    'cabin_ramp_front',
    0,
    groundHeightAt(0, 10.5),
    10.5,
    0,
    cabinBaseY + deckY + 0.1,
    3.6,
    2.6,
    woodMat,
  );
  addClimbableRamp(
    'cabin_ramp_back',
    0,
    groundHeightAt(0, -10.5),
    -10.5,
    0,
    cabinBaseY + deckY + 0.1,
    -3.6,
    2.6,
    woodMat,
  );
  // Side wooden jump pad platform
  addClimbableRamp(
    'cabin_ramp_side',
    9.2,
    groundHeightAt(9.2, 0),
    0,
    3.6,
    cabinBaseY + deckY + 0.1,
    0,
    2.2,
    woodMat,
  );

  // 3. Giant Climbable Forest Trees (Composite 5-9 part models with branches & treehouse platforms)
  const giantTreeConfigs = [
    { x: -14, z: -12, scale: 1.05, branchAngle: 0.6 },
    { x: 15, z: -13, scale: 1.12, branchAngle: 2.3 },
    { x: -16, z: 12, scale: 1.0, branchAngle: -0.7 },
    { x: 14, z: 14, scale: 1.15, branchAngle: -2.4 },
    { x: 0, z: -22, scale: 1.2, branchAngle: 1.57 },
    { x: -22, z: 0, scale: 1.08, branchAngle: 0.0 },
  ];

  giantTreeConfigs.forEach((cfg, idx) => {
    const baseY = groundHeightAt(cfg.x, cfg.z);
    const treeGroup = new THREE.Group();
    treeGroup.position.set(cfg.x, baseY, cfg.z);
    group.add(treeGroup);

    const trunkRadius = 1.05 * cfg.scale;
    const trunkHeight = 10.5 * cfg.scale;

    // Primary trunk
    const trunkGeo = new THREE.CylinderGeometry(trunkRadius * 0.72, trunkRadius * 1.15, trunkHeight, 8);
    disposables.push(trunkGeo);
    const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
    trunkMesh.position.y = trunkHeight / 2;
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    treeGroup.add(trunkMesh);

    // Flared roots (4 secondary silhouette buttresses)
    for (let r = 0; r < 4; r++) {
      const ang = (r * Math.PI) / 2 + idx * 0.4;
      const rx = Math.cos(ang) * trunkRadius * 1.05;
      const rz = Math.sin(ang) * trunkRadius * 1.05;
      const rootGeo = new THREE.BoxGeometry(0.95, 1.5, 1.35);
      disposables.push(rootGeo);
      const rootMesh = new THREE.Mesh(rootGeo, barkMat);
      rootMesh.position.set(rx, 0.55, rz);
      rootMesh.rotation.y = -ang;
      rootMesh.castShadow = true;
      rootMesh.receiveShadow = true;
      treeGroup.add(rootMesh);
    }

    cylinderColliders.push({
      id: `tree_trunk_${idx}`,
      x: cfg.x,
      z: cfg.z,
      radius: trunkRadius * 1.05,
      minY: baseY - 0.5,
      maxY: baseY + trunkHeight,
      surface: 'bark',
      climbable: true,
    });

    // Two wide climbable branches + canopy platforms
    const branchHeights = [4.2 * cfg.scale, 7.1 * cfg.scale];
    branchHeights.forEach((bh, bIdx) => {
      const bAngle = cfg.branchAngle + bIdx * 2.2;
      const bLen = 5.4 * cfg.scale;
      const bx = cfg.x + Math.cos(bAngle) * (bLen * 0.52);
      const bz = cfg.z + Math.sin(bAngle) * (bLen * 0.52);

      // Visual branch + wooden treehouse plank
      const isX = Math.abs(Math.cos(bAngle)) >= Math.abs(Math.sin(bAngle));
      const bw = isX ? bLen : 1.75;
      const bd = isX ? 1.75 : bLen;
      addBoxColliderMesh(
        group,
        `tree_${idx}_branch_${bIdx}`,
        bx,
        baseY + bh,
        bz,
        bw,
        0.65,
        bd,
        bIdx === 0 ? barkMat : woodMat,
        bIdx === 0 ? 'bark' : 'wood',
      );

      // Canopy foliage cluster perched above branch end
      const leafX = Math.cos(bAngle) * (bLen * 0.65);
      const leafZ = Math.sin(bAngle) * (bLen * 0.65);
      const canopyGeo = new THREE.DodecahedronGeometry(2.6 * cfg.scale, 0);
      disposables.push(canopyGeo);
      const canopyMesh = new THREE.Mesh(canopyGeo, leafMat);
      canopyMesh.position.set(leafX, bh + 2.3, leafZ);
      canopyMesh.scale.set(1.2, 0.72, 1.2);
      canopyMesh.castShadow = true;
      canopyMesh.receiveShadow = true;
      treeGroup.add(canopyMesh);
    });

    // Top crown foliage + walkable crown platform
    const crownGeo = new THREE.DodecahedronGeometry(3.8 * cfg.scale, 0);
    disposables.push(crownGeo);
    const crownMesh = new THREE.Mesh(crownGeo, leafMat);
    crownMesh.position.set(0, trunkHeight + 1.4, 0);
    crownMesh.scale.set(1.25, 0.7, 1.25);
    crownMesh.castShadow = true;
    crownMesh.receiveShadow = true;
    treeGroup.add(crownMesh);

    addBoxColliderMesh(
      group,
      `tree_${idx}_crown_pad`,
      cfg.x,
      baseY + trunkHeight - 0.1,
      cfg.z,
      4.4 * cfg.scale,
      0.55,
      4.4 * cfg.scale,
      woodMat,
      'wood',
    );
  });

  // 4. Bridges & Parkour Platforms linking Trees and Cabin
  addClimbableRamp(
    'bridge_nw',
    -10.5,
    groundHeightAt(-14, -12) + 4.4,
    -10.0,
    -3.4,
    cabinBaseY + deckY + 0.1,
    -3.2,
    1.9,
    woodMat,
  );
  addClimbableRamp(
    'bridge_se',
    10.5,
    groundHeightAt(14, 14) + 4.4,
    11.5,
    3.4,
    cabinBaseY + deckY + 0.1,
    3.2,
    1.9,
    woodMat,
  );

  // 5. Climbable Mossy Boulders & Wall-Jump Pillars inside Clearing
  const boulderSpecs = [
    { x: -7.5, z: 5.5, w: 3.0, h: 2.6, d: 2.8 },
    { x: 8.5, z: -6.5, w: 3.4, h: 3.2, d: 3.0 },
    { x: 18.5, z: 1.5, w: 3.2, h: 4.8, d: 3.2 },
    { x: -18.5, z: -4.5, w: 3.0, h: 4.5, d: 3.0 },
    { x: 5.5, z: 18.5, w: 4.0, h: 3.6, d: 3.2 },
    { x: -6.5, z: -17.5, w: 3.6, h: 3.4, d: 3.4 },
  ];

  boulderSpecs.forEach((b, i) => {
    const by = groundHeightAt(b.x, b.z);
    const rockGroup = new THREE.Group();
    rockGroup.position.set(b.x, by, b.z);
    group.add(rockGroup);

    // Base stone block + moss cap
    addBoxColliderMesh(
      group,
      `boulder_${i}`,
      b.x,
      by + b.h / 2 - 0.25,
      b.z,
      b.w,
      b.h,
      b.d,
      stoneMat,
      'stone',
    );
    const capGeo = new THREE.BoxGeometry(b.w * 0.92, 0.26, b.d * 0.92);
    disposables.push(capGeo);
    const capMesh = new THREE.Mesh(capGeo, mossMat);
    capMesh.position.set(b.x, by + b.h - 0.18, b.z);
    capMesh.receiveShadow = true;
    group.add(capMesh);
  });

  // 6. Natural Rock Cliff Perimeter Wall (climbable vertical rock faces around arena)
  const cliffSegments = 24;
  for (let i = 0; i < cliffSegments; i++) {
    const angle = (i / cliffSegments) * Math.PI * 2;
    const cx = Math.cos(angle) * ARENA_RADIUS;
    const cz = Math.sin(angle) * ARENA_RADIUS;
    const cy = groundHeightAt(cx, cz);
    const h = 8.5 + (i % 3) * 1.8;
    const size = 9.8;

    // Place climbable stone cliff blocks around the natural ridge
    addBoxColliderMesh(
      group,
      `cliff_${i}`,
      cx,
      cy + h * 0.35,
      cz,
      size,
      h,
      size,
      stoneMat,
      'stone',
      true,
      false,
    );
  }

  // 7. Instanced Outer Backdrop Pines (Forest Horizon) & Grass Tufts (60 FPS InstancedMesh)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.45, 0.75, 7, 6);
  const pineConeGeo = new THREE.ConeGeometry(3.2, 10, 7);
  pineConeGeo.translate(0, 7.5, 0);
  pineTrunkGeo.translate(0, 3.5, 0);
  disposables.push(pineTrunkGeo, pineConeGeo);

  const outerCount = 64;
  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, barkMat, outerCount);
  const pineCanopies = new THREE.InstancedMesh(pineConeGeo, leafMat, outerCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < outerCount; i++) {
    const angle = (i / outerCount) * Math.PI * 2 + (i % 5) * 0.08;
    const r = ARENA_RADIUS + 6 + (i % 4) * 7.5;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = groundHeightAt(x, z) - 0.6;
    const s = 0.85 + ((i * 17) % 10) * 0.045;

    dummy.position.set(x, y, z);
    dummy.rotation.y = (i * 1.1) % (Math.PI * 2);
    dummy.scale.set(s, s * (0.9 + (i % 3) * 0.14), s);
    dummy.updateMatrix();

    pineTrunks.setMatrixAt(i, dummy.matrix);
    pineCanopies.setMatrixAt(i, dummy.matrix);

    tint.setHSL(0.3 + (i % 5) * 0.015, 0.45, 0.32 + (i % 4) * 0.04);
    pineCanopies.setColorAt(i, tint);
  }
  pineTrunks.instanceMatrix.needsUpdate = true;
  pineCanopies.instanceMatrix.needsUpdate = true;
  if (pineCanopies.instanceColor) pineCanopies.instanceColor.needsUpdate = true;
  pineTrunks.computeBoundingSphere();
  pineCanopies.computeBoundingSphere();
  group.add(pineTrunks, pineCanopies);

  // Instanced Grass Tufts inside clearing
  const tuftGeo = new THREE.ConeGeometry(0.24, 0.55, 4);
  tuftGeo.translate(0, 0.27, 0);
  disposables.push(tuftGeo);
  const tuftCount = 140;
  const tuftMesh = new THREE.InstancedMesh(tuftGeo, mossMat, tuftCount);
  for (let i = 0; i < tuftCount; i++) {
    const angle = i * 2.39996; // Golden angle
    const r = 4.5 + Math.sqrt(i / tuftCount) * (ARENA_RADIUS - 7);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = groundHeightAt(x, z) - 0.05;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, angle, 0);
    const s = 0.7 + (i % 5) * 0.15;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    tuftMesh.setMatrixAt(i, dummy.matrix);
  }
  tuftMesh.instanceMatrix.needsUpdate = true;
  tuftMesh.computeBoundingSphere();
  group.add(tuftMesh);

  // Spawn points around the clearing
  const spawnPoints = [
    new THREE.Vector3(0, groundHeightAt(0, 14) + 1.2, 14),
    new THREE.Vector3(-12, groundHeightAt(-12, 4) + 1.2, 4),
    new THREE.Vector3(12, groundHeightAt(12, 4) + 1.2, 4),
    new THREE.Vector3(0, groundHeightAt(0, -14) + 1.2, -14),
    new THREE.Vector3(-10, groundHeightAt(-10, -10) + 1.2, -10),
    new THREE.Vector3(10, groundHeightAt(10, -10) + 1.2, -10),
    new THREE.Vector3(-16, groundHeightAt(-16, 15) + 1.2, 15),
    new THREE.Vector3(16, groundHeightAt(16, -15) + 1.2, -15),
  ];

  return {
    group,
    boxColliders,
    cylinderColliders,
    spawnPoints,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
