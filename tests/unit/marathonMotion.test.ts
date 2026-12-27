import { preparedTest } from '../lib/preparedTest';
import { setImmediate } from 'node:timers/promises';
import { scene } from './support/marathonScene';
import { readFileSync } from 'node:fs';
import { decodeTile, tileFile, tileKey, tileOf, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { afterEach, describe, expect, it } from 'vitest';
import type { LoadedTile } from '../../src/world/WorldStream';
import route from '../../src/data/marathonRoute.json';
import { returnEdges } from '../../src/attractions/marathonRunners';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

/** Po přesunu ke trati přibývají běžci po částech; měří se až celé pole. */
const settle = (m: Awaited<ReturnType<typeof scene>>['m']) => { for (let i = 0; i < 6; i++) m.update(0); };

it('pozná protisměr i přes krátkou hranu s jediným vzorkem', () => {
  const edges = returnEdges(route.samples);
  expect(edges.size).toBe(114);
  for (const id of [67616, 67595, 67448]) expect(edges.has(id)).toBe(true);
});

async function startWave() {
  const { m, a, lamp, pos, live } = await scene();
  const obstacle = m.positionAtKm(0.014)!;
  lamp.x = obstacle.x + 1.6 * Math.cos(obstacle.h);
  lamp.z = obstacle.z - 1.6 * Math.sin(obstacle.h);
  // Nahrazení vykreslení skutečnými rozestupy zábran na šestimetrové ulici.
  // scene() má ready() vždy false. Prázdná stanoviště bez diváků ani zábran se proto nikdy nepostaví.
  // Celá trať a všechna místa a časy vzorkování běžců zůstávají.
  const entry = m['routeSites'][0];
  m['routeSites'].splice(1);
  entry.site.update = () => true;
  entry.site.obj = {} as NonNullable<typeof entry.site.obj>;
  for (let j = 0; j < 5; j++) {
    const b = m.positionAtKm(j * 0.0075)!;
    for (const side of [-3.8, 3.8]) entry.props.push({
      kind: 'barrier', x: b.x + side * Math.cos(b.h), y: 0, z: b.z - side * Math.sin(b.h), edge: 67639, bridge: false,
    });
  }
  return { m, a, pos, lamp, live, entry };
}

// Jedna souvislá simulace. Mezi díly zůstává stav běžců i poslední snímek,
// takže se kontroluje i přechod přes hranici dílu. Při samostatném spuštění
// pozdějšího dílu se jeho stanoviště dopočítá od prvního snímku.
describe.sequential('při pohybu startovní vlny běžci neblikají ani neskáčou mezi pruhy', () => {
  let wave: Awaited<ReturnType<typeof startWave>>;
  for (const km of [0, 0.1, 0.4, 1.5, 3]) {
    let frame = 0;
    let last = new Map<number, number>();
    it.each([300, 600, 900, 1200, 1501])(`km ${km}, viditelnost do snímku %i`, async end => {
      const { m, a, pos, live } = wave ??= await startWave();
      expect(frame).toBeLessThan(end);
      if (!frame) {
        Object.assign(pos, m.positionAtKm(km));
        a.hour = (485 + km * 5) / 60;
        settle(m);
      }
      const radius = 60;
      let appeared = 0, vanished = 0, minimum = Infinity, atGate = Infinity;
      for (; frame < end; frame++) {
        a.hour = (485 + km * 5 + frame / 300) / 60;
        m.update(0.2);
        const now = new Map<number, number>();
        for (const r of m.runnerPositions) now.set(r.rank, Math.hypot(r.x - pos.x, r.z - pos.z));
        minimum = Math.min(minimum, now.size);
        let detailed = 0, close = 0;
        for (const distant of live.values()) if (!distant) detailed++;
        if (detailed > 20 || live.size > 200) throw Error('Překročen rozpočet běžců');
        for (const [rank, d] of now) {
          if (d < 20) close++;
          if (frame && d < radius && !last.has(rank)) appeared++;
        }
        atGate = Math.min(atGate, close);
        if (frame) for (const [rank, d] of last) if (d < radius && !now.has(rank)) vanished++;
        last = now;
      }
      const detail = JSON.stringify({ km, radius, appeared, vanished, minimum, atGate });
      if (!km) expect.soft(atGate, detail).toBeGreaterThanOrEqual(25);
      expect.soft(minimum, detail).toBeGreaterThan(0);
      expect.soft(appeared + vanished, detail).toBe(0);
    }, 30000);
  }
  for (const [minute, km] of [[480.5, 0], [485, 0], [492, 0], [485, 0.1], [623, 21.1]]) {
    let frame = 0;
    let previous = new Map<number, { x: number; z: number; lateral: number }>();
    const gone = new Set<number>();
    it.each([300, 600])(`km ${km}, minuta ${minute}, pohyb do snímku %i`, async end => {
      const { m, a, pos, lamp, entry } = wave ??= await startWave();
      expect(frame).toBeLessThan(end);
      if (!frame) {
        Object.assign(pos, m.positionAtKm(km));
        a.hour = minute / 60;
        settle(m);
      }
      let lateral = 0, panel = Infinity;
      let jump = 0, returns = 0, nearest = Infinity, atGate = Infinity, reach = Infinity;
      for (; frame < end; frame++) {
        a.hour = (minute + frame / 3600) / 60;
        m.update(1 / 60);
        const next = new Map<number, { x: number; z: number; lateral: number }>();
        let close = 0, far = 0;
        for (const r of m.runnerPositions) {
          const old = previous.get(r.rank);
          if (old) {
            const dx = r.x - old.x, dz = r.z - old.z;
            jump = Math.max(jump, Math.hypot(dx, dz));
            const side = Math.abs(r.lateral - old.lateral);
            lateral = Math.max(lateral, side);
          } else if (gone.has(r.rank)) returns++;
          for (const b of entry.props) {
            const dx = r.x - b.x, dz = r.z - b.z;
            // Vzdálenost nemůže být menší než rozdíl na kterékoli ose.
            if (Math.abs(dx) < panel && Math.abs(dz) < panel) panel = Math.min(panel, Math.hypot(dx, dz));
          }
          next.set(r.rank, r);
          nearest = Math.min(nearest, Math.hypot(r.x - lamp.x, r.z - lamp.z));
          if (Math.hypot(r.x - pos.x, r.z - pos.z) < 20) close++;
          far = Math.max(far, r.km * 1000);
        }
        atGate = Math.min(close, atGate);
        reach = Math.min(reach, far);
        for (const rank of previous.keys()) if (!next.has(rank)) gone.add(rank);
        previous = next;
      }
      const detail = JSON.stringify({ minute, km, jump, returns, nearest, atGate, reach, lateral, panel });
      expect.soft(returns, detail).toBe(0);
      expect.soft(jump, detail).toBeLessThan(0.12);
      expect.soft(lateral, detail).toBeLessThan(1 / 60);
      expect.soft(panel, detail).toBeGreaterThanOrEqual(1.8);
      expect.soft(nearest, detail).toBeGreaterThanOrEqual(0.71);
      expect.soft(atGate, detail).toBeGreaterThanOrEqual(km === 0 ? 25 : 2);
      expect.soft(reach, detail).toBeGreaterThan(km === 0 ? 120 : 100);
    }, 30000);
  }
});

preparedTest('při 5 m/s projde číslo celou trať včetně spojek a lampy za zatáčkou', 3, async function* () {
  const { graph, m, lamp } = await scene();
  const track = m['track']!;
  // Tento průchod izoluje vodorovnou stopu, včetně mostů bez načtené 3D mostovky.
  Object.assign(m, { groundAt: () => ({ y: 0, bridge: false }) });
  const at = (meters: number) => m.positionAtKm(meters / track.length * m.officialCourseKm)!;
  Object.assign(lamp, at(783));
  const total = Math.ceil(track.length * 12), step = Math.ceil(total / 4);
  let prev, worst = 0, where = 0, missing = 0;
  for (let frame = 0; frame < total; frame++) {
    if (frame > 0 && frame % step === 0) yield;
    const p = at(frame / 12);
    if (!m['placeRunner'](graph, track, p, 378, 485)) missing++;
    if (prev) {
      const d = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (d > worst) { worst = d; where = p.s; }
    }
    prev = p;
  }
  expect.soft(missing).toBe(0);
  expect.soft(worst, JSON.stringify({ worst, where })).toBeLessThan(0.2);
});

describe.sequential('na skutečných dlaždicích včetně zaparkovaných vozů a mobiliáře běžci nezmizí', () => {
  const stops = [[0, 480.5], [0, 485], [0.052, 485], [0.1, 485], [0.4, 487], [1.5, 492], [3, 505], [21.1, 623]];
  const tileCache = new Map<string, Pick<LoadedTile, 'tx' | 'tz' | 'key' | 'rect' | 'data'>>();
  const getTile = (x: number, z: number) => {
    const key = x + ',' + z;
    let tile = tileCache.get(key);
    if (!tile) {
      const minX = x * TILE_SIZE, minZ = z * TILE_SIZE;
      const data = decodeTile(readFileSync('public/data/world/' + tileFile(x, z)));
      tileCache.set(key, tile = { tx: x, tz: z, key, rect: { minX, minZ, maxX: minX + TILE_SIZE, maxZ: minZ + TILE_SIZE }, data });
    }
    return tile;
  };
  async function* runStop(
    { m, a, pos }: Awaited<ReturnType<typeof scene>>,
    km: number, minute: number, split: boolean,
  ) {
    await setImmediate();
    Object.assign(pos, m.positionAtKm(km));
    const [tx, tz] = tileOf(pos.x, pos.z);
    const tiles: Pick<LoadedTile, 'tx' | 'tz' | 'key' | 'rect' | 'data'>[] = [];
    for (let x = tx - 1; x <= tx + 1; x++) for (let z = tz - 1; z <= tz + 1; z++) {
      const minX = x * TILE_SIZE, minZ = z * TILE_SIZE;
      if (Math.max(minX - pos.x, pos.x - minX - TILE_SIZE, minZ - pos.z, pos.z - minZ - TILE_SIZE) > 180) continue;
      tiles.push(getTile(x, z));
    }
    Object.assign(a.ctx.world, { tilesNear: () => tiles });
    a.hour = minute / 60;
    settle(m);
    let worst = 0, missing = 0, closest = Infinity, at = 0;
    let last = new Map<number, { x: number; z: number }>();
    for (let frame = 0; frame <= 600; frame++) {
      if (split && frame === 300) yield;
      a.hour = (minute + frame / 3600) / 60;
      m.update(1 / 60);
      const now = new Map<number, { x: number; z: number; km: number }>();
      for (const r of m.runnerPositions) now.set(r.rank, r);
      for (const [rank, old] of last) {
        const ox = old.x - pos.x, oz = old.z - pos.z;
        if (Math.abs(ox) >= 60 || Math.abs(oz) >= 60) continue;
        const d = Math.hypot(ox, oz);
        if (d >= 60) continue;
        const p = now.get(rank);
        if (!p) { missing++; closest = Math.min(d, closest); continue; }
        const delta = Math.hypot(p.x - old.x, p.z - old.z);
        if (delta > worst) { worst = delta; at = p.km; }
      }
      last = now;
    }
    const detail = JSON.stringify({ km, missing, closest, worst, at });
    expect.soft(last.size, detail).toBeGreaterThan(0);
    expect.soft(missing, detail).toBe(0);
    expect.soft(worst, detail).toBeLessThan(0.3);
  }
  // Stále jedna scéna. Při výběru jediného místa přehrajeme i předchozí zastávky (každá ve vlastním kroku).
  let current: Awaited<ReturnType<typeof scene>>;
  let next = 0;
  for (const [index, [km, minute]] of stops.entries()) {
    preparedTest(`km ${km}, minuta ${minute}`, index + 1, async function* () {
      const s = current ??= await scene();
      s.lamp.x = Infinity;
      expect(next).toBeLessThanOrEqual(index);
      for (let k = 0; k < index; k++) {
        if (next <= k) {
          for await (const _ of runStop(s, stops[k][0], stops[k][1], false)) { /* bez mezikroku */ }
          next = k + 1;
        }
        yield;
      }
      if (next === index) {
        yield* runStop(s, km, minute, true);
        next = index + 1;
      } else {
        yield;
      }
    });
  }
});

it('u brány rozloží pole do šesti stop a v místech snímků zachová odstup od obrubníků', async () => {
  const { graph, m, a, pos, lamp, live } = await scene();
  lamp.x = Infinity;
  for (const [km, minute] of [[0, 480.5], [0, 485], [0.15, 485], [8, 525], [21.1, 555], [21.1, 623]]) {
    Object.assign(pos, m.positionAtKm(km));
    a.hour = minute / 60;
    settle(m);
    if (!km) {
      const row = m.runnerPositions.filter(r => Math.hypot(r.x - pos.x, r.z - pos.z) < 6);
      expect(new Set(row.map(r => Math.round(r.lateral / 0.76 + 2.5))).size).toBe(6);
      expect([...live.values()].filter(distant => !distant).length).toBeLessThanOrEqual(20);
      expect(live.size).toBeGreaterThan(100);
    }
    const outside = m.runnerPositions.filter(r => {
      const half = graph.d.ways.w[graph.wayOf(r.edge)] / 2;
      const near = graph.nearest(r.x, r.z, null, half, edge => edge === r.edge);
      return !near || half - near.dist < 0.55 - 1e-6;
    });
    expect.soft(outside.length, JSON.stringify({ km, minute, first: outside[0] })).toBe(0);
  }
});

it('uklidí pole při přesunu, odložení dlaždice a konci závodu i bez dokončení prolnutí', async () => {
  const { a, m, pos, live } = await scene();
  const world = a.ctx.world;
  const pending = new Set<number>();
  const people = a.deps.people;
  // Venkovní animace stojí. Vykreslovač nedá vědět, kdy id uvolnil
  // nebo zda jeho mizení přerušil někdo jiný.
  people.vanish = (id: number) => { pending.add(id); };
  people.remove = (id: number) => {
    if (pending.has(id) || !live.delete(id)) throw Error('Opakované odebrání cizího id');
    return true;
  };
  Object.assign(pos, m.positionAtKm(0));
  a.hour = 485 / 60;
  settle(m);
  const runners = m['runners'];
  expect(runners.size).toBeGreaterThan(100);
  for (let frame = 0; frame < 60; frame++) {
    a.hour += 0.1 / 3600;
    m.update(0.1);
  }
  expect(pending.size).toBeGreaterThan(0);
  expect([...runners.values()].some(r => pending.has(r.id))).toBe(false);
  const tile = { key: tileKey(...tileOf(pos.x, pos.z)) };
  const outside = m.runnerPositions.filter(r => tileKey(...tileOf(r.x, r.z)) !== tile.key);
  expect(outside.length).toBeGreaterThan(0);
  expect(outside.length).toBeLessThan(m.runnerCount);
  for (const unload of world.onTileUnloaded) unload(tile);
  world.tiles.has = key => key !== tile.key;
  expect(m.runnerPositions).toEqual(outside);
  expect(runners.size).toBe(outside.length);
  m.update(0.1);
  expect(m.runnerPositions.every(r => tileKey(...tileOf(r.x, r.z)) !== tile.key)).toBe(true);
  Object.assign(pos, { x: 100000, z: 100000 });
  m.update(0.1);
  expect(m.runnerCount).toBe(0);
  expect(runners.size).toBe(0);
  expect(new Set(live.keys())).toEqual(pending);
  world.tiles.has = () => true;
  Object.assign(pos, m.positionAtKm(0));
  settle(m);
  expect(m.runnerCount).toBeGreaterThan(100);
  a.hour = 16;
  m.update(0.1);
  expect(m.runnerCount).toBe(0);
  expect(runners.size).toBe(0);
  expect(new Set(live.keys())).toEqual(pending);
});
