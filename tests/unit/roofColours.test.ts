// Barvy střech z ortofota (#1419): soubory, spojení s kótami a stejná barva v detailu i v dálce.
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { joinRoofColours, ROOF_TONES } from '../../src/data/roofColoursFile.mjs';
import type { BuildingRec } from '../../src/data/types';
import { FLAT_COVER } from '../../src/world/flatRoofs';
import { buildingStyle, buildTileGeometry, iprFlat, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { COVER } from '../../src/world/roofDetails';
import { applyRoofHeights, requestRoofHeights, withRoofColours, type RoofHeights } from '../../src/world/roofHeights';
// @ts-expect-error nástroj bez typů
import { roofTone } from '../../tools/lib/roofTone.mjs';

const file = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, 'utf8'));
const house = (over: Partial<BuildingRec> = {}): BuildingRec => ({ id: 61582767, t: 'house', h: 10, p: Float32Array.of(0, 0, 12, 0, 12, 9, 0, 9), ...over });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('vydané soubory k sobě patří a drží ručně ověřené domy', () => {
  const colours = joinRoofColours(file('roof-colours.json'), file('roof-colours-links.json'));
  expect(colours.size).toBe(54115);
  const kind = (id: number) => ROOF_TONES[colours.get(id)!].kind;
  for (const id of [31927541, 277931490, 32122124, 28911653]) expect(['grey', 'light']).toContain(kind(id));
  expect(kind(34169205)).toBe('green');
  // Červený plochý plech mimo centrum (docs/VYSKY-IPR.md): dům je plochý, barva zůstává červená.
  for (const id of [50060774, 62173394, 61597654]) expect(kind(id)).toBe('red');
  expect(() => joinRoofColours(file('roof-colours.json'), { ...file('roof-colours-links.json'), version: 'x' })).toThrow('nepatří');
});

it('soubor z ortofota nenese ID z OSM', () => {
  expect(Object.keys(file('roof-colours.json'))).not.toContain('ids');
});

it('barva určí krytinu, plochá střecha nemá tašky a údaj z OSM má přednost', () => {
  expect(buildingStyle(house({ roofColour: 'm' }))).toMatchObject({ covering: 'tile', roof: ROOF_TONES.m.pitched });
  expect(buildingStyle(house({ roofColour: 'b', t: 'apartments' }))).toMatchObject({ covering: 'metal', roof: ROOF_TONES.b.pitched });
  expect(buildingStyle(house({ roofColour: 'b' })).covering).toBe('slate'); // rodinný dům: eternit nebo betonové tašky
  expect(buildingStyle(house({ roofColour: 'f' }))).toMatchObject({ covering: 'metal', roof: ROOF_TONES.f.pitched });
  expect(buildingStyle(house({ roofColour: 'p' })).covering).toBe('copper');
  expect(buildingStyle(house({ roofColour: 'm', rise: 0 }))).toMatchObject({ roofShape: 'flat', covering: 'metal', surface: 'membrane', roof: ROOF_TONES.m.flat });
  expect(buildingStyle(house({ roofColour: 'b', rise: 3 })).surface).toBeUndefined();
  expect(buildingStyle(house({ rm: 'metal', rise: 0 })).surface).toBeUndefined();
  expect(buildingStyle(house({ roofColour: 'b', rm: 'roof_tiles' })).covering).toBe('tile');
});

it('odstín střechy: podle osvětlených bodů, směs barev, stín a koruny stromů nic', () => {
  const px = (...parts: [number, number[]][]) => parts.flatMap(([n, c]) => Array.from({ length: n }, () => c).flat());
  const red = [178, 128, 114], shade = [40, 42, 50], grey = [124, 124, 126];
  expect(roofTone(px([20, red], [10, [120, 86, 77]]))).toBe('m'); // stinný svah má stejný odstín
  expect(roofTone(px([20, grey], [5, shade]))).toBe('b');
  expect(roofTone(px([10, red], [30, shade]))).toBeNull();
  expect(roofTone(px([14, red], [16, grey]))).toBeNull();
  expect(roofTone(px([30, [86, 100, 80]]))).toBeNull();
  expect(roofTone(px([5, red]))).toBeNull();
  // ověřená krytina platí, měří se jen její odstín
  expect(ROOF_TONES[roofTone(px([5, red]), 'grey') as 'a'].kind).toBe('grey');
});

