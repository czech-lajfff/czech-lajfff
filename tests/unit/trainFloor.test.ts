import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Transit } from '../../src/transit/Transit';
import { isRoadOnly, roadDecksNear, trainFloor } from '../../src/transit/trainFloor';

describe('vlak a mostovka silnice', () => {
  const deckAt = (x: number, _z: number, _maxY: undefined, id: number) => (id === 7 && x < 10 ? 15.6 : null);

  it('z mostovky silnice jde pod most na terén', () => {
    expect(trainFloor(0, 0, 15.6, 11.5, [7], deckAt)).toBe(11.5);
  });

  it('na vlastním mostě, mimo silnici i na zemi výšku nechá', () => {
    expect(trainFloor(0, 0, 18, 11.5, [7], deckAt)).toBe(18);
    expect(trainFloor(20, 0, 15.6, 11.5, [7], deckAt)).toBe(15.6);
    expect(trainFloor(0, 0, 11.9, 11.5, [7], deckAt)).toBe(11.9);
  });

  it('silnice jen pro auta jsou dálnice a rychlostní, ne ulice s kolejemi', () => {
    expect(['motorway', 'trunk', 'trunk_link'].every(isRoadOnly)).toBe(true);
    expect(['primary', 'residential', 'footway'].some(isRoadOnly)).toBe(false);
  });
});

describe('výběr silničních mostovek pro trať', () => {
  const road = (id: number, t: string, x: number) => ({ id, t, w: 14, p: [x - 100, 0, x + 100, 0] });

  it('bere jen silnice pro auta, které trať opravdu míjí nebo kříží', () => {
    const track = [0, -500, 0, 500];
    // osa mostu 1 trať kříží mezi svými vrcholy, most 2 je ulice, most 3 je daleko
    expect(roadDecksNear(track, [road(1, 'trunk', 0), road(2, 'primary', 0), road(3, 'motorway', 300)])).toEqual([1]);
  });
});

describe('výstup z vlaku u mostovky silnice', () => {
  // hrubá náhrada hry: silnice 1. třídy ve výšce 15,6 m nad terénem 11,5 m
  const transit = Object.assign(Object.create(Transit.prototype), {
    tmp: new Vector3(), underLowDeck: () => false, roadDecks: new WeakMap(),
    ctx: {
      collision: { groundAt: () => ({ y: 15.6 }), bridges: { deckAt: () => 15.6 } },
      terrain: { heightAt: () => 11.5 }, world: { base: { bridges: [{ id: 7, t: 'trunk', w: 14, p: [-20, 0, 20, 0] }] } },
    },
  });
  const at = (kind: string) => transit.trackPos({ kind, s: 20, placed: true, y: 11.5, line: { track: { pts: [0, -50, 0, 50], sample: () => [0, 0, 0] } } }).y;

  it('bod na koleji u vlaku leží na stejné podlaze jako kreslený vůz', () => {
    expect(at('train')).toBe(11.5);
    expect(at('tram')).toBe(15.6);
  });
});
