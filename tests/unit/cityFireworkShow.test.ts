import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { pointInRing, Polyline } from '../../src/core/util';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { buildCityShow, CITY_FIREWORK_SITES, citySparks } from '../../src/attractions/cityFireworkShow';
import { activeShells, FINALE_FROM, MAX_SHELLS, showEnd, showTime } from '../../src/attractions/fireworkShow';
import { Fireworks } from '../../src/attractions/Fireworks';
import { fireworksAllowed, ShowRunner, VOICES } from '../../src/attractions/fireworkRunner';

describe('ohňostroje po Praze', () => {
  it('deterministicky střídá odpaliště a pokryje všechna v úvodu i ve finále', () => {
    const shells = buildCityShow(2027);
    expect(shells).toEqual(buildCityShow(2027));
    expect(shells).not.toEqual(buildCityShow(2028));
    const sites = new Set(CITY_FIREWORK_SITES.map(([, lat, lon]) => toLocal(lat, lon).join()));
    expect(sites.size).toBe(18);
    for (const [lo, hi] of [[0, 1], [70, 100], [FINALE_FROM, FINALE_FROM + 2]]) {
      expect(new Set(shells.filter(s => s.burst >= lo && s.burst < hi).map(s => s.from.join()))).toEqual(sites);
    }
    for (const s of shells) {
      expect(s.radius).toBeGreaterThanOrEqual(60);
      expect(s.radius).toBeLessThanOrEqual(110);
      expect(s.at[1] - s.radius).toBeGreaterThan(48);
    }
    const active = new Int16Array(MAX_SHELLS);
    for (let t = -3; t < showEnd(shells); t += 0.1) {
      const expected = shells.filter(s => s.burst <= t && s.end > t);
      const n = activeShells(shells, t, active, true);
      expect(Array.from(active.subarray(0, n), i => shells[i]).filter(s => s.burst <= t)).toHaveLength(expected.length);
    }
    for (const [from, to, count] of [[0.4, 12, 18], [13.6, 538, 8], [540.4, 594, 18]]) {
      for (let t = from; t < to; t += 0.25) {
        expect(new Set(shells.filter(s => s.burst <= t && t < s.end).map(s => s.from.join())).size).toBeGreaterThanOrEqual(count);
      }
    }
    expect(showTime(1, 1, 0)).toBe(0);
  });

  it('pro Vysokou a Ultra přidá v salvách každému místu výbuch v jiné výšce', () => {
    const base = buildCityShow(2027), extra = buildCityShow(2027, true);
    for (const s of [...base, ...extra]) {
      expect(s.cityDetail?.height).toBeGreaterThanOrEqual(140);
      expect(s.cityDetail?.height).toBeLessThanOrEqual(330);
      expect(s.cityDetail?.radius).toBeGreaterThanOrEqual(60);
      expect(s.cityDetail?.radius).toBeLessThanOrEqual(130);
    }
    for (const [start, end] of [[0.4, 12], [540.4, 598.15]]) {
      for (let t = start; t < end; t += 0.25) {
        const counts = new Map<string, number>();
        for (const s of [...base, ...extra]) {
          if (s.burst <= t && t < s.end) counts.set(s.from.join(), (counts.get(s.from.join()) ?? 0) + 1);
        }
        expect(counts.size).toBe(18);
        expect([...counts.values()].every(n => n === 2 || n === 3)).toBe(true);
      }
    }
  });

  it('odpaliště ve vydané mapě neleží v budově, ve vodě ani na vozovce', () => {
    const read = (file: string) => readFileSync('public/data/world/' + file);
    const base = decodeBase(read('base.bin'));
    for (const [name, lat, lon] of CITY_FIREWORK_SITES) {
      const [x, z] = toLocal(lat, lon);
      const tile = decodeTile(read(`t_${Math.floor(x / 500)}_${Math.floor(z / 500)}.bin`));
      expect(tile.buildings.some(b => pointInRing(x, z, b.p) && !b.holes?.some(p => pointInRing(x, z, p))), name).toBe(false);
      expect(base.water.some(a => pointInRing(x, z, a.p) && !a.holes?.some(p => pointInRing(x, z, p))), name).toBe(false);
      const roads = tile.roads.filter(r => !r.tunnel && !['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'track', 'bridleway'].includes(r.t));
      expect(roads.some(r => new Polyline(Array.from(r.p)).project(x, z).d < r.w / 2), name).toBe(false);
    }
  });

  it('kreslí jen zvolené jiskry, žádný kouř ani odraz, nijak nepřisvětluje scénu a uvolní prostředky', () => {
    const shells = buildCityShow(2027), camera = new Vector3();
    const show = new Fireworks(shells, () => 20, 0, camera);
    const sparks = show.group.children[0] as unknown as { geometry: { instanceCount: number } };
    expect(show.group.children).toHaveLength(1);
    show.update(1.05, 0.4, true, true);
    const count = sparks.geometry.instanceCount;
    show.update(1.05, 1, true, true);
    expect(sparks.geometry.instanceCount).toBeGreaterThan(count);
    expect(citySparks(0.6, 2500)).toBeLessThan(citySparks(0.6, 300));
    expect(show.flash).toBe(0);
    show.update(640, 1, true, true);
    expect(sparks.geometry.instanceCount).toBe(0);
    show.dispose();
  });

  it('upřednostní blízké rány a udrží společný strop i při vypnutí', () => {
    const heard: number[] = [];
    let playing = 0, peak = 0, disposed = 0, flash = 0;
    const runner = new ShowRunner({
      city: buildCityShow,
      create: () => ({ flash: 0.2, update() {}, dispose() { disposed++; } }),
      bang: s => {
        heard.push(s.radius);
        peak = Math.max(peak, ++playing);
        return { lasts: 7, stop: () => { playing--; } };
      },
      distance: s => s.radius,
      density: () => 1, smoke: () => true, reflect: () => true, flash: v => { flash = v; },
    });
    const date = { y: 2027, m: 1, d: 1 };
    runner.tick(date, 0, true);
    runner.tick(date, 0.96, true);
    expect(heard).toHaveLength(VOICES);
    expect(Math.max(...heard)).toBeLessThan(110);
    runner.tick(date, 1.12, true);
    expect(peak).toBe(VOICES);
    runner.enabled = fireworksAllowed('?fireworks=0');
    runner.tick(date, 1.25, true);
    expect([playing, disposed, flash]).toEqual([0, 1, 0]);
  });
});
