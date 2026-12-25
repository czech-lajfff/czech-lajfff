import { describe, expect, it } from 'vitest';
import { FOOTBALL, FootballSim, GOAL } from '../../src/sports/ball/footballSim';
import { PENALTY, PenaltySim } from '../../src/sports/ball/penaltySim';
import { JUGGLE, JugglingSim } from '../../src/sports/ball/jugglingSim';
import { FUTNET, FutnetSim } from '../../src/sports/ball/futnetSim';
import { integrateBall, NO_INPUT, toLocal, toWorld, type MatchBall } from '../../src/sports/ball/matchTypes';
import { closedReason, footballSizes, playableSport, type PlayConditions } from '../../src/sports/ball/pitchOffer';
import { formatClock } from '../../src/sports/ball/clock';

const DT = 1 / 60;
const ball = (): MatchBall => ({ p: { x: 0, y: 0.11, z: 0 }, v: { x: 0, y: 0, z: 0 }, dirty: false });
const fine: PlayConditions = { hour: 15, temp: 18, rain: 0, snow: 0, snowCover: 0, wind: 2, thunder: false, lit: true };
const football = (b: MatchBall, seed = 5, human = false) => new FootballSim(20, 36, 3, { goals: 5, seconds: null }, b, seed, human);

describe('malá kopaná', () => {
  it('zápas 3 na 3 dohraje do pěti gólů a stejné semínko dá stejný výsledek', () => {
    const play = () => {
      const b = ball(), sim = football(b);
      for (let i = 0; i < 60 * 2400 && sim.phase !== 'over'; i++) { integrateBall(b, DT, FOOTBALL.radius, FOOTBALL.restitution); b.dirty = false; sim.step(DT, NO_INPUT); }
      return sim;
    };
    const a = play(), b = play();
    expect(a.phase).toBe('over');
    expect(Math.max(...a.score)).toBe(5);
    expect(b.score).toEqual(a.score);
    expect(a.stats.completed[0] + a.stats.completed[1]).toBeGreaterThan(5);
  });

  const strike = (x: number, z: number, vx: number, vy: number, vz: number, dt = DT) => {
    const b = ball(), sim = football(b);
    sim.phase = 'play';
    for (const a of sim.athletes) { a.x = 9; a.z = 0; }
    b.p = { x, y: 0.3, z }; b.v = { x: vx, y: vy, z: vz };
    sim.lastSide = 0;
    for (let i = 0; i < 90 && sim.phase === 'play'; i++) { integrateBall(b, dt, FOOTBALL.radius, FOOTBALL.restitution); b.dirty = false; for (const a of sim.athletes) { a.x = 9; a.z = 0; } sim.step(dt, NO_INPUT); }
    return sim;
  };
  it('gól platí jen mezi tyčemi a pod břevnem, i při dlouhém snímku', () => {
    for (const dt of [DT, 0.05]) {
      expect(strike(0.3, 14, 0, 0.5, 22, dt).score).toEqual([1, 0]);
      expect(strike(GOAL.half + 1.2, 14, 0, 0.5, 22, dt).score).toEqual([0, 0]);
      expect(strike(0.3, 14, 0, 12, 22, dt).score).toEqual([0, 0]);
    }
  });
  it('po gólu rozehrává soupeř, míč za čárou znamená roh, od brány nebo aut', () => {
    expect(strike(0, 14, 0, 0.5, 22).restart.side).toBe(1);
    expect(strike(4, 14, 0, 0.5, 22).restart).toMatchObject({ kind: 'goalkick', side: 1 });
    expect(strike(4, -14, 0, 0.5, -22).restart).toMatchObject({ kind: 'corner', side: 1 });
    expect(strike(8, 5, 15, 0.5, 0).restart).toMatchObject({ kind: 'kickin', side: 1 });
  });
  it('člověk s míčem vystřelí podržením klávesy tam, kam se dívá', () => {
    const b = ball(), sim = football(b, 3, true), me = sim.human!;
    sim.phase = 'play'; me.x = 0; me.z = 8; b.p = { x: 0, y: 0.11, z: 8.4 };
    sim.owner = me;
    sim.step(DT, { primary: true, secondary: false, power: 0.7, aim: 0 });
    expect(sim.owner).toBeNull();
    expect(b.v.z).toBeGreaterThan(15);
    expect(me.gesture).toBe('kick');
  });
});

