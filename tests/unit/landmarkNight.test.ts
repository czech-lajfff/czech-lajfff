import { describe, expect, it } from 'vitest';
import { lampFall, uplightFall } from '../../src/world/floodlight';
import { CASTLE_ULTRA } from '../../src/world/castle/castlePlan';
import { LIT_CASTLE, LIT_FULL, LIT_LOW, LIT_PART, windowLight } from '../../src/world/ultra/landmarks/windowLight';
import { MODELS } from '../../src/world/ultra/landmarks/models';

const wed = { y: 2026, m: 12, d: 16, wd: 3 }, sat = { y: 2026, m: 12, d: 19, wd: 6 }, eve = { y: 2026, m: 12, d: 24, wd: 4 }, july = { y: 2027, m: 7, d: 14, wd: 3 };

const COURTYARD = ['kohlFountain', 'castleWell', 'holyCrossSaints', 'courtyardGate'];

describe('noční nasvícení a okna památek', () => {
  it('reflektory na východě Hradu naběhnou ještě pod průjezdem v Jiřské', () => {
    for (const key of ['hradLobkowicz', 'hradCernaVez']) expect(62 - (MODELS[key].floodDrop ?? 0) + 3).toBeLessThan(55.74);
  });
  it('jas reflektorů ubývá s výškou, ale vrcholy věží nezhasnou', () => {
    expect(uplightFall(0)).toBeGreaterThan(1.1);
    expect(uplightFall(20)).toBeLessThan(uplightFall(0) * 0.5);
    expect(uplightFall(24)).toBeLessThan(0.5);
    // věže katedrály a kostelů mají reflektory i ze střech
    for (const h of [44, 60, 97]) expect(uplightFall(h)).toBeGreaterThan(0.85);
    // Hrad ve stone.ts dělí hodnotou v 1e4 m
    expect(uplightFall(1e4)).toBeCloseTo(0.86, 6);
    expect(uplightFall(-2)).toBe(uplightFall(0));
  });
  it('lampy osvětlí jen patu památky, štít ne', () => {
    expect(lampFall(0)).toBe(1);
    expect(lampFall(4)).toBe(1);
    expect(lampFall(8)).toBeLessThan(0.65);
    expect(lampFall(15)).toBeLessThan(0.02);
  });

  it('divadlo svítí při představení, ne po půlnoci, v létě ani na Štědrý den', () => {
    expect(windowLight('nationalTheatre', wed, 20)).toBe(LIT_FULL);
    expect(windowLight('nationalTheatre', wed, 2)).toBe(LIT_LOW);
    expect(windowLight('nationalTheatre', eve, 20)).toBe(LIT_LOW);
    expect(windowLight('nationalTheatre', july, 21)).toBe(LIT_LOW);
  });

  it('Rudolfinum podle koncertů, muzeum podle otevírací doby, úřady jen v pracovní dny', () => {
    expect(windowLight('rudolfinum', wed, 20)).toBe(LIT_FULL);
    expect(windowLight('rudolfinum', sat, 21)).toBe(LIT_LOW);
    expect(windowLight('nationalMuseum', wed, 17)).toBe(LIT_FULL);
    expect(windowLight('nationalMuseum', wed, 18.5)).toBe(LIT_PART);
    expect(windowLight('nationalMuseum', wed, 22)).toBe(LIT_LOW);
    expect(windowLight('nationalMuseum', eve, 17)).toBe(LIT_LOW);
    expect(windowLight('newTownHall', wed, 17)).toBe(LIT_FULL);
    expect(windowLight('newTownHall', sat, 17)).toBe(LIT_LOW);
  });

  it('okna Hradu svítí v každou hodinu stejně (0,35) a jeho stěny mají reflektory z dálky', () => {
    expect(LIT_CASTLE).toBe(0.35);
    for (const key of Object.keys(CASTLE_ULTRA)) {
      for (const day of [wed, sat, eve, july]) for (let h = 0; h < 24; h += 0.5) expect(windowLight(key, day, h)).toBe(LIT_CASTLE);
      expect(MODELS[key].flood).toBeGreaterThan(0);
      expect(MODELS[key].farFlood).toBe(key === 'hradKatedrala' ? 2 : true);
    }
    // věže katedrály navazují na její tělo, mají proto stejné reflektory i okna
    const towers = ['vitusMain', 'vitusNorth', 'vitusSouth'];
    for (const key of towers) {
      expect(windowLight(key, wed, 20)).toBe(LIT_CASTLE);
      expect([MODELS[key].flood, MODELS[key].farFlood]).toEqual([MODELS.hradKatedrala.flood, MODELS.hradKatedrala.farFlood]);
    }
    expect(Object.keys(MODELS).filter((k) => MODELS[k].farFlood && MODELS[k].farFlood !== 'street' && MODELS[k].farFlood !== 'gable').sort()).toEqual([...Object.keys(CASTLE_ULTRA), ...towers, ...COURTYARD, 'stGeorge', 'oldTownBridge'].sort());
    // kašna, studna a sochy na II. nádvoří svítí stejným dílem jako průčelí kolem
    for (const key of COURTYARD) expect(MODELS[key].flood).toBe(MODELS.hradJih.flood);
  });

  it('každá podrobná památka má určené světlo a neznámá svítí jen orientačně', () => {
    for (const key of Object.keys(MODELS)) for (let h = 0; h < 24; h += 0.5) expect(windowLight(key, wed, h)).toBeGreaterThanOrEqual(LIT_LOW);
    expect(windowLight('hus', wed, 18)).toBe(LIT_LOW);
  });
});
