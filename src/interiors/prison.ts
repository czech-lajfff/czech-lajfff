import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import { t } from '../i18n';
import { InteriorCollision, type Box } from './InteriorCollision';
import type { BuiltInterior } from './Interiors';
import { roomMaterial } from './roomMaterials';

/** Cela stojí na severu, na jihu na ni navazuje dvůr. Rozměry v metrech. */
const ROOM: Box = { x0: -4, x1: 4, z0: -2.6, z1: 10 };
export const PRISON_SPAWN = { x: 0.4, z: 0.6 };
/** Místa v cele, kde se balí krabice (práce zkracuje trest). */
export const PRISON_WORK_SPOTS = [{ x: -1.2, z: 1.6 }, { x: 1.4, z: 1.7 }, { x: 0.2, z: -1.2 }, { x: 1.5, z: -0.4 }] as const;

export interface PrisonActions {
  serving(): boolean;
  remainingMinutes(): number;
  leave(): void;
  info(): void;
}

/** Obecná cela pro dva a vycházkový dvůr; nekopíruje půdorys ani vybavení skutečné věznice. */
export function prisonInterior(actions: PrisonActions): BuiltInterior {
  const scene = new THREE.Scene();
  scene.name = 'prison-interior';
  scene.background = new THREE.Color('#a9b8c4');
  scene.add(new THREE.HemisphereLight('#eef3f7', '#6f7270', 1.5));
  const sun = new THREE.DirectionalLight('#fff3df', 0.9);
  sun.position.set(-4, 7, 5);
  scene.add(sun);

  const parts: THREE.BufferGeometry[] = [], boxes: Box[] = [], cameraWalls: Box[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, surface = 0) =>
    parts.push(part(new THREE.BoxGeometry(w, h, d), { pos: [x, y, z], color, extra: { surface: [surface] } }));
  const wall = (b: Box, h: number, color: string) => {
    box((b.x0 + b.x1) / 2, h / 2, (b.z0 + b.z1) / 2, b.x1 - b.x0, h, b.z1 - b.z0, color, 1);
    boxes.push(b); cameraWalls.push(b);
  };
  const plaster = '#d9d8cf', paint = '#8f9f97', metal = '#4b5253', concrete = '#a3a49f';

  // Cela: podlaha, strop, stěny s olejovým nátěrem, okno s mříží.
  box(0, -0.05, 0, 4.4, 0.1, 5.2, '#8b8d86', 1);
  box(0, 2.86, 0, 4.4, 0.12, 5.4, '#cfcec6');
  wall({ x0: -4, x1: -2.1, z0: -2.6, z1: 2.7 }, 3.2, plaster);
  wall({ x0: 2.1, x1: 4, z0: -2.6, z1: 2.7 }, 3.2, plaster);
  wall({ x0: -2.1, x1: -0.5, z0: 2.55, z1: 2.7 }, 3.2, plaster);
  wall({ x0: 0.5, x1: 2.1, z0: 2.55, z1: 2.7 }, 3.2, plaster);
  box(0, 2.62, 2.62, 1, 0.5, 0.15, plaster, 1);
  box(0, 1.4, -2.65, 4.2, 2.8, 0.1, plaster, 1);
  for (const side of [-1, 1]) box(side * 2.09, 0.6, 0, 0.02, 1.2, 5.1, paint, 1);
  box(0, 0.6, -2.59, 4.2, 1.2, 0.02, paint, 1);
  box(0, 2.05, -2.58, 1.3, 0.95, 0.06, '#93b0ba');
  for (let x = -0.6; x <= 0.61; x += 0.2) box(x, 2.05, -2.52, 0.035, 1, 0.035, metal);
  box(0, 2.05, -2.52, 1.35, 0.035, 0.035, metal);
  // Otevřené plechové dveře s kukátkem a okénkem na jídlo.
  box(-0.52, 1.05, 3.18, 0.07, 2.1, 0.96, '#6f7f78');
  box(-0.47, 1.05, 3.18, 0.03, 0.22, 0.4, metal);
  box(-0.47, 1.6, 3.18, 0.03, 0.05, 0.05, metal);

  // Patrová postel, stůl s taburety, umyvadlo a záchod za zástěnou.
  for (const y of [0.42, 1.52]) {
    box(-1.62, y, -1.3, 0.9, 0.07, 2, metal);
    box(-1.62, y + 0.1, -1.3, 0.84, 0.14, 1.92, '#5f6f86');
    box(-1.62, y + 0.21, -2.02, 0.6, 0.1, 0.36, '#dcdcd4');
  }
  for (const x of [-2.03, -1.21]) for (const z of [-2.26, -0.34]) box(x, 0.95, z, 0.05, 1.9, 0.05, metal);
  boxes.push({ x0: -2.1, x1: -1.15, z0: -2.35, z1: -0.28 });
  box(1.68, 0.74, 0.7, 0.8, 0.05, 1.1, '#8a6f52', 2);
  for (const z of [0.25, 1.15]) box(1.68, 0.36, z, 0.6, 0.72, 0.05, metal);
  box(1, 0.45, 0.7, 0.34, 0.05, 0.34, '#8a6f52', 2); box(1, 0.22, 0.7, 0.06, 0.44, 0.06, metal);
  boxes.push({ x0: 1.28, x1: 2.1, z0: 0.15, z1: 1.25 });
  box(1.85, 0.8, -1.1, 0.42, 0.14, 0.42, '#d5d7d5'); box(1.98, 1.05, -1.1, 0.12, 0.04, 0.04, metal);
  box(1.82, 0.22, -2.05, 0.46, 0.44, 0.4, '#d5d7d5'); box(1.32, 0.75, -2.1, 0.05, 1.5, 0.9, paint);
  boxes.push({ x0: 1.3, x1: 2.1, z0: -2.6, z1: -1.65 });

  // Dvůr: beton, vysoké zdi se žiletkovým drátem naznačeným válci, lavička a hrazda.
  box(0, -0.05, 6.35, 8.2, 0.1, 7.5, concrete, 1);
  for (const side of [-1, 1]) {
    box(side * 4.1, 2.1, 6.35, 0.2, 4.2, 7.5, '#b9b7ae', 1);
    parts.push(part(new THREE.CylinderGeometry(0.16, 0.16, 7.5, 6, 1, true), { pos: [side * 4.1, 4.36, 6.35], rot: [Math.PI / 2, 0, 0], color: '#7d8486', extra: { surface: [0] } }));
  }
  box(0, 2.1, 10.1, 8.4, 4.2, 0.2, '#b9b7ae', 1);
  box(0, 1.15, 9.97, 1.5, 2.3, 0.08, metal);
  box(3.4, 0.44, 5.2, 0.42, 0.07, 1.8, '#7c6046', 2);
  for (const z of [4.5, 5.9]) box(3.4, 0.2, z, 0.36, 0.4, 0.08, concrete);
  boxes.push({ x0: 3.15, x1: 3.65, z0: 4.3, z1: 6.1 });
  for (const z of [5.4, 6.8]) { box(-3, 1.2, z, 0.07, 2.4, 0.07, metal); boxes.push({ x0: -3.05, x1: -2.95, z0: z - 0.05, z1: z + 0.05 }); }
  box(-3, 2.36, 6.1, 0.05, 0.05, 1.4, metal);

  const mesh = new THREE.Mesh(mergeParts(parts), roomMaterial);
  mesh.name = 'prison-shell';
  scene.add(mesh);
  return {
    scene, spawn: PRISON_SPAWN,
    collision: new InteriorCollision(ROOM, boxes, cameraWalls),
    spots: [
      { x: 0, z: 9.4, radius: 1.5,
        label: () => actions.serving() ? t('law.prison.gate', { minutes: Math.ceil(actions.remainingMinutes()) }) : t('law.prison.leave'),
        action: () => { if (actions.serving()) actions.info(); else actions.leave(); } },
    ],
  };
}
