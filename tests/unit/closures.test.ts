// Uzavírky pro chodce: čistá geometrie a skutečná trať maratonu u startu a v Podolí (bez budov a bez prohlížeče).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blockClosed, courseBlocks, courseClear, crossingChainage, type CoursePoint } from '../../src/attractions/marathonWalk';
import { MARATHON_OFFICIAL_KM, marathonRunnerMinute } from '../../src/attractions/marathonLogic';
import { Closures, FLEE_PACE, KEEP_CLEAR, MAX_WATCHING, spanAt, type ClosedStrip } from '../../src/city/closures';
import type { Ped } from '../../src/city/Pedestrians';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import route from '../../src/data/marathonRoute.json';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

const STRIP: ClosedStrip = { ax: 0, az: 0, bx: 100, bz: 0, r: 4 };
const line = (...pts: number[]) => {
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  return { pts, cum, len: cum[cum.length - 1], bridge: false };
};

describe('uzavřené pásy', () => {
  it('pozná vnitřek, vyvede nejkratší cestou a po zrušení nic neplatí', () => {
    const c = new Closures();
    expect(c.open(50, 1, false)).toBe(true);
    c.set('trh', { strips: [STRIP] });
    expect(c.open(50, 1, false)).toBe(false);
    expect(c.open(50, 4.2, false)).toBe(true);
    const q = c.pushOut(50, 1, false, KEEP_CLEAR);
    expect(q.x).toBeCloseTo(50); expect(q.z).toBeCloseTo(4 + KEEP_CLEAR, 1);
    c.set('trh', null);
    expect(c.size).toBe(0);
    expect(c.open(50, 1, false)).toBe(true);
  });
  it('kruh kolem zásahu a mostovka nad cestou', () => {
    const c = new Closures();
    c.set('zásah', { strips: [{ ax: 0, az: 0, bx: 0, bz: 0, r: 12 }] });
    expect(c.open(8, 8, false)).toBe(false);
    expect(c.open(9, 9, false)).toBe(true);
    c.set('zásah', { strips: [{ ...STRIP, bridge: true }] });
    expect(c.open(50, 0, false)).toBe(true);
    expect(c.open(50, 0, true)).toBe(false);
  });
  it('z trasy napříč vyřízne jen uzavřený úsek, souběžnou nechá celou', () => {
    const c = new Closures();
    c.set('trh', { strips: [STRIP] });
    const across = c.cuts(line(50, -20, 50, 20));
    expect(across.spans).toHaveLength(1);
    expect(across.spans[0][0]).toBeGreaterThan(14); expect(across.spans[0][0]).toBeLessThan(16.5);
    expect(across.spans[0][1]).toBeGreaterThan(23.5); expect(across.spans[0][1]).toBeLessThan(26);
    expect(spanAt(across, 20)).not.toBeNull();
    expect(spanAt(across, 5)).toBeNull();
    expect(c.cuts(line(0, 5, 100, 5))).toEqual({ spans: [], near: true });
    expect(c.cuts(line(0, 30, 100, 30))).toEqual({ spans: [], near: false });
  });
  it('přes přechod pustí jen souhlas všech uzavírek, kterými vede', () => {
    const c = new Closures();
    let gap = false;
    c.set('závod', { strips: [STRIP], mayCross: () => gap });
    expect(c.mayCross(50, -6, 50, 6, false, 8)).toBe(false);
    expect(c.mayCross(50, 6, 60, 6, false, 8)).toBe(true);
    gap = true;
    expect(c.mayCross(50, -6, 50, 6, false, 8)).toBe(true);
    c.set('zásah', { strips: [{ ax: 50, az: 0, bx: 50, bz: 0, r: 2 }] });
    expect(c.mayCross(50, -6, 50, 6, false, 8)).toBe(false);
  });
});

const graph = new RoadGraph(readRoads());
const course: CoursePoint[] = [];
for (const [edge, dm] of route.samples as [number, number][]) {
  const p = graph.pointAt(edge, dm / 10), last = course[course.length - 1];
  course.push({ x: p.x, z: p.z, edge, s: last ? last.s + Math.hypot(p.x - last.x, p.z - last.z) : 0, km: 0 });
}
const length = course[course.length - 1].s;
for (const p of course) p.km = (p.s / length) * MARATHON_OFFICIAL_KM;
const blocks = courseBlocks(course, graph);

