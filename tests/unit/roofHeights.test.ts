import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error nástroj pipeline bez typů
import { edgeEave, flatLevel, isSingleStorey, mainRoof, remainder, requiredEdgeRise, roofRise, roofSamples, surveyRoof } from '../../tools/lib/roofHeights.mjs';
// @ts-expect-error nástroj pipeline bez typů
import { readRuianRoofs } from '../../tools/lib/ruianRoofs.mjs';

interface House { id: number; tags: Record<string, string>; foot: number; ring: number[]; w: number; h: number; data: number[] }
const { houses } = JSON.parse(readFileSync('tests/fixtures/pipeline/vysky-ruian.json', 'utf8')) as { houses: House[] };
const survey = (id: number) => {
  const b = houses.find((h) => h.id === id)!;
  const raster = { cell: 1, tiles: [{ e0: 0, n1: 0, w: b.w, h: b.h, data: b.data.map((v) => v / 10) }] };
  const found = surveyRoof(raster, b.ring.map((v, i) => (i % 2 ? -v : v)), b.foot);
  return { ...found, h: found.roofAsl && found.roofAsl - b.foot };
};

describe('výška domů s jedním podlažím z RÚIAN (#1419)', () => {
  it('U Tří zlatých zvonků a Věžníkovský palác dostanou výšku podle rastru', () => {
    expect(survey(29168936).h).toBeCloseTo(17, 0);
    expect(survey(32120227).h).toBeCloseTo(12.3, 0);
  });

  it('skutečně přízemní dům a obrys z několika křídel zůstanou', () => {
    expect(survey(houses[3].id).skip).toBe('prizemni');
    // Žádné křídlo nepřevládá: platí medián střechy, výška nad okapem se neměří.
    expect(survey(173673292)).toMatchObject({ rise: null });
  });

  it('vysoký soused na okraji ani komín výšku neurčí', () => {
    const low = Array.from({ length: 90 }, (_, i) => 205 + i / 50);
    expect(mainRoof([...low, ...Array(10).fill(225)]).asl).toBeLessThan(207);
    expect(mainRoof([...low, 225]).share).toBeGreaterThan(0.98);
  });

  it('malé pokrytí a málo pixelů nestačí', () => {
    const raster = (data: number[]) => ({ cell: 1, tiles: [{ e0: 0, n1: 10, w: 10, h: 10, data }] });
    const ring = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(roofSamples(raster(Array(100).fill(215)), ring)).toMatchObject({ inside: 100 });
    expect(surveyRoof(raster(Array(100).fill(215)), ring, 200).roofAsl).toBe(215);
    expect(surveyRoof(raster(Array.from({ length: 100 }, (_, i) => (i < 50 ? 215 : 0))), ring, 200).skip).toBe('pokryti');
    expect(surveyRoof(raster(Array(100).fill(215)), [0, 0, 4, 0, 4, 4, 0, 4], 200).skip).toBe('malo-pixelu');
    expect(surveyRoof(raster(Array(100).fill(207.5)), ring, 200).skip).toBe('prizemni');
    expect(surveyRoof(raster(Array(100).fill(207.7)), ring, 200).roofAsl).toBe(207.7);
  });

  it('podnož, ze které je odečtená věž, se měří bez věže', () => {
    // obrys 20 × 10 m: vlevo přízemní podnož (4 m), vpravo věž (60 m) jako vlastní building:part
    const raster = { cell: 1, tiles: [{ e0: 0, n1: 10, w: 20, h: 10, data: Array.from({ length: 200 }, (_, i) => (i % 20 < 9 ? 204 : 260)) }] };
    const outline = [0, 0, 20, 0, 20, 10, 0, 10], podium = { p: [0, 0, 9, 0, 9, 10, 0, 10] };
    expect(surveyRoof(raster, outline, 200).roofAsl).toBe(260);
    expect(surveyRoof(raster, remainder(outline, [podium]), 200).skip).toBe('prizemni');
    expect(remainder(outline, [{ p: outline }])).toBeUndefined(); // celý dům bez odečtené části
  });

  it('okap je spodek souvislé střechy, nízký přístavek ani komín ho neposune', () => {
    const slope = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
    const rise = (v: number[]) => { const s = v.sort((a, b) => a - b), { asl, from, share } = mainRoof(s); return roofRise(s, from, asl, share); };
    expect(rise(slope(206, 210, 100))).toBeCloseTo(3.7, 0);
    expect(rise([...slope(206, 210, 100), 203, 203, 203])).toBeCloseTo(3.7, 0);
    expect(rise(slope(212, 222, 200))).toBeGreaterThan(9); // vysoká střecha kostela přes celé pásmo 6 m
    expect(rise([...Array(97).fill(215), 215.4, 217, 217])).toBe(0); // plochá střecha s komínem
    // dům U Bílé řepy 182671131: hlavní střecha 243–246 m, nižší dvorní křídlo 238–241 m
    expect(rise([...slope(243, 246.4, 180), ...slope(238, 241, 80)])).toBeCloseTo(3.3, 0);
    expect(rise([...Array(60).fill(310.4), ...Array(40).fill(307.8)])).toBe(0); // dvě ploché střechy nad sebou
    // Müllerova vila 31985572: stupně 316,9, 320 a 322,5 m; šikmá střecha má plochu rozloženou
    expect(rise([...Array(153).fill(316.9), ...Array(56).fill(320), ...Array(10).fill(322.5)])).toBe(0);
  });

  it('rovný střed mezi šikmými křídly nestačí na plochou střechu, svislé stupně ano', () => {
    // 32 × 32 m: uprostřed rovina 220 m (66 % plochy), po obvodu 3 m střecha se sklonem 42°, nebo terasa o tři metry níž
    const house = (slope: boolean) => ({ cell: 1, tiles: [{ e0: 0, n1: 32, w: 32, h: 32, data: Array.from({ length: 1024 }, (_, i) => {
      const x = i % 32, y = Math.floor(i / 32), edge = Math.min(x, y, 31 - x, 31 - y);
      return edge > 2 ? 220 : slope ? 217.3 + 0.9 * edge : 217;
    }) }] }), ring = [0, 0, 32, 0, 32, 32, 0, 32], survey2 = (slope: boolean, flat = false) => surveyRoof(house(slope), ring, 200, undefined, false, flat);
    expect(survey2(false)).toMatchObject({ roofAsl: 220, rise: 0, even: 1 });
    expect(survey2(true).even).toBeLessThan(0.7);
    expect(survey2(true)).toMatchObject({ roofAsl: 220, rise: 2.7 });
    expect(survey2(true, true).rise).toBe(0); // výjimka podle ortofota
  });

  it('okap podle okraje hlavní střechy: nižší křídlo na menší části obvodu ho nestáhne', () => {
    // valba 30 × 20 m s okapem 311 a křídlo 16 m s okapem 307
    const data = Array.from({ length: 46 * 20 }, (_, i) => { const x = i % 46, y = Math.floor(i / 46); return x < 30 ? 311 + 0.3 * Math.min(x, y, 29 - x, 19 - y) : 307 + 0.4 * Math.min(y, 19 - y); });
    const raster = { cell: 1, tiles: [{ e0: 0, n1: 20, w: 46, h: 20, data }] }, ring = [0, 0, 46, 0, 46, 20, 0, 20];
    const { roofAsl, rise } = surveyRoof(raster, ring, 300);
    expect(roofAsl! - rise!).toBeLessThan(308);
    expect(edgeEave(raster, ring, roofAsl! - 6, roofAsl!)).toBeCloseTo(311, 0);
    expect(edgeEave(raster, ring, 400, 410)).toBeUndefined();
    expect(requiredEdgeRise(123, raster, ring, roofAsl)).toBeCloseTo(roofAsl! - 311, 0);
    expect(() => requiredEdgeRise(123, raster, ring, 410)).toThrow(/OSM 123.*edgeEave.*404.0–410.0.*keep-roof-tops/);
  });

  it('vydaný katalog: Beránka má okap hlavní střechy, ne nízkého křídla, a Thunovský palác beze změny', () => {
    const roofs = readRuianRoofs() as Map<number, [string, number, number]>, eave = (id: number) => roofs.get(id)![1] - roofs.get(id)![2];
    expect(eave(443159)).toBeGreaterThan(310.5); expect(eave(443159)).toBeLessThan(311.5);
    expect(eave(75838)).toBeCloseTo(214.6, 1);
  });

  it('vydaný katalog: domy se šikmou střechou na ortofotu ji mají, ploché zůstaly ploché', () => {
    const roofs = readRuianRoofs() as Map<number, [string, number, number]>;
    // U Modrého sloupu, U Zlatého koníčka, mansardy a šikmé uliční trakty s plochým dvorem
    for (const id of [173673168, 173673163, 277931490, 31927541, 34169205, 31515647, 31927537, 32122124]) expect(roofs.get(id)![2], `${id}`).toBeGreaterThan(2);
    // Baťův palác, palác ARA, Omnipol, Vídeňská bankovní jednota, Müllerova vila
    for (const id of [27909064, 30279413, 27627640, 173673111, 31985572]) expect(roofs.get(id)![2], `${id}`).toBe(0);
  });

  it('velké a obchodní domy: šikmé střechy mají výšku nad okapem, stupňovité a terasové ji mají 0', () => {
    const roofs = readRuianRoofs() as Map<number, [string, number, number]>;
    // U Machtů, dům 8264119, Thunovský palác, dům 5934396, Beránka, mansarda 30763886
    for (const id of [68676, 8264119, 75838, 5934396, 443159, 30763886]) expect(roofs.get(id)![2], `${id}`).toBeGreaterThan(2);
    // sportovní hala, terasový kancelářský dům a Státní tiskárna cenin; kóta zůstala
    for (const [id, asl] of [[62046801, 277.2], [34185007, 209.5], [66575, 219.7]] as const) expect(roofs.get(id)!.slice(1), `${id}`).toEqual([asl, 0]);
  });

  it('plochá střecha má kótu převládající plochy, ne strojovny; nejméně ale výšku z OSM', () => {
    const roof = [...Array(80).fill(223.8), ...Array(14).fill(226.6)];
    expect(flatLevel(roof, 0)).toBe(223.8);
    expect(flatLevel(Array.from({ length: 100 }, (_, i) => 206 + i * 0.04), 0)).toBeUndefined(); // šikmá střecha
    const flat = (main: number, share: number) => surveyRoof({ cell: 1, tiles: [{ e0: 0, n1: 10, w: 10, h: 10,
      data: Array.from({ length: 100 }, (_, i) => (i < share ? main : main + 2.8)) }] }, [0, 0, 10, 0, 10, 10, 0, 10], 200);
    expect(flat(223.8, 80)).toMatchObject({ roofAsl: 223.8, rise: 0 });
    expect(flat(205, 80)).toMatchObject({ roofAsl: 205, rise: 0 }); // nízká hlavní plocha: dům zůstane v katalogu
    // nižší křídlo 44 m² v jedné výšce, zbytek domu vysoký a členitý: kóta zůstane vysokému domu
    const wing = Array.from({ length: 100 }, (_, i) => (i < 44 ? 215 : i < 66 ? 220 + (i % 10) / 10 : 222 + (i % 20) / 10));
    expect(surveyRoof({ cell: 1, tiles: [{ e0: 0, n1: 10, w: 10, h: 10, data: wing }] }, [0, 0, 10, 0, 10, 10, 0, 10], 200).roofAsl).toBeGreaterThan(220);
    expect(flat(203, 40)).toMatchObject({ skip: 'prizemni' });
    expect(flat(223.8, 50)).toMatchObject({ roofAsl: 226.6, rise: 0 }); // žádná plocha nepřevládá: platí vrchol
  });

  it('kusy zbytku se měří dohromady a dvůr se nepočítá', () => {
    const raster = { cell: 1, tiles: [{ e0: 0, n1: 10, w: 20, h: 10, data: Array(200).fill(215) }] };
    const pieces = [{ p: [0, 0, 8, 0, 8, 10, 0, 10], holes: [[2, 2, 6, 2, 6, 6, 2, 6]] }, { p: [12, 0, 20, 0, 20, 10, 12, 10] }];
    expect(roofSamples(raster, remainder([0, 0, 20, 0, 20, 10, 0, 10], pieces)).inside).toBe(80 - 16 + 80);
  });

  it('vydané kóty domů s odečtenou částí patří zbytku: muzeum hudby 18 m, podnož věže bez kóty', () => {
    const roofs = readRuianRoofs();
    expect(roofs.get(28921026)[1]).toBe(210.4);
    expect(roofs.has(98508010)).toBe(false);
  });

  it('domy s dvorem (relace) mají skutečnou výšku: Imperial, Kaiserštejnský palác, U Machtů, U Zlatého melounu', () => {
    const roofs = readRuianRoofs();
    expect([161614, 73235, 68676, 2318361].map(id => roofs.get(id)?.[1])).toEqual([222.1, 218.5, 211.9, 212.6]);
    expect(roofs.has(1391107)).toBe(false); // převážně přízemní, kóta by platila jen pro malou vyšší část
  });

  it('platí jen pro cesty a relace z RÚIAN bez výšky v metrech, ne pro garáže a části', () => {
    const el = (tags: object, type = 'way') => ({ type, id: 1, tags: { building: 'residential', 'building:levels': '1', 'ref:ruian:building': '1', ...tags } });
    expect(isSingleStorey(el({}))).toBe(true);
    for (const tags of [{ height: '6' }, { building: 'garage' }, { 'building:part': 'yes' }, { 'building:levels': '2' }, { min_height: '3' },
      { 'ref:ruian:building': undefined }, { barrier: 'city_wall' }]) expect(isSingleStorey(el(tags)), JSON.stringify(tags)).toBe(false);
    expect([el({}, 'relation'), el({}, 'node'), el({ building: 'garage' }, 'relation')].map(isSingleStorey)).toEqual([true, false, false]);
  });
});

