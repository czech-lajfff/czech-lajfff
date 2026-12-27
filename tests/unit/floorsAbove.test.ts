import { describe, expect, it, vi } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { packWalkableRoofFaces, type PlacedBuilding } from '../../src/world/buildingGeometry';

// terén se svahem, řeka na východě, most nad pásem z = 40–50, nábřežní koruna závislá na nápovědě a domy různé výšky
const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: (x: number) => x * 0.01, water: { pool: (x: number) => (x > 60 ? 1 : 0), levels: [0], levelAt: () => 0 } };
const bridges = { walls: [], deckAt: (_x: number, z: number) => (z > 40 && z < 50 ? 6 : null) };
const house = (id: number, x: number, h: number): PlacedBuilding => ({ rec: { id, h, roof: 'gabled', t: 'house', p: Float32Array.from([x - 6, -8, x + 6, -8, x + 6, 8, x - 6, 8]) }, base: 0, top: h });

describe('Collision.floorsAbove', () => {
  const houses = [house(1, -30, 1.5), house(2, 0, 3), house(3, 30, 16)];
  const col = new Collision(terrain as never, bridges as never);
  col.addTile('t', houses as never, [], packWalkableRoofFaces(houses));
  // koruna platí jen tomu, kdo na ni dosáhne; bez nápovědy je vidět nízká
  col.crownAt = (x, z, hint) => (z < -20 && x < 0 ? (hint > 3 && Number.isFinite(hint) ? 4 : 1.8) : undefined);

  it('vrací totéž co dvě volání groundAt', () => {
    let raised = 0, count = 0;
    for (let x = -80; x <= 90; x += 1.3) for (let z = -40; z <= 60; z += 1.7) {
      const street = col.groundAt(x, z).y, want = col.groundAt(x, z, street + 2).y;
      expect(col.floorsAbove(x, z, 2)).toBe(want);
      count++; if (want > street) raised++;
    }
    expect(raised).toBeGreaterThan(30);
    expect(count - raised).toBeGreaterThan(1000);
  });

  it('ptá se na terén a mostovku jen jednou', () => {
    const height = vi.spyOn(terrain, 'heightAt'), deck = vi.spyOn(bridges, 'deckAt');
    col.floorsAbove(-30, 0, 2);
    const once = [height.mock.calls.length, deck.mock.calls.length];
    height.mockClear(); deck.mockClear();
    col.groundAt(-30, 0, col.groundAt(-30, 0).y + 2);
    expect([height.mock.calls.length, deck.mock.calls.length]).toEqual(once.map((n) => n * 2));
  });
});
