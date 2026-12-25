import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, CUT } from '../../src/people/archetypes';
import { Avatar, type SportPose, type SportState } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { isSportState, SPORT_STATES } from '../../src/player/sportPose';

const ARCH = (body: string) => ARCHETYPES.findIndex((a) => a.id.startsWith(`${body}/`) && a.cut === CUT.CASUAL);
const people: [number, number][] = [[ARCH('man'), 1], [ARCH('woman'), 1], [ARCH('man-broad'), 1.04], [ARCH('woman-bob'), 0.95]];
/** postava v ustálené póze v dané fázi */
function posed(state: SportState, sport: SportPose | null, phase: number, [arch, scale] = people[0], speed = 0): Avatar {
  const a = new Avatar({ arch, scale });
  a.setSport(sport);
  a.animate(0, speed, state, undefined, phase);
  for (let i = 0; i < 40; i++) a.animate(1 / 60, speed, state, undefined, phase);
  a.root.updateMatrixWorld(true);
  return a;
}
const bounds = (a: Avatar) => { a.mesh.computeBoundingBox(); return a.mesh.boundingBox!; };
/** nárt: před kotníkem a u podrážky */
const instep = (a: Avatar, side: 0 | 1) => a.bones[side ? BONE.R_FOOT : BONE.L_FOOT].localToWorld(new THREE.Vector3(0, -a.dims.ankleY * 0.2, a.dims.ballZ * 0.75));

