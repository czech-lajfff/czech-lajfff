// Jednotlivé desky včetně výplně zábradlí. +Z v lokálních souřadnicích míří ven z domu.
import { ringArea } from '../core/util';
import { BAY_W, FLOOR_H, bayCount, floorCount, wallRuns } from './facade';
import type { BuildingRec } from '../data/types';

export interface Balcony { p: ArrayLike<number>; y: number; attached: boolean }

/** building:part=balcony se v dlaždici zachová jako t=balcony. h je horní hrana
 * posledního zábradlí, ne střecha dalšího domu. Řada oddělených částí se nenásobí. */
export function mappedBalconies(rec: BuildingRec, base: number): Balcony[] {
  const decks: Balcony[] = [];
  const top = rec.h - 1, bottom = rec.minH ?? 0;
  if (top < bottom) return decks;
  const count = Math.max(1, Math.min(24, Math.round((top - bottom) / FLOOR_H)));
  for (let i = 0; i < count; i++) decks.push({ p: rec.p, y: base + top - i * FLOOR_H, attached: false });
  return decks;
}

/** Výběr sloupce lodžií podle téhož rastru jako PANEL_STYLE. Na sdílenou zeď
 * ani na místo zakreslené části nepřidáváme syntetický balkon. */
export function panelBalconies(rec: BuildingRec, base: number, free: (x: number, z: number) => boolean, height = rec.h): Balcony[] {
  const p = rec.p, sg = Math.sign(ringArea(p)), runs = wallRuns(p), decks: Balcony[] = [];
  const floors = floorCount(height), fh = (height - FLOOR_H) / floors;
  for (let i = 0; i < p.length / 2; i++) {
    const j = (2 * i + 2) % p.length, x = p[2 * i], z = p[2 * i + 1];
    const dx = p[j] - x, dz = p[j + 1] - z, len = Math.hypot(dx, dz), run = runs.len[i];
    if (len < BAY_W || run < 15) continue;
    const ex = dx / len, ez = dz / len, nx = ez * sg, nz = -ex * sg;
    const bays = bayCount(run), bay = run / bays, w = bay * 0.42;
    // Jeden prostorový sloupec uprostřed každého průčelí, zbylé lodžie stačí
    // naznačit shaderem. Platí také pro průčelí rozdělené na více hran.
    const k = 4 * Math.round((bays - 1) / 8);
    const u = (k + 0.5) * bay - runs.start[i];
    if (u < w || u + w > len) continue;
    const cx = x + ex * u, cz = z + ez * u;
    if (![-w, 0, w].every(d => free(cx + ex * d + nx * 0.8, cz + ez * d + nz * 0.8))) continue;
    const at = (u: number, d: number) => [cx + ex * u + nx * d, cz + ez * u + nz * d];
    const poly = [...at(-w, 0), ...at(w, 0), ...at(w, 0.82), ...at(-w, 0.82)];
    for (let f = 0; f < floors; f++) decks.push({ p: poly, y: base + FLOOR_H + f * fh, attached: true });
  }
  return decks;
}
