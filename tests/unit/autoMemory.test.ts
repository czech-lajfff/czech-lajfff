import { describe, expect, it } from 'vitest';
import { AUTO_KEY, economyGraphics, forgetSteps, goodRun, rememberSteps, readAutoMemory, writeAutoMemory, freshMemory, relearnSteps, resumeSteps } from '../../src/core/autoMemory';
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

  it('vypnutí Auta zapomene stupně, úsporný základ zůstane', () => {
    const memory = { ...freshMemory('m'), taken: [0, 2], economy: true };
    expect(forgetSteps(memory)).toEqual({ ...memory, taken: [] });
    expect(forgetSteps(freshMemory('m'))).toEqual(freshMemory('m'));
    const same = freshMemory('m');
    expect(forgetSteps(same)).toBe(same);
  });

  it('ubrané stupně si pamatuje až ustálené, vrácené hned', () => {
    const memory = { ...freshMemory('m'), taken: [0, 1] };
    expect(rememberSteps(memory, [0, 1], false, true)).toBe(memory);
    expect(rememberSteps(memory, [0, 1, 4], true, false)).toBe(memory);
    expect(rememberSteps(memory, [0, 1, 4], false, true).taken).toEqual([0, 1, 4]);
    expect(rememberSteps(memory, [0], true, false).taken).toEqual([0]);
    // prázdný seznam po resetu (průlet benchmarku) se hned nezapisuje
    expect(rememberSteps(memory, [], false, false)).toBe(memory);
  });

  it('po průletu pokračuje s naučenými stupni a po ustálení je nepřepíše', () => {
    const memory = { ...freshMemory('m'), taken: [0, 1] };
    const q = new AutoQuality();
    q.restore(memory.taken);
    q.reset();
    resumeSteps(q, memory);
    expect(q.taken).toEqual([0, 1]);
    for (let t = 0; t < 30_000; t += 30) q.add(30, 10, QUALITY_PRESETS.ultra);
    expect(q.settled).toBe(true);
    expect(rememberSteps(memory, q.taken, false, q.settled)).toBe(memory);
  });

  it('po použití doporučení se učí znovu i po obnově naučených stupňů', () => {
    const memory = { ...freshMemory('m'), taken: [0, 1], economy: true };
    const q = new AutoQuality();
    resumeSteps(q, memory);
    expect(relearnSteps(q, memory)).toEqual(freshMemory('m'));
    expect(q.taken).toEqual([]);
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
