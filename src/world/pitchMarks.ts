// Ostré čáry hřišť v Ultra: podrobná mapa země má bod velký desítky centimetrů, pět centimetrů široká čára je v ní proto rozpitá.
// Nejbližší hřiště dostane shader země jako čísla (ultra/pitchShader.ts) a čáry i kraj kurtu spočítá v každém bodě obrazu.
import { groundTable, PITCH_AT } from './groundTable';
import * as THREE from 'three';
import type { AreaRec, PitchRec } from '../data/types';
import { AREA_COLORS } from './groundPaint';
import { pitchInk, pitchLineWidth } from './pitchPaint';
import { pitchLines } from './pitchLayout';

export const PITCH_MAX = 8;
export const PITCH_MARKS = 56;
/** vektorů na jedno hřiště */
export const PITCH_HEAD = 5;
/** nejvíc o tolik (m) se smí obrys plochy lišit od obdélníku, aby se kraj kreslil rovně */
export const PITCH_SLACK = 0.5;
/** jak daleko od čar se ještě hledá kraj plochy v mapě, když obdélník není */
export const PITCH_RUN = 6;
/** od této vzdálenosti přebírá čáry malovaná mapa, z dálky je rozdíl menší než bod obrazu */
export const PITCH_FAR = 130;
const FAR = 1e3;

/** úsečka [x0, z0, x1, z1] rovnoběžná s hranou, nebo oblouk [x, z, poloměr v ose x, největší z] */
export interface PitchQuarter { lines: [number, number, number, number][]; arcs: [number, number, number, number][] }

/** Kresba hřiště je souměrná podle obou os: stačí čtvrtina, kde x ≥ 0 a z ≥ 0, a bod se do ní překlopí. */
export function pitchQuarter(p: PitchRec): PitchQuarter {
  const all = pitchLines(p), lines = new Map<string, [number, number, number, number]>(), arcs = new Map<string, [number, number, number, number]>();
  const key = (v: readonly number[]) => v.map((n) => Math.round(n * 1000)).join();
  for (const [ax, az, bx, bz] of all.lines) {
    const x1 = Math.max(ax, bx), z1 = Math.max(az, bz), x0 = Math.max(0, Math.min(ax, bx)), z0 = Math.max(0, Math.min(az, bz));
    if (x1 < 0 || z1 < 0) continue;
    // čára přes osu pokračuje i za překlopením, jinak by v ose zeslábla
    const v: [number, number, number, number] = [x0 === 0 && x1 > 0 ? -FAR : x0, z0 === 0 && z1 > 0 ? -FAR : z0, x1, z1];
    lines.set(key(v), v);
  }
  const corner = p.width / 2;
  for (const [cx, cz, rx, rz, start, end] of all.arcs) {
    if (cx < 0 || cz < 0) continue;
    const whole = end - start > 6.28 || Math.abs(cx - corner) < 1e-6;
    const v: [number, number, number, number] = [cx, cz, rx, whole ? FAR : cz + Math.sin(start) * rz];
    arcs.set(key(v), v);
  }
  return { lines: [...lines.values()], arcs: [...arcs.values()] };
}

/**
 * Kraj plochy v osách hřiště [x0, z0, x1, z1], pokud je to obdélník. Plochu na hranici dlaždic má každá dlaždice jen svou část,
 * proto se skládá z kusů.
 */
export function pitchBounds(p: PitchRec, rings: readonly ArrayLike<number>[]): [number, number, number, number] | undefined {
  const c = Math.cos(p.h), s = Math.sin(p.h);
  const parts = rings.map((ring) => {
    const at: [number, number][] = [];
    for (let i = 0; i < ring.length; i += 2) { const dx = ring[i] - p.x, dz = ring[i + 1] - p.z; at.push([c * dx - s * dz, s * dx + c * dz]); }
    let area = 0;
    at.forEach(([x, z], i) => { const [nx, nz] = at[(i + 1) % at.length]; area += x * nz - nx * z; });
    return { at, area: Math.abs(area) / 2 };
  }).sort((a, b) => b.area - a.area);
  const fit = (list: typeof parts) => {
    const all = list.flatMap((q) => q.at), xs = all.map((v) => v[0]), zs = all.map((v) => v[1]);
    const box: [number, number, number, number] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    const fill = list.reduce((sum, q) => sum + q.area, 0) / ((box[2] - box[0]) * (box[3] - box[1]));
    const onEdge = list.length === 1 && all.every(([x, z]) => Math.min(x - box[0], box[2] - x, z - box[1], box[3] - z) <= PITCH_SLACK);
    return fill <= 1.001 && (fill >= 0.98 || (fill >= 0.95 && onEdge)) ? box : undefined;
  };
  const box = parts.length ? fit(parts) ?? fit(parts.slice(0, 1)) : undefined;
  if (!box) return;
  // čáry smí plochu z mapy o kousek přesahovat
  const x = p.width / 2 + 0.1, z = p.length / 2 + 0.1;
  return [Math.min(box[0], -x), Math.min(box[1], -z), Math.max(box[2], x), Math.max(box[3], z)];
}