describe('nohejbal', () => {
  const run = (per: 2 | 3, seed: number) => {
    const b = ball(), sim = new FutnetSim(9, 18, per, b, seed, false);
    for (let i = 0; i < 60 * 3600 && sim.phase !== 'over'; i++) {
      const vy = b.v.y;
      integrateBall(b, DT, FUTNET.radius, FUTNET.restitution);
      if (b.v.y > vy) { b.v.x *= 0.78; b.v.z *= 0.78; }
      b.dirty = false; sim.step(DT, NO_INPUT);
      expect(sim.touches).toBeLessThanOrEqual(3);
    }
    return sim;
  };
  it('dvojice i trojice dohrají zápas na dva vítězné sety', () => {
    for (const per of [2, 3] as const) {
      const sim = run(per, 7);
      expect(Math.max(...sim.sets)).toBe(2);
      expect(sim.stats.touches / sim.stats.rallies).toBeGreaterThan(3);
    }
  });
  it('podání mimo pole podání je bod soupeře a ten pak podává', () => {
    const b = ball(), sim = new FutnetSim(9, 18, 2, b, 1, true), me = sim.human!;
    me.z = -9.5; me.heading = 0;
    sim.step(DT, NO_INPUT);
    // Prudký míč rovně dopadne až za čáru podání (2,55 m od zadní čáry).
    sim.step(DT, { primary: true, secondary: false, power: 0.6, aim: 0 });
    expect(sim.phase).toBe('rally');
    b.v = { x: 0, y: 5.5, z: 15 };
    for (let i = 0; i < 200 && sim.phase === 'rally'; i++) {
      for (const a of sim.athletes) if (a.side === 1) { a.x = 4; a.z = 1; }
      integrateBall(b, DT, FUTNET.radius, FUTNET.restitution); b.dirty = false; sim.step(DT, NO_INPUT);
    }
    expect(sim.lastFault).toBe('serve');
    expect(sim.points).toEqual([0, 1]);
    expect(sim.server).toBe(1);
  });
});

describe('nabídka hřišť', () => {
  const p = { sport: 'soccer', x: 10, z: 20, h: 0.7, length: 40, width: 20 } as const;
  it('převádí místní souřadnice tam i zpět', () => {
    const w = toWorld(p, 3, -5), q = toLocal(p, w.x, w.z);
    expect(q.x).toBeCloseTo(3); expect(q.z).toBeCloseTo(-5);
  });
  it('hraje se jen na hřištích z ověřeného seznamu a ve vhodných podmínkách', () => {
    expect(playableSport(486583409, p)).toBe('football');
    expect(playableSport(1, p)).toBeNull();
    expect(playableSport(486583409, { ...p, length: 100 })).toBeNull();
    expect(playableSport(935447232, { ...p, sport: 'futnet', length: 18, width: 9 })).toBe('futnet');
    expect(footballSizes(p)).toEqual([3, 6]); expect(footballSizes({ ...p, length: 27 })).toEqual([3]);
    expect(closedReason('football', fine)).toBeNull();
    expect(closedReason('football', { ...fine, hour: 23 })).toBe('hours');
    expect(closedReason('football', { ...fine, snowCover: 0.3 })).toBe('weather');
    expect(closedReason('futnet', { ...fine, wind: 12 })).toBe('weather');
    expect(closedReason('football', { ...fine, lit: false })).toBe('dark');
  });
  it('čas ukazuje jako minuty a sekundy', () => { expect(formatClock(65.2)).toBe('1:06'); expect(formatClock(-3)).toBe('0:00'); });
});

