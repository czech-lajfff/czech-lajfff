// Detektor růstu paměti provozu: po zahřátí musí mít aspoň tři vzorky, jinak je měření neúplné (exit 1).
import { describe, expect, it } from 'vitest';
import { evaluateMemorySpot, memoryExitCode, type MemorySample } from '../dev/lib/trafficMemory';

const sample = (minute: number, leakTest: number, heap = 100): MemorySample => ({
  minute,
  heap,
  collections: { cars: 32, leakTest },
});

describe('detektor paměti provozu', () => {
  const cases = [
    { count: 1, leak: false, minutes: [12], leaks: [0], invalid: 1, failed: 0, strictExit: 1 },
    { count: 1, leak: true, minutes: [12], leaks: [720], invalid: 1, failed: 0, strictExit: 1 },
    { count: 2, leak: false, minutes: [12, 24], leaks: [0, 0], invalid: 1, failed: 0, strictExit: 1 },
    { count: 2, leak: true, minutes: [12, 24], leaks: [720, 1440], invalid: 1, failed: 0, strictExit: 1 },
    { count: 3, leak: false, minutes: [12, 24, 36], leaks: [0, 0, 0], invalid: 0, failed: 0, strictExit: 0 },
    { count: 3, leak: true, minutes: [12, 24, 36], leaks: [720, 1440, 2160], invalid: 0, failed: 1, strictExit: 1 },
  ] as const;

  for (const c of cases) {
    it(`${c.count} vzorky ${c.leak ? 's únikem' : 'bez úniku'} po zahřátí`, () => {
      const snaps = c.minutes.map((minute, i) => sample(minute, c.leaks[i]));
      const verdict = evaluateMemorySpot('Test', snaps, 10);
      expect(verdict.invalid).toBe(c.invalid);
      expect(verdict.failed).toBe(c.failed);
      expect(memoryExitCode(verdict, true)).toBe(c.strictExit);
      // Neúplné měření končí kódem 1 i bez --strict.
      expect(memoryExitCode(verdict, false)).toBe(c.invalid ? 1 : 0);
      if (c.invalid) {
        expect(verdict.error).toContain('po zahřátí 10 min');
        expect(verdict.error).toContain('aspoň 3 vzorky');
        expect(verdict.error).toContain(`jen ${c.count}`);
      } else {
        expect(verdict.error).toBeUndefined();
        expect(verdict.base?.minute).toBe(12);
        expect(verdict.last?.minute).toBe(36);
      }
      if (c.count === 3 && c.leak) {
        expect(verdict.changes.find((ch) => ch.key === 'leakTest')).toMatchObject({
          from: 720, to: 2160, sustained: true, values: [720, 1440, 2160],
        });
      }
    });
  }

  it('dva vzorky s únikem 720 -> 1440 nejsou platné měření', () => {
    const verdict = evaluateMemorySpot('Test', [sample(12, 720), sample(24, 1440)], 10);
    expect(verdict.invalid).toBe(1);
    expect(verdict.failed).toBe(0);
    expect(verdict.error).toContain('(12,24)');
    expect(memoryExitCode(verdict, true)).toBe(1);
  });
});
