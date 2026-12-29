import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compareEvents, type KnownWalk, type WalkEvent } from '../lib/bridgeWalkEvents';

const stuck: WalkEvent = { type: 'stuck', x: 10, z: 20, dy: 0 };
const fall: WalkEvent = { ...stuck, type: 'jump', dy: -1 };

it('na známém směru zachytí pád místo uváznutí i další pád', () => {
  expect(compareEvents([stuck], [fall]).added).toEqual([fall]);
  expect(compareEvents([stuck], [stuck, fall]).added).toEqual([fall]);
});

it('rozliší jinou polohu a zachová toleranci v rámci kroku sondy', () => {
  const moved = { ...stuck, z: 21 };
  expect(compareEvents([stuck], [moved]).added).toEqual([moved]);
  expect(compareEvents([stuck], [{ ...stuck, x: 10.3, z: 20.2 }]).added).toEqual([]);
});

it('zachytí hlubší pád a opačný směr skoku', () => {
  for (const dy of [-1.01, 1]) expect(compareEvents([fall], [{ ...fall, dy }]).added).toHaveLength(1);
  expect(compareEvents([fall], [{ ...fall, dy: -0.8 }]).added).toEqual([]);
});

it('každé události přiřadí nejvýše jednu shodu i v překrývajících se okolích', () => {
  expect(compareEvents([fall], [fall, fall]).added).toEqual([fall]);
  const near = { ...fall, x: 10.5 }, far = { ...fall, x: 11 };
  expect(compareEvents([fall, far], [near, fall])).toEqual({ added: [], removed: [] });
  expect(compareEvents([stuck, fall], [fall]).removed).toEqual([stuck]);
});

it('na žádném známém směru nepřehlédne pád místo známého uváznutí', () => {
  const known: KnownWalk[] = JSON.parse(readFileSync('tests/dev/bridge-walk-known.json', 'utf8'));
  let checked = 0;
  for (const events of known.map(k => k[4])) for (const event of events) {
    if (event.type !== 'stuck') continue;
    checked++;
    const jump = { ...event, type: 'jump' as const, dy: -5 };
    expect(compareEvents(events, [jump]).added).toEqual([jump]);
  }
  expect(checked).toBeGreaterThan(0);
});
