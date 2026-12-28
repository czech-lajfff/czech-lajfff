// Kde je zem výš než srovnaná ulice (nábřeží pod Letnou), terén se nekreslí a výška země je tam pod ulicí. Mřížka terénu po 10 m
// zůstává beze změny, svah hned za chodníkem je proto stejně vysoký jako jinde. Čistá logika bez three.js.
import type { TerrainData } from '../data/types';

/** strana bloku masky (m); prázdné bloky se neukládají */
export const CUT_BLOCK = 32;
const BLOCK_WORDS = CUT_BLOCK * CUT_BLOCK / 16;

export interface StreetCut {
  /** roh masky a počet bloků; uzly jsou po metru */
  x0: number; z0: number; bx: number; bz: number;
  /** pořadí bloku v `bits` + 1, nula = prázdný */ index: Uint16Array;
  /** bity uzlů, 16 na prvek, bloky za sebou */ bits: Uint16Array;
  /** výška země pod ulicí */ grid: Grid;
  /** okolí srovnaných ulic, kde má zem pro kolize výšku nakreslených trojúhelníků */ near?: StreetZone;
}
/** podíl nakreslené výšky v uzlech mřížky terénu, 255 = celá */
export interface StreetZone { x0: number; z0: number; cell: number; nx: number; nz: number; part: Uint8Array }
/** 1 u srovnané ulice, k nule klesá ve vzdálenosti `ZONE` uzlů */
const ZONE = [2, 5];
export function streetZone(t: Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz'>, nodes: readonly { i: number }[]): StreetZone | undefined {
  if (!nodes.length) return undefined;
  const R = ZONE[1], xs = nodes.map(({ i }) => i % t.nx), zs = nodes.map(({ i }) => Math.floor(i / t.nx)), low = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), top = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
  const a = low(xs) - R, b = low(zs) - R, nx = top(xs) + R + 1 - a, nz = top(zs) + R + 1 - b, part = new Uint8Array(nx * nz);
  for (let k = 0; k < xs.length; k++) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const at = (zs[k] - b + j) * nx + xs[k] - a + i;
    part[at] = Math.max(part[at], 255 * Math.min(1, Math.max(0, (R - Math.hypot(i, j)) / (R - ZONE[0]))));
  }
  return { x0: t.x0 + a * t.cell, z0: t.z0 + b * t.cell, cell: t.cell, nx, nz, part };
}
/** Kolik z nakreslené výšky tu platí pro kolize: 1 u srovnaných ulic, jinde ve městě 0. Nic nealokuje. */
export function streetNear(c: StreetCut | undefined, x: number, z: number): number {
  const n = c?.near;
  if (!n) return 0;
  const u = (x - n.x0) / n.cell, v = (z - n.z0) / n.cell;
  if (!(u >= 0 && v >= 0 && u < n.nx - 1 && v < n.nz - 1)) return 0;
  const i = Math.floor(u), j = Math.floor(v), k = j * n.nx + i, a = u - i, b = v - j, p = n.part;
  return ((p[k] * (1 - a) + p[k + 1] * a) * (1 - b) + (p[k + n.nx] * (1 - a) + p[k + n.nx + 1] * a) * b) / 255;
}
type Grid = Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz' | 'heights'>;

/** uzel masky (pořadí v metrech od rohu): 1 = terén se nekreslí */
export const cutBit = (c: CutMask, x: number, z: number): number => {
  if (x < 0 || z < 0 || x >= c.bx * CUT_BLOCK || z >= c.bz * CUT_BLOCK) return 0;
  const n = c.index[(z >> 5) * c.bx + (x >> 5)];
  return n ? c.bits[(n - 1) * BLOCK_WORDS + ((z & 31) << 1) + ((x & 31) >> 4)] >> (x & 15) & 1 : 0;
};
/** Je tu terén vynechaný? Stejné lineární čtení jako v shaderu terénu; nic nealokuje. */
export function inStreetCut(c: StreetCut, x: number, z: number): boolean {
  const u = x - c.x0, v = z - c.z0;
  if (!(u >= 0 && v >= 0 && u < c.bx * CUT_BLOCK && v < c.bz * CUT_BLOCK)) return false;
  const i = Math.floor(u), j = Math.floor(v);
  // blok, do kterého zasahuje i uzel sousedního, je vždy uložený
  if (!c.index[(j >> 5) * c.bx + (i >> 5)]) return false;
  const a = u - i, b = v - j;
  return (cutBit(c, i, j) * (1 - a) + cutBit(c, i + 1, j) * a) * (1 - b) + (cutBit(c, i, j + 1) * (1 - a) + cutBit(c, i + 1, j + 1) * a) * b > 0.5;
}

