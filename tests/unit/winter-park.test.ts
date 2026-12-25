import { describe, expect, it } from 'vitest';
import { snowballDensity, snowmanTier, snowSeason, winterCandidate, winterLawn, type SnowHour } from '../../src/city/winterParkLogic';
import type { TileData } from '../../src/data/types';
import { generatePerson } from '../../src/people/generator';
import { BODIES } from '../../src/people/archetypes';
import { Weather } from '../../src/city/Weather';
import type { WeatherSample } from '../../src/city/realWeather';

const sample = (hours: number, snow = 0, temp = -2): SnowHour => ({ hours, snow, temp, rain: 0 });
const seeds = Array.from({ length: 512 }, (_, i) => i);
const tiers = (cover: number, weather: SnowHour[], day: number, hour: number) =>
  seeds.map((s) => snowmanTier(snowSeason(cover, weather), s, day, hour));

describe('sněhuláci po sněžení', () => {
  it('nejsou za čerstvého sněžení; po první noci přibývají, bez náhody za snímek', () => {
    const fresh = [sample(5, 1)];
    expect(tiers(0.9, fresh, 100, 15).every((n) => n === 0)).toBe(true);
    const next = tiers(0.9, [...fresh, sample(24)], 101, 15);
    const later = tiers(0.9, [...fresh, sample(48)], 102, 15);
    expect(next.filter(Boolean).length).toBeGreaterThan(80);
    expect(later.filter(Boolean).length).toBeGreaterThan(next.filter(Boolean).length);
    expect(tiers(0.9, [...fresh, sample(24)], 101, 15)).toEqual(next);
    expect(later.every((n, i) => n >= next[i])).toBe(true);
  });

  it('v oblevě se zmenší a bez pokrývky zmizí i staré kusy', () => {
    const cold = [sample(6, 1), sample(24)];
    const before = tiers(0.85, cold, 101, 15), after = tiers(0.25, [...cold, sample(2, 0, 3.5)], 101, 17);
    expect(after.some((n, i) => n > 0 && n < before[i])).toBe(true);
    expect(after.every((n, i) => n <= before[i])).toBe(true);
    expect(tiers(0, cold, 101, 15).every((n) => n === 0)).toBe(true);
    expect(snowSeason(0.7, [...cold, sample(8, 0, 8), sample(2, 1)]).age).toBeLessThan(3);
  });

  it('již ležícímu sněhu nepřičítá nepozorované hodiny', () => {
    const history = [{ ...sample(1), cover: 0.8 }];
    expect(snowSeason(0.8, history).age).toBe(1);
    expect(tiers(0.8, history, 101, 13).some(Boolean)).toBe(false);
    expect(tiers(0.8, [{ ...history[0], hours: 30 }], 101, 13).some(Boolean)).toBe(true);
  });

  it('neudělá pokrývku ze srážek bez naměřené výšky ani ze samotné náhlé výšky bez sněžení', () => {
    const dry = { ...sample(1, 1), cover: 0 };
    const warm = { ...sample(2, 1, 4), cover: 0.8 };
    const cold = { ...sample(26), cover: 0.8 };
    expect(snowSeason(0, [dry, dry]).age).toBe(0);
    expect(snowSeason(0.8, [{ ...dry, snow: 0 }, warm, cold]).age).toBe(0);
    expect(snowSeason(0.8, [dry, { ...warm, temp: -2 }, cold]).age).toBe(28);
  });

  it('skutečná obleva sleduje UTC, nikoli délku simulace nebo místní skok hodin', () => {
    const weather = new Weather(() => 1, 7);
    const end = Date.UTC(2027, 0, 15, 11) / 1000;
    const points: WeatherSample[] = Array.from({ length: 49 }, (_, i) => ({
      t: end + (i - 40) * 3600, temp: i < 40 ? -2 : 4, cloud: 0, rain: 0,
      snow: i === 3 ? 1 : 0, depth: i < 3 || i >= 48 ? 0 : 4, code: 0, dir: 0, wind: 0, gust: 0, vis: 3000,
    }));
    weather.real = { samples: points, fetchedAt: end };
    const h = end / 3600 + 1;
    expect(weather.snapReal(h, end)).toBe(true);
    const read = () => snowSeason(weather.winterCover(true), weather.snowHistory(true));
    const before = read();
    expect(before.age).toBeGreaterThan(30);
    expect(before.cover).toBeCloseTo(4 / 6);
    weather.update(30, h + 1, end); // poskočí jen místní čas / animace
    expect(read()).toEqual(before);
    weather.update(0.01, h + 2, end + 3600);
    expect(read().thaw).toBeCloseTo(before.thaw + 3.5);
    weather.update(0.01, h + 9, end + 8 * 3600);
    expect(weather.winterCover(true)).toBe(0); // zastaralá data: nevzniká náhradní skutečný sníh
  });

  it('historie force zachová zasněžené hodiny po přepnutí i po vypršení vynucení', () => {
    const weather = new Weather(() => 1, 7);
    const h = 5000;
    weather.restore({ seed: 7, segs: [h - 8, 0, -6, h + 60, 0, -6], wet: 0, snowCover: 0 }, h, h);
    expect(weather.winterCover(true)).toBe(0);
    weather.force('snow', 6.25);
    weather.update(1, h + 5.5);
    weather.force('clear', 4);
    weather.update(30, h + 10);
    expect(weather.snowHistory().filter((s) => s.snow > 0).reduce((sum, s) => sum + s.hours, 0)).toBe(5.5);
    weather.force('snow', 2.25);
    weather.update(30, h + 13);
    expect(weather.snowHistory().filter((s) => s.snow > 0).reduce((sum, s) => sum + s.hours, 0)).toBe(7.75);
  });
});

