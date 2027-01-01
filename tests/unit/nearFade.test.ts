import { setImmediate as yieldToWorker } from 'node:timers/promises';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, CUT } from '../../src/people/archetypes';
import { bodyBalls, LENS_FADE, lensSolid, NEAR_FADE, NearView, nearSolid, nearStep } from '../../src/people/nearFade';
import { figureGeometries, PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { UltraCrowd } from '../../src/people/ultra/UltraCrowd';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { bodyDims } from '../../src/player/avatarRig';
import { JOINT_STRIDE, PALETTE_SIZE, STATE } from '../../src/people/rig';

const palette = Array.from({ length: PALETTE_SIZE }, () => 0x808080), at = new THREE.Vector3();
/** kamera hry (fov 62, blízká rovina 0,3 m) */
function eye(y: number, yaw = 0, pitch = 0, near = 0.3): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(62, 16 / 9, near, 100);
  c.rotation.order = 'YXZ'; c.rotation.set(pitch, yaw, 0); c.position.set(0, y, 0); c.updateMatrixWorld();
  return c;
}
/** skutečná síť postavy zasahuje před blízkou rovinu */
function cut(people: PeopleRenderer, id: number, camera: THREE.PerspectiveCamera): boolean {
  const g = figureGeometries()[people.slots.arch[id]][0], p = g.attributes.position, rig = g.attributes.aRig, view = new NearView();
  view.set(camera);
  for (let i = 0; i < p.count; i++) {
    people.posePoint(id, Math.round(rig.getX(i)) % JOINT_STRIDE, [p.getX(i), p.getY(i), p.getZ(i)], at);
    if (view.gap(at.x, at.y, at.z) === 0) return true;
  }
  return false;
}
const crowd = () => new PeopleRenderer({ capacity: 64 });

describe('jehlan mezi okem a blízkou rovinou', () => {
  const view = new NearView();
  view.set(eye(0));
  it('uvnitř je mezera nulová, jinde vzdálenost k nejbližšímu bodu', () => {
    expect(view.gap(0, 0, -0.29)).toBe(0);
    expect(view.gap(0, 0, -0.8)).toBeCloseTo(0.5, 5);
    expect(view.gap(0, 0, 0.4)).toBeCloseTo(0.4, 5);
    const corner = new THREE.Vector3(0.3 * Math.tan(31 * Math.PI / 180) * 16 / 9, 0.3 * Math.tan(31 * Math.PI / 180), -0.3);
    expect(view.gap(corner.x + 0.3, corner.y + 0.4, -0.3)).toBeCloseTo(0.5, 5);
  });
  it('nikde není větší než vzdálenost k bodům jehlanu', () => {
    const tan = Math.tan(31 * Math.PI / 180);
    for (let i = 0; i < 300; i++) {
      const p = [Math.sin(i * 1.3) * 0.7, Math.sin(i * 2.1) * 0.7, Math.sin(i * 0.7) * 0.7];
      let brute = Infinity;
      for (let d = 0; d <= 10; d++) for (let u = -10; u <= 10; u++) for (let v = -10; v <= 10; v++) {
        const z = 0.03 * d;
        brute = Math.min(brute, Math.hypot(p[0] - z * tan * 16 / 9 * u / 10, p[1] - z * tan * v / 10, p[2] + z));
      }
      const gap = view.gap(p[0], p[1], p[2]);
      expect(gap).toBeLessThanOrEqual(brute + 1e-6);
      expect(gap).toBeGreaterThan(brute - 0.04);
    }
  });
});

