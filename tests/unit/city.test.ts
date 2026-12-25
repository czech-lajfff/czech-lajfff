import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { lampFalloff } from '../../src/world/lampLight';
import { sunTimes, solarPosition, pragueUtcOffset, gameCalendar } from '../../src/city/sun';
import { CLIMATE, pickWeather, extendSegments, paramsAt, segmentAt, temperatureAt, forecast, roadGrip, weatherCrowdFactor, TRANSITION_H, WEATHER_TYPES, WEATHER_ICON, weatherIcon, type WeatherSegment } from '../../src/city/weatherModel';
import { facadeBounce, layoutLamps, layoutLampsSteps, inHistoricCore, LampStyle } from '../../src/city/lampLayout';
import { offsetRuns, pedTarget, pedestrianSurfaceLift } from '../../src/city/pedLogic';
import { ambienceMix } from '../../src/city/ambienceMix';
import { GridIndex } from '../../src/city/spatial';
import { mulberry32 } from '../../src/core/util';
import type { RoadRec } from '../../src/data/types';

describe('Slunce nad Prahou', () => {
  it('SEČ a SELČ', () => {
    expect(pragueUtcOffset(2026, 11, 1)).toBe(1);
    expect(pragueUtcOffset(2026, 6, 15)).toBe(2);
    // 2026: změna 29. 3. a 25. 10.
    expect(pragueUtcOffset(2026, 2, 28)).toBe(1);
    expect(pragueUtcOffset(2026, 2, 30)).toBe(2);
    expect(pragueUtcOffset(2026, 9, 24)).toBe(2);
    expect(pragueUtcOffset(2026, 9, 26)).toBe(1);
  });
  it('letní čas přepíná přesně v hodině změny i přes půlnoc a přelom roku', () => {
    // 29. 3. 2026 02:00 SEČ → 03:00 SELČ; 25. 10. 2026 03:00 SELČ → 02:00 SEČ.
    expect(pragueUtcOffset(2026, 2, 29, 0)).toBe(1);
    expect(pragueUtcOffset(2026, 2, 29, 1.99)).toBe(1);
    expect(pragueUtcOffset(2026, 2, 29, 2)).toBe(2);
    expect(pragueUtcOffset(2026, 2, 29, 24)).toBe(2);
    expect(pragueUtcOffset(2026, 9, 25, 0)).toBe(2);
    expect(pragueUtcOffset(2026, 9, 25, 2.99)).toBe(2);
    expect(pragueUtcOffset(2026, 9, 25, 3)).toBe(1);
    expect(pragueUtcOffset(2026, 9, 25, 24)).toBe(1);
    expect(pragueUtcOffset(2026, 11, 31, 23.99)).toBe(1);
    expect(pragueUtcOffset(2027, 0, 1, 0)).toBe(1);
    expect(pragueUtcOffset(2026, 5, 15, 24)).toBe(2);
  });
  it('poloha Slunce je spojitá přes půlnoc a přelom roku', () => {
    for (const [a, b] of [
      [solarPosition(2026, 11, 31, 24), solarPosition(2027, 0, 1, 0)],
      [solarPosition(2026, 5, 30, 24), solarPosition(2026, 6, 1, 0)],
      [solarPosition(2026, 2, 29, 24), solarPosition(2026, 2, 30, 0)],
    ]) {
      expect(a.elevation).toBeCloseTo(b.elevation, 10);
      expect(a.azimuth).toBeCloseTo(b.azimuth, 10);
    }
  });
  it('1. prosince: východ ~7:35, západ ~16:00', () => {
    const t = sunTimes(2026, 11, 1);
    expect(t.rise).toBeGreaterThan(7.4);
    expect(t.rise).toBeLessThan(7.75);
    expect(t.set).toBeGreaterThan(15.9);
    expect(t.set).toBeLessThan(16.2);
  });
  it('slunovrat v červnu: západ po 21:00 (SELČ)', () => {
    const t = sunTimes(2026, 5, 21);
    expect(t.rise).toBeLessThan(5.0);
    expect(t.set).toBeGreaterThan(21.1);
  });
  // U.S. Naval Observatory pro 50,0875° s. š., 14,4213° v. d. (UTC): začátek soumraku, východ, západ, konec soumraku;
  // azimut východu ze sférického trojúhelníku (deklinace dne, střed kotouče 0,833° pod obzorem)
  it.each([
    [2, 20, [4, 33], [5, 5], [17, 15], [17, 47], 89],
    [5, 21, [2, 8], [2, 53], [19, 16], [20, 1], 50],
    [8, 23, [4, 18], [4, 50], [16, 58], [17, 31], 89],
    [11, 21, [6, 20], [6, 59], [15, 2], [15, 41], 127],
  ] as const)('slunovraty a rovnodennosti proti tabulkám USNO (měsíc %i)', (m, d, dawn, rise, set, dusk, az) => {
    const off = pragueUtcOffset(2026, m, d), local = ([h, min]: readonly [number, number]) => h + min / 60 + off, deg = 180 / Math.PI;
    const t = sunTimes(2026, m, d), min = 1 / 60;
    expect(Math.abs(t.rise - local(rise))).toBeLessThan(min);
    expect(Math.abs(t.set - local(set))).toBeLessThan(min);
    // obraz (poloha) a telefon (časy) se shodnou: v uvedenou minutu je horní okraj kotouče na obzoru
    for (const h of [t.rise, t.set]) expect(solarPosition(2026, m, d, h).elevation * deg).toBeCloseTo(-0.833, 2);
    for (const h of [dawn, dusk]) expect(Math.abs(solarPosition(2026, m, d, local(h)).elevation * deg + 6)).toBeLessThan(0.25);
    expect(Math.abs(solarPosition(2026, m, d, t.rise).azimuth * deg - az)).toBeLessThan(1.5);
    expect(Math.abs(solarPosition(2026, m, d, t.set).azimuth * deg - (360 - az))).toBeLessThan(1.5);
  });
  // U.S. Naval Observatory API (https://aa.usno.navy.mil/api/rstt/oneday, 50,0875° s. š., 14,4213° v. d., tz=0):
  // začátek soumraku, východ, západ, konec soumraku v UTC, odečteno 21. 12. 2026.
  it.each([
    [2, 20, [4, 34], [5, 6], [17, 15], [17, 47]],
    [5, 21, [2, 8], [2, 53], [19, 16], [20, 0]],
    [8, 23, [4, 17], [4, 50], [16, 59], [17, 31]],
    [11, 21, [6, 20], [6, 58], [15, 2], [15, 41]],
  ] as const)('slunovraty a rovnodennosti 2027 proti tabulce USNO (měsíc %i)', (m, d, dawn, rise, set, dusk) => {
    const off = pragueUtcOffset(2027, m, d), local = ([h, min]: readonly [number, number]) => h + min / 60 + off, deg = 180 / Math.PI;
    const t = sunTimes(2027, m, d), min = 1 / 60;
    expect(Math.abs(t.rise - local(rise))).toBeLessThan(min);
    expect(Math.abs(t.set - local(set))).toBeLessThan(min);
    for (const h of [t.rise, t.set]) expect(solarPosition(2027, m, d, h).elevation * deg).toBeCloseTo(-0.833, 2);
    for (const h of [dawn, dusk]) expect(Math.abs(solarPosition(2027, m, d, local(h)).elevation * deg + 6)).toBeLessThan(0.25);
  });
  it('kolem letního slunovratu Slunce neklesne pod −18°, v prosinci ano', () => {
    const low = (m: number) => Math.min(...Array.from({ length: 24 }, (_, h) => (solarPosition(2026, m, 21, h).elevation * 180) / Math.PI));
    expect(low(5)).toBeGreaterThan(-17);
    expect(low(11)).toBeLessThan(-50);
  });
  it('poloha: v poledne na jihu, v noci pod obzorem', () => {
    const noon = solarPosition(2026, 11, 1, 12);
    expect(noon.elevation * 180 / Math.PI).toBeGreaterThan(15);
    expect(noon.elevation * 180 / Math.PI).toBeLessThan(20);
    expect(Math.abs(noon.azimuth - Math.PI)).toBeLessThan(0.15);
    expect(solarPosition(2026, 11, 1, 22).elevation).toBeLessThan(0);
    expect(solarPosition(2026, 11, 1, 16.5).elevation).toBeLessThan(0);
  });
  it('herní kalendář přetéká přes měsíc', () => {
    expect(gameCalendar(new Date(2026, 11, 31, 10), 1)).toEqual({ year: 2027, month: 0, day: 1 });
  });
});

