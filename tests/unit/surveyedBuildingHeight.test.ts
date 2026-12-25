// Převod zaměřené kóty střechy na relativní výšku budovy nad DMR (tools/lib/surveyedBuildingHeight.mjs).
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { surveyedBuildingHeight } from '../../tools/lib/surveyedBuildingHeight.mjs';

type Grid = { x0: number; z0: number; cell: number; nx: number; nz: number; waterLevelAsl: number; heights: number[] };

const flat = (h = 0, waterLevelAsl = 190): Grid => ({ x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, waterLevelAsl, heights: [h, h, h, h] });
const rect = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];

describe('surveyedBuildingHeight: kóta střechy proti DMR', () => {
  it('odečte vodu i nejvyšší vzorek z DMR pod obrysem', () => {
    const sloped: Grid = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, waterLevelAsl: 185, heights: [10, 14, 10, 14] };
    expect(surveyedBuildingHeight(sloped, rect(0, 0, 10, 10), 210)).toBe(11);
    expect(surveyedBuildingHeight(flat(2, 190), rect(0, 0, 10, 10), 202.5)).toBe(10.5);
  });

  it('vzorkuje i nevrcholové body obrysu bilineárně', () => {
    const sloped: Grid = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, waterLevelAsl: 185, heights: [10, 14, 10, 14] };
    expect(surveyedBuildingHeight(sloped, rect(5, 0, 5, 10), 210)).toBe(13);
    expect(surveyedBuildingHeight(sloped, rect(1, 0, 8.75, 10), 210)).toBe(11.5);
  });

  it('mimo mřížku drží okrajové hodnoty DMR', () => {
    const edge: Grid = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, waterLevelAsl: 185, heights: [1, 5, 1, 5] };
    expect(surveyedBuildingHeight(edge, rect(-100, -100, -50, -50), 210)).toBe(24);
    expect(surveyedBuildingHeight(edge, rect(100, 100, 150, 150), 210)).toBe(20);
    expect(surveyedBuildingHeight(edge, rect(-100, -100, 100, 100), 210)).toBe(20);
  });

  it('zaokrouhlí na 0,1 m a hlídá rozsah 1 až 6553,5 m', () => {
    const g = flat(0, 190);
    expect(surveyedBuildingHeight(g, rect(0, 0, 10, 10), 201.06)).toBe(11.1);
    expect(surveyedBuildingHeight(g, rect(0, 0, 10, 10), 6743.5)).toBe(6553.5);

    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), 190.96))
      .toThrow(/nelze převést proti DMR/);
    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), 191))
      .toThrow(/nelze převést proti DMR/);
    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), 191.04))
      .toThrow(/nelze převést proti DMR/);
    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), 6743.56))
      .toThrow(/nelze převést proti DMR/);
  });

  it('odmítne prázdný obrys, nečíselnou kótu a NaN v DMR', () => {
    const g = flat(0, 190);
    expect(() => surveyedBuildingHeight(g, [], 210)).toThrow(/nelze převést proti DMR/);
    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), NaN)).toThrow(/nelze převést proti DMR/);
    expect(() => surveyedBuildingHeight(g, rect(0, 0, 10, 10), Infinity)).toThrow(/nelze převést proti DMR/);
    const broken: Grid = { ...g, heights: [0, NaN, 0, 0] };
    expect(() => surveyedBuildingHeight(broken, rect(0, 0, 10, 10), 210)).toThrow(/nelze převést proti DMR/);
  });
});