describe('rozplynutí postav u kamery', () => {
  it('chodec úplně zmizí dřív, než ho rovina řízne, a po průchodu se vrátí', async () => {
    const bodies = BODIES.map((_, b) => ARCHETYPES.findIndex((a) => a.body === b && a.cut === (BODIES[b].kind === 'child' ? CUT.JACKET_WINTER : CUT.COAT_WINTER)));
    let sliced = 0;
    for (const arch of bodies) for (const side of [0, 0.35, 0.7]) for (const yaw of [0, 0.9]) {
      await yieldToWorker();
      const people = crowd(), camera = eye(1.6, yaw, -0.15), id = people.add({ arch, scale: 1, palette }, side, 0, -3, 0, STATE.WALK);
      let gone = false;
      for (let z = -3; z < 3; z += 0.05) {
        people.setTransform(id, side, 0, z, 0); people.setGait(id, z * 4, 1); people.update(0.035, camera);
        const near = people.nearOf(id);
        if (cut(people, id, camera)) { sliced++; expect(near, `${BODIES[ARCHETYPES[arch].body].id} ${side} ${yaw} ${z}`).toBe(0); }
        if (z < -1) expect(near).toBe(1);
        gone ||= near === 0;
      }
      expect(people.nearOf(id)).toBe(1);
      if (side === 0 && BODIES[ARCHETYPES[arch].body].kind !== 'child') expect(gone).toBe(true);
      people.dispose();
    }
    expect(sliced).toBeGreaterThan(50);
  }, 60_000);

  it('soused na vedlejším sedadle zůstává, zmizí, jen když by ho rovina řízla', () => {
    for (const arch of BODIES.map((_, b) => ARCHETYPES.findIndex((a) => a.body === b))) for (const yaw of [0, 0.3, 0.5, 1, Math.PI / 2, -1]) {
      const people = crowd(), camera = eye(1.2, yaw), id = people.add({ arch, scale: 1, palette }, -0.46, 0.0, 0, Math.PI, STATE.SIT);
      people.setCabin(id, 0.5, true);
      people.update(0.1, camera);
      const near = people.nearOf(id);
      if (cut(people, id, camera)) expect(near).toBe(0); else if (Math.abs(yaw) <= 0.3) expect(near, `${arch} ${yaw}`).toBeGreaterThan(0.95);
      people.dispose();
    }
  });

  it('s blízkou rovinou 0,1 m zůstane soused celý při každém otočení hlavy', () => {
    ARCHETYPES.forEach((a, arch) => {
      const people = crowd(), id = people.add({ arch, scale: BODIES[a.body].scale[1], palette }, -0.46, 0, 0, Math.PI, STATE.SIT);
      people.setCabin(id, 0.5, true);
      for (const deg of [0, 28, 45, 60, 90]) { people.update(1, eye(1.2, deg * Math.PI / 180, 0, 0.1)); expect(people.nearOf(id), `${a.id} ${deg}°`).toBe(1); }
      people.dispose();
    });
  });

  it('s kým hráč mluví, ten zůstane celý', () => {
    const people = crowd(), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -0.45, 0, STATE.TALK), camera = eye(1.6);
    people.update(0.1, camera);
    expect(people.nearOf(id)).toBeLessThan(1);
    const far = people.nearOf(id);
    people.setWhole(id, true);
    for (let i = 0; i < 10; i++) people.update(0.1, camera);
    expect(people.nearOf(id)).toBe(1);
    // po rozhovoru se rozplyne plynule
    people.setWhole(id, false);
    people.update(0.05, camera);
    expect(people.nearOf(id)).toBeCloseTo(0.8, 5);
    for (let i = 0; i < 10; i++) people.update(0.1, camera);
    expect(people.nearOf(id)).toBeCloseTo(far, 2);
    people.setWhole(id, true);
    people.remove(id);
    expect(people.slots.whole.size).toBe(0);
  });

  it('masku má jen dávka s někým těsně u kamery a světlo kabiny nepřeteče do rozplynutí', () => {
    const people = crowd(), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -5, 0, STATE.STAND), camera = eye(1.6);
    people.update(0.1, camera);
    expect(people.mesh.material).toBe(people.material);
    people.setTransform(id, 0, 0, -0.55, 0); people.update(0.1, camera);
    expect(people.mesh.material).toBe(people.nearMaterial);
    people.setTransform(id, 0, 0, -5, 0); people.update(1, camera);
    expect(people.mesh.material).toBe(people.material);
    expect(people.mesh.children.map((o) => o.visible)).toEqual([false]);
    people.setCabin(id, 1.7);
    expect(people.slots.cabin[id]).toBe(1);
    const shader = (m: THREE.Material) => {
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      m.onBeforeCompile(sh as never, null as never);
      return sh;
    };
    expect(shader(people.material).fragmentShader).not.toContain('discard');
    expect(shader(people.material).vertexShader).not.toContain('vNear');
    const near = shader(people.nearMaterial);
    expect(near.fragmentShader).toContain('>= vNear) discard');
    expect(near.vertexShader).toContain('vNear = 1.0 - gone / 32.0;');
    people.dispose();
  });

  it('data pro shader nesou prolnutí, světlo kabiny i rozplynutí a celou postavu nemění', () => {
    const people = crowd(), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -5, 0, STATE.STAND), camera = eye(1.6);
    const w = () => (people as unknown as { dyn: { image: { data: Float32Array } } }).dyn.image.data[id * 4 + 3];
    people.setCabin(id, 0.5);
    people.update(0.1, camera);
    expect(w()).toBe(1 + 2 * 32);
    people.slots.aboard[id] = 0;
    people.setTransform(id, 0, 0, -0.55, 0);
    people.update(0.1, camera);
    const cabin = Math.floor(w() / 2), gone = Math.floor((cabin + 0.5) / 65);
    expect(w() - cabin * 2).toBe(1);
    expect(cabin - gone * 65).toBe(32);
    expect(gone / 32).toBeGreaterThanOrEqual(1 - people.nearOf(id));
    expect(gone).toBeGreaterThan(0);
  });

  it('podrobná postava měří podle vlastní kostry, i když je celý dav v soustavě vozu', async () => {
    const slots = new PeopleSlots(8), camera = eye(1.6), c = new UltraCrowd(slots, () => palette), view = new NearView(), parent = new THREE.Group();
    const faded: number[][] = [];
    const create = vi.spyOn(UltraFigure, 'create').mockResolvedValue({ group: new THREE.Group(), setFade: (...a: number[]) => { faded.push(a); }, move() {}, near() {}, cast() {}, *shadeSteps() {}, dispose() {} } as unknown as UltraFigure);
    parent.position.set(40, 0, 7); parent.add(c.group);
    slots.add(0, 0, 1, STATE.STAND); slots.z[0] = -0.7;
    view.set(camera);
    const balls = bodyBalls(bodyDims(ARCHETYPES[0].body));
    expect(c.nearGap(0, view, balls)).toBeNull();
    for (let i = 0; i < 6; i++) { slots.step(0.1, 0, 1.6, 0); c.update(0.1, camera); await new Promise((q) => setImmediate(q)); }
    const gap = c.nearGap(0, view, balls)!;
    expect(gap).toBeGreaterThan(0.15); expect(gap).toBeLessThan(0.4);
    c.setNear(0, 0.25);
    expect(faded.at(-1)).toEqual([1, 0.25]);
    create.mockRestore(); c.dispose();
  });

  it('mizí hned a vrací se postupně', () => {
    expect(nearStep(1, 0, 0.016)).toBe(0);
    expect(nearStep(0, 1, 0.1)).toBeCloseTo(0.4);
    expect(nearSolid(NEAR_FADE.walk[0], false)).toBe(0);
    expect(nearSolid(NEAR_FADE.walk[0], true)).toBeGreaterThan(0);
  });
});

