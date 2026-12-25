import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { floodScenario } from '../../src/data/scenarios/floodCatalog';
import { compareFloodControl2002, protectionsAvailableAfterCommissioning } from '../../src/data/scenarios/floodSpatial';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';

describe('historické výškové kontroly povodně', () => {
  const spatial = floodScenario(2002).spatial;

  it('porovná Bpv v terénu hry s DMR 5G i zveřejněnou kulminací ve čtyřech bodech', () => {
    const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const terrain = { waterLevelAsl: grid.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(grid, x, z) };
    const gameAsl = [188.07, 192.86, 186.30, 231.84];
    expect(terrain.waterLevelAsl).toBe(185.1);
    expect(spatial.controls).toHaveLength(gameAsl.length);
    for (const [i, control] of spatial.controls.entries()) {
      const result = compareFloodControl2002(control, terrain);
      expect(result.gameAsl, control.id).toBeCloseTo(gameAsl[i], 2);
      expect(result.dmrStatus, control.id).toBe(control.expected);
      expect(result.gameStatus, control.id).toBe(control.expected);
      expect(result.waterAsl - terrain.waterLevelAsl).toBeCloseTo(result.waterY);
    }
  });

  it('uvnitř nejistoty nebo bez použitelného odečtu nerozhodne o zaplavení', () => {
    const control = spatial.controls[0];
    const dmr = { ...control, dmrAsl: 191.2 };
    const terrain = { waterLevelAsl: 185.1, heightAt: () => 6.2 };
    const result = compareFloodControl2002(dmr, terrain);
    expect(result.terrainDelta).toBeCloseTo(0.1);
    expect(result.dmrAllowance).toBeCloseTo(0.8);
    expect(result.gameAllowance).toBeCloseTo(0.9);
    expect(result.dmrStatus).toBe('uncertain');
    expect(result.gameStatus).toBe('uncertain');
    expect(compareFloodControl2002(control, { ...terrain, heightAt: () => NaN }).gameStatus).toBe('uncertain');
  });
});

describe('dostupnost protipovodňových opatření', () => {
  it('nepřenese ochranu zprovozněnou po povodni do scénáře 2002', () => {
    expect(floodScenario(2002).spatial.protectionsAvailable.map(({ id }) => id)).toEqual(['stare-mesto-0001']);
    const spatial2013 = floodScenario(2013).spatial;
    expect(spatial2013.protectionsAvailable.map(({ id }) => id)).toEqual([
      'stare-mesto-0001', 'kampa-0002-11', 'kampa-0002-21', 'karlin-0003-21',
    ]);
    expect(spatial2013.controls).toEqual([]);
  });

  it('použije opatření až v kalendářním dni po doloženém datu v Praze', () => {
    const available = (day: string) => protectionsAvailableAfterCommissioning(day).map(({ id }) => id);
    expect(available('2000-06-30')).toEqual([]);
    expect(available('2000-07-01')).toEqual(['stare-mesto-0001']);
    expect(available('2005-08-01')).not.toContain('kampa-0002-11');
    expect(available('2005-08-02')).toContain('kampa-0002-11');
    expect(available('2007-07-11')).not.toContain('kampa-0002-21');
    expect(available('2007-07-12')).toContain('kampa-0002-21');
    expect(available('2006-08-08')).not.toContain('karlin-0003-21');
    expect(available('2006-08-09')).toContain('karlin-0003-21');
  });
});
