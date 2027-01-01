// Jdoucí chodec se drží patra, na kterém jde: schody a ostrůvky terénu u zdí ho nepřehazují o patro jinam.
import { describe, expect, it } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { Collision } from '../../src/world/Collision';
import { pedRig } from './support/pedRig';

/** projde chodcem po ose x od nuly po `to` krokem 5 cm a vrací výšky; `terrain` a `stairs` jsou povrchy pod ním */
function walk(to: number, terrain: (x: number) => number, stairs?: (x: number) => number, pace = 0.05): number[] {
  const { ctx, peds } = pedRig(0, 0);
  ctx.terrain.heightAt = (x) => terrain(x);
  ctx.collision.feetAt = (x, _z, hint = Infinity) => stairs && stairs(x) <= hint + 1.2 ? stairs(x) : terrain(x);
  ctx.collision.bridges.deckAt = () => null;
  const ped = { id: 1, x: 0, y: terrain(0), z: 0, path: { bridge: false, src: {} } } as unknown as Ped;
  const step = (peds as unknown as { footY(p: Ped, x: number, z: number): void }).footY.bind(peds);
  const out: number[] = [];
  for (let x = 0; x <= to; x += pace) { ctx.camera.position.set(x, 2, 0); step(ped, x, 0); ped.x = x; out.push(ped.y); }
  return out;
}