describe('sportovní pózy', () => {
  it('kop: nápřah za tělem, dotyk nártem u země před tělem, dokmit vpředu', () => {
    for (const who of people) {
      const size = 1.75, back = posed('kick', { power: 1 }, 0.28, who), hit = posed('kick', { power: 1 }, 0.5, who), end = posed('kick', { power: 1 }, 0.74, who), h = hit.height / size;
      expect(back.bones[BONE.R_FOOT].getWorldPosition(new THREE.Vector3()).z).toBeLessThan(-0.35 * h);
      const p = instep(hit, 1);
      expect(Math.abs(p.y - 0.12 * h)).toBeLessThan(0.07); expect(Math.abs(p.z - 0.35 * h)).toBeLessThan(0.08);
      const f = instep(end, 1); expect(f.y).toBeGreaterThan(0.4 * h); expect(f.z).toBeGreaterThan(0.55 * h);
      // stojná noha zůstává na zemi
      for (const a of [back, hit, end]) { expect(Math.abs(a.footPoint(0).y)).toBeLessThan(0.03); a.dispose(); }
    }
    const left = posed('kick', { foot: 'left' }, 0.5); expect(instep(left, 0).z).toBeGreaterThan(0.25); left.dispose();
  });
  it('vnitřní nárt, stehno a hlavička se potkají s míčem', () => {
    for (const who of people) {
      for (const height of [0.4, 0.6]) {
        const a = posed('sideFoot', { height }, 0.5, who), p = instep(a, 1);
        expect(Math.abs(p.y - height)).toBeLessThan(0.1); expect(p.z).toBeGreaterThan(0.36); expect(p.z).toBeLessThan(0.62);
        a.dispose();
      }
      const t = posed('thighTouch', null, 0.5, who), h = t.height / 1.75, knee = t.bones[BONE.R_SHIN].getWorldPosition(new THREE.Vector3());
      expect(Math.abs(knee.y - 0.82 * h)).toBeLessThan(0.1); expect(knee.z).toBeGreaterThan(0.33 * h); t.dispose();
      const up = posed('header', { power: 1 }, 0.55, who), low = posed('header', { power: 1 }, 0, who);
      expect(up.headTopPoint().y - low.headTopPoint().y).toBeGreaterThan(0.16); expect(up.footPoint(0).y).toBeGreaterThan(0.1);
      up.dispose(); low.dispose();
    }
  });
  it('přeskok: levá dlaň na hraně a nohy nad ní', () => {
    for (const who of people) for (const edge of [0.35, 0.8, 1.25]) {
      const a = posed('vault', { edge, hand: [0.34, 0.1] }, 0.48, who), p = a.palmPoint(0);
      expect(p.distanceTo(new THREE.Vector3(0.34, edge + 0.02, 0.1)), `${edge}`).toBeLessThan(0.06);
      for (const side of [0, 1] as const) expect(a.footPoint(side).y, `${edge}`).toBeGreaterThan(edge - 0.05);
      a.dispose();
    }
  });
  it('brankář: střeh má dlaně půl metru od sebe, zákrok dosáhne na obě strany v každé výšce', () => {
    for (const who of people) {
      const a = posed('keeper', null, 0, who), h = a.height / 1.75, l = a.palmPoint(0), r = a.palmPoint(1);
      expect(Math.abs(l.x - r.x - 0.5 * h)).toBeLessThan(0.05); expect(Math.abs(l.y - 0.9 * h)).toBeLessThan(0.04); a.dispose();
      for (const side of [-1, 1]) for (const saveHeight of [0.2, 1, 2]) {
        const b = posed('keeperSave', { side, saveHeight }, 0.6, who), m = b.palmPoint(0).add(b.palmPoint(1)).multiplyScalar(0.5);
        expect(m.x * side, `${side} ${saveHeight}`).toBeGreaterThan(0.77); expect(Math.abs(m.y - saveHeight), `${side} ${saveHeight}`).toBeLessThan(0.24);
        expect(bounds(b).min.y, `${side} ${saveHeight}`).toBeGreaterThan(-0.12);
        b.dispose();
      }
    }
  });
  it('skateboard: levá noha vpředu, obě na prkně, při odrazu pravá na zemi, ve skoku kolena u těla', () => {
    for (const who of people) {
      const a = posed('skateboard', null, 0, who);
      expect(a.footPoint(0).z - a.footPoint(1).z).toBeGreaterThan(0.3);
      for (const s of [0, 1] as const) expect(Math.abs(a.bones[s ? BONE.R_FOOT : BONE.L_FOOT].getWorldPosition(new THREE.Vector3()).y - a.dims.ankleY * a.scale)).toBeLessThan(0.05);
      const p = posed('skateboard', { push: 0.5 }, 0, who), j = posed('skateboard', { tuck: 1 }, 0, who);
      expect(p.bones[BONE.R_FOOT].getWorldPosition(new THREE.Vector3()).y).toBeLessThan(p.dims.ankleY * p.scale - 0.04);
      for (const s of [0, 1] as const) { // boty 15–25 cm nad prknem
        const gap = j.footPoint(s).y - a.footPoint(s).y;
        expect(gap).toBeGreaterThan(0.13); expect(gap).toBeLessThan(0.25);
      }
      for (const x of [a, p, j]) x.dispose();
    }
  });
  it('žádná póza se nepropadá do země a pohyb je plynulý i od začátku do konce', () => {
    expect(isSportState('kick')).toBe(true); expect(isSportState('ground')).toBe(false); expect(isSportState(null)).toBe(false);
    for (const state of SPORT_STATES) {
      const a = new Avatar(); a.setSport({ side: 0.8, saveHeight: 0.4 });
      a.animate(1, 0, 'ground');
      let last: THREE.Vector3[] | null = null;
      for (let i = 0; i <= 120; i++) {
        a.animate(1 / 120, state === 'dribbleFeet' || state === 'defend' ? 2 : 0, state, undefined, i / 120);
        a.root.updateMatrixWorld(true);
        const now = a.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
        for (const v of now) expect(Number.isFinite(v.x + v.y + v.z), state).toBe(true);
        if (last) now.forEach((v, j) => expect(v.distanceTo(last![j]), `${state} ${i} ${j}`).toBeLessThan(0.09));
        last = now;
        if (i % 12 === 0 && state !== 'skateboard') expect(bounds(a).min.y, `${state} ${i}`).toBeGreaterThan(-0.13);
      }
      a.dispose();
    }
  });
});
