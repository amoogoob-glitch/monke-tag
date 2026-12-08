import * as THREE from 'three';
import { MonkeyAvatar } from './monkeyModel';
import { CollisionHit, resolveSphereWorldCollision } from './physics';
import { ColliderBox, ColliderCylinder } from '../types/game';
import { ARENA_RADIUS } from './forestMap';

export interface BotEntity {
  id: string;
  name: string;
  color: string;
  isLava: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  avatar: MonkeyAvatar;
  leapTimer: number;
  wanderAngle: number;
  wanderTimer: number;
  grounded: boolean;
  tagImmunityTimer: number;
}

const BOT_NAMES = [
  'Bongo',
  'Coco',
  'Zuzu',
  'Kiko',
  'Tatu',
  'Milo',
  'Pipoca',
];

const BOT_COLORS = [
  '#3d7a47',
  '#2e6f95',
  '#d4a12a',
  '#7c4d96',
  '#c74c78',
  '#2a9d8f',
  '#a65e2e',
];

const _targetDir = new THREE.Vector3();
const _hitTmp: CollisionHit = {
  hit: false,
  grounded: false,
  surface: 'grass',
  normal: new THREE.Vector3(),
};

export function createBots(
  count: number,
  spawnPoints: THREE.Vector3[],
  scene: THREE.Scene,
): BotEntity[] {
  const bots: BotEntity[] = [];
  const clamped = Math.max(0, Math.min(7, count));

  for (let i = 0; i < clamped; i++) {
    const sp = spawnPoints[(i + 1) % spawnPoints.length];
    const name = BOT_NAMES[i % BOT_NAMES.length];
    const color = BOT_COLORS[i % BOT_COLORS.length];
    const avatar = new MonkeyAvatar(name, color);
    scene.add(avatar.group);

    const pos = sp.clone().add(new THREE.Vector3((i % 2 ? 1 : -1) * 1.4, 0, 0));
    const bot: BotEntity = {
      id: `bot_${i}`,
      name,
      color,
      isLava: false,
      pos,
      vel: new THREE.Vector3(),
      yaw: (i * 1.3) % (Math.PI * 2),
      pitch: 0,
      leftHand: pos.clone().add(new THREE.Vector3(-0.4, -0.25, 0.35)),
      rightHand: pos.clone().add(new THREE.Vector3(0.4, -0.25, 0.35)),
      avatar,
      leapTimer: Math.random() * 0.5,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 1 + Math.random() * 2,
      grounded: false,
      tagImmunityTimer: 0,
    };
    avatar.updatePose(bot.pos, bot.yaw, bot.pitch, bot.leftHand, bot.rightHand);
    bots.push(bot);
  }
  return bots;
}

export interface TargetableActor {
  id: string;
  pos: THREE.Vector3;
  isLava: boolean;
}

