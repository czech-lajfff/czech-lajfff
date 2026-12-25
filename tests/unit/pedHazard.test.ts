import { describe, expect, it } from 'vitest';
import {
  BEACON_RANGE, crossingThreat, dodgeTarget, HAZARD_TIME, HazardAction, hearHorn, HORN_RANGE, impactTime,
  MIN_HAZARD_SPEED, PED_RADIUS, reactionBounds, roadHazard, roadReaction, vehicleOccupies, type RoadHazard,
} from '../../src/city/pedHazard';

const car = (speed = 10, beacon = false) => roadHazard(0, 0, 0, 0, speed, 2, 0.9, beacon);
describe('reakce chodce na vůz', () => {
  it('měří čas k čelu včetně šířky a relativní rychlosti; míjení a odjezd nejsou střet', () => {
    expect(impactTime(13, 0, -10, 0, 2, 1, 2.2)).toBeCloseTo(1.1);
    expect(impactTime(13, 2, -10, -1, 2, 1, 2.2)).toBeCloseTo(1.1);
    expect(impactTime(13, 2, -10, 0, 2, 1, 2.2)).toBe(Infinity);
    expect(impactTime(-7, 0, -10, 0, 2, 1, 2.2)).toBe(Infinity);
    expect(roadReaction({ x: 0, z: 24 }, 0, 0, car())).toBe(HazardAction.Dodge);
    expect(roadReaction({ x: 0, z: 25 }, 0, 0, car())).toBe(HazardAction.None);
  });

  it('zastaví před vstupem, v dráze uhýbá, zohlední couvání a šířku kola', () => {
    expect(roadReaction({ x: 2.5, z: 12 }, -1.3, 0, car())).toBe(HazardAction.Stop);
    expect(roadReaction({ x: 0.7, z: 12 }, 0, 0, car())).toBe(HazardAction.Dodge);
    expect(roadReaction({ x: 0.7, z: -9 }, 0, 0, car(-6))).toBe(HazardAction.Dodge);
    expect(roadReaction({ x: 0.7, z: 12 }, 0, 0, car(-6))).toBe(HazardAction.None);
    expect(roadReaction({ x: 1.1, z: 12 }, 0, 0, roadHazard(0, 0, 0, 0, 8, 0.95, 0.35))).toBe(HazardAction.None);
    expect(roadReaction({ x: 0, z: 3 }, 0, 0, car(0.25))).toBe(HazardAction.None);
  });

  it('maják dává prostor dříve a dál do stran; úkrok nevede před vozem', () => {
    const p = { x: -1.5, z: 29 };
    expect(roadReaction(p, 0, 0, car())).toBe(HazardAction.None);
    expect(roadReaction(p, 0, 0, car(10, true))).toBe(HazardAction.Yield);
    const target = { x: 0, z: 0 }, signs = [];
    for (let i = 0; dodgeTarget(p, car(10, true), i, target); i++) expect(target.x).toBeLessThan(p.x);
    for (let i = 0; dodgeTarget({ x: 0, z: 6 }, car(), i, target); i++) signs.push(Math.sign(target.x));
    expect(signs).toEqual([1, 1, 1, -1, -1, -1]);
  });

  it('zebra: příjezd během chůze a stojící vůz blokují, nikoli odjíždějící či vzdálený', () => {
    expect(crossingThreat(car(), -4, 33, 4, 33, 4)).toBe(true);
    expect(crossingThreat(car(), -4, 70, 4, 70, 4)).toBe(false);
    expect(crossingThreat(car(), -4, -10, 4, -10, 4)).toBe(false);
    expect(crossingThreat(car(0), -4, -2, 4, -2, 4)).toBe(true);
    expect(crossingThreat(car(), 2, 20, 3, 22, 4)).toBe(false);
  });

  it('klakson je slyšet i ze stojícího auta, ne za hranicí dosahu nebo na jiném podlaží', () => {
    expect(hearHorn({ x: 2, y: 1, z: 10 }, car(0))).toBe(true);
    expect(hearHorn({ x: 24, y: 0, z: 0 }, car(0))).toBe(false);
    expect(hearHorn({ x: 2, y: 4, z: 10 }, car(0))).toBe(false);
  });
});

