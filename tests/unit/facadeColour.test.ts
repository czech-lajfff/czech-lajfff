import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingStyle } from '../../src/world/buildingGeometry';
import { FACADE_HOUSES } from '../../src/world/facade';
import { osmMaterialColour } from '../../src/world/facadeColour';

const facade = (s: string) => osmMaterialColour(s, '#eedddd');
const roof = (s: string) => osmMaterialColour(s, '#ddcaca', true);
const hsl = (s: string) => new Color(s).getHSL({ h: 0, s: 0, l: 0 }, 'srgb');
const chroma = ({ s, l }: ReturnType<typeof hsl>) => s * (1 - Math.abs(2 * l - 1));

describe('barva materiálu z OSM (#209)', () => {
  it.each([
    ['  Pink  ', '#d8aa9d'], ['red', '#af7767'], ['blue', '#8fa5b8'],
    ['purple', '#a69aaf'], ['green', '#9ea98a'], ['yellow', '#dbc88a'],
  ])('převádí %s na omítku místo stejnojmenné barvy CSS', (tag, expected) => {
    expect(facade(tag)).toBe(expected);
  });

  it.each(['#ffe0a0', '#ffd1dc', '#eecfaf', '#aabad0', '#c5b3a7'])('zachovává pastel %s beze změny', (tag) => {
    expect(facade(tag)).toBe(tag);
  });

  it.each(['#ffcc00', '#f0f', '#00ff00', '#0000ff', '#222222', '#fffffe'])('omezuje extrémní hex %s', (tag) => {
    const before = hsl(tag), after = hsl(facade(tag));
    expect(after.l).toBeGreaterThanOrEqual(0.298); // tolerance kvantizace sRGB
    expect(after.l).toBeLessThanOrEqual(0.942);
    expect(chroma(after)).toBeLessThanOrEqual(before.h > 0.2 && before.h < 0.95 ? 0.304 : 0.404);
    if (before.s > 0) expect(after.h).toBeCloseTo(before.h, 2);
  });

  it('ponechá tmavou břidlici, rozlišuje červené tašky a měděnou patinu', () => {
    expect(roof('#484e4f')).toBe('#484e4f');
    expect(roof('red')).toBe('#a65843');
    expect(roof('green')).toBe('#658c7f');
    expect(roof('lightgreen')).toBe('#85a99b');
    expect(roof('palegreen')).toBe('#85a99b');
    expect(roof('copper')).toBe('#5f8f7d');
    expect(roof('blue')).toBe('#647a8b');
    expect(roof('#77958a')).toBe('#77958a');
    const brick = hsl(roof('#ff0000'));
    expect(brick.h * 360).toBeGreaterThan(7);
    expect(brick.h * 360).toBeLessThan(20);
    expect(chroma(brick)).toBeLessThan(0.375);
    expect(chroma(hsl(roof('#00ff00')))).toBeLessThan(0.245);
  });

  it.each([
    ['#00007a', '#00007b', facade], // C kolem 0,48: neskočí z tmavé do světlé omítky
    ['#d9ff00', '#d8ff00', roof],   // odstín kolem 69°: stejný řád chroma
    ['#ff3200', '#ff3300', roof],   // odstín kolem 12°: plynulý přechod do cihlové
    ['#ff0000', '#ff0001', roof],   // červená přes nulu barevného kruhu
  ] as const)('převádí sousedy %s a %s bez skoku kanálu', (a, b, convert) => {
    const rgb = (s: string) => convert(s).slice(1).match(/../g)!.map((c) => parseInt(c, 16));
    const x = rgb(a), y = rgb(b);
    expect(Math.max(...x.map((v, i) => Math.abs(v - y[i])))).toBeLessThanOrEqual(4);
  });

  it('použije fallback bez úniku předchozí barvy; zachová zděděné aliasy a CSS vstupy', () => {
    expect(facade('rgb(197,179,167)')).toBe('#c5b3a7');
    expect(facade('rgba(197,179,167,.5)')).toBe('#c5b3a7');
    expect(facade('Dark-Grey')).toBe('#5d5d5a');
    for (const invalid of ['constructor', '#aabbccww', '#abcd', 'rgb(12,,2)', 'rgba(0,0,0,..)', '#123456;#abcdef']) {
      expect(facade(invalid)).toBe('#eedddd');
      expect(osmMaterialColour(invalid, '#dddddd')).toBe('#dddddd');
      expect(roof(invalid)).toBe('#ddcaca');
    }
  });

  it('použije stejnou barvu bez jména (LOD) a zachová ruční průčelí', () => {
    const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-1, 1)}`, import.meta.url)));
    const front = tile.buildings.find((b) => b.id === 28517376)!;
    expect(front.c).toBe('pink');
    // Bez vazby na odstín výjimky pro sv. Voršilu z paralelního PR #491.
    const generic = { ...front, id: 0, rc: 'red' };
    expect(buildingStyle(generic)).toMatchObject({ facade: facade('pink'), roof: roof('red'), covering: 'tile' });
    expect(buildingStyle({ ...generic, name: undefined }).facade).toBe(buildingStyle(generic).facade);
    const [id, hand] = [...FACADE_HOUSES].find(([, v]) => v.color)!;
    expect(buildingStyle({ ...generic, id }).facade).toBe(hand.color);
  });

  it('ponechá doloženou modrou střechu pavilonu v obou LOD, ale nepřepisuje jiný tag', () => {
    const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-2, 2)}`, import.meta.url)));
    const rec = tile.buildings.find((b) => b.id === 33281716)!;
    const lod = decodeLod(readFileSync(new URL('../../public/data/world/lod.bin', import.meta.url)));
    const blockRec = lod.tiles.find((t) => t.tx === -2 && t.tz === 2)!.buildings.find((b) => b.id === rec.id)!;
    expect(rec.rc).toBe('blue');
    expect(buildingStyle(rec).roof).toBe('#4569a8');
    expect(buildingStyle(blockRec).roof).toBe('#4569a8');
    expect(buildingStyle({ ...rec, rc: 'red' }).roof).toBe(roof('red'));
    expect(buildingStyle({ ...rec, id: 0 }).roof).toBe(roof('blue'));
  });

  it('sjednotí světlý kámen čtyř dílů hlavní budovy UPM zblízka i v LOD1', () => {
    const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-1, -1)}`, import.meta.url)));
    const lod = decodeLod(readFileSync(new URL('../../public/data/world/lod.bin', import.meta.url)));
    const distant = lod.tiles.find((t) => t.tx === -1 && t.tz === -1)!;
    for (const id of [491284270, 491284267, 491284268, 491284269]) {
      const rec = tile.buildings.find((b) => b.id === id)!;
      const block = distant.buildings.find((b) => b.id === id)!;
      expect(buildingStyle(rec).facade).toBe('#d8ceb9');
      expect(buildingStyle(block).facade).toBe('#d8ceb9');
      expect(buildingStyle({ ...rec, c: 'yellow' }).facade).toBe(facade('yellow'));
    }
  });
  it('použije krémovou omítku domu U Anděla na kohoutě ve dvou LOD', () => {
    const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-1, 0)}`, import.meta.url)));
    const lod = decodeLod(readFileSync(new URL('../../public/data/world/lod.bin', import.meta.url)));
    const rec = tile.buildings.find(b => b.id === 2318344)!;
    const block = lod.tiles.find(t => t.tx === -1 && t.tz === 0)!.buildings.find(b => b.id === rec.id)!;
    expect(buildingStyle(rec).facade).toBe('#dfd2b9');
    expect(buildingStyle(block).facade).toBe('#dfd2b9');
    expect(buildingStyle({ ...rec, c: 'yellow' }).facade).toBe(facade('yellow'));
  });
});