export function updateBots(
  bots: BotEntity[],
  allActors: TargetableActor[],
  dt: number,
  elapsed: number,
  boxes: ColliderBox[],
  cylinders: ColliderCylinder[],
  isPlaying: boolean,
): void {
  const gravity = -19.5;

  for (let i = 0; i < bots.length; i++) {
    const bot = bots[i];
    if (bot.tagImmunityTimer > 0) {
      bot.tagImmunityTimer = Math.max(0, bot.tagImmunityTimer - dt);
    }

    // Find closest relevant target (prey if Lava, threat if normal)
    let nearestDistSq = Infinity;
    let nearestActor: TargetableActor | null = null;

    for (let j = 0; j < allActors.length; j++) {
      const other = allActors[j];
      if (other.id === bot.id) continue;
      if (bot.isLava && other.isLava) continue;
      if (!bot.isLava && !other.isLava) continue;

      const d2 = bot.pos.distanceToSquared(other.pos);
      if (d2 < nearestDistSq) {
        nearestDistSq = d2;
        nearestActor = other;
      }
    }

    bot.wanderTimer -= dt;
    if (bot.wanderTimer <= 0) {
      bot.wanderTimer = 1.2 + Math.random() * 2.0;
      bot.wanderAngle += (Math.random() - 0.5) * 2.1;
    }

    // Steering direction
    if (!isPlaying || !nearestActor) {
      _targetDir.set(Math.sin(bot.wanderAngle), 0, Math.cos(bot.wanderAngle));
    } else if (bot.isLava) {
      // Chase nearest survivor
      _targetDir.subVectors(nearestActor.pos, bot.pos);
      _targetDir.y = 0;
      if (_targetDir.lengthSq() < 0.001) _targetDir.set(0, 0, 1);
      _targetDir.normalize();
    } else {
      // Flee from nearest Lava Monke, steering away from arena wall
      _targetDir.subVectors(bot.pos, nearestActor.pos);
      _targetDir.y = 0;
      if (_targetDir.lengthSq() < 0.001) {
        _targetDir.set(Math.sin(bot.wanderAngle), 0, Math.cos(bot.wanderAngle));
      } else {
        _targetDir.normalize();
      }
      // Pull inward when close to arena cliffs
      const radial = Math.hypot(bot.pos.x, bot.pos.z);
      if (radial > ARENA_RADIUS - 7) {
        _targetDir.x -= (bot.pos.x / radial) * 1.4;
        _targetDir.z -= (bot.pos.z / radial) * 1.4;
        _targetDir.normalize();
      }
    }

    // Smooth yaw toward steering vector
    const desiredYaw = Math.atan2(_targetDir.x, _targetDir.z);
    let diff = desiredYaw - bot.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    bot.yaw += diff * Math.min(1, dt * 6.5);

    // Gorilla Tag rhythmic two-arm ground leaps!
    bot.leapTimer -= dt;
    if (bot.grounded && bot.leapTimer <= 0) {
      const chaseSpeed = bot.isLava ? 7.8 : 6.7;
      const jumpUp =
        nearestActor && nearestActor.pos.y > bot.pos.y + 1.4 && bot.isLava
          ? 7.8
          : 5.4 + Math.random() * 1.6;
      bot.vel.x = Math.sin(bot.yaw) * chaseSpeed;
      bot.vel.z = Math.cos(bot.yaw) * chaseSpeed;
      bot.vel.y = jumpUp;
      bot.grounded = false;
      bot.leapTimer = bot.isLava ? 0.42 + Math.random() * 0.2 : 0.48 + Math.random() * 0.25;
    }

    // Gravity & air drag
    bot.vel.y += gravity * dt;
    if (bot.grounded) {
      bot.vel.x *= Math.exp(-9 * dt);
      bot.vel.z *= Math.exp(-9 * dt);
    } else {
      bot.vel.x *= Math.exp(-0.55 * dt);
      bot.vel.z *= Math.exp(-0.55 * dt);
    }

    bot.pos.addScaledVector(bot.vel, dt);

    resolveSphereWorldCollision(bot.pos, 0.48, boxes, cylinders, _hitTmp);
    bot.grounded = _hitTmp.grounded;
    if (_hitTmp.hit) {
      // Bounce lightly off walls/trunks so bots don't get stuck
      if (_hitTmp.normal.y < 0.4) {
        bot.vel.x += _hitTmp.normal.x * 3.5;
        bot.vel.z += _hitTmp.normal.z * 3.5;
        if (Math.abs(bot.vel.y) < 2) bot.vel.y = 5.8;
        bot.wanderAngle += Math.PI * 0.65;
      } else if (bot.vel.y < 0) {
        bot.vel.y = 0;
      }
    }

    // Animate rhythmic Gorilla arms swinging forward & down
    const phase = elapsed * 8.5 + i * 1.4;
    const cosY = Math.cos(bot.yaw);
    const sinY = Math.sin(bot.yaw);
    const swingL = Math.sin(phase) * 0.42;
    const swingR = Math.sin(phase + Math.PI) * 0.42;

    bot.leftHand.set(
      bot.pos.x - cosY * 0.42 + sinY * (0.45 + swingL),
      bot.pos.y - 0.15 + Math.max(-0.35, Math.cos(phase) * 0.35),
      bot.pos.z + sinY * 0.42 + cosY * (0.45 + swingL),
    );
    bot.rightHand.set(
      bot.pos.x + cosY * 0.42 + sinY * (0.45 + swingR),
      bot.pos.y - 0.15 + Math.max(-0.35, Math.cos(phase + Math.PI) * 0.35),
      bot.pos.z - sinY * 0.42 + cosY * (0.45 + swingR),
    );

    bot.avatar.updatePose(bot.pos, bot.yaw, bot.pitch, bot.leftHand, bot.rightHand);
  }
}