it('dům bez kóty dostane barvu a výšku si nechá', () => {
  const [a, b] = [house({ id: 5 }), house({ id: 6 })];
  const both = withRoofColours(new Map([[5, [215, 0]]]), new Map([[5, 'f'], [6, 'b']]));
  expect(applyRoofHeights([a, b], both, 185, () => 10)).toBe(1);
  expect(a).toMatchObject({ h: 20, rise: 0, roofColour: 'f' });
  expect(b).toMatchObject({ h: 10, roofColour: 'b' });
  expect(b.fixedTop).toBeUndefined();
});

it('výpadek barev nezruší kóty a pomalé barvy je nezdrží přes lhůtu', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const serve = (colours: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    /colours/.test(url) ? colours() : new Response(JSON.stringify(file(url.replace('data/', ''))))));
  serve(async () => new Response(null, { status: 404 }));
  const heights = await requestRoofHeights('data/').within(3200);
  expect(heights!.size).toBeGreaterThan(10000);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Barvy střech'), expect.anything());
  serve(() => new Promise(() => {}));
  expect((await requestRoofHeights('data/').within(3200))!.size).toBe(heights!.size);
});

it('kóty těsně před lhůtou nepropadnou kvůli barvám, které nedorazily', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn((url: string) => /colours/.test(url) ? new Promise(() => {}) :
    new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(file(url.replace('data/', ''))))), 2900))));
  let heights: RoofHeights | null | undefined;
  void requestRoofHeights('data/').within(3200).then((h) => { heights = h; });
  await vi.advanceTimersByTimeAsync(3190);
  expect(heights).toBeUndefined();
  await vi.advanceTimersByTimeAsync(20);
  expect(heights!.size).toBeGreaterThan(10000);
});

it('střecha plochá podle modelu IPR má hladký zašlý pás, šikmá tašky', () => {
  type P = [number, number, number];
  const near = (drop: number): [P, P, P][] => [[[0, 8, 0], [0, 8, 10], [10, 8 - drop, 0]], [[10, 8 - drop, 0], [0, 8, 10], [10, 8 - drop, 10]]];
  expect(iprFlat({ near: near(0.5) })).toBe(true); // 3°
  expect(iprFlat({ near: near(4) })).toBe(false); // 22°
  const marks = (drop: number, rm?: string, roofColour?: BuildingRec['roofColour']) => {
    const rec = house({ p: Float32Array.of(0, 0, 10, 0, 10, 10, 0, 10), rm, roofColour }), triangles = near(drop);
    const iprRoof = { eave: 8 - drop, near: triangles, far: triangles, details: [], joins: [], farJoins: [], risers: [], farRisers: [], seamWidth: 0 };
    const g = buildTileGeometry([{ rec, base: 0, top: 8, iprRoof } as unknown as PlacedBuilding], () => false)!;
    return new Set(Array.from(g.extra).filter((v) => v >= COVER.tile && v <= FLAT_COVER.membrane));
  };
  expect(marks(0.5)).toEqual(new Set([FLAT_COVER.membrane]));
  expect(marks(0.5, 'metal')).toEqual(new Set([COVER.metal]));
  expect(marks(4)).toEqual(new Set([COVER.tile]));
  // šedá střecha rodinného domu z ortofota: eternit jen na šikmé
  expect(marks(0.5, undefined, 'b')).toEqual(new Set([FLAT_COVER.membrane]));
  expect(marks(4, undefined, 'b')).toEqual(new Set([COVER.slate]));
});

it('světlá plochá střecha je běžně šedá, ne bílá, a zachovává pořadí odstínů', () => {
  const flat = (['e', 'f', 'g', 'h'] as const).map(k => parseInt(ROOF_TONES[k].flat.slice(1, 3), 16));
  expect(flat).toEqual([...flat].sort((a, b) => a - b));
  expect(flat[0]).toBeGreaterThan(parseInt(ROOF_TONES.a.flat.slice(1, 3), 16));
  expect(flat[3]).toBeLessThanOrEqual(0x98);
});