describe('model počasí', () => {
  it('pravděpodobnosti každého měsíce dávají součet 1', () => {
    for (const row of CLIMATE) expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
  it('v létě nesněží, v prosinci převažuje oblačno a mlha', () => {
    for (let u = 0; u < 1; u += 0.01) expect(pickWeather(6, u)).not.toBe('snow');
    const n: Record<string, number> = {};
    for (let u = 0.0005; u < 1; u += 0.001) { const t = pickWeather(11, u); n[t] = (n[t] ?? 0) + 1; }
    expect(n.cloudy + n.fog).toBeGreaterThan(550);
    expect(n.clear).toBeLessThan(150);
    expect(n.snow).toBeGreaterThan(0);
  });
  it('sled úseků pokrývá čas a sníh se drží v mrazu', () => {
    const segs: WeatherSegment[] = [];
    extendSegments(segs, 24 * 60, mulberry32(3), (h) => (Math.floor(h / 24) < 30 ? 11 : 6), 0);
    expect(segs[segs.length - 1].start).toBeGreaterThan(24 * 60);
    for (let i = 1; i < segs.length; i++) {
      const d = segs[i].start - segs[i - 1].start;
      expect(d).toBeGreaterThanOrEqual(3);
      expect(d).toBeLessThanOrEqual(9);
    }
    // červencová část bez sněhu
    expect(segs.filter((s) => s.start > 24 * 31 && s.type === 'snow').length).toBe(0);
    const dec = segs.filter((s) => s.start < 24 * 30);
    const share = (t: string) => dec.filter((s) => s.type === t).length / dec.length;
    expect(share('clear')).toBeLessThan(0.3);
    expect(share('cloudy') + share('fog')).toBeGreaterThan(0.35);
  });
  it('přechod mezi úseky je plynulý', () => {
    const segs: WeatherSegment[] = [{ start: 0, type: 'clear', dt: 0 }, { start: 10, type: 'rain', dt: 0 }];
    expect(paramsAt(segs, 5).rain).toBe(0);
    expect(paramsAt(segs, 10).rain).toBe(1);
    const mid = paramsAt(segs, 10 - TRANSITION_H / 2);
    expect(mid.rain).toBeGreaterThan(0.3);
    expect(mid.rain).toBeLessThan(0.7);
    let prev = 0;
    for (let h = 8; h <= 10; h += 0.05) { const r = paramsAt(segs, h).rain; expect(r - prev).toBeLessThan(0.06); prev = r; }
    expect(segmentAt(segs, 9.99)).toBe(0);
    expect(segmentAt(segs, 10)).toBe(1);
  });
  it('teplota: maximum odpoledne, v prosinci kolem nuly', () => {
    expect(temperatureAt(11, 15, 0.2, 0)).toBeGreaterThan(temperatureAt(11, 5, 0.2, 0));
    expect(temperatureAt(11, 15, 0.2, 0)).toBeLessThan(5);
    expect(temperatureAt(6, 15, 0.2, 0)).toBeGreaterThan(20);
  });
  it('předpověď a vliv na jízdu a chodce', () => {
    const segs: WeatherSegment[] = [{ start: 0, type: 'fog', dt: 0 }, { start: 6, type: 'snow', dt: -2 }];
    const f = forecast(segs, 0, 4, 3, () => 11);
    expect(f.map((x) => x.type)).toEqual(['fog', 'fog', 'snow', 'snow']);
    expect(roadGrip(0, 0)).toBe(1);
    expect(roadGrip(1, 0)).toBeLessThan(1);
    expect(roadGrip(1, 1)).toBeGreaterThanOrEqual(0.55);
    expect(weatherCrowdFactor({ rain: 1, snow: 0, fog: 0, wind: 0 })).toBeLessThan(0.6);
    expect(WEATHER_TYPES).toHaveLength(6);
  });
});

describe('rozmístění lamp', () => {
  const road = (id: number, t: string, p: number[], w = 8, extra: Partial<RoadRec> = {}): RoadRec => ({ id, t, w, ...extra, p: Float32Array.from(extra.p ?? p) });
  it('rozestupy podél ulice a odsazení od osy', () => {
    const lamps = layoutLamps([road(1, 'residential', [3000, 3000, 3320, 3000])], []);
    expect(lamps.length).toBe(10);
    for (const l of lamps) expect(Math.abs(Math.abs(l.z - 3000) - 4.6)).toBeLessThan(0.11);
    const xs = lamps.map((l) => l.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(32, 0);
    // střídání stran
    expect(new Set(lamps.map((l) => Math.sign(l.z - 3000))).size).toBe(2);
  });
  it('po krocích (silnice, náměstí) stejný výsledek jako naráz', () => {
    const roads = [road(1, 'residential', [3000, 3000, 3320, 3000]), road(2, 'primary', [3000, 3050, 3320, 3050], 12), road(3, 'footway', [3000, 3020, 3320, 3020], 3)];
    const areas = [{ k: 'square', p: Float32Array.from([3100, 3100, 3200, 3100, 3200, 3200, 3100, 3200]) }] as unknown as Parameters<typeof layoutLamps>[1];
    const gen = layoutLampsSteps(roads, areas);
    let steps = 0, r = gen.next();
    for (; !r.done; r = gen.next()) steps++;
    expect(steps).toBe(roads.length + areas.length);
    expect(r.value).toEqual(layoutLamps(roads, areas));
  });
  it('zazděné místo nahradí druhá strana ulice nebo pár metrů vedle, hlavní třída se nemění', () => {
    const wall = (_x: number, z: number) => z > 3000;
    const lamps = layoutLamps([road(1, 'residential', [3000, 3000, 3320, 3000])], [], { blocked: wall });
    expect(lamps.length).toBe(10);
    for (const l of lamps) expect(l.z).toBeLessThan(3000);
    expect(layoutLamps([road(2, 'primary', [3000, 3000, 3320, 3000], 12)], [], { blocked: wall })).toHaveLength(10);
  });
  it('most má lampy i nad vodou, Karlův most jen svoje lucerny', () => {
    const water = (_x: number, _z: number, _cx: number, _cz: number, deck?: boolean) => !deck;
    const over = (name: string) => layoutLamps([road(9, 'secondary', [3000, 3000, 3260, 3000], 14, { bridge: 1, name })], [], { blocked: water });
    expect(over('Jiráskův most')).toHaveLength(20);
    expect(over('Jiráskův most').every((l) => l.bridge)).toBe(true);
    expect(over('Karlův most')).toHaveLength(0);
  });
  it('hlavní třída má lampy po obou stranách, tunel žádné', () => {
    const both = layoutLamps([road(2, 'primary', [3000, 3000, 3320, 3000], 12)], []);
    expect(both.length).toBe(20);
    expect(layoutLamps([road(3, 'primary', [3000, 3000, 3320, 3000], 12, { tunnel: 1 })], [])).toHaveLength(0);
  });
  it('kandelábry v historickém centru, stožáry mimo něj a na magistrále', () => {
    expect(inHistoricCore(0, 0)).toBe(true);
    expect(inHistoricCore(3000, -1500)).toBe(false);
    const center = layoutLamps([road(4, 'residential', [-100, 50, 100, 50])], []);
    expect(center.every((l) => l.style === LampStyle.Historic)).toBe(true);
    const mag = layoutLamps([road(5, 'primary', [-100, 50, 100, 50], 12)], []);
    expect(mag.every((l) => l.style === LampStyle.Modern)).toBe(true);
  });
  it('I. nádvoří Pražského hradu je bez lamp, okolí a ostatní náměstí zůstávají', () => {
    const t = decodeTile(readFileSync('public/data/world/t_-4_-1.bin')) as unknown as { roads: RoadRec[]; areas: Parameters<typeof layoutLamps>[1] };
    const yard = t.areas.find((a) => a.id === 1568419063)!, same = (areas: typeof t.areas) => layoutLamps(t.roads, areas).map((l) => `${l.x} ${l.z}`);
    const ring = Array.from({ length: yard.p.length / 2 }, (_, i) => [yard.p[i * 2], yard.p[i * 2 + 1]]);
    const inside = (key: string) => { const [x, z] = key.split(' ').map(Number); return ring.reduce((c, [ax, az], i) => { const [bx, bz] = ring[(i + 1) % ring.length]; return (az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !c : c; }, false); };
    const now = same(t.areas), other = same(t.areas.map((a) => (a === yard ? { ...a, id: 1 } : a)));
    expect(other.filter(inside).length).toBe(6); // sedmá by stála na přechodu
    expect(now.filter(inside)).toEqual([]);
    expect(now).toEqual(other.filter((k) => !inside(k)));
  });
  it('dlažbu I. nádvoří osvětluje odraz průčelí, jiné plochy ho nemají', () => {
    const t = decodeTile(readFileSync('public/data/world/t_-4_-1.bin')) as unknown as { areas: Parameters<typeof layoutLamps>[1] };
    const yard = t.areas.find((a) => a.id === 1568419063)!, glow = facadeBounce(t.areas);
    expect(facadeBounce(t.areas.filter((a) => a !== yard))).toEqual([]);
    expect(glow.length).toBeGreaterThan(8);
    // uprostřed nádvoří svítí průčelí dohromady tak, aby byla dlažba čitelná, a nikde nepřepálí
    const lit = (x: number, z: number) => glow.reduce((s, l) => s + l.power * lampFalloff(Math.hypot(l.x - x, l.z - z), l.h), 0);
    expect(lit(-1628, -254)).toBeGreaterThan(0.12);
    expect(Math.max(...glow.map((l) => lit(l.x, l.z)))).toBeLessThan(0.7);
    expect(lit(-1610, -160)).toBe(0);
  });
  it('pěší cesty nezdvojují lampy u silnice, zablokovaná místa se přeskočí', () => {
    const lamps = layoutLamps([road(6, 'residential', [3000, 3000, 3320, 3000]), road(7, 'footway', [3000, 3003, 3320, 3003], 2.5)], []);
    expect(lamps.length).toBeLessThan(14);
    const blocked = layoutLamps([road(8, 'residential', [3000, 3000, 3320, 3000])], [], { blocked: (x) => x > 3160 });
    expect(blocked.every((l) => l.x <= 3160)).toBe(true);
    // pět lamp na svých místech a šestá posunutá k začátku zablokovaného úseku
    expect(blocked.length).toBe(6);
  });
  it('náměstí dostane lampy po obvodu uvnitř plochy', () => {
    const sq = layoutLamps([], [{ id: 9, k: 'square', p: Float32Array.from([3000, 3000, 3100, 3000, 3100, 3100, 3000, 3100]) }]);
    expect(sq.length).toBeGreaterThanOrEqual(12);
    for (const l of sq) { expect(l.x).toBeGreaterThan(3000); expect(l.x).toBeLessThan(3100); expect(l.z).toBeGreaterThan(3000); expect(l.z).toBeLessThan(3100); }
  });
});

describe('chodci a ambient', () => {
  it('podrážky leží na vykresleném pásu, ne pod chodníkem ani nad holým okrajem', () => {
    expect(pedestrianSurfaceLift('residential', true)).toBeCloseTo(0.168, 6);
    expect(pedestrianSurfaceLift('secondary', true)).toBeCloseTo(0.176, 6);
    expect(pedestrianSurfaceLift('residential', false)).toBe(0);
    expect(pedestrianSurfaceLift('footway')).toBe(0.035);
    expect(pedestrianSurfaceLift('pedestrian')).toBe(0.05);
    expect(pedestrianSurfaceLift('residential', true, false, true)).toBe(0.075);
    expect(pedestrianSurfaceLift('footway', false, true)).toBe(0);
  });
  it('chodník je rovnoběžný s osou a končí u překážky', () => {
    const runs = offsetRuns([0, 0, 100, 0], 1, 5, () => 4);
    expect(runs).toHaveLength(1);
    for (let i = 1; i < runs[0].length; i += 2) expect(runs[0][i]).toBeCloseTo(4, 6);
    const left = offsetRuns([0, 0, 100, 0], -1, 5, () => 4);
    expect(left[0][1]).toBeCloseTo(-4, 6);
    const split = offsetRuns([0, 0, 100, 0], 1, 5, (cx) => (cx > 40 && cx < 60 ? null : 4));
    expect(split).toHaveLength(2);
  });
  it('v noci a v dešti méně chodců', () => {
    const day = pedTarget(180, 14, 1, 1);
    expect(pedTarget(180, 3, 1, 1)).toBeLessThan(day * 0.2);
    expect(pedTarget(180, 14, 0.55, 1)).toBeLessThan(day * 0.6);
    expect(pedTarget(180, 14, 1, 0.3)).toBeLessThan(day);
  });
  it('nulová místní váha, počasí nebo maximum nedá nikoho; malá kladná váha drží minimum 0,2', () => {
    expect(pedTarget(180, 14, 1, 0)).toBe(0);
    expect(pedTarget(180, 14, 1, -0.5)).toBe(0);
    expect(pedTarget(180, 14, 0, 1)).toBe(0);
    expect(pedTarget(0, 14, 1, 1)).toBe(0);
    expect(pedTarget(180, 14, 1, 0.05)).toBe(36);
  });
  it('míchání ambientu podle místa, času a počasí', () => {
    const env = { traffic: 1, crowd: 0.8, water: 0.6, park: 1, height: 2, tram: 0 };
    const day = ambienceMix(env, { hour: 13, month: 4, day: 15, temp: 20, elevation: 25, rain: 0, snow: 0, wind: 0.2 });
    const night = ambienceMix(env, { hour: 3, month: 4, day: 15, temp: 20, elevation: -15, rain: 0, snow: 0, wind: 0.2 });
    const rain = ambienceMix(env, { hour: 13, month: 4, day: 15, temp: 20, elevation: 25, rain: 1, snow: 0, wind: 0.5 });
    expect(night.traffic).toBeLessThan(day.traffic * 0.3);
    expect(night.crowd).toBeLessThan(day.crowd * 0.2);
    expect(night.birds).toBe(0);
    expect(rain.birds).toBe(0);
    expect(rain.rain).toBe(1);
    expect(day.river).toBeCloseTo(0.6, 6);
    const quiet = ambienceMix({ ...env, traffic: 0, water: 0 }, { hour: 13, month: 4, day: 15, temp: 20, elevation: 25, rain: 0, snow: 0, wind: 0 });
    expect(quiet.traffic).toBeLessThan(day.traffic);
    expect(quiet.river).toBe(0);
  });
  it('prostorový index po dlaždicích', () => {
    const g = new GridIndex<number>(50);
    g.add('a', 1, 10, 10);
    g.add('a', 2, 0, 0, 200, 0);
    g.add('b', 3, 120, 10);
    expect(g.query(10, 10, 5).sort()).toEqual([1, 2]);
    expect(g.query(130, 10, 20).sort()).toEqual([2, 3]);
    expect(g.removeChunk('a').length).toBe(2);
    expect(g.query(130, 10, 200)).toEqual([3]);
    expect(g.hasChunk('a')).toBe(false);
  });
});

describe('weatherIcon', () => {
  it('jasno v noci = Měsíc, jinak ikona typu počasí', () => {
    expect(weatherIcon('clear', true)).toBe('🌙');
    expect(weatherIcon('clear', false)).toBe(WEATHER_ICON.clear);
    for (const t of WEATHER_TYPES) if (t !== 'clear') expect(weatherIcon(t, true)).toBe(WEATHER_ICON[t]);
  });
});