/** jen `uPitchN` je uniform, obě pole čte shader z tabulky země (groundTable.ts) */
export const pitchUniforms = {
  uPitchN: { value: 0 },
  /** po pěti: střed a natočení; polovina šířky, délky a čáry a dosah od středu; rozsah značek a poměr os; barva povrchu a čar; kraj plochy (nuly = není obdélník) */
  uPitch: { value: Array.from({ length: PITCH_MAX * PITCH_HEAD }, () => new THREE.Vector4()) },
  uPitchMark: { value: Array.from({ length: PITCH_MARKS }, () => new THREE.Vector4()) },
};

export const PITCH_INKS = ['#f5f2e7', '#f5dc8a', '#3d5683'] as const;
interface Court { key: string; p: PitchRec; k: AreaRec['k']; ring: AreaRec['p'] }

export class PitchMarks {
  private readonly tiles = new Map<string, Court[]>();
  private x = Infinity; private z = Infinity;

  add(key: string, areas: readonly AreaRec[]): void {
    const list = areas.flatMap((a) => (a.pitch ? [{ key: `${a.id}:${a.pitch.x}:${a.pitch.z}`, p: a.pitch, k: a.k, ring: a.p }] : []));
    if (!list.length) return;
    this.tiles.set(key, list); this.x = Infinity;
  }
  remove(key: string): void { if (this.tiles.delete(key)) this.x = Infinity; }

  update(x: number, z: number): void {
    if (Math.hypot(x - this.x, z - this.z) < 6) return;
    this.x = x; this.z = z;
    // hřiště na hranici dlaždic je v každé z nich
    const courts = new Map<string, Omit<Court, 'ring'> & { d: number; rings: AreaRec['p'][] }>();
    for (const list of this.tiles.values()) for (const c of list) {
      const same = courts.get(c.key);
      if (same) { same.rings.push(c.ring); continue; }
      const d = Math.hypot(c.p.x - x, c.p.z - z) - Math.hypot(c.p.width, c.p.length) / 2;
      if (d < PITCH_FAR + 6) courts.set(c.key, { key: c.key, p: c.p, k: c.k, d, rings: [c.ring] });
    }
    const { uPitchN, uPitch: { value: head }, uPitchMark: { value: marks } } = pitchUniforms, color = new THREE.Color();
    let n = 0, at = 0;
    for (const { p, k, rings } of [...courts.values()].sort((a, b) => a.d - b.d)) {
      const { lines, arcs } = pitchQuarter(p);
      if (n === PITCH_MAX || at + lines.length + arcs.length > PITCH_MARKS) break;
      const start = at, [round] = pitchLines(p).arcs, box = pitchBounds(p, rings);
      const reach = box ? Math.hypot(Math.max(-box[0], box[2]), Math.max(-box[1], box[3])) + 3 : (p.width + p.length) / 2 + PITCH_RUN;
      for (const m of [...lines, ...arcs]) marks[at++].set(...m);
      head[n * PITCH_HEAD].set(p.x, p.z, Math.cos(p.h), Math.sin(p.h));
      head[n * PITCH_HEAD + 1].set(p.width / 2, p.length / 2, pitchLineWidth(p) / 2, reach);
      head[n * PITCH_HEAD + 2].set(start, start + lines.length, at, round ? round[3] / round[2] : 1);
      color.set(AREA_COLORS[k]);
      head[n * PITCH_HEAD + 3].set(color.r, color.g, color.b, (PITCH_INKS as readonly string[]).indexOf(pitchInk(p, k)));
      head[n * PITCH_HEAD + 4].set(...(box ?? [0, 0, 0, 0] as const));
      n++;
    }
    uPitchN.value = n;
    groundTable.vectors(PITCH_AT, head); groundTable.vectors(PITCH_AT + head.length, marks);
  }
}