describe('penalty', () => {
  const series = (seed: number, power: number, aim: number) => {
    const b = ball(), sim = new PenaltySim(20, 36, b, seed);
    for (let i = 0; i < 60 * 60 && sim.phase !== 'over'; i++) {
      integrateBall(b, DT, FOOTBALL.radius, FOOTBALL.restitution); b.dirty = false;
      sim.step(DT, { ...NO_INPUT, primary: sim.canShoot, power, aim: aim * (sim.taken % 2 ? 1 : -1) });
    }
    return sim;
  };
  it('série má pět kopů, dobře mířené většinou padnou, brankář ale něco chytí', () => {
    let goals = 0, misses = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = series(seed, 0.5, 0.2);
      expect(sim.phase).toBe('over');
      expect(sim.taken).toBe(PENALTY.kicks);
      goals += sim.score[0]; misses += sim.score[1];
    }
    expect(goals).toBeGreaterThan(misses);
    expect(misses).toBeGreaterThan(20);
  });
  it('slabou střelu na střed brankář chytí častěji než mířenou k tyči', () => {
    let weak = 0, good = 0;
    for (let seed = 1; seed <= 40; seed++) { weak += series(seed, 0, 0).score[0]; good += series(seed, 0.5, 0.2).score[0]; }
    expect(weak).toBeLessThan(good);
  });
  it('plná síla k tyči mine bránu častěji než střední', () => {
    let hard = 0, medium = 0;
    for (let seed = 1; seed <= 60; seed++) { hard += series(seed, 1, 0.2).score[0]; medium += series(seed, 0.6, 0.2).score[0]; }
    expect(hard).toBeLessThan(medium);
    expect(hard).toBeGreaterThan(0);
  });
});

describe('žonglování', () => {
  /** Hráč běží pod míč a hraje ho ve výšce `at`; po `limit` dotecích přestane. */
  const play = (seed: number, at: number, limit: number) => {
    const b = ball(), sim = new JugglingSim(20, 36, b, seed), me = sim.human!;
    for (let i = 0; i < 60 * 120 && sim.phase !== 'over'; i++) {
      integrateBall(b, DT, FOOTBALL.radius, FOOTBALL.restitution); b.dirty = false;
      const to = sim.landing;
      if (to) { const dx = to.x - me.x, dz = to.z - JUGGLE.ahead - me.z, d = Math.hypot(dx, dz), go = Math.min(d, 3 * DT); if (d > 0) { me.x += dx / d * go; me.z += dz / d * go; } }
      const hit = sim.score[0] < limit && (sim.phase === 'restart' || (sim.ready === 'foot' && b.p.y < at));
      sim.step(DT, { ...NO_INPUT, primary: hit });
    }
    return sim;
  };
  it('přesné doteky míč udrží, po vynechání spadne a řada končí', () => {
    const sim = play(3, 0.68, 25);
    expect(sim.score[0]).toBe(25);
    expect(sim.phase).toBe('over');
  });
  it('dotek na kraji pásma míč rozhodí víc než přesný', () => {
    const drift = (at: number) => { let sum = 0; for (let s = 1; s <= 20; s++) { const sim = play(s, at, 6); sum += Math.hypot(sim.human!.x, sim.human!.z + JUGGLE.ahead); } return sum; };
    expect(drift(0.3)).toBeGreaterThan(drift(0.68));
  });
  it('míč na zemi ani nad hlavou nejde zahrát, prázdný kop řadu nezvýší', () => {
    const b = ball(), sim = new JugglingSim(20, 36, b, 1);
    sim.step(DT, { ...NO_INPUT, primary: true });
    expect(sim.score[0]).toBe(1);
    b.p.y = 3; b.v.y = -1;
    for (let i = 0; i < 30; i++) sim.step(DT, NO_INPUT);
    expect(sim.ready).toBeNull();
    sim.step(DT, { ...NO_INPUT, primary: true });
    expect(sim.score[0]).toBe(1);
  });
});
