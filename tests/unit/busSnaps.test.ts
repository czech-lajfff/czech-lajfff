// Trasy autobusů přichycené k vozovce (#1408): mimo ni a do domů se nesmí vrátit ani po přestavbě jízdních řádů nebo silnic.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { TransitData } from '../../src/data/types';
import table from '../../src/transit/busSnaps.json';
import { stopsAlong } from '../../src/transit/transitMotion';
import { tramTrack } from '../../src/transit/tramTrack';
import { busTunnels } from '../../src/transit/busTunnels';
import { applySnaps, laneTrack, roadTrack, snappedAt, snapsOf, variantKey } from '../../src/transit/laneShift';
// @ts-expect-error sdílený modul bez deklarací
import { BBOX, toLocal } from '../../tools/lib/proj.mjs';

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const lines = routes.filter((r) => r.mode === 'bus' || r.mode === 'trolleybus').flatMap((r) => r.variants.filter((v) => v.shape.length >= 4).map((v) => ({ r, v })));

describe('přichycení autobusů k vozovce', () => {
  it('nahradí jen vybraný úsek a místa za ním posune o rozdíl délek', () => {
    const pts = [0, 0, 100, 0, 200, 0, 300, 0], snap = [100, 200, 100, 0, 150, 50, 200, 0], out = applySnaps(pts, [snap]);
    expect(out).toEqual([0, 0, 100, 0, 150, 50, 200, 0, 300, 0]);
    const longer = 2 * Math.hypot(50, 50) - 100;
    expect(snappedAt(80, [snap])).toBe(80);
    expect(snappedAt(150, [snap])).toBeCloseTo(100 + (100 + longer) / 2);
    expect(snappedAt(250, [snap])).toBeCloseTo(250 + longer);
  });

  it('úseky patří vydaným trasám, jdou po sobě a navazují na ně', () => {
    const known = new Map(lines.map((l) => [variantKey(l.r, l.v), l]));
    for (const key of Object.keys(table.use)) {
      const line = known.get(key);
      expect(line, key).toBeDefined();
      const track = new Polyline(laneTrack(line!.r, line!.v));
      let end = -1;
      for (const [a, b, ...p] of snapsOf(line!.r, line!.v)) {
        expect(a, key).toBeGreaterThanOrEqual(end);
        expect(b).toBeGreaterThan(a);
        expect(b).toBeLessThan(track.length + 1);
        end = b;
        if (a > 1) expect(track.within(a, p[0], p[1], 0.6), `${key} ${a}`).toBe(true);
        if (b < track.length - 1) expect(track.within(b, p.at(-2)!, p.at(-1)!, 0.6), `${key} ${b}`).toBe(true);
      }
    }
  });

  it('u ostrůvku společného s tramvají staví autobus na její koleji, ne za ostrůvkem', () => {
    const spots = new Map<string, number[]>();
    for (const r of routes) if (r.mode === 'tram') for (const v of r.variants) if (v.shape.length >= 4) {
      const track = new Polyline(tramTrack(r, v));
      stopsAlong(track, v.stops).forEach((s, i) => spots.set(v.stops[i].id!, track.sample(s)));
    }
    // Vypich, Bohemians, Vozovna Střešovice, Prašný most, Na Hroudě: OSM má polohu autobusu na koleji nebo sloupek na ostrůvku
    for (const id of ['U872Z1P', 'U872Z2P', 'U508Z1P', 'U508Z2P', 'U867Z1P', 'U867Z2P', 'U592Z1P', 'U592Z2P', 'U599Z1P', 'U599Z2P']) {
      const [x, z, h] = spots.get(id)!;
      let seen = 0;
      for (const { r, v } of lines) {
        const i = v.stops.findIndex((q) => q.id === id);
        if (i < 0) continue;
        const track = new Polyline(roadTrack(r, v)), [bx, bz] = track.sample(stopsAlong(track, v.stops)[i]);
        expect(Math.abs((bx - x) * -Math.cos(h) + (bz - z) * Math.sin(h)), `${id} ${r.short}`).toBeLessThan(0.4);
        seen++;
      }
      expect(seen, id).toBeGreaterThan(0);
    }
  });

  it('mimo vozovku vede nejvýš 0,1 % délky', () => {
    const CELL = 25, segs = new Map<number, Set<number[]>>(), key = (x: number, z: number) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL), dir = 'public/data/world/';
    const skip = new Set(['footway', 'path', 'steps', 'cycleway', 'corridor', 'bridleway', 'platform', 'track']);
    for (const f of readdirSync(dir)) if (/^t_-?\d+_-?\d+\.bin$/.test(f)) {
      const t = decodeTile(Uint8Array.from(readFileSync(dir + f)).buffer);
      for (const r of [...t.roads.filter((q) => !skip.has(q.t)), ...t.rails.filter((q) => q.t === 'tram').map((q) => ({ ...q, w: 3.2 }))]) for (let i = 0; i + 3 < r.p.length; i += 2) {
        const s = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2 + 2], n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 12));
        for (let k = 0; k <= n; k++) for (const dx of [-14, 0, 14]) for (const dz of [-14, 0, 14]) {
          const c = key(s[0] + (s[2] - s[0]) * k / n + dx, s[1] + (s[3] - s[1]) * k / n + dz);
          if (segs.has(c)) segs.get(c)!.add(s); else segs.set(c, new Set([s]));
        }
      }
    }
    const [west, south] = toLocal(BBOX.south, BBOX.west), [east, north] = toLocal(BBOX.north, BBOX.east);
    let total = 0, off = 0;
    for (const { r, v } of lines) {
      const track = new Polyline(roadTrack(r, v)), hidden = busTunnels(r, v) ?? [];
      for (let s = 2; s < track.length; s += 6) {
        const [x, z] = track.sample(s);
        if (x < west || x > east || z < north || z > south || hidden.some(([a, b]) => s >= a && s <= b)) continue;
        total++;
        let on = false;
        for (const [ax, az, bx, bz, half] of segs.get(key(x, z)) ?? []) {
          const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= half) { on = true; break; }
        }
        if (!on) off++;
      }
    }
    expect(total).toBeGreaterThan(200000);
    expect(off / total).toBeLessThan(0.001);
  }, 60000);
});
