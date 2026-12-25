import { describe, expect, it } from 'vitest';
import { EXCESS_OTHER, EXCESS_SMALL, RentalDamage, isHiredCar, repairCost, type HiredCar } from '../../src/roads/rentalDamage';

const car = (over: Partial<HiredCar> = {}): HiredCar =>
  ({ kind: 'car', owned: false, godSummoned: false, carSpec: { body: 'hatchback' }, damage: { strength: 0 }, ...over });

describe('spoluúčast na sdíleném autě', () => {
  it('neporušené auto nic nestojí, škoda roste nejvýš po spoluúčast', () => {
    const r = new RentalDamage(), v = car();
    r.hire(v);
    expect(r.giveBack(v)).toBe(0);
    v.damage.strength = 0.1;
    expect(r.giveBack(v)).toBe(repairCost(0.1));
    v.damage.strength = 1;
    expect(r.giveBack(v)).toBe(EXCESS_SMALL - repairCost(0.1));
    expect(r.giveBack(v)).toBe(0);
  });

  it('cizí starší poškození hráč neplatí', () => {
    const r = new RentalDamage(), v = car({ damage: { strength: 0.2 } });
    r.hire(v);
    expect(r.giveBack(v)).toBe(0);
  });

  it('základ se bere při každém převzetí', () => {
    const r = new RentalDamage(), v = car();
    r.hire(v); v.damage.strength = 0.1; r.giveBack(v);
    v.damage.strength = 0.2; r.hire(v);
    expect(r.giveBack(v)).toBe(0);
    v.damage.strength = 0; r.hire(v); v.damage.strength = 0.1;
    expect(r.giveBack(v)).toBe(repairCost(0.1));
  });

  it('větší vůz má vyšší spoluúčast', () => {
    const r = new RentalDamage(), v = car({ kind: 'van', carSpec: { body: 'van' }, damage: { strength: 0 } });
    r.hire(v);
    v.damage.strength = 1;
    expect(r.giveBack(v)).toBe(EXCESS_OTHER);
  });

  it('vlastní, služební, pracovní ani přivolané auto se neúčtuje', () => {
    for (const v of [car({ owned: true }), car({ kind: 'police' }), car({ kind: 'taxi' }), car({ maintenance: 'sweeper' }), car({ godSummoned: true })])
      expect(isHiredCar(v)).toBe(false);
  });
});