describe('trať maratonu', () => {
  it('úseky pokrývají celou trať a zavřou se před prvním běžcem', () => {
    expect(blocks.reduce((n, b) => n + b.strips.length, 0)).toBe(course.length); // i s řazením před startem
    for (const b of blocks) {
      expect(blockClosed(b, marathonRunnerMinute(b.from, 0) - 11)).toBe(false);
      expect(blockClosed(b, marathonRunnerMinute(b.from, 0) - 9)).toBe(true);
      expect(blockClosed(b, marathonRunnerMinute(b.to, 1) + 4)).toBe(true);
      expect(blockClosed(b, marathonRunnerMinute(b.to, 1) + 6)).toBe(false);
    }
  });
  it('přechází se jen v mezeře mezi běžci', () => {
    const b = blocks[40], t = b.strips[5], s = crossingChainage(b, t.ax, t.az), km = (s / length) * MARATHON_OFFICIAL_KM;
    expect(s).toBeCloseTo(b.start[5], 3);
    const first = marathonRunnerMinute(km, 0), last = marathonRunnerMinute(km, 1), mid = (first + last) / 2;
    expect(courseClear(s, length, first - 5, 10, [], 0)).toBe(true);
    expect(courseClear(s, length, first - 0.1, 10, [], 120)).toBe(true);
    expect(courseClear(s, length, first - 0.1, 10, [], 0)).toBe(false);
    expect(courseClear(s, length, mid, 10, [s - 15], 120)).toBe(false);
    expect(courseClear(s, length, mid, 10, [s - 80, s + 5], 120)).toBe(true);
    expect(courseClear(s, length, mid, 10, [], 0)).toBe(false);
    // u plného startu jsou vidět jen běžci do 42 m, za nimi může být další
    expect(courseClear(s, length, mid, 10, [], 20)).toBe(false);
    expect(courseClear(s, length, last + 1, 10, [], 0)).toBe(true);
    // řazení před startovní čárou
    const go = marathonRunnerMinute(0, 0), gone = marathonRunnerMinute(0, 1) + 1;
    expect(courseClear(-20, length, go - 0.05, 10, [0, 0], 100)).toBe(false);
    expect(courseClear(-20, length, go + 1, 10, [30, 60], 100)).toBe(true);
    expect(courseClear(-20, length, go + 1, 10, [], 0)).toBe(false);
    expect(courseClear(-20, length, gone, 10, [], 0)).toBe(true);
  });
});

const SIGNALS = prepareSignals(graph.d), TILES = crossingTiles(graph.d);
const DT = 0.1, PLACES = [['start na Staroměstském náměstí', 0.15], ['Podolí', 21.4]] as const;

function place(km: number) {
  const at = course.find((p) => p.km >= km)!, { peds, inner } = pedRig(at.x, at.z, { hour: 9 });
  const crossings = new CrossingIndex(graph, SIGNALS.carDegree, SIGNALS.stops, TILES);
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  const tx = Math.floor(at.x / 500), tz = Math.floor(at.z / 500);
  for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
    const tile = decodeTile(readFileSync(`public/data/world/t_${i}_${j}.bin`));
    crossings.ensureTile(`${i},${j}`); peds.addChunk(`${i},${j}`, tile.roads, tile.areas);
  }
  const state = { gap: false }, minute = marathonRunnerMinute(km, 0.3);
  const near = blocks.filter((b) => blockClosed(b, minute) && b.strips.some((t) => Math.hypot(t.ax - at.x, t.az - at.z) < 600));
  // vlastní měřítko: stejná trať bez ohledu na to, jestli je právě vyhlášená
  const ruler = new Closures();
  for (const b of near) ruler.set(b.id, { strips: b.strips });
  const inside = () => peds.list.filter((p) => !ruler.open(p.x, p.z, p.path.bridge));
  return {
    peds, state, inside,
    close: () => { for (const b of near) peds.closures.set(b.id, { strips: b.strips, mayCross: () => state.gap }); },
    open: () => { for (const b of near) peds.closures.set(b.id, null); },
    crosses: (p: Ped) => !!p.xing && !ruler.openLine(p.xing.pts[2], p.xing.pts[3], p.xing.pts[4], p.xing.pts[5], p.path.bridge),
    run: (seconds: number, each?: () => void) => { for (let i = 0; i < seconds / DT; i++) { peds.update(DT); each?.(); } },
  };
}

