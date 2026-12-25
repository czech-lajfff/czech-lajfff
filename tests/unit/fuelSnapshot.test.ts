// Pevný historický snímek pro doplněk čerpacích stanic (tools/lib/fuelSnapshot.mjs).
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { FUEL_SNAPSHOT } from '../../tools/lib/fuelSnapshot.mjs';

describe('fuelSnapshot', () => {
  it('drží pevný ISO čas v UTC na celou noc a použitelné datum snímku', () => {
    expect(FUEL_SNAPSHOT).toBe('2026-12-01T00:00:00Z');
    expect(FUEL_SNAPSHOT.slice(0, 10)).toBe('2026-12-01');
    expect(Date.parse(FUEL_SNAPSHOT)).toBe(Date.UTC(2026, 11, 1));
    expect(new Date(FUEL_SNAPSHOT).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});
