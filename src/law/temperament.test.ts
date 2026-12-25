import { describe, expect, it } from 'vitest';
import { MAX_CALLERS, victimReaction, witnessReactions, type Witness } from './temperament';

const seeds = Array.from({ length: 400 }, (_, i) => i * 7919);
const adult = (seed: number, distance = 8): Witness => ({ seed, kind: 'adult', distance });

describe('povahy lidí při rvačce', () => {
  it('tentýž člověk reaguje vždy stejně a povahy jsou různé', () => {
    for (const s of seeds.slice(0, 20)) expect(victimReaction(s, false)).toBe(victimReaction(s, false));
    const share = (r: string) => seeds.filter(s => victimReaction(s, false) === r).length / seeds.length;
    expect(share('flee')).toBeGreaterThan(0.3);
    expect(share('defend')).toBeGreaterThan(0.3);
    expect(share('yield')).toBeGreaterThan(0.1);
    expect(seeds.every(s => victimReaction(s, true) === 'defend')).toBe(true);
  });
  it('v davu volají nejvýš dva lidé', () => {
    const r = witnessReactions(seeds.slice(0, 24).map(s => adult(s)));
    expect(r.filter(x => x === 'call').length).toBeLessThanOrEqual(MAX_CALLERS);
    expect(new Set(r).size).toBeGreaterThanOrEqual(3);
  });
  it('dítě nikdy nevolá ani nenatáčí', () => {
    const r = witnessReactions(seeds.map(seed => ({ seed, kind: 'child', distance: 3 })));
    expect(new Set(r)).toEqual(new Set(['flee', 'watch']));
  });
  it('když po telefonu nesáhne nikdo, udělá to nejbližší dospělý', () => {
    const quiet = seeds.filter(s => !['call', 'film'].includes(witnessReactions([adult(s), adult(1, 1)])[0])).slice(0, 5);
    const r = witnessReactions(quiet.map((s, i) => adult(s, 10 - i)));
    expect(r.some(x => x === 'call' || x === 'film')).toBe(true);
  });
  it('kdo má plné ruce, telefon nevytáhne a místo něj volá nebo natáčí někdo jiný', () => {
    const busy = witnessReactions(seeds.map(s => ({ ...adult(s), handsFull: true })));
    expect(new Set(busy)).toEqual(new Set(['flee', 'watch']));
    const quiet = seeds.filter(s => !['call', 'film'].includes(witnessReactions([adult(s), adult(1, 1)])[0]))[0];
    const r = witnessReactions([{ ...adult(1, 1), handsFull: true }, adult(quiet, 9)]);
    expect(['call', 'film']).toContain(r[1]);
  });
});
