import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLEAR_VIS, kindOf, MAX_AGE, parseOpenMeteo, precipVis, readCached, realParams, sampleAt, surfaceAt,
  typeOf, usable, windVector, type RealWeather, type WeatherSample,
} from '../../src/city/realWeather';
import { WEATHER_CACHE_KEY, WEATHER_URL, WeatherFeed } from '../../src/city/weatherFeed';
import { Weather } from '../../src/city/Weather';

const raw = (name: string): unknown => JSON.parse(readFileSync(new URL(`../fixtures/weather/${name}.json`, import.meta.url), 'utf8'));
/** uložený den a čas v něm (hodina UTC) */
const day = (name: string, hour: number): { r: RealWeather; t: number } => {
  const t0 = (raw(name) as { hourly: { time: number[] } }).hourly.time[0], t = t0 + hour * 3600;
  return { r: parseOpenMeteo(raw(name), t)!, t };
};
const at = (name: string, hour: number) => { const { r, t } = day(name, hour); return sampleAt(r, t)!; };

describe('převod skutečného počasí na hru', () => {
  it('jasno: bez mraků, mlhy a srážek', () => {
    const s = at('clear', 18);
    expect(kindOf(s)).toBe('clear');
    expect(realParams(s)).toMatchObject({ cloud: 0, fog: 0, rain: 0, snow: 0 });
    expect(s.temp).toBeCloseTo(32.2);
  });

  it('déšť: síla podle mm/h, zataženo', () => {
    const s = at('rain', 0), p = realParams(s);
    expect(kindOf(s)).toBe('rain');
    expect(s.rain).toBeCloseTo(3.2);
    expect(p.rain).toBeCloseTo(0.63, 1);
    expect(p.cloud).toBe(1);
    expect(realParams(at('rain', 18)).rain).toBeLessThan(0.25);
    expect(kindOf(at('rain', 18))).toBe('drizzle');
  });

  it('sníh: sněžení, pokrývka podle výšky sněhu, krátká dohlednost', () => {
    const { r, t } = day('snow', 9), s = sampleAt(r, t)!, p = realParams(s);
    expect(kindOf(s)).toBe('snow');
    expect(p.snow).toBeGreaterThan(0.4);
    expect(p.rain).toBe(0);
    expect(p.fog).toBeGreaterThan(0.8);
    expect(surfaceAt(r, t)).toEqual({ wet: 0, snowCover: 1 });
  });

  it('vichřice: nárazy dají silný vítr, jihozápadní vane na severovýchod', () => {
    const s = at('storm-wind', 15);
    expect(kindOf(s)).toBe('drizzle');
    expect(kindOf(at('storm-wind', 6))).toBe('wind');
    expect(realParams(s).wind).toBeGreaterThan(0.9);
    const [x, z] = windVector(s.dir);
    expect(x).toBeGreaterThan(0.5);
    expect(z).toBeLessThan(-0.3);
  });

  it('bouřka: přívalový déšť a po něm mokré silnice, které oschnou', () => {
    const { r, t } = day('thunder', 15);
    expect(kindOf(sampleAt(r, t)!)).toBe('thunder');
    expect(typeOf('thunder', 21)).toBe('rain');
    expect(realParams(sampleAt(r, t)!).rain).toBe(1);
    expect(surfaceAt(r, t - 3 * 3600).wet).toBe(0);
    expect(surfaceAt(r, t + 3600).wet).toBeGreaterThan(0.7);
    expect(surfaceAt(r, t + 8 * 3600).wet).toBeLessThan(0.3);
  });

  it('současný stav má přednost a úhrn za 15 minut se převede na hodinu', () => {
    const o = raw('overcast') as { current: Record<string, number>; hourly: unknown };
    const r = parseOpenMeteo({ ...o, current: { ...o.current, rain: 0.5 } }, o.current.time)!;
    const s = sampleAt(r, o.current.time)!;
    expect(s.rain).toBeCloseTo(2);
    expect(s.temp).toBeCloseTo(-2.4);
    expect(kindOf(sampleAt(parseOpenMeteo(o, 0)!, o.current.time)!)).toBe('overcast');
  });

  it('mezi vzorky plynule, směr větru kratší stranou přes sever', () => {
    const base = { temp: 0, cloud: 0, rain: 0, snow: 0, depth: 0, vis: 20000, wind: 4, gust: 6, code: 0 };
    const r = { fetchedAt: 0, samples: [{ ...base, t: 0, dir: 350 }, { ...base, t: 3600, dir: 30, temp: 4 }] };
    expect(sampleAt(r, 1800)).toMatchObject({ temp: 2, dir: 10 });
    expect(sampleAt(r, -1)).toBeNull();
    expect(sampleAt(r, 3601)).toBeNull();
  });

  it('nečitelná odpověď nebo mezipaměť = null, data starší než 6 h se nepoužijí', () => {
    for (const x of [null, 'chyba', {}, { hourly: {} }, { hourly: { time: [1, 2] } }, { error: true, reason: 'limit' }]) expect(parseOpenMeteo(x, 0)).toBeNull();
    const { r, t } = day('rain', 3);
    expect(readCached(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(readCached({ ...r, samples: [{ t: 1 }, { t: 2 }] })).toBeNull();
    expect(usable(r, t)).toBe(true);
    expect(usable(r, t + 7 * 3600)).toBe(false);
    expect(usable(null, t)).toBe(false);
  });

  it('směr větru je jednotkový vektor a přes 360° se opakuje (0 = sever, 90 = východ)', () => {
    for (const deg of [0, 45, 90, 135, 180, 270, 360, 450, -90, -360, 720]) {
      const [x, z] = windVector(deg);
      expect(x * x + z * z).toBeCloseTo(1, 12);
      const [rx, rz] = windVector(((deg % 360) + 360) % 360);
      expect(x).toBeCloseTo(rx, 12);
      expect(z).toBeCloseTo(rz, 12);
    }
    for (const [deg, x, z] of [[0, 0, 1], [90, -1, 0], [180, 0, -1], [270, 1, 0]] as const) {
      const [vx, vz] = windVector(deg);
      expect(vx).toBeCloseTo(x, 12);
      expect(vz).toBeCloseTo(z, 12);
    }
  });

  it('směr větru mezi vzorky jde kratší cestou přes sever v obou směrech', () => {
    const base = { temp: 0, cloud: 0, rain: 0, snow: 0, depth: 0, vis: 20000, wind: 4, gust: 6, code: 0 };
    const pair = (a: number, b: number) => ({ fetchedAt: 0, samples: [{ ...base, t: 0, dir: a }, { ...base, t: 3600, dir: b }] });
    const up = pair(350, 10), down = pair(10, 350);
    expect(sampleAt(up, 1800)!.dir).toBeCloseTo(0, 10);
    expect(sampleAt(up, 0)!.dir).toBeCloseTo(350, 10);
    expect(sampleAt(up, 3600)!.dir).toBeCloseTo(10, 10);
    expect(sampleAt(down, 1800)!.dir).toBeCloseTo(0, 10);
    expect(sampleAt(down, 900)!.dir).toBeCloseTo(5, 10);
    expect(sampleAt(down, 2700)!.dir).toBeCloseTo(355, 10);
  });

  it('sampleAt při stejném čase sousedních vzorků nevrátí NaN', () => {
    const base = { temp: 12, cloud: 0.5, rain: 0, snow: 0, depth: 0, vis: 20000, wind: 4, gust: 6, dir: 90, code: 0 };
    const r = { fetchedAt: 0, samples: [{ ...base, t: 1000 }, { ...base, t: 1000, temp: 15 }] };
    const s = sampleAt(r, 1000)!;
    expect(s).not.toBeNull();
    expect(Number.isFinite(s.temp)).toBe(true);
    expect(Number.isFinite(s.dir)).toBe(true);
    expect(s.temp).toBe(12);
  });
});

describe('počasí ve hře podle skutečných dat', () => {
  const H = 20000 * 24 + 10;
  it('start ve skutečném počasí bez přechodu, předpověď z týchž dat', () => {
    const { r, t } = day('snow', 9), w = new Weather(() => 11, 1);
    w.snap(H);
    w.real = r;
    expect(w.snapReal(H, t)).toBe(true);
    expect(w).toMatchObject({ type: 'snow', kind: 'snow', snowCover: 1 });
    expect(w.temp).toBeCloseTo(-2.3);
    w.update(0.016, H, t);
    const fc = w.forecast(H + 2, 8, 3);
    expect(fc.map((f) => f.hour - H)).toEqual([2, 5, 8, 11, 14].filter((h) => 9 + h <= 23));
    expect(fc[0]).toMatchObject({ type: 'snow', temp: -2 });
  });

  it('bez dat, se starými daty a s ručně nastavenými hodinami plynule klimatický model', () => {
    const { r, t } = day('rain', 0), w = new Weather(() => 6, 1);
    w.real = r;
    w.snapReal(H, t);
    expect(w.p.rain).toBeGreaterThan(0.6);
    for (const now of [null, t + 8 * 3600]) { w.update(0.016, H, now); expect(w.sample).toBeNull(); }
    expect(w.p.rain).toBeGreaterThan(0.5); // žádný skok
    w.force('clear');
    w.update(0.016, H, t);
    expect(w.sample).toBeNull();
    expect(w.kind).toBe('clear');
  });
});

describe('stahování počasí', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const NOW = (raw('overcast') as { current: { time: number } }).current.time + 60;

  it('dotaz s pevnými souřadnicemi Prahy, obnova po 15 minutách, mezipaměť po novém načtení', async () => {
    const urls: string[] = [], s = store();
    const deps = { store: s, online: () => true, fetch: async (u: string) => { urls.push(u); return { ok: true, json: async () => raw('overcast') }; } };
    const f = new WeatherFeed(deps);
    await f.tick(NOW);
    expect(urls).toEqual([WEATHER_URL]);
    expect(WEATHER_URL).toContain('latitude=50.0875&longitude=14.4213');
    expect(usable(f.data, NOW)).toBe(true);
    expect(f.tick(NOW + 800)).toBeNull();
    const again = new WeatherFeed(deps);
    expect(again.data).toEqual(f.data);
    expect(again.tick(NOW + 800)).toBeNull();
    await again.tick(NOW + 901);
    expect(urls.length).toBe(2);
  });

  it('bez sítě se neptá, chyba serveru ani sítě nic nevyhodí a zkusí se znovu za 5 minut', async () => {
    let n = 0;
    expect(new WeatherFeed({ store: null, online: () => false, fetch: async () => { n++; throw new Error(); } }).tick(NOW)).toBeNull();
    expect(n).toBe(0);
    for (const fetch of [async () => { n++; throw new TypeError('Failed to fetch'); }, async () => { n++; return { ok: false, json: async () => ({}) }; }, async () => { n++; return { ok: true, json: async () => { throw new SyntaxError(); } }; }]) {
      n = 0;
      const f = new WeatherFeed({ store: null, online: () => true, fetch });
      await f.tick(NOW);
      expect(f.data).toBeNull();
      expect(f.tick(NOW + 200)).toBeNull();
      await f.tick(NOW + 301);
      expect(n).toBe(2);
    }
  });

  it('poškozená mezipaměť se ignoruje', () => {
    const s = store();
    s.setItem(WEATHER_CACHE_KEY, '{"fetchedAt":');
    expect(new WeatherFeed({ store: s, online: () => false }).data).toBeNull();
  });
});

const makeSample = (overrides: Partial<WeatherSample> = {}): WeatherSample => ({
  t: 0, temp: 10, cloud: 0.4, rain: 0, snow: 0, depth: 0, vis: 20000, wind: 2, gust: 3, dir: 270, code: 0,
  ...overrides,
});

describe('realWeather dohlednost a parametry', () => {
  it('precipVis nechává jasnou oblohu nedotčenou a při plném dešti či sněhu dohled zkrátí na 45 % / 40 %', () => {
    expect(CLEAR_VIS).toBe(3200);
    expect(precipVis(0, 0)).toBe(1);
    expect(precipVis(1, 0)).toBeCloseTo(0.45, 12);
    expect(precipVis(0, 1)).toBeCloseTo(0.4, 12);
  });

  it('precipVis déšť a sníh násobí: poloviční hodnoty dají 0,725 × 0,7 a plné obojí 0,18', () => {
    expect(precipVis(0.5, 0.5)).toBeCloseTo(0.725 * 0.7, 12);
    expect(precipVis(1, 1)).toBeCloseTo(0.18, 12);
    expect(precipVis(0.5, 0)).toBeCloseTo(0.725, 12);
    expect(precipVis(0, 0.5)).toBeCloseTo(0.7, 12);
  });

  it('realParams při dohlednosti alespoň CLEAR_VIS mlhu nedoplňuje a při nulové dohlednosti je mlha plná', () => {
    expect(realParams(makeSample({ vis: CLEAR_VIS })).fog).toBe(0);
    expect(realParams(makeSample({ vis: CLEAR_VIS * 2 })).fog).toBe(0);
    expect(realParams(makeSample({ vis: 0 })).fog).toBe(1);
  });

  it('realParams při poloviční dohlednosti bez srážek dá mlhu podle zbytku po škálování 0,96', () => {
    expect(realParams(makeSample({ vis: CLEAR_VIS / 2 })).fog).toBeCloseTo(0.5 / 0.96, 12);
    expect(realParams(makeSample({ vis: CLEAR_VIS / 4 })).fog).toBeCloseTo(0.75 / 0.96, 12);
  });

  it('realParams srážkami už zkrácenou dohlednost znovu jako mlhu nepočítá', () => {
    // Silný déšť (8 mm/h) sám zkracuje dohled na 45 %; naměřených 3200 m tak mlhu nepřidá.
    const rainy = realParams(makeSample({ rain: 8, vis: CLEAR_VIS }));
    expect(rainy.rain).toBe(1);
    expect(rainy.fog).toBe(0);
    // Slabší déšť 2 mm/h je v parametrech polovina (odmocnina z 2/8) a dohled 3200 m mlhu stále nedoplní.
    const drizzle = realParams(makeSample({ rain: 2, vis: CLEAR_VIS }));
    expect(drizzle.rain).toBeCloseTo(0.5, 12);
    expect(drizzle.fog).toBe(0);
  });

  it('realParams škáluje déšť a sníh odmocninou a stopové srážky pod TRACE nuluje', () => {
    expect(MAX_AGE).toBe(6 * 3600);
    expect(realParams(makeSample({ snow: 0.5 })).snow).toBeCloseTo(0.5, 12);
    expect(realParams(makeSample({ snow: 2 })).snow).toBe(1);
    expect(realParams(makeSample({ rain: 0.04 })).rain).toBe(0);
    expect(realParams(makeSample({ snow: 0.04 })).snow).toBe(0);
  });
});
