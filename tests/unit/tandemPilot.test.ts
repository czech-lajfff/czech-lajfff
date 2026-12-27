import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { ParachuteMesh } from '../../src/sports/parachuteMesh';
import { APART, BACK, HOOKS } from '../../src/sports/tandemLanding';
import { legsUp, PASSENGER, PILOT, pilotAvatar, tandemFit } from '../../src/sports/tandemPilot';

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new THREE.Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => { setUltraPeople(false); vi.restoreAllMocks(); });

/** trojúhelníky postavy v póze a převažující kost každého vrcholu */
function posed(a: Avatar): { tri: Float64Array; bone: number[] } {
  a.root.updateMatrixWorld(true);
  const g = a.mesh.geometry, ix = g.index, n = ix?.count ?? g.getAttribute('position').count, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), tri = new Float64Array(n * 3), bone: number[] = [], p = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const i = ix?.getX(k) ?? k;
    a.mesh.getVertexPosition(i, p).applyMatrix4(a.mesh.matrixWorld).toArray(tri as unknown as number[], k * 3);
    bone.push([0, 1, 2, 3].reduce((b, c) => (sw.getComponent(i, c) > sw.getComponent(i, b) ? c : b), 0)); bone[k] = si.getComponent(i, bone[k]);
  }
  return { tri, bone };
}
/** kolikrát plocha obíhá bod: uvnitř těla aspoň 1 */
function winding(t: Float64Array, x: number, y: number, z: number): number {
  let sum = 0;
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i] - x, ay = t[i + 1] - y, az = t[i + 2] - z, bx = t[i + 3] - x, by = t[i + 4] - y, bz = t[i + 5] - z, cx = t[i + 6] - x, cy = t[i + 7] - y, cz = t[i + 8] - z;
    const a = Math.hypot(ax, ay, az), b = Math.hypot(bx, by, bz), c = Math.hypot(cx, cy, cz);
    sum += 2 * Math.atan2(ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx), a * b * c + (ax * bx + ay * by + az * bz) * c + (bx * cx + by * cy + bz * cz) * a + (cx * ax + cy * ay + cz * az) * b);
  }
  return sum / (4 * Math.PI);
}
const inside = (who: ReturnType<typeof posed>, other: ReturnType<typeof posed>): Record<string, number> => {
  const out: Record<string, number> = {}, names = Object.fromEntries(Object.entries(BONE).map(([k, v]) => [v, k]));
  for (let k = 0; k < who.bone.length; k++) if (winding(other.tri, who.tri[k * 3], who.tri[k * 3 + 1], who.tri[k * 3 + 2]) > 0.6) { const b = names[who.bone[k]]; out[b] = (out[b] ?? 0) + 1; }
  return out;
};

