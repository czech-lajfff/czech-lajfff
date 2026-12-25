// Kolik zaparkovaných aut stojí v prostoru zastávek MHD a kolik jich po vyřazení (`stopParking.ts`) zbude (bez prohlížeče).
// Použití: npx vite-node tests/dev/stop-parking.ts [--top=10] [--list]
import { existsSync, readFileSync } from 'node:fs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TransitData, TransitRoute } from '../../src/data/types';
import { TrackAxes } from '../../src/roads/walkGauge';
import { clearPlatforms, RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { filterParkingStops, parkingStops, StopZones } from '../../src/vehicles/stopParking';

const top = +(process.argv.find((a) => a.startsWith('--top='))?.slice(6) ?? 10);
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const list = (JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as { list: [number, number][] }).list;
const tiles = list.map(([x, z]) => `public/data/world/${tileFile(x, z)}`).filter((f) => existsSync(f)).map((f) => decodeTile(readFileSync(f)).cars ?? new Float32Array());
const sum = (a: Float32Array[]) => a.reduce((n, c) => n + c.length / 3, 0);
const named = (r: TransitRoute[], x: number, z: number) => { let b = Infinity, n = ''; for (const q of r) for (const v of q.variants) for (const s of v.stops) { const d = Math.hypot(s.x - x, s.z - z); if (d < b) { b = d; n = s.name; } } return n; };
console.log('zaparkovaných aut', sum(tiles));
for (const [label, modes] of [['tramvaje', ['tram']], ['autobusy a trolejbusy', ['bus', 'trolleybus']], ['celkem', ['tram', 'bus', 'trolleybus']]] as const) {
  const use = routes.filter((r) => (modes as readonly string[]).includes(r.mode)), stops = parkingStops(use), rows: { n: number; x: number; z: number }[] = [];
  for (let i = 0; i < stops.length; i += 3) {
    const zone = new StopZones(stops.slice(i, i + 3)), x = stops[i], z = stops[i + 1];
    let n = 0;
    for (const c of tiles) for (let k = 0; k < c.length; k += 3) if (Math.abs(c[k] - x) < 40 && Math.abs(c[k + 1] - z) < 40 && zone.hit(c[k], c[k + 1], c[k + 2])) n++;
    if (n) rows.push({ n, x, z });
  }
  const all = new StopZones(stops);
  console.log(`${label}: nástupišť ${stops.length / 3}, zasažených ${rows.length}, vyřazených aut ${sum(tiles) - sum(tiles.map((c) => filterParkingStops(c, all)))}`);
  if (label !== 'celkem') for (const r of rows.sort((a, b) => b.n - a.n).slice(0, top)) console.log(`  ${r.n} aut: ${named(use, r.x, r.z)} (${r.x.toFixed(0)}, ${r.z.toFixed(0)})`);
}

// nakreslená nástupiště a ostrůvky (`clearPlatforms`), které bývají delší než prostor zastávky
{
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), index = new RoadIndex(readRoads('public/data/roads.bin')), stops = parkingStops(routes), zones = new StopZones(stops);
  const trams = parkingStops(routes.filter((r) => r.mode === 'tram')), at = Array.from({ length: trams.length / 3 }, (_, i) => ({ x: trams[i * 3], z: trams[i * 3 + 1] }));
  index.tramStops = at;
  const gone: { x: number; z: number; n: number; name: string }[] = [];
  let total = 0;
  const seen: string[] = [];
  for (const [tx, tz] of list) {
    const near = at.filter((s) => s.x > tx * 500 - 75 && s.x < tx * 500 + 575 && s.z > tz * 500 - 75 && s.z < tz * 500 + 575);
    if (!near.length) continue;
    const t = decodeTile(readFileSync(`public/data/world/${tileFile(tx, tz)}`));
    if (!t.cars?.length) continue;
    const cars = filterParkingStops(t.cars, zones), axes = new TrackAxes(t.rails);
    const kept = clearPlatforms(cars, index.build(t, terrain), axes, zones, tx, tz, 500), stay = new Set<string>();
    for (let i = 0; i < kept.length; i += 3) stay.add(`${kept[i]},${kept[i + 1]}`);
    for (let i = 0; i < cars.length; i += 3) if (!stay.has(`${cars[i]},${cars[i + 1]}`)) {
      total++; seen.push(`${cars[i].toFixed(0)},${cars[i + 1].toFixed(0)}`);
      const name = named(routes, cars[i], cars[i + 1]), g = gone.find((q) => q.name === name);
      if (g) g.n++; else gone.push({ x: cars[i], z: cars[i + 1], n: 1, name });
    }
  }
  if (process.argv.includes('--list')) console.log(seen.join(' '));
  console.log(`nástupiště a ostrůvky: vyřazených dalších ${total} aut u ${gone.length} zastávek`);
  for (const g of gone.sort((a, b) => b.n - a.n).slice(0, top)) console.log(`  ${g.n} aut: ${g.name} (${g.x.toFixed(0)}, ${g.z.toFixed(0)})`);
}
