import { describe, expect, it } from 'vitest';
import { inWaitCycle, canRepickWaitCycle, waitReasonStep, newWaitReasonTime } from '../../src/roads/trafficWait';
import { BOX } from '../../src/roads/trafficLogic';

const graph = (...edges: number[]) =>
  new Map(edges.map((boxBy, i) => [i + 1, { id: i + 1, boxBy, wait: 4 }]));

describe('cykly čekání v provozu', () => {
  it('najde více než dvojici a neoznačí kolonu, která do ní jen vede', () => {
    const cars = graph(2, 3, 1, 2);
    for (const id of [1, 2, 3]) expect(inWaitCycle(cars.get(id)!, cars, 3)).toBe(true);
    expect(inWaitCycle(cars.get(4)!, cars, 3)).toBe(false);
  });

  it('neoznačí čekání na červenou, odjetý vůz ani vlastní ID', () => {
    for (const target of [0, 3, 2]) {
      const cars = graph(2, target);
      expect(inWaitCycle(cars.get(1)!, cars, 3)).toBe(false);
    }
    const cars = graph(1);
    expect(inWaitCycle(cars.get(1)!, cars, 3)).toBe(false);
  });

  it('po rozjezdu kteréhokoli člena už nejde o cyklus stojících aut', () => {
    const cars = graph(2, 1);
    cars.get(2)!.wait = 0;
    expect(inWaitCycle(cars.get(1)!, cars, 3)).toBe(false);
  });
});

describe('přesměrování výjezdu v cyklu čekání', () => {
  const res = (nodeOdo: number, half = 0, on = true) => ({ on, nodeOdo, half });
  const len = 4.5, half = 3.25, nodeOdo = 90;

  it('vůz se zádí uvnitř rezervovaného uzlu trasu změnit nesmí, po úplném vyjetí ano', () => {
    const clearedOdo = nodeOdo + len / 2 + half + BOX.extra;
    expect(canRepickWaitCycle([res(nodeOdo, half)], clearedOdo - 0.5, len)).toBe(false);
    expect(canRepickWaitCycle([res(nodeOdo, half)], clearedOdo, len)).toBe(false);
    expect(canRepickWaitCycle([res(nodeOdo, half)], clearedOdo + 0.01, len)).toBe(true);
  });

  it('neaktivní rezervace ani prošlý uzel po vyklizení změně výjezdu nebrání', () => {
    expect(canRepickWaitCycle([res(80), res(150, 0, false)], 100, 4)).toBe(true);
    expect(canRepickWaitCycle([], 100, 4)).toBe(true);
  });

  it('aktivní rezervace uzlu před nárazníkem nebo v něm přesměrování nedovolí', () => {
    expect(canRepickWaitCycle([res(110)], 100, 4)).toBe(false);
    expect(canRepickWaitCycle([res(100)], 100, 4)).toBe(false);
    expect(canRepickWaitCycle([res(90), res(120)], 100, 4)).toBe(false);
  });

  it('filtr minNodeOdo pomine rezervaci projetého uzlu, i když záď ještě vyklízí', () => {
    expect(canRepickWaitCycle([res(99, 3)], 100, 4)).toBe(false);
    expect(canRepickWaitCycle([res(99, 3)], 100, 4, 100)).toBe(true);
    expect(canRepickWaitCycle([res(99, 3), res(100, 3)], 100, 4, 100)).toBe(false);
  });
});

describe('důvod dlouhého čekání', () => {
  it('dlouhé čekání na červenou se boxem při rozjezdu nepřepíše', () => {
    const s = newWaitReasonTime();
    for (let i = 0; i < 42; i++) expect(waitReasonStep(s, true, 2, 0.5)).toBeNull(); // 21 s červená
    for (let i = 0; i < 2; i++) expect(waitReasonStep(s, true, 9, 0.5)).toBeNull(); // 1 s box při rozjezdu
  });

  it('vrátí důvod, který sám přesáhl 20 s; červená, přechod a okraj se nepočítají', () => {
    const s = newWaitReasonTime();
    for (let i = 0; i < 40; i++) expect(waitReasonStep(s, true, 9, 0.5)).toBeNull(); // 20 s není přes 20
    expect(waitReasonStep(s, true, 9, 0.5)).toBe(9);
    expect(waitReasonStep(s, true, 3, 0.5)).toBeNull();
    expect(waitReasonStep(s, true, 2, 0.5)).toBeNull();
    expect(waitReasonStep(s, true, 1, 0.5)).toBeNull();
    expect(waitReasonStep(s, true, 8, 0.5)).toBeNull();
  });

  it('po skončení čekání se doby vynulují a měří se nová epizoda', () => {
    const s = newWaitReasonTime();
    for (let i = 0; i < 10; i++) expect(waitReasonStep(s, true, 9, 0.5)).toBeNull();
    expect(waitReasonStep(s, false, 9, 0.5)).toBeNull();
    for (let i = 0; i < 40; i++) expect(waitReasonStep(s, true, 3, 0.5)).toBeNull();
    expect(waitReasonStep(s, true, 3, 0.5)).toBe(3);
  });

  it('přesně 20 s při kroku 1/60 s se ještě nepočítá, až další krok', () => {
    const s = newWaitReasonTime();
    for (let i = 0; i < 1200; i++) expect(waitReasonStep(s, true, 9, 1 / 60)).toBeNull();
    expect(waitReasonStep(s, true, 9, 1 / 60)).toBe(9);
  });
});
