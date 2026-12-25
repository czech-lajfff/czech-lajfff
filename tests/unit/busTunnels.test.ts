// Autobusy v silničních tunelech bez modelu (#1408): linka 145 Blankou nesmí jezdit po povrchu ani mizet před očima.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import type { TransitData } from '../../src/data/types';
import table from '../../src/transit/busTunnels.json';
import { busTunnels, tunnelRanges, tunnelVeil, type TunnelSeg } from '../../src/transit/busTunnels';
import { RideTunnel } from '../../src/transit/rideTunnel';
import { roadTrack } from '../../src/transit/laneShift';
import { stopsAlong } from '../../src/transit/transitMotion';

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const lines = routes.flatMap((r) => r.variants.map((v) => ({ r, v })));

describe('autobusy v tunelech', () => {
  it('linka 145 jede Blankou pod domem u Stromovky v obou směrech', () => {
    for (const { r, v } of lines) if (r.short === '145') {
      const track = new Polyline(roadTrack(r, v)), ranges = busTunnels(r, v)!;
      const near = ranges.some(([a, b]) => { for (let s = a; s < b; s += 5) { const [x, z] = track.sample(s); if (Math.hypot(x + 265, z + 1735) < 30) return true; } return false; });
      expect(near, `směr ${v.dir}`).toBe(true);
      expect(ranges.reduce((n, [a, b]) => n + b - a, 0)).toBeGreaterThan(2500);
    }
  });

  it('úseky patří vydaným trasám, jdou po sobě a není v nich žádná zastávka', () => {
    const known = new Map(lines.map((l) => [`${l.r.id}/${l.v.dir}`, l]));
    for (const [key, ranges] of Object.entries(table as unknown as Record<string, [number, number][]>)) {
      const line = known.get(key);
      expect(line, key).toBeDefined();
      const track = new Polyline(roadTrack(line!.r, line!.v)), stops = stopsAlong(track, line!.v.stops);
      ranges.forEach(([a, b], i) => {
        expect(b - a).toBeGreaterThanOrEqual(35);
        expect(b).toBeLessThanOrEqual(track.length);
        if (i) expect(a).toBeGreaterThan(ranges[i - 1][1]);
        expect(stops.some((s) => s >= a && s <= b), key).toBe(false);
      });
    }
  });

  it('souběžný tunel pod ulicí nestačí, vjet se dá jen ústím', () => {
    const seg = (ax: number, bx: number, z: number, tunnel: boolean): TunnelSeg => ({ ax, az: z, bx, bz: z, tunnel });
    const track = new Polyline([0, 0, 400, 0]);
    const map = (mouths: number[]) => ({ near: () => [seg(0, 400, 3, false), seg(100, 300, 0, true)], mouth: (x: number, z: number, reach: number) => mouths.some((m) => Math.hypot(m - x, z) < reach) });
    expect(tunnelRanges(track, map([]))).toEqual([]);
    const [[a, b]] = tunnelRanges(track, map([100, 300]));
    expect(a).toBeGreaterThan(85); expect(a).toBeLessThan(115);
    expect(b).toBeGreaterThan(285); expect(b).toBeLessThan(315);
    expect(tunnelRanges(track, map([100, 300]), [200])).toEqual([]); // se zastávkou uprostřed je to ulice
  });

  it('vůz zmizí i objeví se nejméně 80 m od hráče a ve voze na očích počká před ústím', () => {
    const ranges = [[1000, 2000]] as const, L = 12;
    for (const player of [1000, 960, 2000, 2050, 5000]) {
      const gap = (s: number) => Math.abs(s - player);
      let was = false, s = 700, held = false;
      for (; s < 2600; s += 1) {
        const veil = tunnelVeil(ranges, s, L, was, gap);
        if (veil.hidden !== was) expect(gap(s), `hráč ${player}, vůz ${s}`).toBeGreaterThanOrEqual(79);
        if (veil.hold < s + 1) held = true;
        was = veil.hidden;
      }
      expect(was).toBe(false);
      expect(held).toBe(false);
    }
    // hráč doběhl k ústí, když už vůz viděl zblízka
    expect(tunnelVeil(ranges, 960, L, false, (s) => Math.abs(s - 980))).toEqual({ hidden: false, hold: 999 });
  });

  it('tubus se veze s vozem a světla ubíhají plynule', () => {
    let shell: { position: { x: number; y: number; z: number }; visible: boolean } | undefined;
    const ride = new RideTunnel((m) => { shell = m; });
    expect(ride.shown).toBe(false);
    const lamp = (s: number) => { ride.show(100, -5, 200 + s, 0, s); return shell!.position.z; };
    const from = lamp(0);
    for (let s = 0.5; s < 40; s += 0.5) expect((((lamp(s) - from) % 9) + 9.0001) % 9).toBeLessThan(0.001); // lampy stojí na místě
    expect(shell!.position.x).toBeCloseTo(102.4); // jízda k jihu (+z): pravý pruh je na západě od osy
    ride.hide();
    expect(ride.shown).toBe(false);
  });
});
