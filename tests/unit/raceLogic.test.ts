import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { mulberry32 } from '../../src/core/util';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { generateRoute, type RaceKind } from '../../src/racing/raceRoutes';
import { RaceTrack } from '../../src/racing/raceTrack';
import { advanceRace, checkpointAt, checkpointCount, lapOf, newRace, placeOf } from '../../src/racing/raceLogic';
import { driveRival, newRival, TOP_SPEED, type Obstacle, type Persona, type Rival } from '../../src/racing/raceDriver';

const g = new RoadGraph(readRoads('public/data/roads.bin'));
const track = (kind: RaceKind, site = 2, seed = 1) => new RaceTrack(g, generateRoute(g, { kind, x: MEET_SITES[site].x, z: MEET_SITES[site].z, seed })!);
const sprint = track('sprint'), circuit = track('circuit'), drag = track('drag');
const dry = { wet: 0, snow: 0 }, DT = 1 / 30;
const calm = () => 1; // bez chyb

function solo(tr: RaceTrack, persona: Persona = 'steady', skill = 0.85, surface = dry, rnd: () => number = calm) {
  const r = newRival(tr, BODY_SPECS.coupe, persona, skill, tr.left[0], 0, surface), st = newRace(['r']);
  let events: string[] = [], top = 0;
  for (let t = 0; t < 1200 && st.phase !== 'over'; t += DT) {
    if (st.phase === 'running') { const e = driveRival(r, tr, { dt: DT, obstacles: [], surface, redAhead: Infinity, rnd }); if (e) events.push(e); }
    if (r.state === 'crashed' && r.v === 0) break;
    top = Math.max(top, r.v);
    for (const e of advanceRace(st, tr, DT, () => tr.at(r.s, r.lat))) if (e.type !== 'go') events.push(e.type);
  }
  return { r, st, events, top };
}

describe('dráha závodu', () => {
  it('poloha na dráze a zpět sedí i s příčnou odchylkou', () => {
    for (const tr of [sprint, circuit, drag]) for (let s = 20; s < tr.length - 20; s += 37) {
      const k = Math.abs(tr.bend[tr.index(s)]);
      if (k > 0.02) continue;
      const p = tr.at(s, 2), q = tr.project(p.x, p.z, s + 15);
      expect(Math.abs(q.s - s)).toBeLessThan(1);
      expect(q.lat).toBeCloseTo(2, 0);
    }
  });

  it('kladná odchylka je vpravo ve směru jízdy', () => {
    const c = drag.at(100), p = drag.at(100, 3);
    // vpravo od směru (sin h, cos h) je (−cos h, sin h)
    expect(p.x - c.x).toBeCloseTo(-3 * Math.cos(c.h), 3);
    expect(p.z - c.z).toBeCloseTo(3 * Math.sin(c.h), 3);
  });
});

describe('průběh závodu', () => {
  it('sprint, okruh i rozjezd jdou dojet a body se počítají popořadě', () => {
    for (const tr of [sprint, circuit, drag]) {
      const { st, events } = solo(tr);
      expect(st.racers[0].done).not.toBeNull();
      expect(events.filter((e) => e !== 'finish')).toHaveLength(checkpointCount(tr) - 1);
      expect(events.at(-1)).toBe('finish');
    }
    expect(solo(circuit).events.filter((e) => e === 'lap')).toHaveLength(circuit.laps - 1);
  });

  it('vynechaný kontrolní bod nejde přeskočit a jízda mimo trasu skončí vzdáním', () => {
    const st = newRace(['a']);
    advanceRace(st, sprint, 3.1, () => sprint.at(0));
    const far = sprint.at(sprint.length);
    for (let t = 0; t < 20; t += 0.5) advanceRace(st, sprint, 0.5, () => far);
    expect(st.racers[0].next).toBe(0);
    expect(st.racers[0].done).toBeNull();
    for (let t = 0; t < 10; t += 0.5) advanceRace(st, sprint, 0.5, () => far);
    expect(st.racers[0].out).toBe(true);
    expect(st.phase).toBe('over');
  });

  it('první průjezd startem okruhu není dojezd', () => {
    const st = newRace(['a']);
    advanceRace(st, circuit, 3.1, () => circuit.at(0));
    advanceRace(st, circuit, 0.1, () => circuit.at(1));
    expect(st.racers[0].next).toBe(0);
    expect(lapOf(circuit, st.racers[0])).toBe(1);
  });

  it('pořadí: cíl podle času, pak dráha, nakonec odstoupení', () => {
    const st = newRace(['a', 'b', 'c', 'd']);
    Object.assign(st.racers[0], { s: 900 });
    Object.assign(st.racers[1], { s: 2000, done: 80 });
    Object.assign(st.racers[2], { s: 1500, out: true });
    Object.assign(st.racers[3], { s: 2000, done: 75 });
    expect(['d', 'b', 'a', 'c'].map((id) => placeOf(st, id))).toEqual([1, 2, 3, 4]);
  });

  it('opuštěné auto ze závodu vypadne', () => {
    const st = newRace(['a', 'b']);
    advanceRace(st, drag, 3.1, (id) => (id === 'a' ? null : drag.at(0)));
    expect(st.racers.map((r) => r.out)).toEqual([true, false]);
  });

  it('kontrolní body druhého kola pokračují za prvním', () => {
    expect(checkpointAt(circuit, circuit.points.length).s).toBeGreaterThan(circuit.length);
  });
});