describe('chodci u trati', () => {
  it.each(PLACES)('%s: na uzavřené trati nikdo nestojí a po závodě se vše vrátí', (name, km) => {
    const w = place(km);
    let before = 0;
    w.run(60, () => { before = Math.max(before, w.inside().length); });
    const count = w.peds.list.length;
    expect(before, 'bez uzavírky lidé na trať vcházejí').toBeGreaterThan(0);

    w.close();
    const last = new Map(w.peds.list.map((p) => [p, { x: p.x, z: p.z, aside: false }]));
    let fastest = 0;
    w.run(60, () => {
      for (const p of w.peds.list) {
        const q = last.get(p);
        // na ostrém lomu trasy se chodec posune i bez uzavírky, tady jde jen o ty, které vede ona
        if (q?.aside && p.aside) fastest = Math.max(fastest, Math.hypot(p.x - q.x, p.z - q.z) / DT);
        last.set(p, { x: p.x, z: p.z, aside: !!p.aside });
      }
    });

    let worst = 0, queue = 0, entered = 0, apart = 0;
    const walking = new Set(w.peds.list.filter((p) => p.xing?.walking));
    let t = 0;
    w.run(140, () => {
      t += DT;
      const inside = w.inside().filter((p) => !walking.has(p));
      worst = Math.max(worst, inside.length);
      const waiting = new Map<unknown, number>();
      for (const p of w.peds.list) {
        if (p.xing?.walking && w.crosses(p) && !walking.has(p)) entered++;
        if (p.xing && !p.xing.walking && w.crosses(p)) waiting.set(p.xing.c, (waiting.get(p.xing.c) ?? 0) + 1);
        if (p.aside && p.group) for (const m of p.group.members) apart = Math.max(apart, Math.hypot(m.x - p.x, m.z - p.z));
      }
      // kdo čekal už před uzavřením, vzdá to nejpozději po 75 s
      if (t > 20) queue = Math.max(queue, ...waiting.values());
    });
    const aside = w.peds.list.filter((p) => p.aside).length, after = w.peds.list.length;

    w.open();
    let back = 0;
    w.run(90, () => { back = Math.max(back, w.inside().length); });
    const left = w.peds.list.filter((p) => p.aside).length;
    if (process.env.CLOSURE_LOG) console.log(name, { before, count, fastest, worst, queue, entered, apart, aside, after, back, left });
    expect(fastest, 'nikdo neskočí').toBeLessThan(2);
    expect(worst, 'lidé na uzavřené trati').toBe(0);
    expect(entered, 'přecházení bez mezery').toBe(0);
    expect(queue, 'čekající u jednoho přechodu').toBeLessThanOrEqual(MAX_WATCHING);
    expect(apart, 'skupina pohromadě').toBeLessThan(6);
    expect(after, 'lidé ve městě zůstanou').toBeGreaterThan(count * 0.5);
    expect(left).toBe(0);
    expect(back).toBeGreaterThan(0);
  }, 60_000);

  it('z dlouhé pěší ulice lidé ustoupí ke straně i se skupinou a po otevření jdou dál', () => {
    const { peds } = pedRig(0, 0, { hour: 14 });
    peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
    const run = (n: number, each?: () => void) => { for (let i = 0; i < n / DT; i++) { peds.update(DT); each?.(); } };
    run(60);
    const strip: ClosedStrip = { ax: -60, az: -40, bx: 60, bz: -40, r: 4 }, count = peds.list.length;
    const groups = new Set(peds.list.map((p) => p.group).filter((g) => g !== undefined)), sizes = [...groups].map((g) => [g, g.members.length] as const);
    peds.closures.set('trh', { strips: [strip] });
    const last = new Map<Ped, { x: number; z: number }>();
    let fastest = 0, apart = 0;
    run(20, () => {
      for (const p of peds.list) {
        const q = last.get(p);
        // na konci ulice se chodec otočí na místě, to s uzavírkou nesouvisí
        if (q && (p.aside || (p.s > 1 && p.s < p.path.len - 1))) fastest = Math.max(fastest, Math.hypot(p.x - q.x, p.z - q.z) / DT);
        last.set(p, { x: p.x, z: p.z });
        if (p.aside && p.group) for (const m of p.group.members) apart = Math.max(apart, Math.hypot(m.x - p.x, m.z - p.z));
      }
    });
    const aside = peds.list.filter((p) => p.aside && Math.hypot(p.vx, p.vz) < 0.05);
    const inside = peds.list.filter((p) => !peds.closures.open(p.x, p.z, false));
    let closest = Infinity;
    aside.forEach((p, i) => { for (const q of aside.slice(0, i)) closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z)); });
    if (process.env.CLOSURE_LOG) console.log('ulice', { count, now: peds.list.length, aside: aside.length, inside: inside.map((p) => [p.x, p.z, p.s, p.state, !!p.aside]), groups: sizes.length, fastest, apart, closest });
    expect(aside.length).toBeGreaterThan(3);
    expect(inside).toHaveLength(0);
    expect(sizes.length).toBeGreaterThan(0);
    for (const [g, n] of sizes) if (g.members.some((m) => peds.list.includes(m))) expect(g.members.length).toBe(n);
    expect(fastest).toBeLessThan(4.5);
    expect(apart).toBeLessThan(6);
    expect(closest, 'nikdo nestojí v druhém').toBeGreaterThan(0.45);
    peds.closures.set('trh', null);
    run(20);
    expect(peds.list.some((p) => p.aside)).toBe(false);
    expect(peds.list.every((p) => Math.abs(p.z + 40) < 3)).toBe(true);
  }, 30_000);

  it('soupeř z rvačky v uzavírce nezmizí, ani když se hráč dívá jinam', () => {
    const { ctx, peds, inner } = pedRig(0, 0, { hour: 14 });
    peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
    for (let i = 0; i < 60 / DT; i++) peds.update(DT);
    const target = peds.list.find((p) => Math.abs(p.x) < 50 && p.kind === 'adult' && !p.dog && !p.group)!;
    ctx.player.pos.set(target.x, 0, target.z + 1.2);
    ctx.camera.position.set(target.x, 2, target.z + 4); ctx.camera.rotation.y = Math.PI; // zády k ulici
    Object.assign(ctx, { canTravel: true });
    Object.assign(ctx.settings, { streetFights: true });
    Object.assign(inner, { fight: { id: 'zkouška', target, role: 'initiator', temper: 'yield', stamina: 1, mode: 'active',
      nextPlayerStrikeAt: 0, nextOpponentStrikeAt: Infinity, guardUntil: 0, downUntil: 0, reported: true } });
    peds.closures.set('trh', { strips: [{ ax: -60, az: -40, bx: 60, bz: -40, r: 6 }] });
    const others = peds.list.filter((p) => p !== target && !peds.closures.open(p.x, p.z, false)).length;
    for (let i = 0; i < 5 / DT; i++) peds.update(DT);
    expect(others).toBeGreaterThan(0);
    expect((inner as unknown as { fight: unknown }).fight).not.toBeNull();
    expect(peds.list).toContain(target);
  }, 30_000);

  it('kdo od uzavírky uteče, doběhne na trasu bez skoku', () => {
    const { peds, inner } = pedRig(0, 0, { hour: 14 });
    peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
    for (let i = 0; i < 60 / DT; i++) peds.update(DT);
    peds.closures.set('trh', { strips: [{ ax: -60, az: -40, bx: 60, bz: -40, r: 6 }] });
    for (let i = 0; i < 20 / DT; i++) peds.update(DT);
    const fled = peds.list.filter((p) => p.aside);
    expect(fled.filter((p) => Math.abs(p.z + 40) > 4).length, 'stranou dál než 4 m').toBeGreaterThan(3);
    for (const p of fled) p.reaction = { kind: 'flee', until: inner.now + 6, sourceX: p.x, sourceZ: p.z, flightDir: p.seed % 2 ? 1 : -1 } as Ped['reaction'];
    let fastest = 0;
    const last = new Map(fled.map((p) => [p, { x: p.x, z: p.z, s: p.s }]));
    for (let i = 0; i < 4 / DT; i++) {
      peds.update(DT);
      for (const p of fled) {
        if (!peds.list.includes(p)) continue;
        const q = last.get(p)!;
        // na konci ulice se utíkající otočí na místě, to s uzavírkou nesouvisí
        if (p.s > 1 && p.s < p.path.len - 1) fastest = Math.max(fastest, Math.hypot(p.x - q.x, p.z - q.z) / DT);
        last.set(p, { x: p.x, z: p.z, s: p.s });
      }
    }
    if (process.env.CLOSURE_LOG) console.log('útěk', { fled: fled.length, fastest, aside: fled.filter((p) => p.aside).length });
    expect(fled.some((p) => p.aside)).toBe(false);
    // člen skupiny dohání utíkajícího vedoucího (followStep) a zároveň se řadí na své místo, rychleji nikdo
    expect(fastest).toBeLessThan(Math.hypot(FLEE_PACE * 1.5 + 0.35, 3));
  }, 30_000);

  it('když se uzavírka rozšíří přes čekající, ustoupí dál', () => {
    const { peds } = pedRig(0, 0, { hour: 14 });
    peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
    for (let i = 0; i < 60 / DT; i++) peds.update(DT);
    peds.closures.set('trh', { strips: [{ ax: -60, az: -40, bx: 60, bz: -40, r: 4 }] });
    for (let i = 0; i < 20 / DT; i++) peds.update(DT);
    peds.closures.set('zásah', { strips: [{ ax: -60, az: -40, bx: 60, bz: -40, r: 7 }] });
    for (let i = 0; i < 15 / DT; i++) peds.update(DT);
    expect(peds.list.filter((p) => p.aside).length).toBeGreaterThan(3);
    expect(peds.list.filter((p) => !peds.closures.open(p.x, p.z, false))).toHaveLength(0);
  }, 30_000);

  it('zásah hned u kraje trati nikoho nezastaví na trati', () => {
    let entered = 0;
    for (const seed of [5, 21, 77]) {
      const { peds } = pedRig(0, 0, { hour: 14, seed });
      peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
      const inside = () => peds.list.filter((p) => !peds.closures.open(p.x, p.z, false));
      for (let i = 0; i < 60 / DT; i++) peds.update(DT);
      const done = peds.watchScene({ x: 5.5, y: 0, z: -40, radius: 4 });
      // trať široká 6 m vede ulicí napříč, zásah stojí 2,5 m od jejího kraje; zavírá se, až když na ní někdo je
      const strip: ClosedStrip = { ax: 0, az: -70, bx: 0, bz: -10, r: 3 };
      for (let i = 0; i < 60 / DT && !peds.list.some((p) => Math.abs(p.x) < 2.5); i++) peds.update(DT);
      peds.closures.set('trať', { strips: [strip] });
      entered += inside().length;
      for (let i = 0; i < 15 / DT; i++) peds.update(DT);
      let left = 0;
      for (let i = 0; i < 20 / DT; i++) { peds.update(DT); left = Math.max(left, inside().length); }
      expect(left, `semínko ${seed}: na trati zůstali lidé`).toBe(0);
      done();
    }
    expect(entered, 'při uzavření na trati někdo byl').toBeGreaterThan(0);
  }, 30_000);

  it('u kraje uzavírky se nezastaví víc než pět lidí', () => {
    const { peds } = pedRig(0, 0, { hour: 14, seed: 5 });
    peds.addChunk('0,0', [{ id: 1, t: 'pedestrian', w: 8, p: new Float32Array([-90, -40, 90, -40]) } as unknown as RoadRec], []);
    peds.closures.set('zásah', { strips: [{ ax: 0, az: -40, bx: 0, bz: -40, r: 12 }] });
    let most = 0;
    for (let i = 0; i < 180 / DT; i++) {
      peds.update(DT);
      for (const side of [-1, 1]) most = Math.max(most, peds.list.filter((p) => p.aside && p.x * side > 0).length);
      expect(peds.list.every((p) => peds.closures.open(p.x, p.z, false))).toBe(true);
    }
    if (process.env.CLOSURE_LOG) console.log('kraj', { most, count: peds.list.length });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(MAX_WATCHING);
  }, 30_000);

  it('v mezeře mezi běžci se u startu nebo v Podolí přechází', () => {
    let crossed = 0;
    for (const [, km] of PLACES) {
      const w = place(km);
      w.close();
      w.run(60);
      w.state.gap = true;
      const seen = new Set<Ped>();
      w.run(120, () => { for (const p of w.peds.list) if (p.xing?.walking && w.crosses(p)) seen.add(p); });
      crossed += seen.size;
    }
    expect(crossed).toBeGreaterThan(0);
  }, 60_000);
});
