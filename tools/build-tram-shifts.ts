// Posun tramvají z osy jízdního řádu na koleje z OSM s plynulými oblouky (trackCurve.ts, stejná osa jako kreslená trať a trolej) → src/transit/tramShifts.json.
// npx vite-node tools/build-tram-shifts.ts (po každé změně public/data/transit.json nebo kolejí v dlaždicích, před build-lane-shifts.ts)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TransitData } from '../src/data/types';
import { decodeTile, tileFile } from '../src/data/worldCodec.mjs';
import { curveTracks } from '../src/roads/trackCurve';
import { railOffsetKnots } from '../src/transit/railOffset.mjs';
import { TRACK_OFFSET } from '../src/transit/tramClearance';
import { packShift, SHIFT_STEP, SHIFT_PER, tramKey } from '../src/transit/tramTrack';

const DIR = 'public/data/world', CELL = 50, grid = new Map<string, number[][]>();
for (const [tx, tz] of JSON.parse(readFileSync(path.join(DIR, 'index.json'), 'utf8')).list as [number, number][]) {
  const f = path.join(DIR, tileFile(tx, tz));
  if (existsSync(f)) for (const r of curveTracks(decodeTile(readFileSync(f)).rails)) if (r.t === 'tram') for (let i = 0; i + 3 < r.p.length; i += 2) {
    const s = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]], cells = new Set<string>();
    // dlouhý úsek patří do všech buněk, kterými vede
    for (let k = 0, n = Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 20) || 1; k <= n; k++) cells.add(`${Math.floor((s[0] + (s[2] - s[0]) * k / n) / CELL)},${Math.floor((s[1] + (s[3] - s[1]) * k / n) / CELL)}`);
    for (const c of cells) if (grid.has(c)) grid.get(c)!.push(s); else grid.set(c, [s]);
  }
}
const near = (x: number, z: number) => {
  const out: number[][] = [], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...grid.get(`${cx + a},${cz + b}`) ?? []);
  return out;
};
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, out: Record<string, string> = {};
for (const r of routes) if (r.mode === 'tram') for (const v of r.variants) if (v.shape.length >= 4) out[tramKey(r, v)] = packShift(railOffsetKnots(v.shape, near, SHIFT_STEP, TRACK_OFFSET, null, TRACK_OFFSET, SHIFT_PER));
writeFileSync('src/transit/tramShifts.json', `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(`${Object.keys(out).length} tras`);
