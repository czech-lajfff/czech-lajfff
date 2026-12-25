import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import { t } from '../i18n';
import { InteriorCollision, type Box } from './InteriorCollision';
import type { BuiltInterior, InteriorSpot } from './Interiors';
import { roomMaterial } from './roomMaterials';

const FULL_ROOM: Box = { x0: -6, x1: 6, z0: -5, z1: 5 };
const CELL_ROOM: Box = { x0: 2.82, x1: 5.78, z0: -4.78, z1: -1.43 };
export const POLICE_CELL_SPAWN = { x: 4.3, z: -3.1 };
export const POLICE_CLEAN_SPOTS = [{ x: 3.25, z: -1.9 }, { x: 5.35, z: -1.9 }, { x: 3.2, z: -2.85 }, { x: 5.4, z: -2.85 }] as const;
export const POLICE_RECEPTION_SPAWN = { x: 0, z: 3.35 };

export interface PoliceStationActions {
  detained(): boolean;
  releasedForDecision(): boolean;
  canLeave(): boolean;
  remainingMinutes(): number;
  leave(): void;
  counter(): void;
  cell(): void;
}

const makePart = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, surface = 0) =>
  part(new THREE.BoxGeometry(w, h, d), { pos: [x, y, z], color, extra: { surface: [surface] } });

