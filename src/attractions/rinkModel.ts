import * as THREE from 'three';
import type { MergeMesh } from '../city/StreetFurniture';
import { footSegs } from '../city/StreetFurniture';
import type { Seg } from '../world/Collision';
import type { RinkSite } from './rinkSites';
import { mergeParts, part } from './common';

export const RINK_GATE = 1.15;
export const RINK_RAMP = 2.4;
export const RINK_WALL = 1.05;

export function rinkPanels(w: number, l: number): [x: number, z: number, width: number, length: number][] {
  return [
    [w, 0, 0.12, 2 * l], [0, -l, 2 * w, 0.12], [0, l, 2 * w, 0.12],
    [-w, -(l + RINK_GATE) / 2, 0.12, l - RINK_GATE],
    [-w, (l + RINK_GATE) / 2, 0.12, l - RINK_GATE],
  ];
}

/** mantinely a stánek s pokladnou; `y` led, `bottom` nejnižší podklad, `booth` zem u stánku */
export function rinkWalls({ center, heading, width, length }: RinkSite, y: number, bottom: number, booth: number): Seg[] {
  const w = width / 2, l = length / 2, c = Math.cos(heading), s = Math.sin(heading);
  const box = (u: number, v: number, hw: number, hl: number, base: number, top: number) =>
    footSegs(center.x + u * c + v * s, center.z - u * s + v * c, heading, hw, hl, base, top);
  const out = rinkPanels(w, l).flatMap(([u, v, pw, pl]) => box(u, v, pw / 2, pl / 2, bottom - 0.2, y + RINK_WALL));
  out.push(...box(-w - 4.1, 2.8, 1.22, 1.6, booth - 0.25, booth + 2.6));
  for (const seg of out) seg.temporary = true;
  return out;
}

/** výška reflektorů nad ledem */
export const RINK_LIGHT_H = 4.6;
/** reflektory kolem mantinelu: hlava visí kousek nad ledem, sloupek stojí vně; brána a pokladna zůstávají volné */
export function rinkLights(w: number, l: number): { u: number; v: number; side: number }[] {
  return [1, -1].flatMap((side) => (side > 0 ? [-0.8, -0.27, 0.27, 0.8] : [-0.8, -0.27, 0.36, 0.85]).map((v) => ({ u: side * (w - 0.35), v: v * l, side })));
}
/** svítidlo nad pultem pokladny */
export const boothLight = (w: number): { u: number; v: number } => ({ u: -w - 2.55, v: 2.8 });

/** Stejná geometrie jako u laviček a značek: neindexované pozice/normály/barvy, bez nového materiálu. */
export function rinkModel(w: number, l: number, accent: string, skirt: number, rampY: number, boothY: number): MergeMesh {
  const parts: THREE.BufferGeometry[] = [];
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string) => {
    parts.push(part(new THREE.BoxGeometry(sx, sy, sz), { pos: [x, y, z], color }));
  };
  // Jen boky podia: vodorovný led je vlastní plocha (rinkIce.ts), jinak by na něm ležela sněhová pokrývka.
  for (const [x, z, width, length] of [[-w, 0, 0.02, 2 * l], [w, 0, 0.02, 2 * l], [0, -l, 2 * w, 0.02], [0, l, 2 * w, 0.02]]) {
    box(x, -skirt / 2, z, width, skirt, length, '#9fb4bd');
  }
  for (const [x, z, width, length] of rinkPanels(w, l)) {
    box(x, RINK_WALL / 2, z, width, RINK_WALL, length, '#f4f3ef');
    box(x, RINK_WALL - 0.055, z, width + 0.035, 0.12, length + 0.035, accent);
    box(x, 0.08, z, width + 0.015, 0.16, length + 0.015, '#536977');
  }

  for (const { u, v, side } of rinkLights(w, l)) {
    const post = side * (w + 0.13);
    box(post, (RINK_LIGHT_H + 0.1 - skirt) / 2, v, 0.09, RINK_LIGHT_H + 0.1 + skirt, 0.09, '#3c444b');
    box((post + u) / 2, RINK_LIGHT_H + 0.12, v, Math.abs(post - u), 0.06, 0.06, '#3c444b');
    box(u, RINK_LIGHT_H + 0.06, v, 0.3, 0.09, 0.5, '#3c444b');
    box(u, RINK_LIGHT_H, v, 0.25, 0.04, 0.44, '#fff6e2');
  }

  // Nájezd v mezeře v mantinelu, pult a jednoduchý dřevěný stánek bez reklamy.
  const ramp = new THREE.BufferGeometry();
  const a = -w - RINK_RAMP, b = -w, g = RINK_GATE;
  ramp.setAttribute('position', new THREE.Float32BufferAttribute([a, rampY, -g, a, rampY, g, b, 0, g, a, rampY, -g, b, 0, g, b, 0, -g], 3));
  ramp.computeVertexNormals();
  parts.push(part(ramp, { color: '#7894a0' }));
  const x = -w - 4.1, z = 2.8;
  box(x, boothY + 1.17, z, 2.45, 2.5, 3.2, '#73594a');
  box(x, boothY + 2.48, z, 2.86, 0.22, 3.55, accent);
  box(x + 1.23, boothY + 1.55, z, 0.04, 0.7, 1.85, '#f3cf92');
  box(x + 1.32, boothY + 2.3, z, 0.12, 0.06, 1.7, '#fff0cf');
  box(x + 1.32, boothY + 1.15, z, 0.28, 0.10, 2, '#dcc09c');
  for (const dz of [-1.4, 1.4]) box(x + 1.23, boothY + 1.2, z + dz, 0.07, 2.35, 0.1, '#b8997c');

  const geo = mergeParts(parts);
  const a3 = (k: string) => geo.getAttribute(k).array as Float32Array;
  const mesh = { pos: a3('position'), nrm: a3('normal'), col: a3('color'), verts: geo.getAttribute('position').count };
  geo.dispose();
  return mesh;
}

/** Hrazdička pro začínající děti: dvě lyžiny, nohy a madlo z trubek. Počátek na ledě, dítě stojí na lokální −z. */
export function skateFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tube = (x: number, y: number, z: number, len: number, rot: [number, number, number], color: string, r = 0.017) =>
    parts.push(part(new THREE.CylinderGeometry(r, r, len, 6), { pos: [x, y, z], rot, color }));
  const blue = '#2c6fae', steel = '#c9d0d6';
  for (const x of [-0.27, 0.27]) {
    tube(x, 0.02, 0.05, 0.72, [Math.PI / 2, 0, 0], steel, 0.014);
    tube(x, 0.36, -0.1, 0.7, [-0.22, 0, 0], blue);
    tube(x, 0.36, 0.17, 0.72, [-0.42, 0, 0], blue);
    tube(x, 0.7, -0.1, 0.26, [Math.PI / 2, 0, 0], '#23282d', 0.024);
  }
  tube(0, 0.7, 0.03, 0.54, [0, 0, Math.PI / 2], blue);
  tube(0, 0.34, 0.17, 0.54, [0, 0, Math.PI / 2], blue);
  return mergeParts(parts);
}
