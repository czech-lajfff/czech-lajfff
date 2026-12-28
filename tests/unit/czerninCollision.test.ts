// Černínský palác: pilíře a boční portály před lícem průčelí mají kolizi.
import { describe, expect, it } from 'vitest';
import { axis, CENTER, COLUMNS, FRONT, PIER, PORTAL, SIDE_PORTALS } from '../../src/world/czerninPlan';
import { czernin } from '../../src/world/czernin';
import { pointInRing } from '../../src/core/util';
import { TowerKit } from '../../src/world/towerModels';

describe('Černínský palác', () => {
  const k = new TowerKit();
  czernin(k);
  // souřadnice plánu; model je posunutý o CENTER
  const solid = (x: number, z: number) => k.walls.some((w) => pointInRing(x - CENTER[0], z - CENTER[1], w.p));

  it('chodec nezajde do pilířů', () => {
    expect(PIER.z - FRONT).toBeGreaterThan(1);
    for (const x of COLUMNS) expect(solid(x, PIER.z - 0.05), `pilíř ${x}`).toBe(true);
  });

  it('chodec nezajde do bočních portálů a před nimi je volno', () => {
    for (const i of SIDE_PORTALS) {
      expect(solid(axis(i), PORTAL.z - 0.05), `portál ${i}`).toBe(true);
      expect(solid(axis(i), PORTAL.z + 0.5)).toBe(false);
    }
  });
});
