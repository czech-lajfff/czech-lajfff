import { describe, expect, it } from 'vitest';
import { clearPrefix, motion, shell } from '../../tools/ipr-3d/anezsky-motion.mjs';

const low = shell('ipr0', 'ipr1', 16), high = shell('full', 'far', 16);
const limit = s => s === low ? 46 : 9.43597379060574;
const ok = () => true;
function start() {
  const m = motion();
  m.mount(low);
  m.frame(.01, limit, ok);
  return m;
}

describe('Anežský klášter – výměna za pohybu', () => {
  it('nevynechá menšinový plášť ani při jediném pixelu', () => {
    for (let n = 0; n <= 16; n++) {
      const s = shell('core', 'ipr1', n);
      expect(s.ids).toEqual(n === 0 ? ['core'] : n === 16 ? ['ipr1'] : ['core', 'ipr1']);
      expect(Object.isFrozen(s) && Object.isFrozen(s.ids)).toBe(true);
    }
    expect(() => shell('core', 'far', .5)).toThrow();
    expect(() => shell('ipr1', 'far', 0)).toThrow();
  });

  it.each([20, 30, 60, 120])('při %i Hz přepne až po zasunutí a vrací se bez překmitu', hz => {
    const m = start();
    let last = 46;
    for (const goal of [high, low]) {
      m.reply(m.request(), goal);
      for (let i = 0; i < hz * 7; i++) {
        const f = m.frame(1 / hz, limit, ok);
        expect(f.distance).toBeLessThanOrEqual(limit(f.visible));
        expect(f.distance - last).toBeGreaterThanOrEqual(-12 / hz - 1e-10);
        expect(f.distance - last).toBeLessThanOrEqual(6 / hz + 1e-10);
        expect(f.visible).toBe(goal === high && f.distance > limit(high) ? low : goal);
        last = f.distance;
      }
      expect(last).toBe(limit(goal));
    }
  });

  it('již viditelná překážka zkrátí okamžitě i při pauze, výpadek času se nedohání', () => {
    const m = start();
    expect(m.frame(0, () => .15, ok).distance).toBe(.15);
    expect(m.frame(0, limit, ok).distance).toBe(.15);
    expect(m.frame(3, limit, ok).distance).toBeCloseTo(.45);
    expect(m.frame(.01, () => 0, ok).distance).toBe(0);
  });

  it('přeruší přípravu i návrat, odmítne opožděné a dvojí odpovědi i po návratu dlaždice', () => {
    const m = start();
    const old = m.request(), now = m.request();
    expect(m.reply(now, high)).toBe(true);
    expect(m.reply(old, low)).toBe(false);
    expect(m.reply(now, low)).toBe(false);
    expect(m.frame(.05, limit, ok).waiting).toBe(true);
    const cancel = m.request();
    expect(m.frame(.05, limit, ok).distance).toBeCloseTo(45.7);
    m.reply(cancel, high);
    expect(m.frame(.05, limit, ok).distance).toBeCloseTo(45.1);
    const late = m.request();
    m.mount();
    expect(() => m.frame(.01, limit, ok)).toThrow(/Neznámý/);
    m.mount(high);
    expect(m.reply(late, low)).toBe(false);
    expect(m.frame(.01, limit, ok).visible).toBe(high);
  });

  it('nepublikuje při kolizi mezi snímky ani při neznámé mezi', () => {
    const m = start();
    m.reply(m.request(), high);
    for (const bad of [NaN, -1, Infinity]) {
      expect(() => m.frame(bad, limit, ok)).toThrow();
      expect(() => m.frame(.05, s => s === high ? bad : limit(s), ok)).toThrow();
    }
    expect(() => m.frame(.05, () => 1, () => false)).toThrow(/trajektorie/);
    expect(m.frame(.05, limit, ok)).toMatchObject({ visible: low, distance: 45.4 });
  });

  it('po nebezpečné tětivě vyzkouší a zapamatuje jen bezpečný kratší konec', () => {
    const m = start();
    const f = m.frame(.01, limit, (_, d) => d < 42);
    expect(f.retries).toBe(1);
    expect(f.distance).toBeCloseTo(41.4);
    expect(m.frame(.01, limit, ok).distance).toBeCloseTo(41.46);
  });

  it('zachytí i tenkou stěnu mezi volnými konci a nedokončený průchod nepovolí', () => {
    expect(clearPrefix(20, .5, d => Math.abs(7 - d))).toBe(6.5);
    expect(clearPrefix(20, .5, () => 30)).toBe(20);
    expect(clearPrefix(20, .5, () => .501)).toBeLessThan(.1);
    expect(() => clearPrefix(20, .5, () => .49)).toThrow(/rezervy/);
    expect(() => clearPrefix(20, .5, () => NaN)).toThrow();
  });
});
