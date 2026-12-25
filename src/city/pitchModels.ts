import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, colored } from '../physics/propModels';
import { BASKETBALL_NET_LENGTH, BASKETBALL_RIM_CENTER_RADIUS, BASKETBALL_RIM_TUBE_RADIUS } from '../sports/basketballRules';
import type { MergeMesh } from './StreetFurniture';

export const GOAL_DEPTH = 1.15;
export const POST_HALF = 0.06;
const WHITE = '#f2eee2', DARK = '#414c50';

/** Řídká oboustranná síť z neprůhledných stuh: bez alpha passu či nového materiálu. */
function netPanel(w: number, height: number, y: number, z: number, color: string, spacing: number, band: number, sag = 0, thread = 0.018) {
  const parts: THREE.BufferGeometry[] = [];
  const strip = (w: number, h: number, x: number, y: number, c: string) => {
    for (const turn of [0, Math.PI]) {
      const g = new THREE.PlaneGeometry(w, h, sag && w > 1 ? 2 : 1);
      g.rotateY(turn); g.translate(x, y, z + (turn ? -0.001 : 0.001));
      parts.push(colored(g, c));
    }
  };
  const n = Math.ceil(w / spacing);
  for (let i = 0; i <= n; i++) strip(thread, height, w * (i / n - 0.5), 0, color);
  const m = Math.ceil(height / spacing);
  for (let i = 0; i < m; i++) strip(w, thread, 0, height * (i / m - 0.5), color);
  strip(w, band, 0, (height - band) / 2, band > 0.025 ? WHITE : color);
  const g = mergeGeometries(parts)!;
  g.translate(0, y, 0);
  return g;
}

function mesh(parts: THREE.BufferGeometry[]): MergeMesh {
  const g = mergeGeometries(parts)!;
  const pos = g.getAttribute('position').array as Float32Array;
  return { pos, nrm: g.getAttribute('normal').array as Float32Array,
    col: g.getAttribute('color').array as Float32Array, verts: pos.length / 3 };
}

const goalCache = new Map<number, MergeMesh>();
export function goalModel(width: number, height: number): MergeMesh {
  const cached = goalCache.get(width);
  if (cached) return cached;
  const leg = 0.10, depth = GOAL_DEPTH, x = width / 2, d = depth / 2;
  const parts = [box(width + 2 * leg, leg, leg, 0, height + leg / 2, 0, WHITE)];
  for (const sign of [-1, 1]) {
    const post = sign * (x + leg / 2);
    parts.push(box(leg, height + 0.3, leg, post, (height - 0.3) / 2, 0, WHITE));
    parts.push(box(0.055, 0.055, depth, post, 0.06, -d, WHITE));
  }
  // Zadní rovina je zavěšená na břevnu a zakotvená dozadu až u země.
  const back = netPanel(width, Math.hypot(height, depth), 0, 0, '#d7d9d3', 0.53, 0.018, 0, 0.032);
  back.rotateX(Math.atan2(depth, height)); back.translate(0, height / 2, -d);
  // Odvrácené provázky by proti slunci zčernaly a síť by se rozpadla na útržky: obě strany mají světlo shora.
  const normal = back.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
  parts.push(back);
  const m = mesh(parts);
  goalCache.set(width, m);
  return m;
}

/** Síťka koše ze zkřížených stuh: jeden směr je vidět zvenku, druhý zevnitř, takže stačí 80 trojúhelníků. */
function basketNet(reach: number): THREE.BufferGeometry {
  const N = 10, WIDE = 0.02, rows = [[0, BASKETBALL_RIM_CENTER_RADIUS], [0.5, 0.165], [1, 0.135]], pos: number[] = [], nrm: number[] = [];
  const at = (row: number, step: number, wide: number) => {
    const a = (step / N) * Math.PI * 2 + wide / rows[row][1];
    return [Math.sin(a) * rows[row][1], 3.045 - rows[row][0] * BASKETBALL_NET_LENGTH, reach + Math.cos(a) * rows[row][1]];
  };
  for (let row = 0; row < 2; row++) for (let i = 0; i < N; i++) for (const turn of [1, -1]) {
    const from = i + row * 0.5, a = at(row, from, -WIDE / 2), b = at(row, from, WIDE / 2);
    const c = at(row + 1, from + turn * 0.5, -WIDE / 2), d = at(row + 1, from + turn * 0.5, WIDE / 2);
    pos.push(...(turn > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]).flat());
    const m = (from / N) * Math.PI * 2; for (let k = 0; k < 6; k++) nrm.push(turn * Math.sin(m), 0, turn * Math.cos(m));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

export function hoopModel(reach: number): MergeMesh {
  const rim = new THREE.TorusGeometry(BASKETBALL_RIM_CENTER_RADIUS, BASKETBALL_RIM_TUBE_RADIUS, 4, 12);
  rim.rotateX(-Math.PI / 2); rim.translate(0, 3.05, reach);
  const board = reach - 0.38;
  return mesh([
    box(0.15, 3.65, 0.15, 0, 1.675, 0, DARK),
    box(0.11, 0.11, board, 0, 3.41, board / 2, DARK),
    box(1.8, 1.05, 0.065, 0, 3.425, board, '#edebe1'),
    box(0.62, 0.43, 0.008, 0, 3.255, board + 0.035, '#b45538'),
    box(0.54, 0.35, 0.008, 0, 3.255, board + 0.040, '#edebe1'),
    box(0.14, 0.045, 0.17, 0, 3.05, board + 0.09, '#c8562c'),
    colored(rim, '#c8562c'),
    colored(basketNet(reach), '#f4f2ea'),
  ]);
}

export function netModel(width: number, height: number, depth: number, rise: number, sag = 0): MergeMesh {
  const parts = [netPanel(width, depth, height - depth / 2, 0, DARK, 0.34, 0.055, sag)];
  // Síť i horní hrana sloupků drží na obou koncích stejnou výšku vůči terénu.
  const p = parts[0].getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width, y = p.getY(i);
    const drop = sag * (1 - 2 * Math.abs(u)) * (y - height + depth) / depth;
    p.setY(i, y + u * rise - drop);
  }
  for (const sign of [-1, 1]) {
    parts.push(box(2 * POST_HALF, height + 0.31, 2 * POST_HALF, sign * width / 2,
      (height - 0.19) / 2 + sign * rise / 2, 0, '#3c616a'));
  }
  return mesh(parts);
}