describe('kolemjdoucí mezi kamerou a hráčem', () => {
  it('těsně před objektivem zmizí, dál zůstane celý', () => {
    expect(lensSolid(1, 1, 6)).toBe(0);
    expect(lensSolid(LENS_FADE.max, LENS_FADE.max, 6)).toBe(1);
  });
  it('kdo stojí na hraně, nezůstane napůl proděravělý a neproblikává', () => {
    for (let d = 0.5; d < 3; d += 0.05) expect([0, 1]).toContain(lensSolid(d, d, 6));
    const edge = LENS_FADE.max * (LENS_FADE.hide + LENS_FADE.show) / 2;
    expect(lensSolid(edge, edge, 6, false)).toBe(1);
    expect(lensSolid(edge, edge, 6, true)).toBe(0);
  });
  it('za kamerou, z očí ani vedle hráče u zdi se nerozplývá', () => {
    expect(lensSolid(-1, 1, 6)).toBe(1);
    expect(lensSolid(0.5, 0.5, 0)).toBe(1);
    expect(lensSolid(1.5, 1.5, 1.8)).toBe(1);
  });
  it('chodec hluboko pod kamerou zůstane, i když je vodorovně těsně před ní', () => {
    const people = crowd(), camera = eye(9, 0, -1.2), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -1.2, 0);
    people.lens = new THREE.Vector3(0, 0, -6);
    for (let i = 0; i < 10; i++) people.update(0.05, camera);
    expect(people.nearOf(id)).toBe(1);
  });
  it('kdo se po kroku dovnitř vrátí mezi obě meze, mizí dál a neosciluje', () => {
    const people = crowd(), camera = eye(1.7), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -1.79, 0);
    people.lens = new THREE.Vector3(0, 0, -6);
    people.update(1 / 60, camera);
    let last = people.nearOf(id);
    expect(last).toBeLessThan(1);
    people.setTransform(id, 0, 0, -1.9, 0);
    for (let i = 0; i < 30; i++) {
      people.update(1 / 60, camera);
      expect(people.nearOf(id)).toBeLessThanOrEqual(last);
      last = people.nearOf(id);
    }
    expect(last).toBe(0);
    // za hranicí návratu se vrací a mezi mezemi se už neschová
    people.setTransform(id, 0, 0, -2.3, 0);
    people.update(1 / 60, camera);
    people.setTransform(id, 0, 0, -1.9, 0);
    for (let i = 0; i < 30; i++) people.update(1 / 60, camera);
    expect(people.nearOf(id)).toBe(1);
  });
  it('postava před objektivem se rozplyne postupně a po odchodu se vrátí', () => {
    const people = crowd(), camera = eye(1.7), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -1.2, 0);
    people.lens = new THREE.Vector3(0, 0, -6);
    people.update(0.05, camera);
    expect(people.nearOf(id)).toBeGreaterThan(0);
    expect(people.nearOf(id)).toBeLessThan(1);
    for (let i = 0; i < 10; i++) people.update(0.05, camera);
    expect(people.nearOf(id)).toBe(0);
    people.lens = null;
    for (let i = 0; i < 10; i++) people.update(0.05, camera);
    expect(people.nearOf(id)).toBe(1);
  });
});