it('vydaný katalog je seřazený, úplný a drží kóty (IPR) odděleně od ID a RÚIAN (OSM)', () => {
  const read = (f: string) => JSON.parse(readFileSync(`tools/data/${f}.json`, 'utf8'));
  const heights = read('ruian-roof-heights'), links = read('ruian-roof-heights-links');
  expect(Object.keys(heights)).not.toEqual(expect.arrayContaining(['ids']));
  expect(Object.keys(links)).not.toEqual(expect.arrayContaining(['asl']));
  expect([heights.license, links.license]).toEqual(['CC BY 4.0', 'ODbL 1.0']);
  expect(heights.attribution).toBe('datový podklad © IPR Praha');
  const rows = [...readRuianRoofs()] as [number, [string, number]][];
  expect(rows.length).toBe(heights.asl.length);
  expect(rows.every(([id], i) => id > (rows[i - 1]?.[0] ?? 0))).toBe(true);
  for (const [, [ruian, asl]] of rows) if (!/^\d+(;\d+)*$/.test(ruian) || !(asl > 170 && asl < 430)) throw new Error(`${ruian}: ${asl}`);
  const licence = readFileSync('public/data/LICENSE-DATA.md', 'utf8');
  for (const f of ['ruian-roof-heights', 'ruian-roof-heights-links']) expect(licence).toContain(`| \`tools/data/${f}.json\``);
});