export type CutMask = Pick<StreetCut, 'x0' | 'z0' | 'bx' | 'bz' | 'index' | 'bits'>;
/** Maska z uzlů po metru [x, z, …]; null = nic se nevynechává. */
export function cutMask(nodes: readonly number[]): CutMask | null {
  if (!nodes.length) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k < nodes.length; k += 2) { x0 = Math.min(x0, nodes[k]); x1 = Math.max(x1, nodes[k]); z0 = Math.min(z0, nodes[k + 1]); z1 = Math.max(z1, nodes[k + 1]); }
  x0--; z0--;
  const bx = Math.floor((x1 - x0) / CUT_BLOCK) + 1, bz = Math.floor((z1 - z0) / CUT_BLOCK) + 1, index = new Uint16Array(bx * bz);
  let n = 0;
  const block = (i: number, j: number) => { const k = (j >> 5) * bx + (i >> 5); return index[k] ||= ++n; };
  for (let k = 0; k < nodes.length; k += 2) for (const a of [0, 1]) for (const b of [0, 1]) block(nodes[k] - x0 - a, nodes[k + 1] - z0 - b);
  const bits = new Uint16Array(n * BLOCK_WORDS);
  for (let k = 0; k < nodes.length; k += 2) { const i = nodes[k] - x0, j = nodes[k + 1] - z0; bits[(block(i, j) - 1) * BLOCK_WORDS + ((j & 31) << 1) + ((i & 31) >> 4)] |= 1 << (i & 15); }
  return { x0, z0, bx, bz, index, bits };
}

export interface PackedCut { at: [number, number, number, number]; index: string; bits: string }
const pack = (a: Uint16Array): string => { let s = ''; for (const v of a) s += String.fromCharCode(v & 255, v >> 8); return btoa(s); };
const unpack = (s: string): Uint16Array => { const raw = atob(s), out = new Uint16Array(raw.length / 2); for (let k = 0; k < out.length; k++) out[k] = raw.charCodeAt(2 * k) | raw.charCodeAt(2 * k + 1) << 8; return out; };
export const packCut = (c: CutMask | null): PackedCut | null => c && { at: [c.x0, c.z0, c.bx, c.bz], index: pack(c.index), bits: pack(c.bits) };
export const unpackCut = (c: PackedCut | null | undefined): CutMask | null => c ? { x0: c.at[0], z0: c.at[1], bx: c.at[2], bz: c.at[3], index: unpack(c.index), bits: unpack(c.bits) } : null;

/** Data pro shader za bity zdí v řece: index bloků zarovnaný na texel (čtyři prvky), za ním bity. */
export function cutTexels(c: CutMask): { data: Uint16Array; bitsAt: number } {
  const bitsAt = Math.ceil(c.index.length / 4), data = new Uint16Array(bitsAt * 4 + c.bits.length);
  data.set(c.index); data.set(c.bits, bitsAt * 4);
  return { data, bitsAt };
}
/** GLSL: `cutTexel(k)` čte texel číslo k; uCutAt = roh a první texel indexu a bitů, uCutN = počet bloků. */
export const STREET_CUT_GLSL = `
uniform vec4 uCutAt; uniform vec2 uCutN; uniform float uCutFar;
uniform vec4 uRoadTiles;
bool roadReady(vec2 p) {
  ivec2 t = ivec2(floor(p / uRoadTiles.z) - uRoadTiles.xy);
  if (t.x < 0 || t.x > 2 || t.y < 0 || t.y > 2) return false;
  return (int(uRoadTiles.w) & (1 << (3*t.y + t.x))) != 0;
}
int cutBlock(ivec2 c) {
  ivec2 b = c >> 5;
  if (c.x < 0 || c.y < 0 || b.x >= int(uCutN.x) || b.y >= int(uCutN.y)) return 0;
  int k = b.y * int(uCutN.x) + b.x;
  return int(cutTexel(int(uCutAt.z) + (k >> 2))[k & 3]);
}
float cutBit(ivec2 c) {
  int n = cutBlock(c);
  if (n == 0) return 0.0;
  int k = (n - 1) * ${BLOCK_WORDS} + ((c.y & 31) << 1) + ((c.x & 31) >> 4);
  return float((cutTexel(int(uCutAt.w) + (k >> 2))[k & 3] >> uint(c.x & 15)) & 1u);
}
bool inStreetCut(vec2 p) {
  vec2 w = p - uCutAt.xy, f = fract(w);
  ivec2 c = ivec2(floor(w));
  if (cutBlock(c) == 0) return false;
  return mix(mix(cutBit(c), cutBit(c + ivec2(1, 0)), f.x), mix(cutBit(c + ivec2(0, 1)), cutBit(c + ivec2(1, 1)), f.x), f.y) > 0.5;
}`;

// Oba výřezy sdílejí jednu texturu. V původní masce se nemění ani jediný vzorek.
export function joinCuts(a:CutMask|null,b:CutMask|null) {
  if (!a || !b) return a ?? b;
  const nodes:number[]=[];
  for (const c of [a,b]) for (let k=0;k<c.index.length;k++) if (c.index[k]) {
    const x=(k%c.bx)*CUT_BLOCK, z=Math.floor(k/c.bx)*CUT_BLOCK;
    for (let j=z;j<z+CUT_BLOCK;j++) for (let i=x;i<x+CUT_BLOCK;i++)
      if (cutBit(c,i,j)) nodes.push(c.x0+i,c.z0+j);
  }
  return cutMask(nodes);
}
