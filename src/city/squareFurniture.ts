// Doplnění neúplně mapovaného mobiliáře, nikoli nová plošná hustota po městě.
// Souřadnice v metrech projekce hry; podklady a míra přesnosti: docs/visuals/osy-namesti.md.
import type { TileData } from '../data/types';
import { FURN_KINDS } from '../data/worldCodec.mjs';

type Item = [x: number, z: number, kind: number, heading: number];
const bench = FURN_KINDS.indexOf('bench'), bollard = FURN_KINDS.indexOf('bollard');

// Osa od západního vstupu k rozcestí před Ludmilou (1028,1363) → (1070,1354).
const miru: Item[] = [];
const length = Math.hypot(42, -9), nx = 9 / length, nz = 42 / length;
for (const x of [1034, 1040, 1046, 1052, 1058, 1064]) {
  const z = 1363 - (x - 1028) * 9 / 42;
  for (const side of [-1, 1]) {
    // Mezi čely laviček přes pět metrů; obě řady hledí do osy.
    miru.push([x + side * nx * 3, z + side * nz * 3, bench, Math.atan2(-side * nx, -side * nz)]);
  }
}

// Oblouk východního okraje dlažby; mezera v prodloužení pěšiny od kostela.
const stross: Item[] = [
  [946, -1242, bollard, 0], [940, -1243, bollard, 0],
  [942.8, -1251.7, bollard, 0], [943.5, -1255, bollard, 0], [944.8, -1258, bollard, 0],
];

function nearLine(x: number, z: number, p: ArrayLike<number>, margin: number): boolean {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
    const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz) < margin) return true;
  }
  return false;
}

/** Před registrací dlaždice: sezení, kolize i společná kresba dostanou totožná data. */
export function squareFurniture(t: TileData): Float32Array | undefined {
  const { furn } = t;
  const items = t.tx === 2 && t.tz === 2 ? miru : t.tx === 1 && t.tz === -3 ? stross : undefined;
  if (!items) return furn;
  const extra: number[] = [];
  for (const [x, z, k, h] of items) {
    // Mapované kusy mají přednost i po aktualizaci dat.
    let occupied = false;
    for (let i = 0; furn && i < furn.length; i += 4) {
      if (Math.hypot(furn[i] - x, furn[i + 1] - z) < 2) { occupied = true; break; }
    }
    if (occupied) continue;
    if (t.rails.some((r) => !r.tunnel && !r.bridge && r.t !== 'subway' && nearLine(x, z, r.p, 3))) continue;
    if (t.roads.some((r) => !r.tunnel && !r.bridge && nearLine(x, z, r.p, r.w / 2 + 0.3))) continue;
    extra.push(x, z, k, h);
  }
  if (!extra.length) return furn;
  const n = furn?.length ?? 0, combined = new Float32Array(n + extra.length);
  if (furn) combined.set(furn);
  combined.set(extra, n);
  return combined;
}
