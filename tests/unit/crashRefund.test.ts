import { describe, expect, it, vi } from 'vitest';
import { BoatRace } from '../../src/attractions/BoatRace';
import { Fair } from '../../src/attractions/Fair';
import { Zoo } from '../../src/attractions/Zoo';
import { NightRaces } from '../../src/racing/NightRaces';
import { emptyRaceBook, openRace, readRaceBook, voidRace } from '../../src/racing/raceBook';
import { Sightseeing } from '../../src/transit/Sightseeing';

/** instance bez konstruktoru: vrácení peněz čte jen stav rozdělané jízdy */
function make<T>(type: { prototype: T }, fields: object): { refund(): void } {
  return Object.assign(Object.create(type.prototype as object), fields) as { refund(): void };
}

describe('peníze při pádu simulace', () => {
  it('noční závod: vklad se vrátí jednou a po načtení neubere pověst', () => {
    const earn = vi.fn();
    const before = { ...emptyRaceBook(), rep: 40, known: true };
    const races = make(NightRaces, { ctx: { economy: { earn } }, book: openRace(before, 5000) }) as unknown as NightRaces;
    races.refund();
    races.refund();
    expect(earn.mock.calls.map((c) => c[0])).toEqual([5000, 0]);
    expect(races.book).toEqual({ ...before, open: null });
    expect(readRaceBook(JSON.parse(JSON.stringify(races.book))).rep).toBe(40);
  });

  it('bez otevřené sázky se nic nevrací', () => {
    expect(voidRace(emptyRaceBook()).stake).toBe(0);
  });

  const cases: [string, { prototype: unknown }, (earn: unknown) => object, number][] = [
    ['závod lodí', BoatRace, (earn) => ({ a: { ctx: { economy: { earn } } }, state: 'racing', fee: 200 }), 200],
    ['pouť', Fair, (earn) => ({ a: { ctx: { economy: { earn } } }, riding: {}, fare: 120 }), 120],
    ['lanovka v zoo', Zoo, (earn) => ({ a: { ctx: { economy: { earn } } }, ride: {}, fare: 40 }), 40],
    ['vyhlídková plavba', Sightseeing, (earn) => ({ ctx: { economy: { earn } }, voyage: {}, fare: 390 }), 390],
  ];
  for (const [name, type, fields, fare] of cases) {
    it(`${name}: běžící jízda vrátí peníze právě jednou`, () => {
      const earn = vi.fn();
      const ride = make(type as { prototype: object }, fields(earn));
      ride.refund();
      ride.refund();
      expect(earn).toHaveBeenCalledOnce();
      expect(earn.mock.calls[0][0]).toBe(fare);
    });
  }

  it('po dojetí se nic nevrací', () => {
    const earn = vi.fn();
    const ctx = { economy: { earn } };
    make(BoatRace, { a: { ctx }, state: 'finished', fee: 200 }).refund();
    make(Fair, { a: { ctx }, riding: null, fare: 120 }).refund();
    make(Zoo, { a: { ctx }, ride: null, fare: 40 }).refund();
    make(Sightseeing, { ctx, voyage: null, fare: 390 }).refund();
    expect(earn).not.toHaveBeenCalled();
  });
});
