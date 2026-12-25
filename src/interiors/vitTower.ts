import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { InteriorCollision, type BuiltInterior, type InteriorSpot } from './Interiors';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import {
  VIT_TOWER_GALLERY_HEIGHT, VIT_TOWER_RADIUS, VIT_TOWER_START_ANGLE, VIT_TOWER_STAIR_WIDTH,
  VIT_TOWER_STEP_ANGLE, VIT_TOWER_STEP_RISE, VIT_TOWER_STEPS, VIT_TOWER_TOTAL_ANGLE,
  vitTowerGroundAt, vitTowerPathAngle,
} from './vitTowerPlan';

const OUTER_RADIUS = 4.65;
const CORE_RADIUS = 1.72;
const ROOM: Box = { x0: -5.15, x1: 5.15, z0: -5.15, z1: 5.15 };
type Box = { x0: number; z0: number; x1: number; z1: number };

/** The stair plan is a walkable band on one of the five helical turns. */
class TowerStairCollision extends InteriorCollision {
  constructor() { super(ROOM, []); }

  override groundAt(x: number, z: number, heightHint = 0) {
    const y = vitTowerGroundAt(x, z, heightHint);
    return { y, water: false, bridge: false, level: y };
  }

  override resolve(x: number, z: number, r: number, y: number, h = 1.8) {
    const out = super.resolve(x, z, r, y, h);
    const radius = Math.hypot(out.x, out.z);
    const min = VIT_TOWER_RADIUS - VIT_TOWER_STAIR_WIDTH / 2 + r;
    const max = VIT_TOWER_RADIUS + VIT_TOWER_STAIR_WIDTH / 2 - r;
    const clampedRadius = Math.max(min, Math.min(max, radius || VIT_TOWER_RADIUS));
    const angle = Math.atan2(out.z, out.x);
    const progress = (vitTowerPathAngle(out.x, out.z, y) - VIT_TOWER_START_ANGLE);
    const clamped = Math.max(0, Math.min(VIT_TOWER_TOTAL_ANGLE, progress));
    const outsideEnds = Math.abs(progress - clamped) > 1e-5;
    const targetAngle = outsideEnds ? VIT_TOWER_START_ANGLE + clamped : angle;
    const nx = Math.cos(targetAngle) * clampedRadius, nz = Math.sin(targetAngle) * clampedRadius;
    if (Math.abs(nx - out.x) > 1e-5 || Math.abs(nz - out.z) > 1e-5) out.hit = true;
    out.x = nx; out.z = nz;
    return out;
  }
}

/**
 * Pocket cutaway of the Great South Tower. All 287 treads have distinct elevations and can be walked;
 * five turns make the spiral legible without copying protected interior details.
 */
