import * as THREE from 'three';
import { ARENA_RADIUS, groundHeightAt } from './forestMap';
import { ColliderBox, ColliderCylinder, SurfaceMaterialType } from '../types/game';

export interface CollisionHit {
  hit: boolean;
  grounded: boolean;
  surface: SurfaceMaterialType;
  normal: THREE.Vector3;
}

const _closest = new THREE.Vector3();
const _delta = new THREE.Vector3();

/**
 * Resolves a sphere (player body or hand) against terrain, box colliders, and cylinder trunks.
 * Mutates `pos` in place and populates `outHit`. Zero heap allocations.
 */
export function resolveSphereWorldCollision(
  pos: THREE.Vector3,
  radius: number,
  boxes: ColliderBox[],
  cylinders: ColliderCylinder[],
  outHit: CollisionHit,
): CollisionHit {
  outHit.hit = false;
  outHit.grounded = false;
  outHit.surface = 'grass';
  outHit.normal.set(0, 1, 0);

  // 1. Arena horizontal boundary keep-in
  const radialDist = Math.hypot(pos.x, pos.z);
  const maxR = ARENA_RADIUS - 1.2;
  if (radialDist > maxR && radialDist > 0.001) {
    const scale = maxR / radialDist;
    const nx = -pos.x / radialDist;
    const nz = -pos.z / radialDist;
    pos.x *= scale;
    pos.z *= scale;
    outHit.hit = true;
    outHit.surface = 'stone';
    outHit.normal.set(nx, 0.25, nz).normalize();
  }

  // 2. Terrain height collision
  const floorY = groundHeightAt(pos.x, pos.z);
  if (pos.y - radius < floorY) {
    pos.y = floorY + radius;
    outHit.hit = true;
    outHit.grounded = true;
    outHit.surface = 'grass';
    outHit.normal.set(0, 1, 0);
  }

  // 3. AABB Box Colliders (cabin, branches, boulders, ramps, cliffs)
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    // Quick broadphase reject
    if (
      pos.x + radius < b.minX ||
      pos.x - radius > b.maxX ||
      pos.y + radius < b.minY ||
      pos.y - radius > b.maxY ||
      pos.z + radius < b.minZ ||
      pos.z - radius > b.maxZ
    ) {
      continue;
    }

    _closest.set(
      THREE.MathUtils.clamp(pos.x, b.minX, b.maxX),
      THREE.MathUtils.clamp(pos.y, b.minY, b.maxY),
      THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ),
    );
    _delta.subVectors(pos, _closest);
    const distSq = _delta.lengthSq();

    if (distSq < radius * radius) {
      if (distSq > 0.000001) {
        const dist = Math.sqrt(distSq);
        const overlap = radius - dist;
        _delta.divideScalar(dist);
        pos.addScaledVector(_delta, overlap);
        outHit.hit = true;
        outHit.surface = b.surface;
        outHit.normal.copy(_delta);
        if (_delta.y > 0.52) outHit.grounded = true;
      } else {
        // Sphere center is inside box: push out along shallowest axis
        const dxMin = Math.abs(pos.x - b.minX);
        const dxMax = Math.abs(b.maxX - pos.x);
        const dyMin = Math.abs(pos.y - b.minY);
        const dyMax = Math.abs(b.maxY - pos.y);
        const dzMin = Math.abs(pos.z - b.minZ);
        const dzMax = Math.abs(b.maxZ - pos.z);
        const minPen = Math.min(dxMin, dxMax, dyMin, dyMax, dzMin, dzMax);

        outHit.hit = true;
        outHit.surface = b.surface;
        if (minPen === dyMax) {
          pos.y = b.maxY + radius;
          outHit.normal.set(0, 1, 0);
          outHit.grounded = true;
        } else if (minPen === dyMin) {
          pos.y = b.minY - radius;
          outHit.normal.set(0, -1, 0);
        } else if (minPen === dxMin) {
          pos.x = b.minX - radius;
          outHit.normal.set(-1, 0, 0);
        } else if (minPen === dxMax) {
          pos.x = b.maxX + radius;
          outHit.normal.set(1, 0, 0);
        } else if (minPen === dzMin) {
          pos.z = b.minZ - radius;
          outHit.normal.set(0, 0, -1);
        } else {
          pos.z = b.maxZ + radius;
          outHit.normal.set(0, 0, 1);
        }
      }
    }
  }

  // 4. Cylinder Colliders (Giant Tree Trunks)
  for (let i = 0; i < cylinders.length; i++) {
    const c = cylinders[i];
    if (pos.y + radius < c.minY || pos.y - radius > c.maxY) continue;

    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const horizDistSq = dx * dx + dz * dz;
    const combinedR = c.radius + radius;

    if (horizDistSq < combinedR * combinedR) {
      // Check top cap standing vs side trunk push
      if (pos.y - radius > c.maxY - 0.35) {
        pos.y = c.maxY + radius;
        outHit.hit = true;
        outHit.grounded = true;
        outHit.surface = c.surface;
        outHit.normal.set(0, 1, 0);
      } else {
        const horizDist = Math.sqrt(horizDistSq) || 0.001;
        const push = combinedR - horizDist;
        const nx = dx / horizDist;
        const nz = dz / horizDist;
        pos.x += nx * push;
        pos.z += nz * push;
        outHit.hit = true;
        outHit.surface = c.surface;
        outHit.normal.set(nx, 0, nz);
      }
    }
  }

  return outHit;
}

/**
 * Ray-like probe to indicate if a climbable surface is within Gorilla arm's reach
 * (used for subtle crosshair feedback in PC mode).
 */
export function isSurfaceWithinReach(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  boxes: ColliderBox[],
  cylinders: ColliderCylinder[],
): boolean {
  const probe = _closest;
  const hitCheck: CollisionHit = {
    hit: false,
    grounded: false,
    surface: 'grass',
    normal: _delta,
  };
  for (let s = 0.55; s <= maxDist; s += 0.38) {
    probe.copy(origin).addScaledVector(dir, s);
    // Quick check against terrain
    if (probe.y - 0.16 <= groundHeightAt(probe.x, probe.z)) return true;
    resolveSphereWorldCollision(probe, 0.16, boxes, cylinders, hitCheck);
    if (hitCheck.hit) return true;
  }
  return false;
}
