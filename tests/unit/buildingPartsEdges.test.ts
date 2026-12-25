// Okrajové případy tří nejsložitějších testovaných modulů pipeline: buildingParts.mjs.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { centroid, eaveOf, raiseStackedParts, flattenSupports, fixGate, outlineRest, replaceOutlines, COVER, UNCOVERED_MIN } from '../../tools/lib/buildingParts.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { ringArea } from '../../tools/lib/outline.mjs';

type Rec = { id: number; p: number[]; h: number; minH?: number; roof?: string; name?: string; holes?: number[][] };
const rect = (x: number, z: number, w: number, d: number): number[] => [x, z, x + w, z, x + w, z + d, x, z + d];
const net = (b: Rec) => Math.abs(ringArea(b.p)) - (b.holes ?? []).reduce((s, h) => s + Math.abs(ringArea(h)), 0);

describe('buildingParts: okrajové případy', () => {
  it('eaveOf počítá plochou střechu i omezení okapu 22 %, centroid je průměr vrcholů', () => {
    expect(eaveOf({ id: 1, p: rect(0, 0, 10, 10), h: 10 })).toBe(10);
    expect(eaveOf({ id: 1, p: rect(0, 0, 10, 10), h: 10, roof: 'flat' })).toBe(10);
    expect(eaveOf({ id: 1, p: rect(0, 0, 10, 10), h: 10, roof: 'gabled' })).toBeCloseTo(7.8, 8);
    expect(eaveOf({ id: 1, p: rect(0, 0, 10, 10), h: 30, roof: 'gabled' })).toBeCloseTo(25.5, 8);
    expect(centroid(rect(0, 0, 10, 20))).toEqual([5, 10]);
    expect(centroid([0, 0, 6, 0, 0, 3])).toEqual([2, 1]);
  });

  it('raiseStackedParts drží meze okapu, 2 m nad podpěrou i mřížku přes hranici buněk', () => {
    const low: Rec = { id: 1, p: rect(0, 0, 20, 20), h: 2.5, roof: 'flat' };
    const childLow: Rec = { id: 2, p: rect(5, 5, 4, 4), h: 10 };
    expect(raiseStackedParts([low, childLow]).size).toBe(0);
    expect(childLow.minH).toBeUndefined();

    const taller: Rec = { id: 3, p: rect(0, 0, 20, 20), h: 2.6, roof: 'flat' };
    const childTall: Rec = { id: 4, p: rect(5, 5, 4, 4), h: 10 };
    expect([...raiseStackedParts([taller, childTall])]).toEqual([4]);
    expect(childTall.minH).toBe(2.6);

    const support: Rec = { id: 5, p: rect(0, 0, 20, 20), h: 20, roof: 'flat' };
    const tooClose: Rec = { id: 6, p: rect(5, 5, 4, 4), h: 21.9 };
    expect(raiseStackedParts([support, tooClose]).size).toBe(0);
    const exactlyTwo: Rec = { id: 7, p: rect(5, 5, 4, 4), h: 22 };
    expect([...raiseStackedParts([support, exactlyTwo])]).toEqual([7]);
    expect(exactlyTwo.minH).toBe(20);

    const groundedLow: Rec = { id: 8, p: rect(0, 0, 20, 20), h: 20, minH: 1, roof: 'flat' };
    const onGround: Rec = { id: 9, p: rect(5, 5, 4, 4), h: 30 };
    expect([...raiseStackedParts([groundedLow, onGround])]).toEqual([9]);
    expect(onGround.minH).toBe(20);

    const cross: Rec = { id: 10, p: rect(-120, 0, 40, 20), h: 20, roof: 'flat' };
    const lat: Rec = { id: 11, p: rect(-110, 5, 10, 10), h: 30 };
    expect([...raiseStackedParts([cross, lat])]).toEqual([11]);
    expect(lat.minH).toBe(20);
  });

  it('raiseStackedParts bere z více podpor nejvyšší okap', () => {
    const nave: Rec = { id: 1, p: rect(0, 0, 20, 20), h: 20, roof: 'flat' };
    const choir: Rec = { id: 2, p: rect(0, 0, 20, 20), h: 25, roof: 'gabled' };
    const tower: Rec = { id: 3, p: rect(5, 5, 5, 5), h: 40 };
    expect([...raiseStackedParts([nave, choir, tower])]).toEqual([3]);
    expect(tower.minH).toBe(20.5);
  });

  it('flattenSupports hlídá minH nad 2,5 m, okraj okna podpěry a vlastní či vyšší podporu', () => {
    const part = (id: number, x: number, minH: number): Rec => ({ id, p: rect(x, 0, 10, 10), h: 15, minH });
    const support = (id: number, x: number, h: number, extra: Partial<Rec> = {}): Rec => ({ id, p: rect(x, 0, 10, 10), h, ...extra });

    const arcade = support(1, 0, 2);
    expect(flattenSupports([arcade, part(2, 0, 2.5)]).size).toBe(0);

    const border = support(3, 20, 2);
    expect([...flattenSupports([border, part(4, 20, 2.6)])]).toEqual([3]);
    expect(border.roof).toBe('flat');

    const low = support(5, 0, 18.9);
    expect(flattenSupports([low, part(6, 0, 20)]).size).toBe(0);
    const lowOk = support(7, 20, 19);
    expect([...flattenSupports([lowOk, part(8, 20, 20)])]).toEqual([7]);
    const highOk = support(9, 40, 24.5);
    expect([...flattenSupports([highOk, part(10, 40, 20)])]).toEqual([9]);
    const high = support(11, 60, 24.6);
    expect(flattenSupports([high, part(12, 60, 20)]).size).toBe(0);

    const gabled = support(13, 0, 20, { roof: 'gabled' });
    expect(flattenSupports([gabled, part(14, 0, 20)]).size).toBe(0);
    const elevated = support(15, 20, 12, { minH: 10 });
    expect(flattenSupports([elevated, part(16, 20, 10)]).size).toBe(0);
  });

  it('fixGate odmítne nízký min_height, chybějící části od země i tělo bez nízkého pilíře', () => {
    const gate: Rec = { id: 1, p: rect(0, 0, 10, 10), h: 18, minH: 9 };
    expect(fixGate({ ...gate, minH: 4.9 }, [{ id: 2, p: rect(0, 0, 2, 2), h: 9 }], [0])).toBeNull();
    expect(fixGate(gate, [{ id: 2, p: rect(0, 0, 2, 2), h: 9, minH: 8 }], [0])).toBeNull();

    const body: Rec = { id: 3, p: rect(0, 0, 10, 10), h: 26 };
    const highPier: Rec = { id: 4, p: rect(0, 0, 2, 2), h: 10 };
    expect(fixGate(gate, [body, highPier], [0, 1])).toBeNull();
    expect(body.minH).toBeUndefined();

    const held: Rec = { id: 5, p: rect(0, 0, 10, 10), h: 26, minH: 0 };
    const groundPier: Rec = { id: 6, p: rect(0, 0, 2, 2), h: 9 };
    expect(fixGate(gate, [held, groundPier], [0, 1])).toBeNull();
  });

  it('fixGate keep stáhne jen pilíře nad min_height obrysu a replaceOutlines nechá střechu beze změny', () => {
    const gate: Rec = { id: 1, p: rect(0, 0, 11, 8.5), h: 12, minH: 8, roof: 'hipped', name: 'Brána' };
    const lowPier: Rec = { id: 2, p: rect(0.5, 0.5, 10, 1.5), h: 6 };
    const highPier: Rec = { id: 3, p: rect(0.5, 6, 10, 2), h: 9 };
    const parts = [lowPier, highPier];
    const r = replaceOutlines([gate], parts, () => [0, 1]);
    expect(lowPier.h).toBe(6);
    expect(highPier.h).toBe(8);
    expect(lowPier.name).toBe('Brána');
    expect(highPier.name).toBe('Brána');
    expect(r.buildings).toEqual([gate]);
    expect(r.kept).toBe(1);
    expect(r.gates.has(1)).toBe(true);
    expect(gate.roof).toBe('hipped');
  });

  it('outlineRest drží mez 90 % krytí a respektuje části nad výškou obrysu i orientaci ringu', () => {
    const b: Rec = { id: 1, p: rect(0, 0, 50, 20), h: 10, roof: 'hipped' };
    expect(outlineRest(b, [{ id: 2, p: rect(0, 0, 45.1, 20), h: 30 }])).toBeNull();
    const restEdge = outlineRest(b, [{ id: 2, p: rect(0, 0, 44, 20), h: 30 }]);
    expect(restEdge).toHaveLength(1);
    expect(net(restEdge![0])).toBeCloseTo(120, 0);
    expect(restEdge![0].roof).toBe('hipped');

    const above: Rec = { id: 2, p: rect(0, 0, 40, 20), h: 30, minH: 10 };
    const all = outlineRest(b, [above]);
    expect(all).toHaveLength(1);
    expect(net(all![0])).toBeCloseTo(1000, -1);

    const clockwise = [0, 0, 0, 20, 50, 20, 50, 0];
    const restClockwise = outlineRest({ ...b, p: clockwise }, [{ id: 2, p: rect(0, 0, 44, 20), h: 30 }]);
    expect(restClockwise).toHaveLength(1);
    expect(Math.sign(ringArea(restClockwise![0].p))).toBe(Math.sign(ringArea(clockwise)));
  });

  it('outlineRest z díry části udělá samostatný zbytek a část nad obrysem neodečte', () => {
    const b: Rec = { id: 1, p: rect(0, 0, 100, 100), h: 15 };
    const part: Rec = { id: 2, p: rect(20, 20, 60, 60), holes: [rect(40, 40, 20, 20)], h: 30 };
    const rest = outlineRest(b, [part]);
    expect(rest).toHaveLength(2);
    const areas = (rest! as Rec[]).map(net).sort((x: number, y: number) => x - y);
    expect(areas[0]).toBeCloseTo(400, 0);
    expect(areas[1]).toBeCloseTo(6400, 0);
    expect(areas[0] + areas[1]).toBeCloseTo(6800, -1);
    expect((rest! as Rec[]).find((x: Rec) => net(x) < 1000)?.holes).toBeUndefined();
    expect((rest! as Rec[]).find((x: Rec) => net(x) > 1000)?.holes).toHaveLength(1);
  });

  it('replaceOutlines odečte i části jen zasahující a názvy nepřepíše', () => {
    const b: Rec = { id: 1, p: rect(0, 0, 20, 20), h: 15, name: 'Kostel' };
    const insidePart: Rec = { id: 10, p: rect(0, 0, 2, 2), h: 20 };
    const nearPart: Rec = { id: 11, p: rect(-5, 0, 10, 10), h: 20, name: 'Kaple' };
    const r = replaceOutlines([b], [insidePart, nearPart], () => [0], () => [0, 1]);
    expect(r.partial).toBe(1);
    expect(r.buildings).toHaveLength(1);
    expect(net(r.buildings[0])).toBeCloseTo(350, 0);
    expect(insidePart.name).toBe('Kostel');
    expect(nearPart.name).toBe('Kaple');

    const lone: Rec = { id: 2, p: rect(0, 0, 5, 5), h: 10 };
    const kept = replaceOutlines([lone], [], () => []);
    expect(kept.buildings[0]).toBe(lone);
    expect(kept).toMatchObject({ replaced: 0, kept: 0, partial: 0 });
    expect(COVER).toBe(0.9);
    expect(UNCOVERED_MIN).toBe(20);
  });
});
