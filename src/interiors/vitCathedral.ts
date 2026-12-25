import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { InteriorCollision, type BuiltInterior, type InteriorSpot } from './Interiors';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import { vitCathedralGroundAt } from './vitCathedralPlan';

// Pocket footprint keeps the cathedral's length-to-maximum-width ratio (124 × 60 m) at roughly 1:2.2.
const ROOM = { x0: -14, x1: 14, z0: -29, z1: 29 };
type Box = { x0: number; z0: number; x1: number; z1: number };
type V3 = [number, number, number];

/** Vault surface: z is the longitudinal axis and the profile spans the room width. */
function vaultSpan(x0: number, x1: number, z0: number, z1: number, spring: number, rise: number, color: string): THREE.BufferGeometry {
  const segments = 20, positions: number[] = [], indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments, x = x0 + (x1 - x0) * u;
    const arch = Math.pow(Math.max(0, 1 - Math.abs(u * 2 - 1)), 0.72);
    const y = spring + rise * arch;
    positions.push(x, y, z0, x, y, z1);
    if (i < segments) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return part(g, { color });
}

function lancet(w: number, h: number): THREE.BufferGeometry {
  const r = w / 2, shoulder = h / 2 - r;
  const s = new THREE.Shape();
  s.moveTo(-r, -h / 2); s.lineTo(r, -h / 2); s.lineTo(r, shoulder);
  s.lineTo(0, h / 2); s.lineTo(-r, shoulder); s.closePath();
  return new THREE.ShapeGeometry(s, 1);
}

function pointedArch(x: number, y: number, z: number, halfWidth: number, rise: number): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, y, z - halfWidth),
    new THREE.Vector3(x, y + rise * 0.62, z - halfWidth * 0.72),
    new THREE.Vector3(x, y + rise, z),
    new THREE.Vector3(x, y + rise * 0.62, z + halfWidth * 0.72),
    new THREE.Vector3(x, y, z + halfWidth),
  ], false, 'centripetal');
}

class CathedralCollision extends InteriorCollision {
  override groundAt(x: number, z: number) {
    const y = vitCathedralGroundAt(x, z);
    return { y, level: y, water: false, bridge: false };
  }
}

