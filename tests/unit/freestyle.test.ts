import { describe, expect, it } from 'vitest';
import { AIR_TRICK_TIME, SkateMotion, STEP, type SkateWorld } from '../../src/player/skateMotion';
import { COMBO_WINDOW, FlowReader, FreestyleCombo, type FlowSample } from '../../src/sports/freestyleLogic';

const base: FlowSample = { move: 'run', onGround: true, x: 0, y: 0, z: 0, speed: 5, floor: 0 };
const play = (samples: Partial<FlowSample>[]) => {
  const reader = new FlowReader();
  return samples.map(s => reader.sample({ ...base, ...s })).filter(r => r === 'bail' || r.length > 0).flat() as ('bail' | { trick: string; points: number })[];
};
const names = (samples: Partial<FlowSample>[]) => play(samples).map(r => r === 'bail' ? r : r.trick);

describe('kombo triků', () => {
  it('násobí různé triky, opakování má klesající hodnotu', () => {
    const c = new FreestyleCombo();
    c.add('vault', 80); c.add('gap', 200);
    expect(c.total).toBe(560);
    c.add('vault', 80);
    expect(c.points).toBe(320);
    expect(c.multiplier).toBe(2);
  });
  it('plynulý běh drží kombo celé okno, zastavení ho uzavře třikrát dřív', () => {
    const wait = (speed: number) => {
      const c = new FreestyleCombo();
      c.add('vault', 80);
      let s = 0;
      while (!c.tick(0.1, speed, false)) s += 0.1;
      return s;
    };
    expect(wait(5)).toBeCloseTo(COMBO_WINDOW, 0);
    expect(wait(0)).toBeLessThan(COMBO_WINDOW / 2.5);
  });
  it('během letu nebo výlezu čas stojí a po připsání je prázdné', () => {
    const c = new FreestyleCombo();
    c.add('climb', 50);
    expect(c.tick(60, 0, true)).toBeNull();
    expect(c.tick(60, 0, false)).toEqual({ points: 50, tricks: 1 });
    expect(c.active).toBe(false);
    expect(c.bank()).toBeNull();
  });
});

describe('čtení volného běhu', () => {
  it('přeskok zídky a výlez, v běhu za víc bodů', () => {
    expect(names([{}, { move: 'vault', onGround: false, y: 0.6 }, { move: 'vault', onGround: false, y: 0.9 }, { z: 2 }])).toEqual(['vault']);
    expect(play([{}, { move: 'climb', speed: 0 }, { y: 1, floor: 1 }])).toEqual([{ trick: 'climb', points: 80 }]);
    expect(play([{ speed: 0 }, { move: 'climb', speed: 0 }, { y: 1, floor: 1 }])).toEqual([{ trick: 'climb', points: 50 }]);
  });
  it('zachycení a vytažení na hranu', () => {
    expect(names([{}, { move: 'fall', onGround: false, y: 0.6 }, { move: 'hang', onGround: false, y: 0.7 },
      { move: 'climb', onGround: false, y: 0.8 }, { y: 2.4, floor: 2.4 }])).toEqual(['catch', 'pullup']);
  });
  it('mezera musí být hluboká a dlouhá; skok po rovině nic nedá', () => {
    const jump = (floor: number, z: number) => names([{}, { move: 'jump', onGround: false, y: 0.8, z: z / 2, floor }, { z, y: 0 }]);
    expect(jump(-3, 3)).toEqual(['gap']);
    expect(jump(0, 3)).toEqual([]);
    expect(jump(-3, 1)).toEqual([]);
  });
  it('seskok s kotoulem se počítá, tvrdý dopad kombo zahodí jednou', () => {
    const air = { move: 'fall', onGround: false, y: 2, floor: 0 } as const;
    expect(names([{ y: 3, floor: 3 }, air, { move: 'roll', y: 0 }])).toEqual(['drop', 'roll']);
    expect(names([{ y: 3, floor: 3 }, air, { move: 'hardLand', y: 0 }, { move: 'hardLand', y: 0 }])).toEqual(['bail']);
  });
  it('přemístění není skok', () => {
    expect(names([{}, { x: 80, y: 3 }, { x: 80, y: 3 }])).toEqual([]);
  });
});

describe('triky ve vzduchu', () => {
  const flat: SkateWorld = { ground: () => ({ y: 0, water: false }), blocked: () => false, edges: () => [] };
  const idle = { push: false, brake: false, jump: false, steer: 0 };
  const ride = (at: number) => {
    const m = new SkateMotion(0, 0, 0, 0);
    m.speed = 4;
    let landed: string[] = [];
    for (let i = 0; i < 60; i++) {
      m.step({ ...idle, jump: i === 0, trick: i === at ? 'kickflip' : null }, flat);
      if (m.lastAward) landed = [...m.tricks];
    }
    return { m, landed };
  };
  it('dotočený kickflip se připíše s ollie', () => {
    const { m, landed } = ride(3);
    expect(landed).toEqual(['ollie', 'kickflip']);
    expect(m.total).toBe(500);
  });
  it('pozdě začatý trik skončí pádem', () => {
    const { m, landed } = ride(Math.round((0.7 - AIR_TRICK_TIME / 2) / STEP));
    expect(landed).toEqual([]);
    expect(m.phase).toBe('fall');
  });
  it('na zemi trik nezačne', () => {
    const m = new SkateMotion(0, 0, 0, 0);
    m.step({ ...idle, trick: 'shuvit' }, flat);
    expect(m.spin).toBeNull();
  });
});
