// Lampy ulic celého města pro noční pohled z výšky (Ultra)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeOverview, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import { cellsOf, farLampsAt, layoutFarLamps } from '../../src/city/farLamps';

const road = ({ p = [0, 0, 320, 0], ...o }: Omit<Partial<RoadRec>, 'p'> & { p?: number[] }): RoadRec => ({ id: 1, w: 6, t: 'residential', ...o, p: new Float32Array(p) });

const MAP = { minX: -500, minZ: -500, maxX: 500, maxZ: 500 };

describe('lampy celého města', () => {
  it('stojí po jedné straně ulice v pravidelném rozestupu a na hlavní po obou', () => {
    const side = layoutFarLamps([road({})], MAP), both = layoutFarLamps([road({ t: 'primary' })], MAP);
    expect(side.length / 2).toBe(10);
    expect(both.length / 2).toBe(20);
    for (let i = 0; i < 10; i++) { expect(side[i * 2]).toBeCloseTo(16 + i * 32, 3); expect(Math.abs(side[i * 2 + 1])).toBeCloseTo(3.6, 3); }
  });
  it('rozestup nepřeruší lom ulice ani zdvojený bod', () => {
    const l = layoutFarLamps([road({ p: [0, 0, 20, 0, 20, 0, 20, 300] })], MAP);
    expect(l.length / 2).toBe(10);
    expect([...l].every(Number.isFinite)).toBe(true);
  });
  it('tunel, průchod domem, dvůr, chodník a kousek ulice nesvítí', () => {
    expect(layoutFarLamps([road({ tunnel: 1 }), road({ bp: 1 }), road({ t: 'service' }), road({ t: 'footway' }), road({ p: [0, 0, 8, 0] }), road({ p: [1, 1] })], MAP)).toHaveLength(0);
  });
  it('za okraj mapy lampy nevedou', () => {
    const l = layoutFarLamps([road({ p: [400, 0, 1200, 0] })], MAP);
    expect(l.length / 2).toBe(3);
    expect(Math.max(...l)).toBeLessThan(500);
  });
  it('buňky obsahují všechny lampy a záporné souřadnice patří do správné', () => {
    const c = cellsOf(new Float32Array([-1, -1, 1, 1, 499, 2]), 500);
    expect(c.get('-1,-1')).toEqual([-1, -1]);
    expect(c.get('0,0')).toHaveLength(4);
  });
  it('z ulice se nemění nic, z letadla svítí naplno', () => {
    expect(farLampsAt(2)).toBe(0);
    expect(farLampsAt(40)).toBe(0);
    expect(farLampsAt(420)).toBe(1);
  });
  it('skutečný přehled Prahy dá desítky tisíc lamp uvnitř mapy', () => {
    const o = decodeOverview(unpackWorldSync(readFileSync('public/data/world/overview.bin'))), l = layoutFarLamps(o.roads, o.bbox);
    expect(l.length / 2).toBeGreaterThan(40_000);
    expect(l.length / 2).toBeLessThan(80_000);
    for (let i = 0; i < l.length; i += 2) if (!(l[i] > o.bbox.minX  && l[i] < o.bbox.maxX  && l[i + 1] > o.bbox.minZ  && l[i + 1] < o.bbox.maxZ )) throw new Error(`lampa mimo mapu ${l[i]}, ${l[i + 1]}`);
  });
});
