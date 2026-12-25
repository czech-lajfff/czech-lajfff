// Vyšlapané pásy a břečka ve sněhu (Ultra): shader dostane jen nejbližší pěší cesty a pulty.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RoadRec } from '../../src/data/types';
import { GroundTread, printUniforms, TREAD_MAX, treadUniforms } from '../../src/world/groundTread';

const road = (t: string, x: number, extra: Partial<RoadRec> = {}): RoadRec => ({ id: x, p: new Float32Array([x, 0, x, 20]), w: 3, t, ...extra });

describe('vyšlapaný sníh', () => {
  let tread: GroundTread;
  beforeEach(() => { tread = new GroundTread(); });
  it('bere pěší cesty v dosahu, vozovky a mosty ne', () => {
    tread.add('a', [road('footway', 5), road('primary', 6), road('footway', 7, { bridge: 1 }), road('pedestrian', 500)]);
    tread.update(0, 0);
    expect(treadUniforms.uTreadN.value).toBe(1);
    expect(treadUniforms.uTread.value[0].toArray()).toEqual([5, 0, 5, 20]);
    tread.remove('a'); tread.update(0, 0);
    expect(treadUniforms.uTreadN.value).toBe(0);
  });
  it('cestu v parku označí bitem podle jejího pořadí', () => {
    tread.add('a', [road('footway', 5), road('path', 3, { green: 1 }), road('footway', 9, { green: 1 })]);
    tread.update(0, 0);
    expect(treadUniforms.uTreadGreen.value).toBe(0b101);
    tread.remove('a'); tread.update(0, 0);
    expect(treadUniforms.uTreadGreen.value).toBe(0);
  });
  it('při mnoha cestách nechá nejbližší', () => {
    tread.add('a', Array.from({ length: 60 }, (_, i) => road('path', 60 - i)));
    tread.update(0, 0);
    expect(treadUniforms.uTreadN.value).toBe(TREAD_MAX);
    expect(treadUniforms.uTread.value[0].x).toBe(1);
  });
  it('břečka leží před pultem a zmizí s trhem', () => {
    let stalls: { x: number; z: number; heading: number }[] | null = [{ x: 0, z: 0, heading: 0 }];
    tread.stalls = () => stalls;
    tread.update(0, 0);
    const [ax, az, bx, bz] = treadUniforms.uSlush.value[0].toArray();
    expect([(ax + bx) / 2, az, bz]).toEqual([0, 1.9, 1.9]);
    stalls = null; tread.update(0, 0);
    expect(treadUniforms.uSlushN.value).toBe(0);
  });
});

describe('okno mapy stop', () => {
  it('je bez Ultra vypnuté, jinak by zmizel pruh stopy za lyžařem i upravená stopa', () => {
    expect(printUniforms.uPrintAt.value.w).toBe(0);
  });
});
