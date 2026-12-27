import { describe, expect, it } from 'vitest';
import { AUTO_KEY, economyGraphics, goodRun, readAutoMemory, writeAutoMemory, freshMemory } from '../../src/core/autoMemory';
import { AutoQuality } from '../../src/core/autoQuality';
import { QUALITY_PRESETS } from '../../src/settings/Settings';

const store = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};
const ultra = QUALITY_PRESETS.ultra;
function run(q: AutoQuality, ms: number, seconds: number, base = ultra): void {
  for (let t = 0; t < seconds * 1000; t += ms) q.add(ms, 10, base);
}

describe('paměť režimu Auto', () => {
  it('platí jen pro stejnou verzi a hardware', () => {
    const s = store();
    writeAutoMemory(s, { machine: 'a', taken: [0, 1], economy: true, good: 2 });
    expect(readAutoMemory(s, 'a')).toEqual({ machine: 'a', taken: [0, 1], economy: true, good: 2 });
    expect(readAutoMemory(s, 'b')).toEqual(freshMemory('b'));
    s.setItem(AUTO_KEY, '{');
    expect(readAutoMemory(s, 'a')).toEqual(freshMemory('a'));
    expect(readAutoMemory(null, 'a')).toEqual(freshMemory('a'));
  });

  it('úsporný základ jen kreslí jinak a po třech dobrých bězích se vrací plný', () => {
    expect(economyGraphics(ultra).ultraOff).toContain('trees');
    expect([ultra.shadowMapSize, economyGraphics(ultra).shadowMapSize]).toEqual([4096, 2048]);
    expect(ultra.ultraOff).toEqual([]);
    expect(economyGraphics(QUALITY_PRESETS.high)).toEqual(QUALITY_PRESETS.high);
    let m = { ...freshMemory('a'), economy: true };
    m = goodRun(goodRun(m));
    expect(m.economy).toBe(true);
    expect(goodRun(m)).toMatchObject({ economy: false, good: 0 });
  });

  it('po zlevnění základu se dno posuzuje znovu', () => {
    const q = new AutoQuality();
    run(q, 60, 150);
    expect(q.stuck).toBe(true);
    q.rebase();
    expect(q.stuck).toBe(false);
    run(q, 60, 20);
    expect(q.stuck).toBe(false);
    run(q, 60, 30);
    expect(q.stuck).toBe(true);
  });

  it('obnoví stupeň, pozná dno i rezervu', () => {
    const q = new AutoQuality();
    q.restore([3, 3, 99, 0]);
    expect(q.taken).toEqual([3, 0]);
    run(q, 16.7, 40);
    expect(q.level).toBe(0);
    expect(q.spare).toBe(false);
    run(q, 16.7, 70);
    expect(q.spare).toBe(true);
    q.forgetSpare();
    expect(q.spare).toBe(false);
    run(q, 16.7, 70);
    run(q, 60, 150);
    expect(q.stuck).toBe(true);
    expect(q.spare).toBe(false);
  });
});