/** Pocket interior with stone, ribs and generic coloured windows; no Mucha window or specific decor is copied. */
export function buildVitCathedral(ctx: GameCtx, _name: string, exit: () => void): BuiltInterior {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#191a1d');
  const parts: THREE.BufferGeometry[] = [], boxes: Box[] = [];
  const box = (w: number, h: number, d: number, pos: V3, color: string, solid = false, rotY = 0) => {
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
    parts.push(part(new THREE.BoxGeometry(w, h, d), { color, pos, rot: [0, rotY, 0] }));
    if (solid) {
      const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
      boxes.push({ x0: pos[0] - hw, x1: pos[0] + hw, z0: pos[2] - hd, z1: pos[2] + hd });
    }
  };
  const obstacle = (w: number, d: number, x: number, z: number) => {
    boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  };
  const add = (g: THREE.BufferGeometry, color: string, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) => {
    parts.push(part(g, { color, pos, rot }));
  };
  const stone = '#d1c7b5', trim = '#b09a78', dark = '#6f6454', wood = '#523e2c';

  // The nave runs from the west entrance to the choir; the wide cross-aisle marks the transept.
  box(27.5, 0.24, 57, [0, -0.12, 0], '#8f897e');
  box(27, 25, 0.5, [0, 12.5, -28.75], stone);
  box(27, 25, 0.5, [-7.5, 12.5, 28.75], stone);
  box(27, 25, 0.5, [7.5, 12.5, 28.75], stone);
  box(0.5, 25, 57, [-13.75, 12.5, 0], stone);
  box(0.5, 25, 57, [13.75, 12.5, 0], stone);

  // Three longitudinal sections: a high nave vault and lower side aisles.
  parts.push(vaultSpan(-4.8, 4.8, -27, 18, 17.4, 8.6, '#ded4c2'));
  parts.push(vaultSpan(-9, -4.8, -27, 18, 10.6, 3.8, '#d4c8b3'));
  parts.push(vaultSpan(4.8, 9, -27, 18, 10.6, 3.8, '#d4c8b3'));
  // The crossing and choir are open spaces beneath transverse and apsidal vaults.
  parts.push(vaultSpan(-13, 13, -14, -3, 16.8, 7.2, '#d9cfbd'));
  parts.push(vaultSpan(-9, 9, -28, -19, 17.8, 7.8, '#e1d7c6'));

  // Rib vaults are simple arches, not copies of a specific stonework design.
  for (const z of [-20, -11, -2, 7, 16]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-9, 11, z), new THREE.Vector3(-6, 15, z), new THREE.Vector3(-3, 20, z),
      new THREE.Vector3(0, 25, z), new THREE.Vector3(3, 20, z), new THREE.Vector3(6, 15, z), new THREE.Vector3(9, 11, z),
    ]);
    add(new THREE.TubeGeometry(curve, 32, 0.16, 5, false), trim);
  }

  // Triforium: a restrained, unfigured arcade and narrow gallery above the nave aisles.
  // Prague City Tourism places the real columned gallery at roughly 14 m; this pocket
  // model keeps the arcade generic and does not reproduce the historic portrait busts.
  for (const side of [-1, 1]) {
    box(0.92, 0.18, 49, [side * 5.3, 10.45, -4], '#b6a88f');
    box(0.12, 0.82, 49, [side * 5.72, 10.94, -4], trim);
    for (const z of [-14.5, -5.5, 3.5, 12.5]) for (const offset of [-1.45, 1.45]) {
      const center = z + offset, x = side * 4.35, baseY = 10.62, rise = 3.0;
      add(lancet(2.45, rise), '#776e61', [x, baseY + rise / 2, center], [0, side * Math.PI / 2, 0]);
      add(new THREE.TubeGeometry(pointedArch(x + side * 0.025, baseY, center, 1.23, rise), 20, 0.075, 5, false), trim);
      box(0.14, rise, 0.14, [x, baseY + rise / 2, center - 1.23], stone);
      box(0.14, rise, 0.14, [x, baseY + rise / 2, center + 1.23], stone);
    }
  }

  // Clustered piers between the aisles carry the ribs; the square bases define their foot-level collision.
  for (const z of [-19, -10, -1, 8, 17]) for (const x of [-4.8, 4.8]) {
    add(new THREE.CylinderGeometry(0.72, 0.88, 17.1, 10), stone, [x, 8.55, z]);
    box(1.7, 0.42, 1.7, [x, 17.25, z], trim);
    box(1.35, 0.38, 1.35, [x, 0.19, z], dark);
    obstacle(1.78, 1.78, x, z);
  }
  for (const x of [-11.5, 11.5]) for (const z of [-12, -4]) {
    add(new THREE.CylinderGeometry(0.6, 0.72, 16.8, 10), stone, [x, 8.4, z]);
    obstacle(1.45, 1.45, x, z);
  }

  // Generic windows have simple solid-colour panes; no Mucha window or motif is reproduced.
  const glass = ['#679cc3', '#b77b64', '#b4a967', '#659983', '#8c7bb1'];
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    const z = -20 + i * 8, x = side * 13.25, y = 13.0;
    const angle = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    add(lancet(2.8, 6.4), glass[i % glass.length], [x, y, z], [0, angle, 0]);
    box(0.16, 6.8, 0.16, [x, y, z - 1.52], trim);
    box(0.16, 6.8, 0.16, [x, y, z + 1.52], trim);
    box(0.16, 0.16, 2.9, [x, y - 3.2, z], trim);
  }
  add(lancet(4, 7), '#75828a', [0, 15.5, -28.42]);

  // Benches leave a clear route through the nave and transept.
  for (const z of [13, 8, 3, -2, -7, -12]) for (const x of [-2.9, 2.9]) {
    box(2.2, 0.12, 0.48, [x, 0.63, z], wood, true);
    box(2.2, 0.72, 0.13, [x, 0.98, z - 0.2], wood, true);
    for (const side of [-1, 1]) box(0.12, 0.62, 0.42, [x + side * 0.9, 0.31, z], wood, true);
  }

  // Choir: three steps, a generic altar and canopy; no specific relic or relief is copied.
  box(17, 0.24, 5, [0, 0.12, -20.5], '#b4a58c');
  box(14, 0.24, 4, [0, 0.36, -22.6], '#c3b39a');
  box(10, 0.24, 3, [0, 0.60, -24.4], '#d1c1a6');
  box(4.4, 1.2, 2.1, [0, 1.32, -25.6], '#b4a487');
  box(4.8, 0.16, 2.4, [0, 2.0, -25.6], '#e4dac8');
  obstacle(4.8, 2.4, 0, -25.6);
  box(0.24, 3.5, 0.24, [0, 3.9, -26.65], trim);
  box(1.6, 0.18, 0.24, [0, 4.55, -26.65], trim);

  // St Wenceslas Chapel is hinted at as a generic room east of the transept.
  box(0.3, 4.2, 7.5, [9.6, 2.1, -7.5], '#c7baa5');
  box(0.3, 4.2, 7.5, [13.2, 2.1, -7.5], '#c7baa5');
  box(4, 0.2, 0.3, [11.3, 0.1, -11.2], '#a99a81');
  box(4, 0.2, 0.3, [11.3, 0.1, -3.8], '#a99a81');
  for (const z of [-10.2, -4.8]) {
    add(new THREE.CylinderGeometry(0.34, 0.42, 4.7, 8), trim, [9.8, 2.35, z]);
    obstacle(0.84, 0.84, 9.8, z);
  }
  box(2.8, 0.35, 2.3, [11.2, 0.2, -7.5], '#a99473');
  obstacle(2.8, 2.3, 11.2, -7.5);
  add(lancet(2.2, 4.2), '#8b766b', [13, 3.1, -7.5], [0, Math.PI / 2, 0]);

  const mesh = new THREE.Mesh(mergeParts(parts), vcMaterial(0.88, { side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  scene.add(mesh);
  const hemi = new THREE.HemisphereLight('#f0e8d8', '#777065', 1.45);
  scene.add(hemi);
  const daylight = new THREE.DirectionalLight('#fff0d9', 1.35);
  daylight.position.set(-12, 26, 8);
  scene.add(daylight);

  const spots: InteriorSpot[] = [
    { x: 0, z: 25.7, label: () => t('interior.leave'), action: exit },
    { x: 11.2, z: -7.5, label: () => t('visit.chapelInfo'), action: () => ctx.hud.notify(t('visit.chapelInfo'), 'info', 7000) },
    { x: 0, z: -23.8, label: () => t('visit.choirInfo'), action: () => ctx.hud.notify(t('visit.choirInfo'), 'info', 7000) },
  ];
  return { scene, collision: new CathedralCollision(ROOM, boxes), spots, spawn: { x: 0, z: 23 },
    ultra: { type: 'cathedral', W: ROOM.x1 - ROOM.x0, D: ROOM.z1 - ROOM.z0, H: 25.2, seed: 1344, tables: [], furniture: mesh, replaced: [daylight], hemi } };
}
