import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { millSplash } from '../../src/city/Ambience';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { GROTTO, PAVILION } from '../../src/world/grebovka';
import { KAMPA_MILL_WHEEL } from '../../src/world/kampaMillWheel';
import { landmarkFloors } from '../../src/world/landmarkFloors';
import { TOWERS } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { doy } from '../../src/world/seasons';
import { rowAngle, vineGeometry, vineSeason, vineyardRows } from '../../src/world/vineyards';

const build = (key: string, lod: number) => {
  const k = new TowerKit();
  k.lod = lod;
  TOWER_MODELS[key](k);
  let tris = 0;
  const box = new THREE.Box3();
  k.group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
    for (const v of o.geometry.attributes.position.array) if (!Number.isFinite(v)) throw new Error(`${key}: neplatný vrchol`);
    box.expandByObject(o);
  });
  return { k, tris, box };
};

describe('Havlíčkovy sady', () => {
  it('altán i jeskyně mají hrubší úrovně se stejnou siluetou a málo trojúhelníky', () => {
    for (const [key, budget] of [['vineyardPavilion', [9500, 2500, 1700]], ['grotto', [8500, 2500, 1500]]] as const) {
      const levels = [0, 1, 2].map(lod => build(key, lod));
      levels.forEach((l, i) => expect(l.tris, `${key} ${i}`).toBeLessThan(budget[i]));
      for (const l of levels.slice(1)) expect(Math.abs(l.box.max.y - levels[0].box.max.y), key).toBeLessThan(0.8);
    }
  });

  it('do horní haly se vchází od severu, zábradlí drží ostatní strany', () => {
    const { k } = build('vineyardPavilion', 0);
    const hw = PAVILION.w / 2, hd = PAVILION.d / 2;
    const blocked = (ax: number, az: number, bx: number, bz: number) => k.walls.some(({ p }) => {
      for (let i = 0; i < p.length; i += 2) {
        const cx = p[i], cz = p[i + 1], dx = p[(i + 2) % p.length], dz = p[(i + 3) % p.length];
        const side = (x: number, z: number, x0: number, z0: number, x1: number, z1: number) => (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
        if (side(ax, az, cx, cz, dx, dz) * side(bx, bz, cx, cz, dx, dz) < 0 && side(cx, cz, ax, az, bx, bz) * side(dx, dz, ax, az, bx, bz) < 0) return true;
      }
      return false;
    });
    expect(blocked(0, -hd - 1, 0, 0)).toBe(false);
    expect(blocked(0, hd + 1, 0, 0)).toBe(true);
    expect(blocked(hw + 3, 0.1, 0, 0.1)).toBe(true);
    expect(blocked(-hw - 3, 4, 0, 4)).toBe(true);
    // na dolní terasu se vstupuje z cesty mezi pavilony
    expect(blocked(0, 6.5, 0, 9)).toBe(false);
    expect(blocked(0, 14, 0, 9)).toBe(true);
  });

  it('podlahy ve světě leží v natočeném rámci a mimo model neplatí', () => {
    const site = TOWERS.find(t => t.key === 'vineyardPavilion')!;
    const floor = landmarkFloors(build('vineyardPavilion', 0).k.floors, site, 35);
    expect(floor(...site.c)).toBeCloseTo(35 + PAVILION.hall);
    const south = (v: number): [number, number] => [site.c[0] - v * Math.sin(site.a), site.c[1] + v * Math.cos(site.a)];
    expect(floor(...south(9))).toBeCloseTo(35 + PAVILION.terrace);
    expect(floor(...south(6.2))).toBeUndefined();
    expect(floor(site.c[0] + 60, site.c[1])).toBeUndefined();
  });

  it('do dvora jeskyně vedou schody nejvýš 35 cm vysoké', () => {
    const { k } = build('grotto', 0);
    const floor = landmarkFloors(k.floors, { c: [0, 0], a: 0 }, 0);
    let previous = 0;
    for (let z = 1.6; z > -3; z -= 0.05) {
      const y = floor(4.2, z) ?? 0;
      expect(y - previous, `z ${z}`).toBeLessThanOrEqual(0.35);
      previous = y;
    }
    expect(previous).toBeCloseTo(GROTTO.court);
  });
});

describe('vinice', () => {
  const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(3, 4)}`, import.meta.url)));
  const flat = () => 0;

  it('řádky leží uvnitř obrysu a po stejné mřížce i v sousední části', () => {
    const rows = vineyardRows([0, 0, 40, 0, 40, 20, 0, 20], 0);
    expect(rows).toHaveLength(10);
    for (const [ax, az, bx, bz] of rows) { expect(ax).toBeCloseTo(0.4); expect(bx).toBeCloseTo(39.6); expect(az).toBe(bz); }
    const next = vineyardRows([40, 0, 80, 0, 80, 20, 40, 20], 0);
    expect(next.map(r => r[1])).toEqual(rows.map(r => r[1]));
  });

  it('směr jde po spádnici', () => {
    expect(rowAngle([0, 0, 10, 0, 10, 10, 0, 10], (x) => x)).toBeCloseTo(0);
    expect(Math.abs(rowAngle([0, 0, 10, 0, 10, 10, 0, 10], (_x, z) => -z))).toBeCloseTo(Math.PI / 2);
  });

  it('Grébovka vynechá cestu u altánu a vejde se do rozpočtu', () => {
    const rings = tile.areas.filter(a => a.k === 'vineyard').map(a => a.p);
    const rows = rings.flatMap(r => vineyardRows(r, Math.PI / 2));
    const length = rows.reduce((s, [ax, az, bx, bz]) => s + Math.hypot(bx - ax, bz - az), 0);
    expect(length).toBeGreaterThan(5000);
    for (const [ax, az, bx, bz] of rows) for (let u = 0; u <= 1; u += 0.02) {
      expect(Math.hypot(ax + (bx - ax) * u - 1648.4, az + (bz - az) * u - 2095.7)).toBeGreaterThan(3);
    }
    const g = vineGeometry(rows, flat), vine = g.attributes.vine, tris = g.attributes.position.count / 3;
    let stakes = 0;
    for (let i = 0; i < vine.count; i++) if (vine.getY(i) > 3.5) stakes++;
    // kůl u každého druhého keře po 2,2 m jsou dva trojúhelníky
    expect(stakes / 6 / length).toBeCloseTo(1 / 2.2, 1);
    expect(tris).toBeLessThan(21000);
  });

  it('v zimě je réva holá, v září zrají hrozny a na podzim žloutne', () => {
    expect(vineSeason(doy(12, 23)).leaf).toBe(0);
    expect(vineSeason(doy(7, 15)).leaf).toBe(1);
    expect(vineSeason(doy(9, 15)).grapes).toBe(1);
    expect(vineSeason(doy(11, 20)).grapes).toBe(0);
    const summer = vineSeason(doy(8, 1)).color, autumn = vineSeason(doy(10, 24)).color;
    expect(autumn[0]).toBeGreaterThan(summer[0]);
  });
});

it('kolo na Čertovce je slyšet zblízka a za rohem už ne', () => {
  const [x, z] = toLocal(KAMPA_MILL_WHEEL.lat, KAMPA_MILL_WHEEL.lon);
  expect(millSplash(x + 5, z)).toBe(1);
  expect(millSplash(x + 25, z)).toBeGreaterThan(0.3);
  expect(millSplash(x + 60, z)).toBe(0);
});