const rect = (a: number, b: number, c: number, d: number) => Float32Array.of(a, b, c, b, c, d, a, d);
const blank = (): TileData => ({ tx: 0, tz: 0, buildings: [], roads: [], rails: [], areas: [], pois: [],
  trees: new Float32Array(), treeInfo: new Float32Array(), hedges: new Float32Array() });
describe('místa na trávě', () => {
  it('vynechají obrys, dlažbu, díru, silnici i chodník z vedlejší dlaždice', () => {
    const home = blank(), neighbor = blank();
    home.areas.push({ id: 1, k: 'grass', p: rect(0, 0, 30, 30), holes: [rect(2, 2, 7, 7)] });
    home.areas.push({ id: 2, k: 'square', p: rect(2, 17, 7, 24) });
    neighbor.roads.push({ id: 7, p: Float32Array.of(14, 0, 14, 30), w: 6, t: 'residential', pkL: 1 });
    const check = (x: number, z: number) => winterLawn(x, z, 0.9, home, [home, neighbor]);
    expect(check(25, 16)).toBe('grass');
    expect(check(0.4, 22)).toBeNull();
    expect(check(4, 4)).toBeNull();
    expect(check(4, 20)).toBeNull();
    expect(check(14, 18)).toBeNull();
    expect(check(21, 21)).toBeNull();
    expect(check(32, 18)).toBeNull();
    home.areas.push({ id: 8, k: 'flowerbed', p: rect(23, 18, 27, 21) });
    neighbor.pois.push({ id: 9, k: 'historic', x: 25, z: 11 });
    expect(check(25, 17.4)).toBeNull();
    expect(check(25, 15)).toBeNull();
    expect(check(25, 24)).toBe('grass');
  });

  it('kandidát je stabilní v buňce a nezáleží na pořadí vyhledávání', () => {
    const p = winterCandidate(-2, 1, 24, 0);
    expect(p.x).toBeGreaterThan(-48);
    expect(p.x).toBeLessThan(-24);
    expect(winterCandidate(-2, 1, 24, 1).seed).toBe(p.seed);
    expect(winterCandidate(-2, 1, 24, 0)).toEqual(p);
  });
});

it('skupinky jsou jen na sněhu a za světla; nejčastěji odpoledne v parku o víkendu', () => {
  const peak = snowballDensity(0.7, -3, 14, true, true, true);
  expect(peak).toBeGreaterThan(0);
  expect(peak).toBeLessThan(0.6);
  for (const p of [
    snowballDensity(0.7, -3, 10, true, true, true), snowballDensity(0.7, -3, 14, false, true, true),
    snowballDensity(0.7, -3, 14, true, true, false), snowballDensity(0.7, -11, 14, true, true, true),
    snowballDensity(0.7, 4, 14, true, true, true),
  ]) { expect(p).toBeGreaterThan(0); expect(p).toBeLessThan(peak); }
  expect(snowballDensity(0.7, -3, 14, true, false, true)).toBe(0);
  expect(snowballDensity(0, -3, 14, true, true, true)).toBe(0);
  for (const kind of ['adult', 'child'] as const) {
    for (const seed of seeds.slice(0, 24)) expect(BODIES[generatePerson(seed, { temp: 0 }, kind).body].kind).toBe(kind);
  }
});