describe('řidič soupeře', () => {
  it('bez chyb dojede bez nárazu a nepřekročí fyzikální meze', () => {
    for (const p of ['careful', 'steady', 'risky'] as Persona[]) for (const tr of [sprint, circuit]) {
      const { events, top } = solo(tr, p, 0.93);
      expect(events).not.toContain('crash');
      expect(events).not.toContain('hit');
      expect(top).toBeLessThanOrEqual(TOP_SPEED);
    }
  });

  it('lepší soupeř je rychlejší, na mokru a sněhu jedou všichni pomaleji', () => {
    const slow = solo(sprint, 'steady', 0.72).st.racers[0].done!, fast = solo(sprint, 'steady', 0.93).st.racers[0].done!;
    expect(fast).toBeLessThan(slow);
    const wet = solo(sprint, 'steady', 0.93, { wet: 1, snow: 0 }).st.racers[0].done!;
    const snow = solo(sprint, 'steady', 0.93, { wet: 1, snow: 1 }).st.racers[0].done!;
    expect(wet).toBeGreaterThan(fast);
    expect(snow).toBeGreaterThan(wet);
  });

  const lone = (over: Partial<Rival> = {}) => Object.assign(newRival(drag, BODY_SPECS.sedan, 'steady', 0.85, 0, 0, dry), over);
  const box = (o: Partial<Obstacle>): Obstacle => ({ along: 60, lat: 0, v: 0, latV: 0, half: 2.3, halfW: 0.9, ...o });

  it('objede pomalé auto a nenarazí', () => {
    const r = lone({ v: 25, s: 5 });
    let q = r.s + 70, hit = false;
    for (let t = 0; t < 8; t += DT) {
      q += 8 * DT;
      hit ||= driveRival(r, drag, { dt: DT, obstacles: [box({ along: q - r.s, v: 8 })], surface: dry, redAhead: Infinity, rnd: calm }) !== null;
    }
    expect(hit).toBe(false);
    expect(r.s).toBeGreaterThan(q);
  });

  it('před zataraseným směrem zastaví', () => {
    const r = lone({ v: 20, s: 5 }), wall = r.s + 90;
    for (let t = 0; t < 15; t += DT) {
      const obs = [-9, -6, -3, 0, 3, 6, 9].map((lat) => box({ along: wall - r.s, lat, halfW: 1.4 }));
      expect(driveRival(r, drag, { dt: DT, obstacles: obs, surface: dry, redAhead: Infinity, rnd: calm })).toBeNull();
    }
    expect(r.v).toBeLessThan(0.6);
    expect(r.s).toBeLessThan(wall);
  });

  it('prudký náraz auto vyřadí, ťuknutí jen zdrží', () => {
    const hard = lone({ v: 25 });
    expect(driveRival(hard, drag, { dt: DT, obstacles: [box({ along: 4 })], surface: dry, redAhead: Infinity, rnd: calm })).toBe('crash');
    expect(hard.state).toBe('crashed');
    const soft = lone({ v: 6 });
    expect(driveRival(soft, drag, { dt: DT, obstacles: [box({ along: 4 })], surface: dry, redAhead: Infinity, rnd: calm })).toBe('hit');
    for (let t = 0; t < 2; t += DT) driveRival(soft, drag, { dt: DT, obstacles: [], surface: dry, redAhead: Infinity, rnd: calm });
    expect(soft.state).toBe('racing');
  });

  it('z místa těsně za vrakem couvne a objede ho', () => {
    const r = lone({ s: 60 }), wreck = r.s + 4.6;
    let low = r.s;
    for (let t = 0; t < 25; t += DT) {
      expect(driveRival(r, drag, { dt: DT, obstacles: [box({ along: wreck - r.s })], surface: dry, redAhead: Infinity, rnd: calm })).toBeNull();
      low = Math.min(low, r.s);
    }
    expect(low).toBeLessThan(59);
    expect(r.s).toBeGreaterThan(wreck + 20);
  });

  it('dvěma vraky přes ulici se krokem protáhne těsnou mezerou', () => {
    const r = Object.assign(newRival(drag, BODY_SPECS.sedan, 'steady', 0.87, drag.right[drag.index(60)], 60, dry), { v: 15 });
    const w = BODY_SPECS.sedan.width / 2, edge = drag.right[drag.index(100)];
    // vedle vraku zbývá u kraje 30 cm, druhá strana je zavřená
    const near = edge - 2 * w - 0.3, wreck = 100;
    let fast = 0;
    for (let t = 0; t < 40; t += DT) {
      const obstacles = [near, near - 2 * w - 0.2, near - 4 * w - 0.4, near - 6 * w - 0.6].map((lat) => box({ along: wreck - r.s, lat, halfW: w }));
      expect(driveRival(r, drag, { dt: DT, obstacles, surface: dry, redAhead: Infinity, rnd: calm })).toBeNull();
      if (Math.abs(wreck - r.s) < 2) fast = Math.max(fast, r.v);
    }
    expect(r.s).toBeGreaterThan(wreck + 20);
    expect(fast).toBeLessThan(6);
  });

  it('kolem stojícího člověka se těsnou mezerou neprotahuje, počká', () => {
    const r = Object.assign(newRival(drag, BODY_SPECS.sedan, 'steady', 0.87, drag.right[drag.index(60)], 60, dry), { v: 15 });
    const w = BODY_SPECS.sedan.width / 2, near = drag.right[drag.index(100)] - 2 * w - 0.3;
    let gap = Infinity;
    for (let t = 0; t < 30; t += DT) {
      const obstacles = [near, near - 2 * w - 0.2, near - 4 * w - 0.4, near - 6 * w - 0.6].map((lat, i) => ({ ...box({ along: 100 - r.s, lat, halfW: w }), who: i ? i : -1 }));
      expect(driveRival(r, drag, { dt: DT, obstacles, surface: dry, redAhead: Infinity, rnd: calm })).toBeNull();
      gap = Math.min(gap, 100 - r.s - 2.3 - r.spec.length / 2);
    }
    // občas couvne a hledá jinou cestu, k člověku se ale nepřiblíží
    expect(gap).toBeGreaterThan(0.8);
    expect(gap).toBeLessThan(3);
  });

  it('opatrný na červenou zpomalí víc než riskující', () => {
    const at = (persona: Persona) => {
      const r = Object.assign(newRival(drag, BODY_SPECS.sedan, persona, 0.85, 0, 0, dry), { v: 28 });
      for (let t = 0; t < 2; t += DT) driveRival(r, drag, { dt: DT, obstacles: [], surface: dry, redAhead: 40, rnd: calm });
      return r.v;
    };
    expect(at('careful')).toBeLessThan(at('risky') - 8);
  });

  preparedTest('riskující občas havaruje, opatrný výrazně méně', 1, function* () {
    const count = (p: Persona) => {
      let n = 0;
      for (let k = 1; k <= 40; k++) n += solo(circuit, p, 0.93, dry, mulberry32(k)).events.some((e) => e === 'crash' || e === 'hit') ? 1 : 0;
      return n;
    };
    const risky = count('risky');
    yield;
    const careful = count('careful');
    expect(risky).toBeGreaterThan(0);
    expect(risky).toBeLessThan(30);
    expect(careful).toBeLessThan(risky);
  });
});
