// Shoda mostů a kolejí z hlavního vlákna s jinou verzí, číslo po čísle na vydaných datech, a čas obou.
// Použití po změně src/world/Bridges.ts nebo Transit.railGeometry:
//   git show origin/main:src/world/Bridges.ts > src/world/BridgesOld.ts
//   git show origin/main:src/transit/Transit.ts > src/transit/TransitOld.ts
//   npx vite-node tests/offline/start-main-parity.ts src/world/BridgesOld.ts src/transit/TransitOld.ts
//   rm src/world/BridgesOld.ts src/transit/TransitOld.ts
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Polyline } from '../../src/core/util';
import { loadHlavkuvIpr } from '../../src/data/ipr3dBridge';
import { decodeBase, decodeTerrain, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { buildHistoric41Line } from '../../src/transit/historicTramRoute';
import { RAIL_OFFSET_DEFAULT } from '../../src/transit/railOffset.mjs';
import { offsetPolyline, railTrack } from '../../src/transit/trackGeom';
import * as transitNow from '../../src/transit/Transit';
import { inRailYard } from '../../src/roads/railYards';
import { mergeTransitData } from '../../src/transit/transitData';
import * as bridgesNow from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { Terrain } from '../../src/world/Terrain';

const [bridgesOld, transitOld] = process.argv.slice(2);
if (!bridgesOld || !transitOld) throw new Error('Zadej cestu k původnímu Bridges.ts a Transit.ts.');
const bridgesBefore = await import(resolve(bridgesOld)) as typeof bridgesNow;
const transitBefore = await import(resolve(transitOld)) as typeof transitNow;

// Node 18 nemá globální crypto
if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
const exact = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const read = (f: string) => exact(readFileSync(`public/data/${f}`));
const json = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'));
globalThis.fetch = (async (url: string) => new Response(read(String(url).replace(/^x\//, '')))) as typeof fetch;

/** Cesty, kde se data obou objektů liší; vynechá jen funkce a pořadová čísla three.js. */
const differences = (before: unknown, now: unknown) => {
  const out: string[] = [], seen = new Map<unknown, unknown>();
  const walk = (a: any, b: any, path: string): void => {
    if (out.length >= 20 || Object.is(a, b)) return;
    if (typeof a === 'function' && typeof b === 'function') return;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || a.constructor?.name !== b.constructor?.name) { out.push(`${path}: ${String(a)} → ${String(b)}`); return; }
    if (seen.has(a)) { if (seen.get(a) !== b) out.push(`${path}: jiný odkaz`); return; }
    seen.set(a, b);
    if (ArrayBuffer.isView(a) || Array.isArray(a)) {
      const [x, y] = [a, b] as unknown as unknown[][];
      if (x.length !== y.length) { out.push(`${path}: délka ${x.length} → ${y.length}`); return; }
      for (let i = 0; i < x.length; i++) walk(x[i], y[i], `${path}[${i}]`);
    } else if (a instanceof Map || a instanceof Set) walk([...a], [...(b as Set<unknown>)], path);
    else for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if ('uuid' in a && (k === 'uuid' || k === 'id' || k === '_listeners')) continue;
      // obálku three.js dopočítá, až bude potřeba
      if (k.startsWith('bounding') && (a[k] === null || b[k] === null)) continue;
      walk(a[k], b[k], `${path}.${k}`);
    }
  };
  walk(before, now, '');
  return out;
};
const time = <T>(f: () => T): [T, number] => { const t = performance.now(); const v = f(); return [v, performance.now() - t]; };
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1].toFixed(0);

const base = decodeBase(read('world/base.bin')), data = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
const river = joinRiver(json('river.json'), json('river-levels.json'));
const terrain = new Terrain(data, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
const survey = await loadHlavkuvIpr('x/', data.waterLevelAsl, json('ipr-3d/manifest.json').terrainSha256, read('world/base.bin'));
assert.ok(survey, 'zaměření Hlávkova mostu se nenačetlo');
const ROUNDS = 5;

const bridgeMs: number[][] = [[], []];
let bridges!: bridgesNow.Bridges;
for (const hlavkuv of [survey, null]) for (let round = 0; round < ROUNDS; round++) {
  const old = () => { const [b, ms] = time(() => new bridgesBefore.Bridges(base, terrain, hlavkuv)); bridgeMs[0].push(ms); return b; };
  const now = () => { const [b, ms] = time(() => new bridgesNow.Bridges(base, terrain, hlavkuv)); bridgeMs[1].push(ms); return b; };
  // první běh nové verze je nezahřátý jako při startu, dál se pořadí střídá
  let a, b;
  if (round % 2) { a = old(); b = now(); } else { b = now(); a = old(); }
  if (!round) {
    // hrubé úrovně pro panorama vznikají až po startu ze stejných dílů
    a.buildCoarse(Infinity); b.buildCoarse(Infinity);
    assert.deepEqual(differences(a, b), [], 'mosty se liší');
  }
  if (hlavkuv) bridges = b;
}
console.log(`mosty shodné, medián: původní ${median(bridgeMs[0])} ms, nové ${median(bridgeMs[1])} ms`);

const transit = mergeTransitData(json('transit.json'), json('transit-osm.json'), json('transit-ferries.json'));
const lines = transit.routes.flatMap((route) => route.variants.filter((v) => v.shape.length >= 4 && (route.mode === 'tram' || route.mode === 'rail')).map((variant) => {
  const track = new Polyline(route.mode === 'rail' && variant.railOff ? railTrack(variant.shape, variant.railOff)
    : offsetPolyline(variant.shape, route.mode === 'rail' ? RAIL_OFFSET_DEFAULT : 1.6));
  return { route, variant, poly: new Polyline(variant.shape), track, stopS: variant.stops.map((s) => track.project(s.x, s.z).s) } as transitNow.Line;
}));
const historic = buildHistoric41Line(lines);
const collision = new Collision(terrain, bridges, base.passages.filter((r) => !r.arc).map((r) => r.p));
type Rails = { railBuckets: Map<string, { pos: number[] }>; railGeometry(track: Polyline, gauge: number, step: number, tunnels?: [number, number][], ballast?: boolean): void };
const rails = (m: typeof transitNow) => {
  const t = Object.assign(Object.create(m.Transit.prototype), { ctx: { collision }, railSeen: [new Map(), new Map(), new Map()], railBuckets: new Map() }) as Rails;
  for (const l of lines) if (l.route.mode === 'tram') t.railGeometry(l.track, 0.72, 5); else t.railGeometry(l.track, 0.75, 6, l.variant.tunnels, true);
  t.railGeometry(historic.track, 0.72, 5);
  // koleje na mostech v kolejišti nádraží (jako Transit po načtení)
  for (const r of base.bridgeRails) if (r.t === 'rail' && r.bridge && !r.tunnel && inRailYard(r.p[0], r.p[1])) t.railGeometry(new Polyline(Array.from(r.p)), 0.75, 6, undefined, true);
  return t.railBuckets;
};
const railMs: number[][] = [[], []];
for (let round = 0; round < ROUNDS; round++) {
  const run = (k: number) => { const [r, ms] = time(() => rails(k ? transitNow : transitBefore)); railMs[k].push(ms); return r; };
  let a, b;
  if (round % 2) { a = run(0); b = run(1); } else { b = run(1); a = run(0); }
  if (round) continue;
  assert.ok(a.size > 50, 'koleje se nepostavily');
  assert.deepEqual(differences(a, b), [], 'koleje se liší');
  console.log(`dlaždic kolejí ${a.size}, vrcholů ${[...a.values()].reduce((n, x) => n + x.pos.length / 3, 0)}`);
}
console.log(`koleje shodné, medián: původní ${median(railMs[0])} ms, nové ${median(railMs[1])} ms`);