describe('patro jdoucího chodce', () => {
  it('přejde po chodníku ostrůvky terénu u zdi, aniž by vyskočil nebo se propadl', () => {
    const wall = (x: number) => (Math.floor(x) % 2 === 1 && x < 8 ? 7 : 0);
    expect(Math.max(...walk(10, wall))).toBe(0);
    expect(Math.min(...walk(10, (x) => 7 - wall(x)))).toBe(7);
  });

  it('vyjde po schodech výš, než kam dosáhne z terénu', () => {
    const y = walk(8, () => 0, (x) => x * 0.5);
    expect(y.at(-1)).toBeGreaterThan(3.9);
    for (let i = 1; i < y.length; i++) expect(y[i] - y[i - 1]).toBeLessThan(0.1);
  });

  it('na skutečném svahu drží zem i při řídkých vzorcích', () => {
    const y = walk(8, (x) => x * 0.9, undefined, 1);
    expect(y).toEqual([0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4, 6.3, 7.2].map((v) => expect.closeTo(v, 6)));
  });

  it('vstoje přijme zem, která se pod ním po načtení dlaždice změnila', () => {
    const { ctx, peds } = pedRig(0, 0);
    let ground = 0;
    ctx.terrain.heightAt = () => ground;
    ctx.collision.feetAt = () => ground;
    ctx.collision.bridges.deckAt = () => null;
    const ped = { id: 1, x: 0, y: 0, z: 0, path: { bridge: false, src: {} } } as unknown as Ped;
    const step = (peds as unknown as { footY(p: Ped, x: number, z: number): void }).footY.bind(peds);
    step(ped, 0, 0); step(ped, 0, 0);
    ground = 3; step(ped, 0, 0);
    expect(ped.y).toBe(3);
  });

  it('na trase po mostě bere skutečná kolize desku, která se načetla i uvolnila, vstoje i za chůze', () => {
    for (const pace of [0, 0.05]) {
      const { ctx, peds } = pedRig(0, 0);
      let loaded = false;
      const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
      ctx.collision = new Collision(terrain as never, { walls: [], deckAt: () => (loaded ? 3 : null) } as never);
      const ped = { id: 1, x: 0, y: 0, z: 0, path: { bridge: true, src: {} } } as unknown as Ped;
      const step = (peds as unknown as { footY(p: Ped, x: number, z: number): void }).footY.bind(peds);
      let x = 0;
      const go = (n: number) => { for (let i = 0; i < n; i++) { x += pace; ctx.camera.position.set(x, 2, 0); step(ped, x, 0); } return ped.y; };
      expect(go(3)).toBeCloseTo(0, 1);
      loaded = true;
      expect(go(3)).toBeCloseTo(3, 1);
      loaded = false;
      expect(go(3)).toBeCloseTo(0, 1);
    }
  });

  it('kdo se zastaví na schodech, zůstane na nich', () => {
    const { ctx, peds } = pedRig(0, 0);
    ctx.collision.feetAt = (x, _z, hint = Infinity) => (x * 0.5 <= hint + 1.2 ? x * 0.5 : 0);
    ctx.collision.bridges.deckAt = () => null;
    const ped = { id: 1, x: 0, y: 0, z: 0, path: { bridge: false, src: {} } } as unknown as Ped;
    const step = (peds as unknown as { footY(p: Ped, x: number, z: number): void }).footY.bind(peds);
    for (let x = 0; x <= 6; x += 0.05) { ctx.camera.position.set(x, 2, 0); step(ped, x, 0); }
    const top = ped.y;
    for (let i = 0; i < 3; i++) step(ped, 6, 0);
    expect(top).toBeGreaterThan(2.9);
    expect(ped.y).toBeCloseTo(3, 6);
  });

  it('kdo se zastaví nad ostrůvkem terénu, zůstane na svém patře', () => {
    const { ctx, peds } = pedRig(0, 0);
    ctx.terrain.heightAt = (x) => (x > 1 ? 7 : 0);
    ctx.collision.feetAt = (x) => (x > 1 ? 7 : 0);
    ctx.collision.bridges.deckAt = () => null;
    const ped = { id: 1, x: 0, y: 0, z: 0, path: { bridge: false, src: {} } } as unknown as Ped;
    const step = (peds as unknown as { footY(p: Ped, x: number, z: number): void }).footY.bind(peds);
    for (const x of [0, 0.5, 0.99, 1.04, 1.04, 1.04]) step(ped, x, 0);
    expect(ped.y).toBe(0);
  });

  it('jinou zem přijme, když se ke svému patru šest metrů nedostane', () => {
    const y = walk(12, (x) => (x > 2 ? 3 : 0));
    expect(y[Math.round(7 / 0.05)]).toBe(0);
    expect(y.at(-1)).toBe(3);
  });

  it('úhyb se skutečnou kolizí: skutečná hrana ano, deska nad nižší zemí ani ostrůvek terénu všude kolem ne', () => {
    const { ctx, peds } = pedRig(0, 0);
    // terén: propad o 3 m za x = 1; u z > 5 ostrůvek o 7 m výš; deska ve výšce 3 nad x 10–12
    const heightAt = (x: number, z: number) => (z < -20 ? (x > 0 ? 2.55 : x < -5 ? 3.55 : 3.1) : z > 5 && z < 15 ? 7 : x > 1 && z < 4 && x < 5 ? -3 : 0);
    const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt, water: { pool: () => 0, levels: [0] } };
    ctx.terrain.heightAt = heightAt;
    ctx.collision = new Collision(terrain as never, { walls: [], deckAt: (x: number, _z: number, _a?: number, _b?: number, hint = Infinity) => (x > 10 && x < 12 && hint >= 1.8 ? 3 : null) } as never);
    const over = (peds as unknown as { overEdge(p: Ped, x: number, z: number): boolean }).overEdge.bind(peds);
    const at = (x: number, y: number, z: number) => ({ id: 1, x, y, z, path: { bridge: false, src: {} } } as unknown as Ped);
    expect(over(at(0.8, 0, 0), 1.3, 0)).toBe(true);
    expect(over(at(0.8, 0, 0), 0.8, 0.5)).toBe(false);
    expect(over(at(11, 3, 0), 11.5, 0)).toBe(false);
    expect(over(at(11.8, 3, 0), 12.4, 0)).toBe(true);
    expect(over(at(0, 0, 8), 0.5, 8)).toBe(false);
    // držená výška 3,00, pod chodcem 3,10: propad 0,55 m neprojde, stupeň 0,45 m vzhůru ano
    expect(over(at(-0.2, 3, -30), 0.3, -30)).toBe(true);
    expect(over(at(-4.8, 3, -30), -5.3, -30)).toBe(false);
  });
});
