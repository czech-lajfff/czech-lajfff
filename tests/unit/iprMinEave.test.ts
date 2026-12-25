import { describe, expect, it } from 'vitest';
import type { BuildingRec, LodData } from '../../src/data/types';
import type { PlacedBuilding } from '../../src/world/buildingGeometry';
import { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade, PARTER_TOP, parterOpenings, shopOpening, snapFacade } from '../../src/world/facade';
import { iprLodAdditions } from '../../src/world/iprLodAdditions';
import type { IprRoof } from '../../src/world/iprRoof';

describe('společná mez okapu IPR (D188, D191)', () => {
  it('leží nad nejvyšším otvorem parteru s nadpražím a na mřížce fasády', () => {
    const tops = [1.8, 3.1, 6.2, 9.3, 14, 27.5].flatMap(len => [
      ...parterOpenings(len, false), ...parterOpenings(len, true),
    ].map(r => r.y1));
    tops.push(shopOpening(1.5, 3.1, true).y1, shopOpening(1.5, 3.1, false).y1);
    expect(Math.max(...tops)).toBe(PARTER_TOP);
    expect(PARTER_TOP).toBe(3.12);
    expect(IPR_MIN_EAVE - PARTER_TOP).toBeGreaterThanOrEqual(0.13 - 1e-9);
    expect(snapFacade(IPR_MIN_EAVE)).toBe(IPR_MIN_EAVE);
    expect(IPR_MIN_EAVE).toBeLessThan(4);
  });

  it('nejnižší okap D191 leží na mřížce fasády a pod ním fasáda zůstává holá', () => {
    expect(IPR_LOW_EAVE).toBe(2.25);
    expect(snapFacade(IPR_LOW_EAVE)).toBe(IPR_LOW_EAVE);
    expect(IPR_LOW_EAVE).toBeLessThan(IPR_MIN_EAVE);
    expect(iprPlainFacade(100 + IPR_LOW_EAVE, 100)).toBe(true);
    expect(iprPlainFacade(100 + IPR_MIN_EAVE - 0.01, 100)).toBe(true);
    expect(iprPlainFacade(100 + IPR_MIN_EAVE, 100)).toBe(false);
  });

  it('doplnění LOD1 používá stejnou mez jako osazení střechy', () => {
    const rec = { id: 900000001, p: [10, 10, 30, 10, 30, 25, 10, 25], h: 5 } as unknown as BuildingRec;
    const tile = { tx: 0, tz: 0, buildings: [] } as unknown as LodData['tiles'][number];
    const added = (eave: number) => {
      const iprRoof = { eave, near: [[[0, 0, 0], [1, 0, 0], [0, 0, 1]]], far: [[[0, 0, 0], [1, 0, 0], [0, 0, 1]]] } as unknown as IprRoof;
      const roofs = new Map<number, PlacedBuilding>([[rec.id, { rec, base: 100, top: 105, iprRoof } as PlacedBuilding]]);
      return iprLodAdditions(tile, [rec], roofs, new Set()).length;
    };
    expect(added(100 + IPR_MIN_EAVE)).toBe(1);
    expect(added(100 + IPR_LOW_EAVE)).toBe(1);
    expect(added(100 + IPR_LOW_EAVE - 0.01)).toBe(0);
  });
});
