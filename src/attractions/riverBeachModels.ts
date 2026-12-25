// Vybavení Žlutých lázní (#1123): dětský koutek, občerstvení, převlékárny a plovoucí molo. Vlastní obecné tvary
// bez značek a názvů; počátek leží na terénu, čelo míří do +z. Rozmístění je v riverBeachLogic.ts.
import type { MergeMesh } from '../city/StreetFurniture';
import { ColorGeo } from '../vehicles/colorGeo';
import { CABINS, FENCE_H, KIOSK_HALF, PIER, type DeckStep, type Pool } from './riverBeachLogic';

const WOOD = '#b98d58', DARK_WOOD = '#8a6440', METAL = '#9aa3a6', CONCRETE = '#b3aea3', RED = '#c9543d', BLUE = '#3f7fa8', YELLOW = '#e3bb3f', CREAM = '#f5efdc';

export const mergeMesh = (kit: ColorGeo): MergeMesh => {
  const g = kit.build().toNonIndexed();
  const attr = (name: string) => g.getAttribute(name).array as Float32Array;
  return { pos: attr('position'), nrm: attr('normal'), col: attr('color'), verts: g.getAttribute('position').count };
};

/** Kiosek s pultem do +z; mimo provoz má spuštěnou roletu a sklopenou markýzu. */
export function kioskModel(open: boolean): MergeMesh {
  const kit = new ColorGeo(), [hx, hz, top] = KIOSK_HALF;
  kit.box(hx * 2, 1.5, hz * 2, 0, 0.35, 0, WOOD);
  kit.box(hx * 2, 1.6, 0.1, 0, 1.85, -hz + 0.05, WOOD);
  for (const s of [-1, 1]) {
    kit.box(0.1, 1.6, hz * 2, s * (hx - 0.05), 1.85, 0, WOOD);
    kit.box(0.4, 1.6, 0.1, s * (hx - 0.2), 1.85, hz - 0.05, WOOD);
  }
  kit.box(hx * 2 - 0.6, 0.07, 0.5, 0, 1.12, hz + 0.1, CREAM);
  kit.box(hx * 2 + 0.7, 0.14, hz * 2 + 0.7, 0, top, 0, '#5d6a63', 0.05);
  if (open) {
    // pruhovaná markýza a zadní police
    for (let i = 0; i < 8; i++) kit.box((hx * 2 - 0.4) / 8, 0.04, 1.3, -hx + 0.2 + (i + 0.5) * (hx * 2 - 0.4) / 8, 2.4, hz + 0.55, i % 2 ? CREAM : YELLOW, 0.32);
    kit.box(hx * 2 - 0.6, 0.05, 0.35, 0, 1.75, -hz + 0.3, DARK_WOOD);
    for (let i = 0; i < 7; i++) kit.box(0.22, 0.24, 0.2, -1.8 + i * 0.6, 1.9, -hz + 0.3, i % 3 ? CREAM : RED);
  } else kit.box(hx * 2 - 0.8, 1.5, 0.06, 0, 1.86, hz - 0.03, '#cfc4a4');
  return mergeMesh(kit);
}

/** Řada dřevěných převlékacích kabin se střídavě žlutými a bílými dveřmi. */
export function cabinsModel(): MergeMesh {
  const kit = new ColorGeo(), { count, width, depth, height } = CABINS, w = count * width;
  kit.box(w, height + 0.3, depth, 0, height / 2 - 0.15, 0, CREAM);
  for (let i = 0; i < count; i++) kit.box(width - 0.22, height - 0.35, 0.05, -w / 2 + (i + 0.5) * width, height / 2 - 0.02, depth / 2 + 0.02, i % 2 ? YELLOW : '#fbf8ee');
  kit.box(w + 0.4, 0.1, depth + 0.5, 0, height + 0.04, 0.05, DARK_WOOD, 0.1);
  return mergeMesh(kit);
}

/** Věž se stříškou, žebříkem a skluzavkou; skluzavka míří do +z. */
export function playTowerModel(): MergeMesh {
  const kit = new ColorGeo();
  for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) kit.box(0.1, 2.9, 0.1, x, 1.35, z, DARK_WOOD);
  kit.box(1.5, 0.08, 1.5, 0, 1.4, 0, WOOD);
  for (const s of [-1, 1]) kit.box(0.06, 0.55, 1.4, s * 0.7, 1.75, 0, YELLOW);
  for (const s of [-1, 1]) kit.box(1.75, 0.06, 1.05, 0, 3, s * 0.45, RED, s * 0.62);
  for (let i = 0; i < 4; i++) kit.box(0.9, 0.05, 0.06, 0, 0.3 + i * 0.32, -0.8, WOOD);
  for (const x of [-0.45, 0.45]) kit.box(0.06, 1.5, 0.06, x, 0.7, -0.8, WOOD);
  kit.bar([0, 1.4, 0.72], [0, 0.32, 2.7], 0.05, BLUE);
  for (const x of [-0.24, 0, 0.24]) kit.box(0.25, 0.04, 2.3, x, 0.86, 1.72, BLUE, 0.5);
  for (const x of [-0.38, 0.38]) kit.box(0.04, 0.2, 2.3, x, 0.95, 1.72, YELLOW, 0.5);
  return mergeMesh(kit);
}

