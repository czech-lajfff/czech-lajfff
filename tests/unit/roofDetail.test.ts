import { describe, expect, it } from 'vitest';
import { LOW_ROOF_RANGE, lodRoofs, lodSwapReserve, nearRoofs, tileDistance } from '../../src/world/roofDetail';
import { migrateSettings, QUALITY_PRESETS } from '../../src/settings/Settings';

describe('detail střech IPR (#886)', () => {
  it('vzdálenost k obdélníku dlaždice, uvnitř nula', () => {
    expect(tileDistance(0, 0, 500, 250, 250)).toBe(0);
    expect(tileDistance(1, 0, 500, 400, 100)).toBe(100);
    expect(tileDistance(-1, -1, 500, 300, 400)).toBe(500);
    expect(tileDistance(1, 1, 500, 200, 100)).toBeCloseTo(Math.hypot(300, 400));
  });

  it('LOD1 má střechy IPR při vysokém i středním detailu, nízký kreslí bloky z OSM', () => {
    expect(lodRoofs('high')).toBe(true);
    expect(lodRoofs('medium')).toBe(true);
    expect(lodRoofs('low')).toBe(false);
  });

  it('střední a vysoký detail kreslí IPR v LOD0 v každé vzdálenosti (stav před volbou)', () => {
    for (const level of ['medium', 'high'] as const) {
      for (const dist of [0, 250, 900, 5000, Infinity]) expect(nearRoofs(level, dist)).toBe(true);
    }
  });

  it('nízký detail jen v těsné blízkosti hráče, s hysterezí', () => {
    const { near, keep } = LOW_ROOF_RANGE;
    expect(nearRoofs('low', 0)).toBe(true);
    expect(nearRoofs('low', near)).toBe(true);
    // nová dlaždice za hranicí dostane náhradní geometrii…
    expect(nearRoofs('low', near + 1)).toBe(false);
    // …ale dlaždice, která střechy IPR už má, o ně přijde až za hysterezí
    expect(nearRoofs('low', keep, true)).toBe(true);
    expect(nearRoofs('low', keep + 1, true)).toBe(false);
    // bez známé polohy hráče žádné střechy IPR
    expect(nearRoofs('low', Infinity, true)).toBe(false);
  });

  it('rezerva slotu LOD1 pojme plnou verzi i rezervu z tabulky', () => {
    const sent = { vertices: 1000, indices: 1500 };
    expect(lodSwapReserve(sent, { vertices: 1300, indices: 1600 })).toEqual({ vertices: 300, indices: 100 });
    expect(lodSwapReserve(sent, { vertices: 1300, indices: 1600 }, { vertices: 500, indices: 50 }))
      .toEqual({ vertices: 500, indices: 100 });
    expect(lodSwapReserve(sent, sent)).toBeUndefined();
    expect(lodSwapReserve(sent, sent, { vertices: 8, indices: 9 })).toEqual({ vertices: 8, indices: 9 });
  });

  it('presety kvality nastaví detail střech podle sebe', () => {
    expect(QUALITY_PRESETS.low.roofDetail).toBe('low');
    expect(QUALITY_PRESETS.medium.roofDetail).toBe('medium');
    expect(QUALITY_PRESETS.high.roofDetail).toBe('high');
  });

  it('starší uložené nastavení dostane detail podle kvality, neplatná hodnota se nahradí', () => {
    expect(migrateSettings({ quality: 'medium' }).roofDetail).toBe('medium');
    expect(migrateSettings({ quality: 'low' }).roofDetail).toBe('low');
    expect(migrateSettings({ quality: 'custom', roofDetail: 'ultra' }, 'high').roofDetail).toBe('high');
    expect(migrateSettings({ quality: 'custom', roofDetail: 'low' }, 'high').roofDetail).toBe('low');
  });
});