describe('tandem', () => {
  for (const scale of [0.93, 1, 1.07]) describe(`cestující je připnutý těsně k instruktorovi a těla se neprolínají (měřítko ${scale})`, () => {
    const cases: ['canopy' | 'freefall' | 'sitSupport', number, number][] = [['freefall', 0, 0], ['canopy', 0, 0], ['canopy', 0.45, 0], ['canopy', 0.9, 0], ['canopy', 0.9, 0.5], ['canopy', 0.9, 1], ['sitSupport', 0, 0]];
    // Pózy vznikají v původním pořadí na stejné dvojici postav.
    const prepare = () => {
      const a = new Avatar({ scale }), b = pilotAvatar(), fit = tandemFit(a, b);
      b.root.position.set(...fit.at);
      a.setHelmet(true);
      expect(fit.hooks.length).toBe(4);
      for (const [from, to] of fit.hooks) expect(new THREE.Vector3(...from).distanceTo(new THREE.Vector3(...to))).toBeLessThan(0.2);
      return cases.map(([state, pull, lift]) => {
        const sits = state === 'sitSupport';
        if (sits) { b.root.position.set(0, 0, fit.at[2] - BACK); const [x, y, z] = HOOKS.at; b.setWork({ apart: APART, leftHand: [x, y, z], rightHand: [-x, y, z], turn: HOOKS.turn }); }
        b.setToggles([pull, pull]);
        for (let i = 0; i < 2; i++) { a.animate(1, 0, state, undefined, legsUp(PASSENGER, lift)); b.animate(1, 0, state, undefined, legsUp(PILOT, lift)); }
        const p = posed(a), q = posed(b), name = `${state} ${pull} ${lift}`;
        const helmet = a.root.getObjectByName('kayak-helmet')!, mid = helmet.localToWorld(new THREE.Vector3(0, 0.195, 0.004));
        return { p, q, name, mid, sits };
      });
    };
    let poses: ReturnType<typeof prepare>;
    it.each(cases.map(([state, pull, lift], i) => ({ state, pull, lift, i })))('$state, tah $pull, zdvih $lift', ({ i }) => {
      const { p, q, name, mid, sits } = (poses ??= prepare())[i];
      expect(inside(p, q), `cestující v instruktorovi, ${name}`).toEqual({});
      expect(inside(q, p), `instruktor v cestujícím, ${name}`).toEqual({});
      // nejmenší mezera mezi trupy
      let gap = 9;
      const torso = new Set<number>([BONE.PELVIS, BONE.SPINE, BONE.CHEST]), legs = new Set<number>([...torso, BONE.L_THIGH, BONE.R_THIGH]);
      const v = new THREE.Vector3(), t = new THREE.Triangle(), c = new THREE.Vector3();
      for (let i = 0; i < p.bone.length; i += 3) if (torso.has(p.bone[i])) {
        t.a.fromArray(p.tri as unknown as number[], i * 3); t.b.fromArray(p.tri as unknown as number[], i * 3 + 3); t.c.fromArray(p.tri as unknown as number[], i * 3 + 6);
        for (let k = 0; k < q.bone.length; k++) if (legs.has(q.bone[k])) gap = Math.min(gap, t.closestPointToPoint(v.fromArray(q.tri as unknown as number[], k * 3), c).distanceTo(v));
      }
      expect(gap, name).toBeLessThan(sits ? 0.12 : 0.035);
      // hlava instruktora je mimo přilbu cestujícího
      let head = 9; for (let k = 0; k < q.bone.length; k++) if (q.bone[k] === BONE.HEAD) head = Math.min(head, v.fromArray(q.tri as unknown as number[], k * 3).distanceTo(mid));
      expect(head, `hlava, ${name}`).toBeGreaterThan(0.155 * scale);
    });
  });

  it('měření prolnutí pozná instruktora posunutého o 12 cm blíž', () => {
    const a = new Avatar({}), b = pilotAvatar(), { at } = tandemFit(a, b);
    b.root.position.set(at[0], at[1], at[2] + 0.12);
    a.animate(1, 0, 'canopy', undefined, PASSENGER); b.animate(1, 0, 'canopy', undefined, PILOT);
    expect(Object.keys(inside(posed(a), posed(b))).length + Object.keys(inside(posed(b), posed(a))).length).toBeGreaterThan(0);
  });

  it('v Ultra je instruktor podrobná postava a oba k sobě těsně přiléhají', async () => {
    setUltraPeople(true);
    const scene = new THREE.Scene(), a = new Avatar({}), chute = new ParachuteMesh();
    scene.add(a.root); chute.prepare();
    const pilot = () => (chute as unknown as { pilot: { avatar: Avatar } }).pilot.avatar;
    await vi.waitFor(() => expect(a.detailed && pilot().detailed).toBeTruthy(), { timeout: 20_000 });
    /** body oděvu, kůže a bot v póze */
    const cloud = (who: Avatar) => {
      const out: { p: THREE.Vector3; bone: number }[] = [];
      who.detailed!.group.traverse((o) => {
        const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh || !/^ultra-(skin|jacket|shirt|tee|jeans|shoes)$/.test(m.name)) return;
        const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), ix = m.geometry.index!, used = new Set(ix.array);
        for (const i of used) { const c = [0, 1, 2, 3].reduce((b, k) => (sw.getComponent(i, k) > sw.getComponent(i, b) ? k : b), 0); out.push({ p: m.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m.matrixWorld), bone: si.getComponent(i, c) }); }
      });
      return out;
    };
    const report: string[] = [];
    // závěs se spočítá v letadle, výskok už nic nestaví
    const began = performance.now(); chute.prepare(a); const built = performance.now() - began, tandem = (chute as unknown as { tandem: object }).tandem;
    report.push(`stavba závěsu ${built.toFixed(0)} ms`); expect(tandem).toBeTruthy();
    for (const [open, pull] of [[false, 0], [true, 0], [true, 0.45], [true, 0.9]] as const) {
      const state = open ? 'canopy' : 'freefall';
      for (let i = 0; i < 12; i++) { a.animate(0.1, 0, state, undefined, PASSENGER); chute.update(scene, a, open, true, 3, [pull, pull], 0.1); }
      scene.updateMatrixWorld(true);
      const p = cloud(a), q = cloud(pilot());
      // v každém řezu 2 × 2 cm: nejzadnější bod trupu cestujícího a nejpřednější bod instruktora za ním
      const cell = (v: THREE.Vector3) => `${Math.round(v.x / 0.02)}:${Math.round(v.y / 0.02)}`, back = new Map<string, number>(), torso = new Set<number>([0, 1, 2]);
      for (const { p: v, bone } of p) if (torso.has(bone)) back.set(cell(v), Math.min(back.get(cell(v)) ?? 9, v.z));
      let gap = 9, deep = 9;
      for (const { p: v, bone } of q) { const z = back.get(cell(v)); if (z === undefined || !torso.has(bone) && bone !== BONE.L_THIGH && bone !== BONE.R_THIGH) continue; gap = Math.min(gap, z - v.z); }
      const grid = new Map<string, THREE.Vector3[]>(), box = (x: number, y: number, z: number) => `${x}:${y}:${z}`, at = (n: number) => Math.floor(n / 0.05);
      for (const { p: v, bone } of p) if (!torso.has(bone)) { const k = box(at(v.x), at(v.y), at(v.z)); (grid.get(k) ?? grid.set(k, []).get(k)!).push(v); }
      let who = -1;
      for (const { p: v, bone } of q) if (bone > 2 && bone !== BONE.L_THIGH && bone !== BONE.R_THIGH) for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (const w of grid.get(box(at(v.x) + x, at(v.y) + y, at(v.z) + z)) ?? []) { const d = v.distanceTo(w); if (d < deep) { deep = d; who = bone; } }
      report.push(`${state} ${pull}: trup ${gap.toFixed(3)}, končetiny a hlava ${deep.toFixed(3)} (kost ${who})`);
      expect(gap, report.join('\n')).toBeGreaterThan(-0.005); expect(gap, report.join('\n')).toBeLessThan(0.04);
      expect(deep, report.join('\n')).toBeGreaterThan(0.01);
    }
    console.log(report.join('\n'));
    expect((chute as unknown as { tandem: object }).tandem).toBe(tandem);
    expect(scene.getObjectByName('parachute')!.getObjectByName('avatar-ultra')).toBeTruthy();
    chute.hide(); expect(scene.getObjectByName('parachute')!.getObjectByName('avatar-ultra')).toBeUndefined();
    a.dispose(); setUltraPeople(false);
  }, 60_000);

  it('mimo Ultra zůstává instruktor v jedné síti s vrchlíkem, po dosednutí zmizí', () => {
    const scene = new THREE.Scene(), avatar = new Avatar({}), chute = new ParachuteMesh();
    let n = 0;
    for (const open of [false, true]) { chute.update(scene, avatar, open, true, 3); n = 0; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; }); expect(n).toBe(1); }
    chute.hide(); expect(scene.getObjectByName('parachute')!.visible).toBe(false);
  });
});
