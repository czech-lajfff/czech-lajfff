// Nepokrytý export compact-ipr.mjs: compactIpr na malých syntetických částech.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { compactIpr } from '../../tools/ipr-3d/compact-ipr.mjs';

type Part = { slot: number; vertices: number[][]; indices: number[][] };
const makePart = (): Part => ({
  slot: 1,
  vertices: [[0, 0, 0], [10, 0, 0], [0, 0, 10], [10, 0, 10]],
  indices: [[0, 1, 2, 1], [1, 3, 2, 1]],
});
const snapshot = (parts: Part[]) => ({
  verts: parts.map(p => p.vertices.map(v => v.join(',')).sort()),
  tris: parts.map(p => p.indices.map(([a, b, c, kind]) =>
    [p.vertices[a], p.vertices[b], p.vertices[c]].map(v => v.join(',')).sort().join('|') + ':' + kind).sort()),
});

describe('compact-ipr: compactIpr', () => {
  it('pinnedOnly s neznámým souborem odmítne vstup', () => {
    expect(() => compactIpr([], () => Buffer.from('x'), 100, 'neznama-dlazdice.bin', { pinnedOnly: true }))
      .toThrow('Neshoda připnutého vstupu neznama-dlazdice.bin');
  });

  it('pinnedOnly s připnutým souborem odmítne jiný rozpočet i jiný obsah', () => {
    const parts = [makePart()];
    expect(() => compactIpr(parts, () => Buffer.from('x'), 100, 't_0_-1.bin', { pinnedOnly: true }))
      .toThrow('Neshoda připnutého vstupu t_0_-1.bin');
    expect(() => compactIpr(parts, () => Buffer.from('x'), 16 * 1024, 't_0_-1.bin', { pinnedOnly: true }))
      .toThrow('Neshoda připnutého vstupu t_0_-1.bin');
  });

  it('bez pinnedOnly s velkým rozpočtem jen změří velikost a části nezmění', () => {
    const parts = [makePart()];
    const before = structuredClone(parts);
    let calls = 0;
    const result = compactIpr(parts, () => { calls++; return Buffer.from(JSON.stringify(parts)); }, 1e9, 't_0_-1.bin');
    expect(result).toBeUndefined();
    expect(calls).toBe(1);
    expect(parts).toEqual(before);
  });

  it('s rozpočtem 0 projde optimalizaci, zachová vrcholy i trojúhelníky a je deterministický', () => {
    const run = () => {
      const parts = [makePart()];
      const before = snapshot(parts);
      let calls = 0;
      compactIpr(parts, () => { calls++; return Buffer.from(JSON.stringify(parts)); }, 0, 'test.bin');
      return { parts, before, after: snapshot(parts), calls };
    };
    const first = run();
    const second = run();
    expect(first.calls).toBeGreaterThan(1);
    expect(first.after).toEqual(first.before);
    expect(first.parts).toEqual(second.parts);
  });

  it('prázdný seznam částí projde i s nulovým rozpočtem', () => {
    let calls = 0;
    expect(() => compactIpr([], () => { calls++; return Buffer.from('[]'); }, 0, 'prazdna.bin')).not.toThrow();
    expect(calls).toBe(1);
  });
});
