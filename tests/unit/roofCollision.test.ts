import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { packWalkableRoofFaces, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { roofTriangleHeight } from '../../src/world/roofCollision';
import { buildRoofIndex, roofGrid } from '../../src/world/roofIndex';

const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const bridges = { walls: [], deckAt: () => null };

function gabledRoof(): PlacedBuilding {
  return { rec: { id: 71, h: 16, roof: 'gabled', t: 'house', p: Float32Array.from([-10,-8, 10,-8, 10,8, -10,8]) }, base: 0, top: 16 };
}

describe('opora šikmých střech', () => {
  it('výšku interpoluje jen uvnitř půdorysu trojúhelníku', () => {
    const tri = [[0, 2, 0], [4, 6, 0], [0, 2, 4]] as const;
    expect(roofTriangleHeight(1, 1, ...tri)).toBeCloseTo(3);
    expect(roofTriangleHeight(4, 0, ...tri)).toBeCloseTo(6);
    expect(roofTriangleHeight(3, 3, ...tri)).toBeUndefined();
    expect(roofTriangleHeight(0, 1, [0,0,0], [0,1,1], [0,2,2])).toBeUndefined();
  });

  it('použije trojúhelníky z téže geometrie sedlové střechy a uvolní je s dlaždicí', () => {
    const info = gabledRoof();
    const faces = packWalkableRoofFaces([info]);
    expect(faces).toBeDefined();
    expect(faces!.length).toBeGreaterThan(0);
    expect(faces!.length % 9).toBe(0);

    const col = new Collision(terrain as never, bridges as never);
    col.addTile('roof', [info as never], [], faces);
    // Okap je níže než hřeben; dopad přes šikmou plochu interpoluje mezilehlou výšku.
    const eave = col.groundAt(0, -8, 20).y;
    const slope = col.groundAt(0, -5.5, 20).y;
    const ridge = col.groundAt(0, 0, 20).y;
    expect(eave).toBeCloseTo(11.6, 1);
    expect(slope).toBeGreaterThan(eave);
    expect(slope).toBeLessThan(ridge);
    expect(ridge).toBeCloseTo(16);
    // Dotaz bez výškové nápovědy nebo pod úrovní střechy zůstává na ulici.
    expect(col.groundAt(0, 0).y).toBe(0);
    expect(col.groundAt(0, 0, 1).y).toBe(0);
    col.removeTile('roof');
    expect(col.groundAt(0, 0, 20).y).toBe(0);
    // Stejný balený index, který do hlavního vlákna předá worker, má totožnou výšku i životnost.
    const index = buildRoofIndex(faces!, roofGrid(terrain.bbox));
    col.addTile('roof-indexed', [info as never], [], faces, index);
    expect(col.groundAt(0, -5.5, 20).y).toBeCloseTo(slope);
    expect(col.buildingSurfaceAt(0, 0)).toBeCloseTo(ridge);
    col.removeTile('roof-indexed');
    expect(col.groundAt(0, 0, 20).y).toBe(0);
  });

  it('index sdílí buňky mezi dlaždicemi a nahrazení odstraní jen původní plochy', () => {
    const col = new Collision(terrain as never, bridges as never);
    const grid = roofGrid(terrain.bbox);
    const low = Float32Array.from([-2, 4, -2, 2, 4, -2, 0, 4, 2,
      NaN, 100, -2, 2, 100, -2, 0, 100, 2]);
    const high = Float32Array.from([-2, 8, -2, 2, 8, -2, 0, 8, 2]);
    col.addTile('a', [], [], low, buildRoofIndex(low, grid));
    col.addTile('b', [], [], high, buildRoofIndex(high, grid));
    expect(col.groundAt(0, 0, 20).y).toBeCloseTo(8);
    col.removeTile('b');
    expect(col.groundAt(0, 0, 20).y).toBeCloseTo(4);
    col.addTile('a', [], [], high, buildRoofIndex(high, grid));
    expect(col.groundAt(0, 0, 20).y).toBeCloseTo(8);
    col.removeTile('a');
    expect(col.groundAt(0, 0, 20).y).toBe(0);
  });

  it('na střeše propustí vlastní římsu, ale stěna vyššího sousedního domu zastaví', () => {
    const col = new Collision(terrain as never, bridges as never);
    const flat = (id: number, x0: number, x1: number, top: number) => ({
      rec: { id, h: top, mh: 0, p: new Float32Array([x0, -8, x1, -8, x1, 8, x0, 8]) }, base: 0, top, flatTop: true });
    col.addTile('a', [flat(1, 0, 10, 12) as never, flat(2, 10, 20, 20) as never]);
    expect(col.buildingSurfaceAt(5, 0)).toBeCloseTo(12);
    // volná hrana na západě: hrdinka přes ni může seskočit, běžný hráč o ni dál narazí jako dosud
    expect(col.resolve(0.2, 0, 0.35, 11.95, 1.8, undefined, true).hit).toBe(false);
    // na východě stojí dům o osm metrů vyšší
    const wall = { ...col.resolve(9.8, 0, 0.35, 12, 1.8, undefined, true) };
    expect(wall.hit).toBe(true);
    expect(wall.x).toBeLessThan(9.7);
    // ze střechy vyššího domu dolů překáží nic
    expect(col.resolve(10.2, 0, 0.35, 20, 1.8, undefined, true).hit).toBe(false);
  });

  it('IPR a ploché střechy nezdvojuje zástupná šikmá plocha', () => {
    const flat = { ...gabledRoof(), rec: { ...gabledRoof().rec, roof: 'flat' } };
    const surveyed = { ...gabledRoof(), iprRoof: {} as never };
    expect(packWalkableRoofFaces([flat, surveyed])).toBeUndefined();
  });

  it('nepřemosťuje dvůr ani díru v posunutém střešním prstenci', () => {
    const info = gabledRoof();
    info.rec = { ...info.rec, p: Float32Array.from([-20,-20, 20,-20, 20,20, -20,20]),
      holes: [Float32Array.from([-5,-5, 5,-5, 5,5, -5,5])] };
    const col = new Collision(terrain as never, bridges as never);
    col.addTile('court', [info as never], [], packWalkableRoofFaces([info]));
    expect(col.groundAt(0, 0, 30).y).toBe(0);
    expect(col.groundAt(14, 0, 30).y).toBeGreaterThan(0);
  });
});
