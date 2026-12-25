// Záře svítilen vozů MHD sedí na svítilnách každého modelu, i ve svahu (Revizor: střed nejvýš 5 cm od svítilny).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BUS_COLORS, busGeometry, historicTramGeometry, trainCarGeometry, tramGeometry, TRAM_TYPES, trolleybusGeometry, type TramKind } from '../../src/transit/models';
import { commuterCar } from '../../src/transit/commuterTrain';
import { bodyLamps, coachLamps, lampBeam, type LampSpot, type LampSpots } from '../../src/transit/transitLamps';
import { COACH_PARTS, type CoachKind } from '../../src/vehicles/ultra/coachTypes';
import { packCoach, packFleet, partOf } from '../../src/vehicles/ultra/shellPack';

const slopes = [0, 0.09, -0.12];
/** stejný výpočet místa záře jako ve shaderu `beams.ts` */
function glow(spot: LampSpot, end: 'head' | 'tail', m: THREE.Matrix4): THREE.Vector3 {
  const b = lampBeam(spot, end, m, 210, 0.05, false), l = (b.length / 2 + 0.02) * (end === 'head' ? 1 : -1), c = Math.cos(b.h), s = Math.sin(b.h);
  return new THREE.Vector3(b.x + s * l + c * b.half, b.y + b.headY, b.z + c * l - s * b.half);
}
function check(name: string, lamps: LampSpots, ends: readonly ('head' | 'tail')[]): void {
  for (const end of ends) {
    const spot = lamps[end];
    expect(spot, `${name} ${end}`).toBeTruthy();
    expect(spot!.x, `${name} ${end} od osy`).toBeGreaterThan(0.3); expect(spot!.x).toBeLessThan(1.35);
    expect(spot!.y, `${name} ${end} výška`).toBeGreaterThan(0.45); expect(spot!.y).toBeLessThan(2);
    for (const pitch of slopes) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, 0.7, 0, 'YXZ')).setPosition(120, 210, -340);
      const real = [1, -1].map((side) => new THREE.Vector3(side * spot!.x, spot!.y, spot!.z).applyMatrix4(m)), p = glow(spot!, end, m);
      expect(Math.min(...real.map((r) => r.distanceTo(p))), `${name} ${end} sklon ${pitch}`).toBeLessThan(0.05);
    }
  }
}

describe('záře vozů MHD', () => {
  it('běžné modely', () => {
    for (const kind of Object.keys(TRAM_TYPES) as TramKind[]) check(kind, bodyLamps(tramGeometry(kind)), ['head']);
    check('autobus', bodyLamps(busGeometry(BUS_COLORS[0])), ['head', 'tail']);
    check('trolejbus', bodyLamps(trolleybusGeometry()), ['head', 'tail']);
    check('historická', bodyLamps(historicTramGeometry('motor')), ['head', 'tail']);
    check('vlečný', bodyLamps(historicTramGeometry('trailer')), ['tail']);
  });
  it('příměstské vlaky', () => {
    for (const f of ['doubleDeck', 'singleDeck'] as const) { check(f, bodyLamps(commuterCar(f, 'head', 0)), ['head']); check(f, bodyLamps(commuterCar(f, 'tail', 0)), ['tail']); }
  });
  it('podrobné modely v Ultra', () => {
    for (const [kind, parts] of Object.entries(COACH_PARTS) as unknown as [CoachKind, { key: string }[]][]) {
      const head = coachLamps(packCoach(parts[0].key, 'mid').solid), tail = coachLamps(packCoach(parts[parts.length - 1].key, 'mid').solid);
      if (!/-(mid|tail)$/.test(kind)) check(kind, head, ['head']);
      if (!/-(head|mid)$/.test(kind)) check(kind, tail, ['tail']);
    }
  });
  it('svítilny ze sloučené dávky jsou stejné jako z jednotlivých článků', () => {
    const shells = [...new Set(Object.values(COACH_PARTS).flatMap((p) => p.map((q) => q.key)))].slice(0, 4).flatMap((k) => (['far', 'mid'] as const).map((l) => packCoach(k, l))), fleet = packFleet(shells);
    shells.forEach((one, i) => expect(coachLamps(partOf(fleet.solid, i)), `${one.body} ${one.level}`).toEqual(coachLamps(one.solid)));
  });
  it('lanovka jedoucí do kopce svítí bíle ze zadního konce modelu', () => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.1, 1.9, 0, 'YXZ')).setPosition(5, 300, 7), spot = { x: 0.81, y: 1.4, z: -6.08 };
    const real = [1, -1].map((side) => new THREE.Vector3(side * spot.x, spot.y, spot.z).applyMatrix4(m));
    expect(Math.min(...real.map((r) => r.distanceTo(glow(spot, 'head', m))))).toBeLessThan(0.05);
    expect(lampBeam(spot, 'head', m, 300, 0.2, false).slope).toBe(-0.2);
  });
});
