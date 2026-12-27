import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { crosses, FLEE_R, fleeRoutes as plan, hitsCar, runnerAt, type Escape, type FleeCar, type FleeLane, type FleeWall, type FleeWorld, type Point } from '../../src/racing/raceFlee';
import { layoutMeet } from '../../src/racing/raceLayout';
import { patrolStarts } from '../../src/racing/racePatrol';
import { MEET_SITES } from '../../src/racing/raceMeet';

const g = new RoadGraph(readRoads('public/data/roads.bin'));
/** plán všech podle pořadí na vstupu; hodiny běží jako ve scéně, krok plánu za snímek */
const escapes = (site: Point, people: readonly Point[], w: FleeWorld): Escape[] => {
  let t = 0;
  const out: Escape[] = [];
  for (const e of plan(site, people, { ...w, now: () => (t += 1 / 60) })) if (e) out[e.who] = e;
  return out;
};
const fleeRoutes = (site: Point, people: readonly Point[], w: FleeWorld): Point[][] => escapes(site, people, w).map((e) => e.route);
const world = (o: Partial<FleeWorld> = {}): FleeWorld => ({ cars: [], walls: [], lanes: [], wet: () => false, now: () => 0, ...o });
const legs = (p: Point, route: readonly Point[]) => route.map((q, i) => [i ? route[i - 1] : p, q] as const);
const gap = (l: FleeWall, x: number, z: number) => {
  const dx = l.bx - l.ax, dz = l.bz - l.az, t = Math.max(0, Math.min(1, ((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(l.ax + dx * t - x, l.az + dz * t - z);
};
/** nejmenší vzdálenost dráhy od úsečky, po 10 cm */
const nearest = (p: Point, route: readonly Point[], l: FleeWall) => Math.min(...legs(p, route).flatMap(([a, b]) => {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1));
  return Array.from({ length: n + 1 }, (_, i) => gap(l, a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n));
}));

describe('útěk ze srazu při razii', () => {
  it('průnik s půdorysem auta', () => {
    const c: FleeCar = { x: 0, z: 0, h: Math.PI / 2, length: 4, width: 2 };
    expect(hitsCar(c, -5, 0, 5, 0)).toBe(true);
    expect(hitsCar(c, -5, 1.1, 5, 1.1)).toBe(false);
    expect(hitsCar(c, -5, 1.1, 5, 1.1, 0.3)).toBe(true);
    expect(hitsCar(c, 2.1, -5, 2.1, 5)).toBe(false);
    expect(hitsCar(c, 1.9, -5, 1.9, 5)).toBe(true);
    expect(hitsCar(c, -5, 0, -3, 0)).toBe(false);
  });

  for (const site of MEET_SITES) {
    it(`${site.street} (${site.id}) – nikdo neprotne stojící auto ani nevběhne do ulice a utíká z místa pryč`, () => {
      const lanes: FleeLane[] = [];
      for (const e of g.edgesNear(site.x, site.z, FLEE_R, (k) => (g.allowed(k, true, 'car') || g.allowed(k, false, 'car')) && g.className(k) !== 'service_minor'))
        g.forEachSeg(e, (ax, az, bx, bz) => { lanes.push({ ax, az, bx, bz, half: g.d.ways.w[g.wayOf(e)] / 2 }); });
      for (const seed of [4242, 7, 99]) {
        const { cars, people, organiser } = layoutMeet({ site, from: 0, to: 6, cars: 9, seed }), all = [organiser, ...people];
        const boxes = cars.map((c) => ({ x: c.x, z: c.z, h: c.h, length: BODY_SPECS[c.body].length, width: BODY_SPECS[c.body].width }));
        const run = escapes(site, all, world({ cars: boxes, lanes })), routes = run.map((e) => e.route), ends = routes.map((r) => r.at(-1)!);
        ends.forEach((a, i) => ends.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z), `${site.street} ${seed} konce`).toBeGreaterThan(0.6)));
        // za běhu od sebe drží aspoň 0,8 m, i od těch, kdo ještě nevyběhli
        let tight = { gap: Infinity, who: '' };
        for (let t = 0; t < 30; t += 0.05) {
          const at = all.map((p, i) => runnerAt({ from: p, ...run[i] }, t));
          for (let i = 0; i < at.length; i++) for (let k = i + 1; k < at.length; k++) {
            const d = Math.hypot(at[i].x - at[k].x, at[i].z - at[k].z);
            if (d < tight.gap && (t > run[i].start || t > run[k].start)) tight = { gap: d, who: `lidé ${i} a ${k} v ${t.toFixed(1)} s` };
          }
        }
        expect(tight.gap, `${site.street} ${seed} ${tight.who}`).toBeGreaterThan(0.8);
        for (const e of run) expect(e.start, `${site.street} ${seed} čekání`).toBeLessThan(6);
        all.forEach((p, i) => {
          const route = routes[i], end = route.at(-1)!, who = `${site.street} ${seed} člověk ${i}`;
          expect(route.length, who).toBeGreaterThan(0);
          for (const [a, b] of legs(p, route)) for (const c of boxes) expect(hitsCar(c, a.x, a.z, b.x, b.z), who).toBe(false);
          for (const l of lanes) if (gap(l, p.x, p.z) > l.half + 0.5) expect(nearest(p, route, l), who).toBeGreaterThan(l.half - 0.5);
          expect(Math.hypot(end.x - site.x, end.z - site.z), who).toBeGreaterThan(20);
        });
      }
    });
  }

  it('zeď oběhne, a kdo stojí v ulici, ten z ní vyběhne', () => {
    const wall: FleeWall[] = [{ ax: -10, az: 5, bx: 10, bz: 5 }, { ax: 10, az: 5, bx: 10, bz: -5 }, { ax: -10, az: 5, bx: -10, bz: -5 }], p = { x: 0, z: 2 };
    const [route] = fleeRoutes({ x: 0, z: 0 }, [p], world({ walls: wall }));
    for (const l of wall) expect(nearest(p, route, l)).toBeGreaterThan(0.25);
    expect(Math.hypot(route.at(-1)!.x, route.at(-1)!.z)).toBeGreaterThan(50);
    const lane = { ax: -80, az: 0, bx: 80, bz: 0, half: 4 }, [out] = fleeRoutes({ x: 0, z: 0 }, [{ x: 0, z: 1 }], world({ lanes: [lane] }));
    expect(gap(lane, out.at(-1)!.x, out.at(-1)!.z)).toBeGreaterThan(lane.half);
  });

  it('komu hráč zavře cestu, ten vyběhne, jakmile hráč odejde', () => {
    // ohrada s mezerou 2 m, ve které hráč 2 s stojí
    const R = 26, pen: FleeWall[] = [{ ax: -R, az: -R, bx: R, bz: -R }, { ax: R, az: -R, bx: R, bz: R }, { ax: -R, az: R, bx: -R, bz: -R }, { ax: -R, az: R, bx: -1, bz: R }, { ax: 1, az: R, bx: R, bz: R }];
    const people = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 3 - 4.5, z: Math.floor(i / 4) * 3 - 3 })), run = (leaves: boolean) => {
      const out = new Map<number, Escape>();
      let t = 0, early = 0;
      const it = plan({ x: 0, z: 0 }, people, world({ walls: pen, now: () => t, me: () => { const z = leaves && t > 2 ? R + 30 : R; return { ax: leaves && t > 2 ? 40 : 0, az: z, bx: leaves && t > 2 ? 40 : 0, bz: z }; } }));
      for (; t < 14; t += 1 / 60) {
        const e = it.next().value;
        if (e?.route.length) out.set(e.who, e);
        if (t < 2) early = out.size;
      }
      return { out, early };
    };
    const { out, early } = run(true);
    expect(early).toBe(0);
    expect(out.size).toBe(people.length);
    for (const [who, e] of out) for (const [a, b] of legs(people[who], e.route)) expect(pen.some((w) => crosses(w, a.x, a.z, b.x, b.z))).toBe(false);
    expect(run(false).out.size).toBe(0);
  });

  preparedTest('člověk vedle hráče vyběhne na všech místech, i když ho hráč zprvu tísní', MEET_SITES.length, function* () {
    for (const site of MEET_SITES) {
      yield;
      const { cars, people, organiser } = layoutMeet({ site, from: 0, to: 6, cars: 12, seed: 4242 }), all = [organiser, ...people];
      const boxes = cars.map((c) => ({ x: c.x, z: c.z, h: c.h, length: BODY_SPECS[c.body].length, width: BODY_SPECS[c.body].width }));
      for (const who of [0, 4, 8]) if (all[who]) for (const a of [0, 2.1, 4.2]) {
        const x = all[who].x + Math.sin(a) * 0.7, z = all[who].z + Math.cos(a) * 0.7, ran = new Set<number>();
        let t = 0;
        const it = plan(site, all, world({ cars: boxes, now: () => t, me: () => { const d = Math.max(0, t - 1.5) * 1.5; return { ax: x + d, az: z, bx: x + d, bz: z }; } }));
        for (; t < 9 && ran.size < all.length; t += 1 / 60) { const e = it.next().value; if (e?.route.length) ran.add(e.who); }
        expect(ran.size, `${site.street} člověk ${who} úhel ${a}`).toBe(all.length);
      }
    }
  });

  it('ze všech stran zavřený zůstane, kde je', () => {
    const box: FleeCar[] = [0, 1, 2, 3].map((k) => ({ x: Math.sin((k * Math.PI) / 2) * 1.6, z: Math.cos((k * Math.PI) / 2) * 1.6, h: ((k + 1) * Math.PI) / 2, length: 5, width: 1.8 }));
    for (const [a, b] of legs({ x: 0, z: 0 }, fleeRoutes({ x: 0, z: 0 }, [{ x: 0, z: 0 }], world({ cars: box }))[0])) for (const c of box) expect(hitsCar(c, a.x, a.z, b.x, b.z)).toBe(false);
  });

  it('policejní vůz má ke každému srazu blízký příjezd, přednostně mimo záběr', () => {
    for (const site of MEET_SITES) {
      const find = (seen: (x: number, z: number) => boolean) => { const it = patrolStarts(g, site, 4242, seen); for (;;) { const q = it.next(); if (q.done) return q.value; } };
      const all = find(() => false);
      expect(all.length, site.street).toBeGreaterThan(0);
      expect(all[0].length, site.street).toBeLessThan(600);
      if (all.length > 1 && all[1].score < all[0].score + 200) expect(find((x, z) => x === all[0].x && z === all[0].z)[0], site.street).not.toEqual(all[0]);
    }
  });
});