/** General, fictional station interior: reception hall and a visible barred custody cell. */
export function policeStationInterior(actions: PoliceStationActions): BuiltInterior {
  const scene = new THREE.Scene();
  scene.name = 'police-station-interior';
  scene.background = new THREE.Color('#bbbcb7');
  scene.add(new THREE.HemisphereLight('#fff4df', '#737b7c', 1.45));
  const key = new THREE.DirectionalLight('#fff1d8', 0.66);
  key.position.set(-3, 6, 4);
  scene.add(key);
  const ceilingLight = new THREE.PointLight('#fff4d6', 10, 11, 2);
  ceilingLight.position.set(-1.6, 2.65, 1.7);
  scene.add(ceilingLight);

  const walls: THREE.BufferGeometry[] = [];
  const counterParts: THREE.BufferGeometry[] = [];
  const boxes: Box[] = [];
  const cameraWalls: Box[] = [];
  const spots: InteriorSpot[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, surface = 0, into = walls) =>
    into.push(makePart(w, h, d, x, y, z, color, surface));
  const addPartition = (b: Box, color: string) => {
    box((b.x0 + b.x1) / 2, 1.5, (b.z0 + b.z1) / 2, b.x1 - b.x0, 3, b.z1 - b.z0, color, 0);
    boxes.push(b);
    cameraWalls.push(b);
  };

  const plaster = '#dedbd1', lowerWall = '#929f9a', trim = '#9a8c77', metal = '#555c5c';
  box(0, -0.05, 0, 12, 0.1, 10, '#8a8c86', 1);
  box(0, 0.008, 0, 12, 0.016, 10, '#b2b3ad', 1);
  box(0, 3.08, 0, 12, 0.12, 10, '#c9c8c1', 0);
  box(-5.94, 1.52, 0, 0.12, 3, 10, plaster, 0);
  box(5.94, 1.52, 0, 0.12, 3, 10, plaster, 0);
  // Leave the cell's high window opening clear in the back wall.
  box(-1.365, 1.52, -4.94, 9.27, 3, 0.12, plaster, 0);
  box(5.545, 1.52, -4.94, 0.91, 3, 0.12, plaster, 0);
  box(4.18, 0.7, -4.94, 1.82, 1.4, 0.12, plaster, 0);
  box(4.18, 2.84, -4.94, 1.82, 0.32, 0.12, plaster, 0);
  box(0, 2.58, -4.94, 0.8, 0.88, 0.12, plaster, 0);
  box(-3.2, 1.52, 4.94, 5.6, 3, 0.12, plaster, 0);
  box(3.2, 1.52, 4.94, 5.6, 3, 0.12, plaster, 0);
  box(0, 2.58, 4.94, 0.8, 0.88, 0.12, plaster, 0);

  // Muted two-tone paint and a narrow stone skirting keep the public corridor readable.
  for (const side of [-1, 1]) {
    box(side * 5.86, 0.62, 0, 0.025, 1.18, 9.86, lowerWall, 0);
    box(side * 5.82, 0.09, 0, 0.07, 0.18, 9.82, trim, 3);
  }
  box(0, 0.62, -4.84, 11.72, 1.18, 0.025, lowerWall, 0);
  box(0, 0.62, 4.84, 11.72, 1.18, 0.025, lowerWall, 0);
  box(0, 0.09, -4.8, 11.7, 0.18, 0.07, trim, 3);
  box(0, 0.09, 4.8, 11.7, 0.18, 0.07, trim, 3);

  // The front desk has a low public counter, a work surface and a glazed screen.
  box(0, 0.48, 1.3, 3.65, 0.96, 0.67, '#9e9e97', 3, counterParts);
  box(0, 1.02, 1.3, 3.85, 0.12, 0.79, '#705b47', 2, counterParts);
  box(0, 1.58, 1.66, 3.45, 0.94, 0.055, '#7f9ca2', 0, counterParts);
  box(0, 1.15, 1.67, 3.5, 0.05, 0.1, '#d3c9b7', 3, counterParts);
  box(-0.5, 1.58, 1.7, 0.06, 0.98, 0.09, metal, 0, counterParts);
  box(0.75, 1.58, 1.7, 0.06, 0.98, 0.09, metal, 0, counterParts);
  box(0, 1.26, 1.72, 0.8, 0.08, 0.11, '#4d5150', 0, counterParts);
  box(-0.7, 1.12, 1.04, 0.36, 0.035, 0.24, '#b9b6ad', 3, counterParts);
  box(0.68, 1.12, 1.05, 0.42, 0.035, 0.28, '#d7d3c8', 3, counterParts);
  boxes.push({ x0: -1.88, x1: 1.88, z0: 0.88, z1: 1.72 });
  box(0, 2.55, 1.15, 1.55, 0.12, 0.24, '#d6d3ca', 3);
  box(0, 2.18, 1.15, 1.18, 0.48, 0.08, '#aab0aa', 0);

  // A small side corridor leads to the cell; the barred gate can open after the case is resolved.
  addPartition({ x0: 2.52, x1: 2.68, z0: -5, z1: -1.28 }, plaster);
  addPartition({ x0: 2.52, x1: 2.68, z0: 0.12, z1: 5 }, plaster);
  const gateGroup = new THREE.Group();
  gateGroup.name = 'police-cell-gate';
  gateGroup.position.set(2.59, 0, -1.26);
  const gateBars: THREE.BufferGeometry[] = [];
  gateBars.push(makePart(0.08, 2.68, 0.09, 0, 1.34, 0, metal, 0));
  gateBars.push(makePart(0.08, 2.68, 0.09, 0, 1.34, 1.34, metal, 0));
  for (let z = 0.12; z <= 1.22; z += 0.14) gateBars.push(makePart(0.055, 2.55, 0.055, 0, 1.28, z, '#454c4d', 0));
  gateBars.push(makePart(0.075, 0.08, 1.3, 0, 0.12, 0.67, '#686e6d', 0));
  gateBars.push(makePart(0.075, 0.08, 1.3, 0, 2.56, 0.67, '#686e6d', 0));
  gateGroup.add(new THREE.Mesh(mergeParts(gateBars), roomMaterial));
  scene.add(gateGroup);

  // Cell window with a deep sill, blue-grey glass and visible vertical security bars.
  const windowGroup = new THREE.Group();
  windowGroup.name = 'police-cell-window-bars';
  windowGroup.position.set(4.18, 0, -4.81);
  const windowParts: THREE.BufferGeometry[] = [];
  windowParts.push(makePart(1.82, 1.28, 0.09, 0, 2.04, 0, '#696b67', 0));
  windowParts.push(makePart(1.57, 0.99, 0.05, 0, 2.04, 0.065, '#8daab1', 0));
  windowParts.push(makePart(1.92, 0.12, 0.32, 0, 1.36, 0.12, '#b8b4a8', 3));
  for (let x = -0.68; x <= 0.69; x += 0.28) windowParts.push(makePart(0.055, 1.16, 0.07, x, 2.04, 0.12, '#454b4a', 0));
  windowParts.push(makePart(1.65, 0.07, 0.07, 0, 2.04, 0.12, '#454b4a', 0));
  windowGroup.add(new THREE.Mesh(mergeParts(windowParts), roomMaterial));
  scene.add(windowGroup);

  // Bench, radiator, wall-mounted light and a plain noticeboard (no real insignia or protected designs).
  box(4.28, 0.42, -3.66, 1.78, 0.1, 0.52, '#7c6046', 2);
  boxes.push({ x0: 3.32, x1: 5.24, z0: -4.02, z1: -3.32 });
  for (const x of [3.55, 5.01]) for (const z of [-3.86, -3.47]) box(x, 0.2, z, 0.1, 0.4, 0.1, '#4e5554', 0);
  box(4.28, 0.7, -3.93, 1.78, 0.11, 0.08, '#72573e', 2);
  box(4.15, 0.75, -4.77, 1.3, 0.36, 0.12, '#a4aaa4', 0);
  for (const x of [3.7, 4, 4.3, 4.6]) box(x, 0.76, -4.68, 0.055, 0.29, 0.06, '#858c89', 0);
  box(-4.65, 1.85, 0.05, 0.08, 0.86, 1.35, '#c5bda9', 0);
  box(-4.59, 1.85, 0.05, 0.04, 0.72, 1.14, '#7b8581', 0);
  box(-5.84, 2.36, 2.85, 0.08, 0.2, 0.66, '#e8d8a8', 0);
  box(0, 2.9, -0.9, 1.45, 0.09, 0.5, '#ece7d6', 0);
  box(0, 2.84, -0.9, 0.1, 0.025, 0.15, '#777d79', 0);
  for (const z of [0.4, 3.4]) {
    box(-1.7, 0.42, z, 0.68, 0.84, 0.58, '#777c79', 3);
    box(-1.7, 0.88, z, 0.76, 0.08, 0.64, '#b9b6ac', 3);
    boxes.push({ x0: -2.1, x1: -1.3, z0: z - 0.38, z1: z + 0.38 });
  }

  const shell = new THREE.Mesh(mergeParts(walls), roomMaterial);
  shell.name = 'police-station-shell';
  const counterMesh = new THREE.Mesh(mergeParts(counterParts), roomMaterial);
  counterMesh.name = 'police-counter';
  scene.add(shell, counterMesh);

  const gateBarrier: Box = { x0: 2.5, x1: 2.69, z0: -1.28, z1: 0.12 };
  boxes.push(gateBarrier);
  let barrierPresent = true;
  let lastHeld = false;
  let lastGateOpen = false;
  const collision = new InteriorCollision({ ...FULL_ROOM }, boxes, cameraWalls);
  const syncAccess = () => {
    const held = actions.detained();
    const gateOpen = actions.releasedForDecision();
    if (held !== lastHeld) {
      collision.room = held ? { ...CELL_ROOM } : { ...FULL_ROOM };
      lastHeld = held;
    }
    if (gateOpen !== lastGateOpen) {
      gateGroup.rotation.y = gateOpen ? Math.PI / 2 : 0;
      if (gateOpen && barrierPresent) {
        const index = boxes.indexOf(gateBarrier);
        if (index >= 0) boxes.splice(index, 1);
        barrierPresent = false;
      } else if (!gateOpen && !barrierPresent) {
        boxes.push(gateBarrier);
        barrierPresent = true;
      }
      lastGateOpen = gateOpen;
    }
  };

  spots.push({
    x: 0, z: 3.72, radius: 1.35,
    label: () => t('law.leave'),
    available: actions.canLeave,
    action: () => { if (actions.canLeave()) actions.leave(); },
  });
  spots.push({
    x: 0, z: 2.18, radius: 1.45,
    label: () => t('law.counter'),
    action: actions.counter,
  });
  spots.push({
    x: 4.25, z: actions.detained() ? -2.18 : -0.55, radius: 1.3,
    label: () => actions.detained()
      ? t('law.cell.remaining', { minutes: Math.max(0, Math.ceil(actions.remainingMinutes())) })
      : t('law.cell.info'),
    action: actions.cell,
  });

  const spawn = actions.detained() ? POLICE_CELL_SPAWN : POLICE_RECEPTION_SPAWN;
  collision.room = actions.detained() ? { ...CELL_ROOM } : { ...FULL_ROOM };
  lastHeld = actions.detained();
  return {
    scene,
    collision,
    spots,
    spawn,
    update: syncAccess,
  };
}
