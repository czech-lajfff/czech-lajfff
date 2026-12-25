import { describe, expect, it } from 'vitest';
import { LODGING_ENTRANCES } from '../../src/activities/lodgingSites';
import { LODGING_KINDS } from '../../src/activities/lodgingLogic';
import { tileOf, tileKey } from '../../src/data/worldCodec.mjs';
import { toLatLon, toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

describe('lodgingSites', () => {
  it('obsahuje právě dvanáct doložených vchodů v pořadí zdrojového seznamu', () => {
    expect(LODGING_ENTRANCES.map(e => e.id)).toEqual([
      270463983, 2598483241, 6461391959, 3416103237, 3726736987, 6638346676,
      6258112685, 7027167785, 12792080101, 12197822388, 13755919301, 3346715592,
    ]);
    expect(new Set(LODGING_ENTRANCES.map(e => e.id)).size).toBe(12);
  });

  it('každý vchod má platný druh ubytování, konečné souřadnice a žádné jméno', () => {
    const kinds = LODGING_ENTRANCES.map(e => e.k);
    expect(kinds.filter(k => k === 'botel')).toHaveLength(1);
    expect(kinds.filter(k => k === 'guest_house')).toHaveLength(1);
    expect(kinds.filter(k => k === 'apartment')).toHaveLength(9);
    expect(kinds.filter(k => k === 'camp_site')).toHaveLength(1);
    for (const entry of LODGING_ENTRANCES) {
      expect(LODGING_KINDS).toContain(entry.k);
      expect(Number.isSafeInteger(entry.id) && entry.id > 0).toBe(true);
      expect(Number.isFinite(entry.x) && Number.isFinite(entry.z)).toBe(true);
      expect(entry.name).toBeUndefined();
    }
  });

  it('dlaždice u každého vchodu odpovídá jeho souřadnicím', () => {
    for (const entry of LODGING_ENTRANCES) {
      expect(entry.tile).toBe(tileKey(...tileOf(entry.x, entry.z)));
      expect(entry.tile).toMatch(/^-?\d+,-?\d+$/);
    }
  });

  it('všechny vchody leží uvnitř pražského herního výřezu a navzájem se nepřekrývají', () => {
    for (const entry of LODGING_ENTRANCES) {
      const [lat, lon] = toLatLon(entry.x, entry.z);
      expect(lat).toBeGreaterThanOrEqual(BBOX.south);
      expect(lat).toBeLessThanOrEqual(BBOX.north);
      expect(lon).toBeGreaterThanOrEqual(BBOX.west);
      expect(lon).toBeLessThanOrEqual(BBOX.east);
    }
    const positions = LODGING_ENTRANCES.map(e => `${Math.round(e.x)}:${Math.round(e.z)}`);
    expect(new Set(positions).size).toBe(positions.length);
  });

  it('botel má vchod přesně na souřadnicích nástupního uzlu u břehu', () => {
    const botel = LODGING_ENTRANCES.find(e => e.k === 'botel')!;
    const [x, z] = toLocal(50.0708503, 14.4109380);
    expect(botel.id).toBe(270463983);
    expect(botel.x).toBeCloseTo(x, 6);
    expect(botel.z).toBeCloseTo(z, 6);
  });

  it('kemp má vchod posunutý o 6 m na východ a 12 m na jih z uzlu uvnitř domu', () => {
    const camp = LODGING_ENTRANCES.find(e => e.k === 'camp_site')!;
    const [x, z] = toLocal(50.1171782, 14.4271570);
    expect(camp.x).toBeCloseTo(x + 6, 6);
    expect(camp.z).toBeCloseTo(z + 12, 6);
    expect(camp.tile).toBe(tileKey(...tileOf(camp.x, camp.z)));
  });

  it('ostatní vchody nejsou posunuté a odpovídají svým uzlům', () => {
    const guestHouse = LODGING_ENTRANCES.find(e => e.id === 2598483241)!;
    const [x, z] = toLocal(50.0859698, 14.4213557);
    expect(guestHouse.k).toBe('guest_house');
    expect(guestHouse.x).toBeCloseTo(x, 6);
    expect(guestHouse.z).toBeCloseTo(z, 6);
  });
});
