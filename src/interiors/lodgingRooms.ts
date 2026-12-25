import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import type { LodgingKind, Stars } from '../activities/lodgingLogic';
import { t } from '../i18n';
import { InteriorCollision, type BuiltInterior, type InteriorSpot } from './Interiors';
import { roomMaterial } from './roomMaterials';
import { CityWindowView } from './cityView';

export const ROOM_KINDS = ['hostel', 'guest_house', 'botel', 'apartment'] as const;
type RoomKind = typeof ROOM_KINDS[number];
export const lodgingRoom = (kind: LodgingKind, rating: Stars = 3) => kind === 'hotel' ? `lodging:hotel:${rating}` : `lodging:${kind}`;

const cream = '#e9ddc9', wood = '#936e50', dark = '#50473f', white = '#eceae2';
const layouts = {
  hostel: [6.8, 6, 3.2, '#dddcd3', '#3e6376'],
  guest_house: [6.4, 6, 3, '#f2e4cd', '#984e44'],
  botel: [4.6, 5.2, 2.45, '#ebdfc8', '#22536c'],
  apartment: [7, 6.4, 3.1, '#ebebdc', '#627c68'],
} as const;

export function buildLodgingRoom(kind: RoomKind, sleep: () => void, breakfast: (() => void) | undefined, exit: () => void, dress: () => void): BuiltInterior {
  const [w, d, h, wall, accent] = layouts[kind];
  const W = w / 2, D = d / 2;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(wall);
  const hemi = new THREE.HemisphereLight('#fff0d6', '#b9a799', 1.65);
  scene.add(hemi);
  const lamp = new THREE.DirectionalLight('#e4efff', 1.25);
  lamp.position.set(1, 4, 3);
  scene.add(lamp);

  const parts: THREE.BufferGeometry[] = [];
  const boxes: { x0: number; z0: number; x1: number; z1: number }[] = [];
  const spots: InteriorSpot[] = [];
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => {
    parts.push(part(new THREE.BoxGeometry(w, h, d), { color, pos: [x, y, z] }));
  };
  const floorProp = (w: number, h: number, d: number, x: number, z: number, color: string) => {
    block(w, h, d, x, h / 2, z, color);
    boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  };
  const plane = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, color: string, surface = 0) => {
    parts.push(part(new THREE.PlaneGeometry(w, h), { color, pos: [x, y, z], rot: [rx, ry, 0], extra: { surface: [surface] } }));
  };
  plane(w, d, 0, 0, 0, -Math.PI / 2, 0, wood, 2);
  plane(w, d, 0, h, 0, Math.PI / 2, 0, cream);
  plane(w, h, 0, h / 2, -D, 0, 0, wall);
  plane(w, h, 0, h / 2, D, 0, Math.PI, wall);
  for (const sign of [-1, 1]) {
    plane(d, h, sign * W, h / 2, 0, 0, -sign * Math.PI / 2, wall);
    block(.07, .13, d, sign * (W - .035), .065, 0, wood);
  }
  block(1.05, 2.08, .08, 0, 1.04, D - .06, dark);
  block(.12, .04, .09, .32, 1.02, D - .13, '#d6be8d');
  block(1.32, .045, 1.1, 0, .023, D - .62, accent);
  block(.56, .12, .6, 0, h - .07, 0, white);
  spots.push({ x: 0, z: D - .55, label: () => t('interior.leave'), action: exit });

  const bed = (x: number, z: number, width: number, bunk = false) => {
    for (const y of bunk ? [.38, 1.4] : [.38]) {
      block(width + .07, .11, 2.04, x, y, z, dark);
      block(width, .15, 1.99, x, y + .12, z, white);
      block(width + .01, .067, 1.31, x, y + .22, z + .3, accent);
      block(width * .62, .095, .35, x, y + .218, z - .71, cream);
    }
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      const height = bunk ? 1.83 : .68;
      block(.07, height, .07, x + dx * width / 2, height / 2, z + dz * .98, dark);
    }
    if (bunk) {
      block(.075, .07, 1.63, x + width / 2, 1.76, z - .18, dark);
      for (const y of [.27, .61, .95, 1.29]) block(.34, .055, .07, x + .24, y, z + 1.04, dark);
    }
    boxes.push({ x0: x - width / 2 - .055, x1: x + width / 2 + .055, z0: z - 1.04, z1: z + 1.09 });
  };
  const bedX = -W + 1.02, bedZ = -D + 1.3;
  bed(bedX, bedZ, kind === 'apartment' ? 1.7 : kind === 'guest_house' ? 1.55 : .86, kind === 'hostel');
  spots.push({ x: bedX + 1.12, z: bedZ + .42, label: () => t('energy.sleep'), action: sleep });
  if (kind === 'hostel') {
    bed(W - 1, bedZ, .86, true);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * .46;
      floorProp(.44, 1.65, .49, x, -D + .29, '#abb2aa');
      block(.04, .16, .025, x + .135, 1.05, -D + .55, dark);
    }
    spots.push({ x: 0, z: -D + 1.05, label: () => t('ui.look'), action: dress });
  } else {
    floorProp(.84, 1.93, .56, -W + .5, D - .46, wood);
    block(.05, .24, .08, -W + .62, 1.04, D - .79, dark);
    spots.push({ x: -W + .75, z: D - 1.15, label: () => t('ui.look'), action: dress });
  }

  if (kind === 'botel') {
    for (const x of [.1, 1.13]) {
      parts.push(part(new THREE.CylinderGeometry(.39, .39, .09, 16), { color: '#b79355', pos: [x, 1.64, -D + .045], rot: [Math.PI / 2, 0, 0] }));
      parts.push(part(new THREE.CylinderGeometry(.32, .32, .05, 16), { color: '#85acb6', pos: [x, 1.64, -D + .095], rot: [Math.PI / 2, 0, 0] }));
      block(.48, .074, .018, x, 1.53, -D + .129, '#536f80');
    }
    floorProp(.88, .53, 1.12, W - .56, -D + 1.36, wood);
  } else if (kind !== 'hostel') {
    block(1.76, 1.44, .1, W - 1.34, 1.96, -D + .06, wood);
    for (const x of [W - 1.74, W - .94]) block(.72, 1.28, .065, x, 1.96, -D + .14, '#a9bec4');
    block(1.9, .09, .25, W - 1.34, 1.26, -D + .16, cream);
  }

  const cityView = new CityWindowView(scene, {
    x: W - 1.34, y: 1.96, z: -D + .19, width: 1.52, height: 1.18, panes: 2,
  });

  if (kind === 'guest_house') {
    floorProp(1.25, .75, .62, W - .85, -D + .91, wood);
    block(.62, .025, .32, W - .86, .765, -D + .92, cream);
    block(.19, .035, .17, W - .98, .798, -D + .92, '#c59859');
    block(.12, .14, .12, W - .62, .84, -D + .92, white);
    if (breakfast) spots.push({ x: W - 1.34, z: -D + 1.7, label: () => t('lodging.breakfast'), action: breakfast });
  }
  if (kind === 'apartment') {
    for (const z of [-1.23, -.52, .19, .9]) {
      floorProp(.64, .89, .7, W - .39, z, accent);
      block(.05, .045, .28, W - .735, .74, z, dark);
    }
    block(.72, .07, 2.88, W - .39, .92, -.166, dark);
    block(.48, .025, .46, W - .42, .97, .87, '#a7afac');
    block(.045, .23, .045, W - .19, 1.06, .87, '#bac4c1');
    for (const z of [-1.37, -1.05]) block(.33, .021, .24, W - .42, .97, z, '#28292b');
  }

  const mesh = new THREE.Mesh(mergeParts(parts), roomMaterial);
  mesh.name = 'lodging:room';
  scene.add(mesh);
  const cast = kind === 'hostel' ? {
    kind: 'office' as const, staff: [], seats: [], routes: [],
    stands: [{ x: W - 1.6, z: bedZ + 1.32, heading: Math.PI }, { x: W - 1.15, z: .63, heading: -.7 }],
  } : undefined;
  return { scene, cast, cityView, collision: new InteriorCollision({ x0: -W, x1: W, z0: -D, z1: D }, boxes), spots, spawn: { x: 0, z: D - 1.35 },
    ultra: { type: kind, W: w, D: d, H: h, seed: w * 10, tables: [], furniture: mesh, hemi } };
}

/** Dvouplášťový stan: horní polovina kopule, tmavá vnitřní stěna vstupu a podlážka. */
export function buildTent() {
  const parts = [
    part(new THREE.SphereGeometry(1, 12, 4, 0, 2 * Math.PI, 0, 1.02), { color: '#d59b43', scale: [1.23, 1.38, 1.51] }),
    part(new THREE.SphereGeometry(1, 10, 2, Math.PI * .65, Math.PI * 1.7, 1.02, Math.PI / 2 - 1.02),
      { color: '#b57a32', scale: [1.23, 1.38, 1.51] }),
    part(new THREE.CircleGeometry(1, 8, 0, Math.PI), { color: '#3e4140', pos: [0, .015, .57], scale: [.56, .87, 1] }),
    part(new THREE.BoxGeometry(1.7, .042, 2.38), { color: '#424e42', pos: [0, .035, 0] }),
  ];
  const mesh = new THREE.Mesh(mergeParts(parts), vcMaterial());
  mesh.name = 'lodging:tent';
  mesh.visible = false;
  return mesh;
}