/** Dvojhoupačka; sedáky visí v rovině x. */
export function swingModel(): MergeMesh {
  const kit = new ColorGeo();
  kit.bar([-1.9, 2.2, 0], [1.9, 2.2, 0], 0.1, DARK_WOOD);
  for (const x of [-1.9, 1.9]) for (const z of [-0.9, 0.9]) kit.bar([x, -0.1, z], [x, 2.2, 0], 0.09, DARK_WOOD);
  for (const x of [-0.85, 0.85]) {
    for (const d of [-0.22, 0.22]) kit.bar([x + d, 0.45, 0], [x + d, 2.2, 0], 0.02, METAL);
    kit.box(0.5, 0.04, 0.2, x, 0.45, 0, RED);
  }
  return mergeMesh(kit);
}

/** Pískoviště 3 × 3 m a dvě pružinová houpadla vedle něj. */
export function sandpitModel(): MergeMesh {
  const kit = new ColorGeo();
  kit.box(3, 0.6, 3, 0, -0.12, 0, '#dcc690');
  for (const s of [-1, 1]) { kit.box(3.3, 0.7, 0.22, 0, -0.05, s * 1.55, WOOD); kit.box(0.22, 0.7, 3.3, s * 1.55, -0.05, 0, WOOD); }
  for (const [x, color] of [[2.9, BLUE], [4.2, YELLOW]] as const) {
    kit.cyl(0.1, 0.4, 6, x, 0.2, 0, METAL);
    kit.box(0.24, 0.34, 0.8, x, 0.55, 0, color);
    kit.box(0.2, 0.3, 0.26, x, 0.82, 0.38, color);
    kit.box(0.5, 0.04, 0.04, x, 0.84, 0.22, METAL);
  }
  return mergeMesh(kit);
}

/** Mělké brouzdaliště s lemem; podstava sahá pod terén, aby na svahu nevisela. V sezóně je napuštěné. */
export function poolModel(pool: Pool, water: boolean): MergeMesh {
  const kit = new ColorGeo(), { hu, hv } = pool, rim = 0.45;
  kit.box(hu * 2 - 0.4, 1.2, hv * 2 - 0.4, 0, -0.68, 0, water ? '#6fc0d2' : '#a9bcc0');
  for (const s of [-1, 1]) {
    kit.box(hu * 2, 1.3, rim, 0, -0.65, s * (hv - rim / 2), CREAM);
    kit.box(rim, 1.3, hv * 2 - rim * 2, s * (hu - rim / 2), -0.65, 0, CREAM);
  }
  if (water) {
    // vodní hřib uprostřed
    kit.cyl(0.07, 1.5, 6, 0, 0.7, 0, METAL);
    kit.cyl(0.75, 0.26, 10, 0, 1.55, 0, YELLOW, 'y', 0.12);
  }
  return mergeMesh(kit);
}

/** Úsek laťkového plotu mezi dvěma body v místních souřadnicích. */
export function fenceModel(runs: readonly (readonly [number, number, number])[][], near: boolean): MergeMesh {
  const kit = new ColorGeo();
  for (const run of runs) for (let i = 0; i < run.length; i++) {
    const [x, y, z] = run[i], next = run[i + 1];
    kit.box(0.09, FENCE_H + 0.3, 0.09, x, y + FENCE_H / 2 - 0.15, z, DARK_WOOD);
    if (!next) continue;
    for (const h of near ? [0.3, 0.6, 0.9] : [0.6]) kit.bar([x, y + h, z], [next[0], next[1] + h, next[2]], near ? 0.08 : 0.16, WOOD);
  }
  return mergeMesh(kit);
}

/** Lávka z břehu a plovoucí hlava do T; +z od řeky, výšky vůči `base`. */
export function pierModel(steps: readonly DeckStep[], base: number): MergeMesh {
  const kit = new ColorGeo(), { half, head } = PIER, v0 = PIER.v;
  steps.forEach((p, i) => {
    const next = steps[i + 1];
    if (!next) return;
    const a: [number, number, number] = [0, p.y - base - 0.05, p.v - v0], b: [number, number, number] = [0, next.y - base - 0.05, next.v - v0];
    const len = Math.hypot(b[1] - a[1], b[2] - a[2]);
    kit.box(half * 2, 0.08, len + 0.02, 0, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, i % 2 ? WOOD : '#ad8250', Math.atan2(b[1] - a[1], a[2] - b[2]));
  });
  for (const s of [-1, 1]) for (let i = 0; i < steps.length - 1; i += 4) {
    const p = steps[i], next = steps[Math.min(steps.length - 1, i + 4)], x = s * (half - 0.05);
    kit.box(0.06, 1.1, 0.06, x, p.y - base + 0.45, p.v - v0, METAL);
    kit.bar([x, p.y - base + 0.98, p.v - v0], [x, next.y - base + 0.98, next.v - v0], 0.05, METAL);
  }
  // Betonový práh, na kterém lávka leží; zapuštěný do břehu, takže mezera pod začátkem není vidět ani ze strany.
  kit.box(half * 2 + 0.3, 1.2, 1, 0, -0.69, -0.4, CONCRETE);
  const y = steps[steps.length - 1].y - base, z = head.v - v0;
  kit.box(head.hu * 2, 0.1, head.hv * 2, 0, y - 0.05, z, WOOD);
  for (const x of [-1, 1]) for (const d of [-1, 1]) kit.box(1.5, 0.5, 0.9, x * (head.hu - 0.85), y - 0.35, z + d * (head.hv - 0.55), '#4f6470');
  for (const x of [-1, 1]) kit.cyl(0.07, 0.35, 6, x * (head.hu - 0.25), y + 0.15, z - head.hv + 0.2, CONCRETE);
  return mergeMesh(kit);
}
