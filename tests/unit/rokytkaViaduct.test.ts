import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import data from '../../src/data/rokytkaViaduct.json';
import { trainTrack } from '../../src/transit/railPaths';
import { mergeTransitData } from '../../src/transit/transitData';
import { Collision } from '../../src/world/Collision';
import { Polyline } from '../../src/core/util';
import { collectorGLSL, contactHeight, CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { ROKYTKA_DEPTH, rokytkaAxis, rokytkaLevel, rokytkaRails, rokytkaStation, rokytkaTracks } from '../../src/world/rokytkaViaduct';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

const read = (file: string) => unpackWorldSync(readFileSync('public/data/world/' + file));
const DRIVEN = new Set(['primary', 'primary_link', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service']);

describe('estakáda přes údolí Rokytky', () => {
  const rails = decodeBase(read('base.bin')).bridgeRails.filter(r => rokytkaRails.has(r.id));
  const tracks = [...rails.map(r => ({ id: r.id, p: Array.from(r.p) })), ...rokytkaTracks];
  const roads = [...new Map(['6_-6', '7_-6', '7_-5', '8_-5', '8_-6', '6_-5', '7_-4', '8_-4']
    .flatMap(t => { try { return decodeTile(read(`t_${t}.bin`)).roads; } catch { return []; } })
    .map(r => [r.id, r])).values()];
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  /** Body po metru podél všech kolejí ve zvednutém úseku. */
  function* samples() {
    for (const { id, p } of tracks) {
      const q = Array.from(rokytkaAxis(id, p));
      for (let i = 2; i < q.length; i += 2) {
        const length = Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
        for (let s = 0; s < length; s++) {
          const x = q[i - 2] + (q[i] - q[i - 2]) * s / length, z = q[i - 1] + (q[i + 1] - q[i - 1]) * s / length;
          yield { id, x, z, station: rokytkaStation(x, z) };
        }
      }
    }
  }

  it('všechny koleje drží niveletu a nikde nemají schod', () => {
    const wrong: string[] = [];
    let last: { id: number; x: number; z: number; y: number } | undefined, checked = 0;
    for (const { id, x, z, station } of samples()) {
      const level = rokytkaLevel(station);
      if (level === null || station < -155 || station > 685) { last = undefined; continue; }
      const want = Math.max(level - world.terrain.waterLevelAsl, world.terrain.heightAt(x, z));
      const y = world.bridges.deckAt(x, z) ?? world.terrain.heightAt(x, z);
      checked++;
      if (Math.abs(y - want) > 0.4) wrong.push(`${id} s ${station.toFixed(0)}: ${y.toFixed(2)} místo ${want.toFixed(2)}`);
      if (last?.id === id && Math.hypot(x - last.x, z - last.z) < 2 && Math.abs(y - last.y) > 0.3) wrong.push(`${id} s ${station.toFixed(0)}: schod ${(y - last.y).toFixed(2)}`);
      last = { id, x, z, y };
    }
    expect(checked).toBeGreaterThan(1500);
    expect(wrong).toEqual([]);
  });

  it('na obou koncích vlak přechází z terénu na niveletu bez schůdku', () => {
    const json = (f: string) => JSON.parse(readFileSync('public/data/' + f, 'utf8'));
    const transit = mergeTransitData(json('transit.json'), json('transit-osm.json'));
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    let worst = 0, where = '', checked = 0;
    for (const route of transit.routes) {
      if (!['S49', 'R20', 'R49'].includes(route.short)) continue;
      for (const variant of route.variants) {
        const track = new Polyline(Array.from(trainTrack(route, variant).p));
        let prev: number | undefined, slope: number | undefined, ground = 0, fall = 0;
        for (let s = 0; s <= track.length; s++) {
          const [x, z] = track.sample(s), station = rokytkaStation(x, z);
          const end = station > -180 && station < -100 || station > 640 && station < 710;
          if (!end || !data.axis.some(([ax, az]) => Math.hypot(x - ax, z - az) < 30)) { prev = slope = undefined; continue; }
          const y = collision.groundAt(x, z, prev === undefined ? 1e9 : prev + 2).y;
          // Schůdek je náhlá změna sklonu mezi sousedními metry, sám sklon trati ne.
          const rise = prev === undefined ? undefined : y - prev;
          // Lom samotného terénu (před náběhem jede vlak po zemi) se nepočítá.
          const terrain = world.terrain.heightAt(x, z), drop = terrain - ground;
          const jolt = rise === undefined || slope === undefined ? 0 : Math.abs(rise - slope) - Math.abs(drop - fall);
          ground = terrain; fall = drop;
          if (jolt > worst) {
            worst = jolt;
            where = `${route.short} → ${variant.headsign} s ${station.toFixed(0)}`;
          }
          prev = y; slope = rise; checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
    expect(worst, where).toBeLessThan(0.05);
  });

  it('nad ulicemi a tramvají zůstává podjezd aspoň 4,3 m', () => {
    const low: string[] = [];
    let crossings = 0;
    for (const { id, x, z, station } of samples()) {
      if (rokytkaLevel(station) === null) continue;
      for (const road of roads) {
        if (road.bridge || !(DRIVEN.has(road.t) || road.t === 'tram')) continue;
        for (let i = 2; i < road.p.length; i += 2) {
          const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) > 1) continue;
          crossings++;
          const clear = world.bridges.deckAt(x, z)! - ROKYTKA_DEPTH - world.terrain.heightAt(x, z);
          if (clear < 4.3) low.push(`${id} nad ${road.t} ${road.id}: ${clear.toFixed(2)}`);
        }
      }
    }
    expect(crossings).toBeGreaterThan(20);
    expect([...new Set(low)]).toEqual([]);
  });

  it('pilíře ani násep nestojí ve vozovce, na pěšině ani v tramvajové koleji', () => {
    const hits: string[] = [];
    for (const [x, z, angle, along, across] of [...data.piers, ...data.fill]) {
      const ux = Math.sin(angle), uz = Math.cos(angle);
      for (const road of roads) {
        if (road.bridge || road.t === 'rail' || road.t === 'track') continue;
        const half = road.t === 'tram' ? 1.2 : road.w / 2;
        for (let i = 2; i < road.p.length; i += 2) {
          const ax = road.p[i - 2], az = road.p[i - 1], bx = road.p[i], bz = road.p[i + 1];
          const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
          for (let k = 0; k <= count; k++) {
            const px = ax + (bx - ax) * k / count - x, pz = az + (bz - az) * k / count - z;
            const a = Math.max(0, Math.abs(px * ux + pz * uz) - along / 2), c = Math.max(0, Math.abs(px * uz - pz * ux) - across / 2);
            if (Math.hypot(a, c) < half) hits.push(`${road.t} ${road.id} u ${x}, ${z}`);
          }
        }
      }
    }
    expect([...new Set(hits)]).toEqual([]);
  });

  it('drát v Zenklově vede pod deskou', () => {
    let lowest = Infinity;
    for (const { x, z, station } of samples()) {
      if (station < 318 || station > 338) continue;
      const underside = world.bridges.deckAt(x, z)! - ROKYTKA_DEPTH - world.terrain.heightAt(x, z);
      lowest = Math.min(lowest, underside - contactHeight(x, z));
    }
    expect(lowest).toBeGreaterThan(0.1);
    expect(contactHeight(3795, -2657)).toBeCloseTo(4.3);
    expect(contactHeight(3600, -2400)).toBe(CONTACT_HEIGHT);
  });

  it('vlaky S49, R20 a R49 projedou oběma směry bez schodu', () => {
    const json = (f: string) => JSON.parse(readFileSync('public/data/' + f, 'utf8'));
    const transit = mergeTransitData(json('transit.json'), json('transit-osm.json'));
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    const runs: string[] = [], wrong: string[] = [];
    for (const route of transit.routes) {
      if (!['S49', 'R20', 'R49'].includes(route.short)) continue;
      for (const variant of route.variants) {
        const track = new Polyline(Array.from(trainTrack(route, variant).p));
        let prev: number | undefined, count = 0;
        for (let s = 0; s <= track.length; s++) {
          const [x, z] = track.sample(s), station = rokytkaStation(x, z);
          const near = data.axis.some(([ax, az]) => Math.hypot(x - ax, z - az) < 15);
          if (!near || station < -150 || station > 680) { prev = undefined; continue; }
          const y = collision.groundAt(x, z, prev === undefined ? 1e9 : prev + 2).y;
          const level = rokytkaLevel(station)! - world.terrain.waterLevelAsl;
          count++;
          if (Math.abs(y - level) > 0.5 || prev !== undefined && Math.abs(y - prev) > 0.3)
            wrong.push(`${route.short} → ${variant.headsign} s ${station.toFixed(0)}: ${y.toFixed(2)} (niveleta ${level.toFixed(2)})`);
          prev = y;
        }
        if (count > 500) runs.push(`${route.short} ${variant.dir}`);
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    // R49 na Prahu hl. n. přijíždí od jihu, estakádou jede jen směr Tábor.
    expect(runs.length).toBe(5);
    expect(wrong.slice(0, 20)).toEqual([]);
  });

  it('z desky ani z násypu se nedá spadnout', { timeout: 100_000 }, () => {
    const player = walker(new Collision(world.terrain, world.bridges, [], [], []));
    const falls: string[] = [];
    let n = 0;
    for (const { id, x, z, station } of samples()) {
      if (n++ % 3 || station < -150 || station > 680) continue;
      const y = world.bridges.deckAt(x, z);
      if (y === null || y - world.terrain.heightAt(x, z) < 2) continue;
      for (const yaw of [0, 1, 2, 3, 4, 5, 6, 7].map(k => k * Math.PI / 4)) {
        player.spawn(x, z, yaw, y);
        let from = y, worst = 0;
        for (let i = 0; i < 100; i++) {
          player.update(.05, yaw);
          if (player.onGround) { worst = Math.max(worst, from - player.pos.y); from = player.pos.y; }
        }
        if (worst > 1.5) { falls.push(`${id} s ${station.toFixed(0)} (${x.toFixed(1)}, ${z.toFixed(1)}): ${worst.toFixed(1)}`); break; }
      }
    }
    expect(n).toBeGreaterThan(1500);
    expect(falls.length, falls.slice(0, 15).join('\n')).toBe(0);
  });

  it('shader sběrače klesá stejně jako drát i v překryvu úseků', () => {
    // Tělo shaderu přeložené do JS: vůz na výšce y se smýkadlem (vrchol 5,7 m) v bodě (x, z).
    const body = collectorGLSL.replace(/#\w+.*\n|#endif|vec2 wireAt = .*\n/g, '')
      .replace(/vec2 dWire = abs\(wireAt - vec2\(([^,]+),([^)]+)\)\) - vec2\(([^,]+),([^)]+)\);/g,
        'let dWx = abs(bx - ($1)) - $3, dWz = abs(bz - ($2)) - $4;')
      .replace(/dWire\.x/g, 'dWx').replace(/dWire\.y/g, 'dWz').replace(/float /g, 'let ')
      .replace(/batchingMatrix\[3\]\.x/g, 'bx').replace(/batchingMatrix\[3\]\.y/g, 'by');
    const shader = new Function('bx', 'by', 'bz', `const { abs, max } = Math, position = { y: 5.7 }, transformed = { y: 5.7 };\n${body}\nreturn transformed.y;`) as (x: number, y: number, z: number) => number;
    for (const [x, z] of [[3762.4, -2637.8], [3760, -2636], [3795, -2657], [3730, -2608], [-844, -777], [0, 0]])
      expect(shader(x, 10, z), `${x}, ${z}`).toBeCloseTo(contactHeight(x, z), 5);
  });

  it('z překrytých úseků drátu platí nejnižší', () => {
    // Úsek Povltavské nad Zenklovou (x 3730, dosah 65 m) sahá do dosahu úseku estakády.
    const povltavska = { x: 3730, z: -2608, half: 8, length: 6, low: 4.25, slope: 35, maxY: 15, limit: 65 };
    const here = { x: 3795, z: -2657, half: 10, length: 10, low: 4.3, slope: 35, maxY: 17, limit: 65 };
    expect(contactHeight(3792, -2657, [povltavska, here])).toBeCloseTo(4.3);
    expect(contactHeight(3792, -2657, [here, povltavska])).toBeCloseTo(4.3);
    expect(contactHeight(3732, -2608, [here, povltavska])).toBeCloseTo(4.25);
  });
});
