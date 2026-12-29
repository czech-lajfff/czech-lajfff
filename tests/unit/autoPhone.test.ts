import { describe, expect, it } from 'vitest';
import { AutoQuality } from '../../src/core/autoQuality';
import { QUALITY_PRESETS } from '../../src/settings/Settings';

const ultra = QUALITY_PRESETS.ultra;
const medium = QUALITY_PRESETS.medium;

/** `seconds` sekund stejných snímků; vrací počet změn stupně */
function run(q: AutoQuality, ms: number, seconds: number, cpu = 10, base = ultra, ratio = 2): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000; t += ms) if (q.add(ms, cpu, base, ratio)) changes++;
  return changes;
}

describe('Auto na telefonu', () => {
  it('kolem 30 FPS drží stupeň a po návratu, který hned spadne, už kvalitu nebliká', () => {
    const q = new AutoQuality();
    run(q, 16.7, 5, 10, medium);
    run(q, 42, 8, 12, medium);
    const low = q.level;
    expect(low).toBeGreaterThan(0);
    expect(run(q, 33.4, 90, 12, medium)).toBe(0);
    expect(q.level).toBe(low);
  });

  it('při střídavém zpomalení se pokusy o návrat řídnou a kvalita nakonec zůstane níž', () => {
    const q = new AutoQuality();
    run(q, 16.7, 5, 10, medium);
    const raises: number[] = [];
    let last = 0;
    for (let cycle = 0, t = 0; cycle < 8; cycle++) {
      run(q, 42, 8, 12, medium);
      t += 8;
      last = q.level;
      run(q, 18, 35, 10, medium);
      t += 35;
      if (q.level < last) raises.push(t);
      last = q.level;
    }
    expect(raises.length).toBeGreaterThan(0);
    expect(raises.length).toBeLessThanOrEqual(3);
    expect(q.level).toBeGreaterThan(0);
    if (raises.length >= 2) expect(raises[1] - raises[0]).toBeGreaterThan(20);
  });

  it('po umělém zpomalení se k vyšší kvalitě vrátí, jakmile snímky zase stíhají 60 Hz', () => {
    const q = new AutoQuality();
    run(q, 16.7, 5, 10, medium);
    run(q, 48, 10, 12, medium);
    const low = q.level;
    expect(low).toBeGreaterThan(0);
    run(q, 16.7, 9, 10, medium);
    expect(q.level).toBe(low);
    run(q, 16.7, 120, 10, medium);
    expect(q.level).toBeLessThan(low);
  });

  it('návrat z pozadí po 2 i 10 minutách nesníží stupeň kvůli nahrávání', () => {
    for (const hiddenMs of [120_000, 600_000]) {
      const q = new AutoQuality();
      run(q, 16.7, 5, 10, medium);
      run(q, 45, 8, 12, medium);
      const taken = q.level;
      expect(taken).toBeGreaterThan(0);
      q.wake();
      expect(q.add(hiddenMs, 12, medium, 2)).toBe(false);
      run(q, 280, 2.4, 40, medium);
      run(q, 45, 6, 18, medium);
      expect(q.level).toBe(taken);
    }
  });

  it('zásek po otočení displeje bez pauzy měření ubere stupeň, s pauzou ne', () => {
    const hitch = (q: AutoQuality) => {
      for (let t = 0; t < 2500; t += 55) q.add(55, 16, medium, 2);
    };
    const bare = new AutoQuality();
    run(bare, 16.7, 5, 10, medium);
    hitch(bare);
    expect(bare.level).toBeGreaterThan(0);

    const q = new AutoQuality();
    run(q, 16.7, 5, 10, medium);
    const before = q.level;
    q.orient();
    hitch(q);
    run(q, 16.7, 8, 10, medium);
    expect(q.level).toBe(before);
    run(q, 46, 8, 12, medium);
    expect(q.level).toBeGreaterThan(before);
  });

  it('na 30Hz úsporném displeji po zpomalení nejdřív počká a pak zkusí vrátit stupeň', () => {
    const q = new AutoQuality();
    run(q, 16.7, 5, 10, medium);
    run(q, 50, 8, 10, medium);
    const taken = q.level;
    expect(taken).toBeGreaterThan(0);
    run(q, 33.4, 100, 8, medium);
    expect(q.level).toBe(taken);
    run(q, 33.4, 60 + 140 * taken, 8, medium);
    expect(q.level).toBe(0);
  });
});