const bounds = () => ({ x0: 0, x1: 0, z0: 0, z1: 0 });
// Vůz v počátku, směr +z, rychlost 10 m/s, půldélka 4 m, půlšířka 1 m.
const forward = (overrides: Partial<RoadHazard> = {}) => ({
  ...roadHazard(0, 0, 0, 0, 10, 4, 1), ...overrides,
});

describe('pedHazard reakční oblast a obsazenost', () => {
  it('reactionBounds bez vozu nebo pod minimální rychlostí oblast nedá a výstupní objekt nechá být', () => {
    const out = bounds();
    expect(reactionBounds(null, false, out)).toBe(false);
    expect(reactionBounds(forward({ speed: 0.59 }), false, out)).toBe(false);
    expect(reactionBounds(forward({ speed: 0 }), true, out)).toBe(false);
    expect(out).toEqual({ x0: 0, x1: 0, z0: 0, z1: 0 });
    expect(HAZARD_TIME).toBe(2.2);
    expect(MIN_HAZARD_SPEED).toBe(0.6);
    expect(PED_RADIUS).toBe(0.35);
  });

  it('reactionBounds jedoucího vpřed zahrnuje dráhu před vozem a okraj kolem něj', () => {
    const out = bounds();
    expect(reactionBounds(forward(), false, out)).toBe(true);
    // Dosah vpřed: rychlost * HAZARD_TIME. Okraj: půldélka + půlšířka + 8 = 13.
    expect(out).toEqual({ x0: -13, x1: 13, z0: -13, z1: 10 * HAZARD_TIME + 13 });
  });

  it('reactionBounds couvajícího vozu oblast otočí dozadu', () => {
    const out = bounds();
    expect(reactionBounds(forward({ speed: -10 }), false, out)).toBe(true);
    expect(out).toEqual({ x0: -13, x1: 13, z0: -(10 * HAZARD_TIME + 13), z1: 13 });
  });

  it('příznak beaconCap ořízne oblast na BEACON_RANGE, bez něj roste s rychlostí a maják prodlužuje dosah', () => {
    expect(BEACON_RANGE).toBe(35);
    expect(HORN_RANGE).toBe(24);
    const fast = forward({ speed: 100 });
    const capped = bounds();
    expect(reactionBounds(fast, true, capped)).toBe(true);
    expect(capped.z1).toBe(BEACON_RANGE);
    expect(capped.x1).toBe(13);
    const uncapped = bounds();
    reactionBounds(fast, false, uncapped);
    expect(uncapped.z1).toBe(100 * HAZARD_TIME + 13);

    const beaconOut = bounds();
    reactionBounds(forward({ beacon: true }), false, beaconOut);
    expect(beaconOut.z1).toBe(10 * 3.2 + 13);
    expect(beaconOut.z1).toBeGreaterThan(10 * HAZARD_TIME + 13);
  });

  it('vehicleOccupies je uvnitř rozšířeného obdélníku vozu a venku na obě strany', () => {
    const v = forward();
    expect(vehicleOccupies({ x: 0, y: 0, z: 0 }, v)).toBe(true);
    expect(vehicleOccupies({ x: 0, y: 0, z: 4.34 }, v)).toBe(true);
    expect(vehicleOccupies({ x: 0, y: 0, z: 4.36 }, v)).toBe(false);
    expect(vehicleOccupies({ x: 1.34, y: 0, z: 0 }, v)).toBe(true);
    expect(vehicleOccupies({ x: 1.36, y: 0, z: 0 }, v)).toBe(false);
    expect(vehicleOccupies({ x: 0, y: 0, z: -4.34 }, v)).toBe(true);
  });

  it('vehicleOccupies odmítne jinou výškovou hladinu, chybějící vůz a bod vedle natočeného vozu', () => {
    const v = forward();
    expect(vehicleOccupies({ x: 0, y: 2, z: 0 }, v)).toBe(false);
    expect(vehicleOccupies({ x: 0, y: 1.99, z: 0 }, v)).toBe(true);
    expect(vehicleOccupies({ x: 0, y: 0, z: 0 }, null)).toBe(false);
    const turned = roadHazard(0, 0, 0, Math.PI / 2, 10, 4, 1);
    expect(vehicleOccupies({ x: 3, y: 0, z: 0 }, turned)).toBe(true);
    expect(vehicleOccupies({ x: 0, y: 0, z: 3 }, turned)).toBe(false);
  });
});