export function buildVitTower(
  ctx: GameCtx,
  name: string,
  exit: (to?: { x: number; z: number; heading: number }) => Promise<void>,
  showGallery: () => void,
): BuiltInterior {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8ca8bf');
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: string, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]) => {
    parts.push(part(g, { color, pos, rot }));
  };

  // Low-poly stone shaft: the open top lets in daylight; no masonry detail is copied.
  add(new THREE.CylinderGeometry(OUTER_RADIUS, OUTER_RADIUS, 56, 32, 1, true), '#b9ad98', [0, 28, 0]);
  add(new THREE.CylinderGeometry(CORE_RADIUS, CORE_RADIUS, 56, 24, 1, true), '#766b5b', [0, 28, 0]);
  add(new THREE.CircleGeometry(OUTER_RADIUS, 40), '#827967', [0, 0, 0], [-Math.PI / 2, 0, 0]);

  for (let i = 0; i < VIT_TOWER_STEPS; i++) {
    const angle = VIT_TOWER_START_ANGLE + (i + 0.5) * VIT_TOWER_STEP_ANGLE;
    const y = (i + 1) * VIT_TOWER_STEP_RISE - 0.07;
    const yaw = -angle - Math.PI / 2;
    const treadRun = VIT_TOWER_RADIUS * VIT_TOWER_STEP_ANGLE + 0.045;
    add(new THREE.BoxGeometry(treadRun, 0.14, VIT_TOWER_STAIR_WIDTH), '#c1b49c', [
      Math.cos(angle) * VIT_TOWER_RADIUS, y, Math.sin(angle) * VIT_TOWER_RADIUS,
    ], [0, yaw, 0]);
    // Thin dark risers distinguish the treads when viewed from the lower shaft.
    add(new THREE.BoxGeometry(0.055, VIT_TOWER_STEP_RISE * 0.76, VIT_TOWER_STAIR_WIDTH), '#716653', [
      Math.cos(angle) * VIT_TOWER_RADIUS, y - 0.09, Math.sin(angle) * VIT_TOWER_RADIUS,
    ], [0, yaw, 0]);
  }

  for (const radius of [VIT_TOWER_RADIUS - VIT_TOWER_STAIR_WIDTH / 2, VIT_TOWER_RADIUS + VIT_TOWER_STAIR_WIDTH / 2]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= VIT_TOWER_STEPS; i++) {
      const angle = VIT_TOWER_START_ANGLE + i * VIT_TOWER_STEP_ANGLE;
      points.push(new THREE.Vector3(Math.cos(angle) * radius, i * VIT_TOWER_STEP_RISE + 0.94, Math.sin(angle) * radius));
    }
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    add(new THREE.TubeGeometry(curve, VIT_TOWER_STEPS * 2, 0.055, 5, false), radius < VIT_TOWER_RADIUS ? '#8e7858' : '#9a835e');
  }

  // Generic shaft windows use solid-colour panes, with no copied stained-glass pattern.
  const glass = ['#71869b', '#a9795e', '#9d9a77', '#687e78'];
  for (let level = 0; level < 9; level++) for (let sector = 0; sector < 8; sector++) {
    const angle = sector * Math.PI / 4 + Math.PI / 8;
    const radius = OUTER_RADIUS - 0.035;
    const y = 4.5 + level * 5.7;
    add(new THREE.BoxGeometry(0.25, 2.2, 0.045), glass[(level + sector) % glass.length], [
      Math.cos(angle) * radius, y, Math.sin(angle) * radius,
    ], [0, -angle - Math.PI / 2, 0]);
  }

  // The gallery ring is a separate piece but uses the same vertex-colour geometry.
  const gallery = new THREE.RingGeometry(CORE_RADIUS + 0.1, OUTER_RADIUS - 0.1, 40).rotateX(-Math.PI / 2);
  add(gallery, '#d0c3aa', [0, VIT_TOWER_GALLERY_HEIGHT, 0]);
  add(new THREE.CylinderGeometry(OUTER_RADIUS, OUTER_RADIUS, 0.32, 40, 1, true), '#ae9e83', [0, VIT_TOWER_GALLERY_HEIGHT + 0.2, 0]);

  const stone = new THREE.Mesh(mergeParts(parts), vcMaterial(0.9, { side: THREE.DoubleSide }));
  stone.receiveShadow = true;
  scene.add(stone);
  scene.add(new THREE.HemisphereLight('#e5e9f0', '#76664f', 1.7));
  const shaftLight = new THREE.DirectionalLight('#fff0d6', 1.4);
  shaftLight.position.set(-5, 58, 4);
  scene.add(shaftLight);

  const base = { x: -VIT_TOWER_RADIUS, z: 0 };
  const spots: InteriorSpot[] = [
    {
      x: base.x, z: base.z,
      label: () => t('visit.towerReturn'),
      available: () => ctx.player.pos.y < 0.75,
      action: () => { void exit(); },
    },
    {
      x: base.x, z: base.z,
      label: () => t('visit.towerGallery'),
      available: () => ctx.player.pos.y >= VIT_TOWER_GALLERY_HEIGHT - 0.65,
      action: () => {
        // Return to the real entrance, then move the camera outside to gallery height.
        void exit().then(showGallery);
      },
    },
  ];
  return { scene, collision: new TowerStairCollision(), spots, spawn: base };
}
