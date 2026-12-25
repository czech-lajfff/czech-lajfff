import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, handHoldOffset, shoulderHeight } from '../../src/people/archetypes';
import { linkCodes, type PeopleSlots } from '../../src/people/peopleSlots';
import { BLADE, STATE } from '../../src/people/rig';
import { ultraBone, extendSkeleton } from '../../src/people/ultra/ultraRig';
import { UltraCrowd } from '../../src/people/ultra/UltraCrowd';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import { skateMeshes } from '../../src/people/ultra/ultraSkates';

beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    const f = readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`);
    return this.parseAsync(new Uint8Array(f).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

it.each(BODIES.map(({ id }) => id))('nůž sedí pod botou, dotýká se ledu a geometrie se sdílí: %s', async (id) => {
  const body = await loadUltraBody(id), shoes = body.parts.get('shoes')!.geometry, meshes = skateMeshes(id, body);
  expect(meshes).toHaveLength(2);
  shoes.computeBoundingBox();
  for (const { bone, mesh } of meshes) {
    const g = mesh.geometry, [x, y, z] = body.bones[bone];
    g.computeBoundingBox();
    const b = g.boundingBox!, s = shoes.boundingBox!;
    expect(b.min.y + y).toBeCloseTo(-BLADE, 3);
    expect(b.max.y + y).toBeLessThan(0.02);
    expect(b.min.z + z).toBeGreaterThan(s.min.z - 0.02); expect(b.max.z + z).toBeLessThan(s.max.z + 0.02);
    expect(b.max.z - b.min.z).toBeGreaterThan(0.85 * (s.max.z - s.min.z));
    expect(Math.sign(b.min.x + x)).toBe(Math.sign(x)); expect(Math.sign(b.max.x + x)).toBe(Math.sign(x));
    expect(g.getIndex()!.count / 3).toBeLessThan(250);
  }
  expect(skateMeshes(id, body)[0].mesh.geometry).toBe(meshes[0].mesh.geometry);
});

it('dvojice za ruce se drží i v náklonu do zatáčky', async () => {
  const pair = [0, ARCHETYPES.findIndex((a) => BODIES[a.body].kind === 'adult' && a.body !== ARCHETYPES[0].body)];
  const rests = await Promise.all(pair.map(async (arch) => (await loadUltraBody(BODIES[ARCHETYPES[arch].body].id)).bones));
  /** rozdíl poloh obou dlaní ve světě */
  const palms = async (bank: number, heading: number, phase: number) => {
    const two = (v = 0) => new Float32Array(2).fill(v), [a, b] = pair.map((arch) => ({ arch, scale: 1 })), gap = handHoldOffset(a, b, 'left');
    const c = Math.cos(heading), n = Math.sin(heading), hands: THREE.Object3D[] = [];
    const slots = { n: 2, ids: [0, 1], dist: [2, 3], rank: [2, 3], show: two(1), x: two(), y: two(), z: two(), phase: two(phase), cabin: two(), aboard: two(), heading: two(heading), hold: two(), lower: two(), grip: two(), near: two(1), hidden: two(), link: linkCodes(shoulderHeight(a.arch, 1), shoulderHeight(b.arch, 1), 'left'), partner: new Map([[0, 1], [1, 0]]), banks: new Map([[0, bank], [1, bank]]), gaze: new Map(), gazeAt: new Map(), prev: two(STATE.SKATE), state: two(STATE.SKATE), arch: pair, slot: [0, 1], scale: two(1), blend: two(1), amp: two(1), grips: new Map(), counters: new Map(), crews: new Map(), habits: new Map(), sits: new Map() };
    slots.x[1] = c * gap.x + n * gap.z; slots.z[1] = c * gap.z - n * gap.x;
    const create = vi.spyOn(UltraFigure, 'create').mockImplementation(async (look, game) => {
      const i = pair.indexOf(look.arch), { bones } = extendSkeleton(game, rests[i]);
      hands[i] = bones[ultraBone(i ? 'R_FINGERS' : 'L_FINGERS')];
      return { group: new THREE.Group(), bones, setFade() {}, move() {}, near() {}, cast() {}, *shadeSteps() {}, dispose() {} } as unknown as UltraFigure;
    });
    const crowd = new UltraCrowd(slots as unknown as PeopleSlots, () => new Array<number>(12).fill(1)), camera = new THREE.PerspectiveCamera();
    for (let i = 0; i < 6; i++) { crowd.update(1 / 60, camera); await new Promise((r) => setImmediate(r)); }
    create.mockRestore();
    const [p, q] = hands.map((h) => { h.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(h.matrixWorld); });
    return p.sub(q);
  };
  for (const heading of [0, 2.1]) for (const phase of [0, 2]) {
    const flat = await palms(0, heading, phase);
    expect(flat.length()).toBeLessThan(0.08);
    for (const bank of [0.162, -0.162]) {
      const d = await palms(bank, heading, phase);
      expect(d.distanceTo(flat), `náklon ${bank}, směr ${heading}, fáze ${phase}`).toBeLessThan(0.02);
    }
  }
});
