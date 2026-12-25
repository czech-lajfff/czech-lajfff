import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData, TransitRoute } from '../../src/data/types';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { filterParkingPlatforms, filterParkingRefuges, filterParkingStops, parkingStops, platformFaces, StopZones } from '../../src/vehicles/stopParking';

const route = (mode: string) => ({ mode, variants: [{ shape: [0, 100, 0, -100], stops: [{ name: 'A', x: 2, z: 0 }] }] }) as unknown as TransitRoute;

describe('auta v prostoru zastávky', () => {
  // jízda na sever (−z), vpravo je východ (+x), vůz přijíždí z +z
  const zones = new StopZones(parkingStops([route('tram')])), north = Math.PI;
  it('zakáže 30 m před označníkem a 5 m za ním', () => {
    for (const [z, hit] of [[-9, false], [-6, true], [0, true], [15, true], [31, true], [34, false]] as const) expect(zones.hit(5, z, north), `${z}`).toBe(hit);
  });
  it('protější strana ulice zůstane', () => {
    expect(zones.hit(-4, 10, 0)).toBe(false);
    expect(zones.hit(8, 10, 0)).toBe(false);
    expect(zones.hit(4, 10, 0)).toBe(true);
  });
  it('platí i pro autobusy, ne pro vlaky a metro', () => {
    expect(parkingStops([route('bus'), route('bus')])).toHaveLength(3);
    expect(parkingStops([route('rail'), route('metro')])).toHaveLength(0);
  });
  it('nechá pole beze změny, když není co vyřadit', () => {
    const cars = new Float32Array([-4, 10, 0]);
    expect(filterParkingStops(cars, zones)).toBe(cars);
    expect([...filterParkingStops(new Float32Array([5, 10, north, -4, 10, 0]), zones)]).toEqual([-4, 10, 0]);
  });
  it('u Národního divadla nikdo nestojí mezi nástupní hranou a tramvají', () => {
    const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, all = new StopZones(parkingStops(routes));
    const cars = decodeTile(readFileSync(`public/data/world/${tileFile(-1, 1)}`)).cars!, kept = filterParkingStops(cars, all);
    const near = (a: Float32Array) => { let n = 0; for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] + 459, a[i + 1] - 676) < 25) n++; return n; };
    expect(near(cars)).toBeGreaterThan(5);
    expect(kept.length).toBeLessThan(cars.length);
    expect(near(kept)).toBeLessThan(near(cars) - 5);
  });
  it('na ostrůvku ani podél něj nikdo nestojí, i když je delší než 30 m, na chodníku přes ulici ano', () => {
    // dva obdélníky podél koleje x = 0: ostrůvek 1,4–3 m a chodník 9–11 m od osy, oba 60 m dlouhé
    const quad = (x0: number, x1: number) => [x0, 0, 0, x1, 0, 0, x1, 0, 60, x0, 0, 60];
    const geo = { position: [...quad(1.4, 3), ...quad(9, 11)], road: Array.from({ length: 8 }, () => [0, 0, 0, 256]).flat(), index: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7] };
    const faces = platformFaces([geo], (x) => Math.abs(x), [0, 5, Math.PI], (kind) => kind === 1);
    expect(faces).toHaveLength(12);
    const cars = new Float32Array([2, 50, 0, 4.5, 50, 0, 8, 50, 0, 2, 66, 0]);
    expect([...filterParkingPlatforms(cars, faces)]).toEqual([8, 50, 0, 2, 66, 0]);
    expect(platformFaces([geo], (x) => Math.abs(x), [0, 200, Math.PI], () => true)).toHaveLength(0);
    expect(platformFaces([geo], (x) => Math.abs(x), [], (kind) => kind === 1, [[2, 0, 2, 60]])).toHaveLength(12);
  });
  it('mezi kolejí a jízdním pruhem v délce nástupiště nikdo nestojí, u obrubníku ano', () => {
    const road = (x: number) => x > 5 && x < 11, axis = (x: number) => Math.abs(x);
    const cars = new Float32Array([4, 40, 0, 4, 70, 0, -4, 40, 0]);
    expect([...filterParkingRefuges(cars, zones, axis, road)]).toEqual([4, 70, 0, -4, 40, 0]);
    expect(filterParkingRefuges(cars, zones, axis, (x) => x < 5)).toBe(cars);
  });
});
