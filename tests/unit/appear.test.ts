import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { APPEAR_S, Fades } from '../../src/people/appear';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { PALETTE_SIZE, STATE } from '../../src/people/rig';
import { UltraCrowd } from '../../src/people/ultra/UltraCrowd';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';

const palette = new Array<number>(PALETTE_SIZE).fill(0x808080);
const eye = () => { const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500); c.position.set(0, 1.6, 0); c.updateMatrixWorld(); return c; };

describe('objevení a zmizení postavy', () => {
  const setup = () => { const show = new Float32Array(4).fill(1), ended: number[] = [], f = new Fades(() => show, (id) => ended.push(id)); return { show, ended, f }; };
  it('objeví se za zadanou dobu a dál se nemění', () => {
    const { show, ended, f } = setup();
    f.appear(1, APPEAR_S);
    expect(show[1]).toBe(0);
    f.step(APPEAR_S / 2);
    expect(show[1]).toBeCloseTo(0.5, 5);
    f.step(1); f.step(1);
    expect([...show]).toEqual([1, 1, 1, 1]);
    expect(ended).toEqual([]);
  });
  it('uvolní se až po doběhnutí a ohlásí se jednou', () => {
    const { show, ended, f } = setup(), done = vi.fn(() => expect(ended).toEqual([2]));
    f.vanish(2, 0.8, done);
    for (let i = 0; i < 7; i++) f.step(0.1);
    f.vanish(2, 0.8, () => { throw new Error('druhé volání'); });
    expect(ended).toEqual([]); expect(done).not.toHaveBeenCalled(); expect(show[2]).toBeCloseTo(0.125, 5);
    f.step(0.11); f.step(1);
    expect(ended).toEqual([2]); expect(done).toHaveBeenCalledTimes(1);
  });
  it('obrácený směr naváže na současnou plnost a odebraná postava se nehlásí', () => {
    const { show, ended, f } = setup(), done = vi.fn();
    f.vanish(0, 1, done); f.step(0.4); f.appear(0, 1);
    expect(show[0]).toBeCloseTo(0.6, 5);
    f.step(1);
    expect(show[0]).toBe(1);
    f.vanish(0, 1, done); f.drop(0); f.step(5);
    expect(ended).toEqual([]); expect(done).not.toHaveBeenCalled();
  });
});

describe('vykreslovač postav s prolnutím', () => {
  const data = (p: PeopleRenderer, id: number) => (p as unknown as { dyn: { image: { data: Float32Array } } }).dyn.image.data[id * 4 + 3];
  it('mizí s maskou v obraze i ve stínu, místo se uvolní až na konci', () => {
    const people = new PeopleRenderer({ capacity: 64 }), camera = eye(), id = people.add({ arch: 0, scale: 1, palette }, 0, 0, -8, 0, STATE.STAND), other = people.add({ arch: 0, scale: 1, palette }, 1, 0, -8, 0, STATE.STAND);
    people.setCabin(id, 0.5); people.update(0.1, camera);
    const whole = data(people, other);
    expect([people.mesh.material, people.mesh.customDepthMaterial]).toEqual([people.material, people.depthMaterial]);
    const done = vi.fn();
    people.vanish(id, done); people.update(APPEAR_S / 2, camera);
    expect([people.mesh.material, people.mesh.customDepthMaterial]).toEqual([people.nearMaterial, people.fadeDepth]);
    expect(people.nearOf(id)).toBeCloseTo(0.5, 5);
    // totéž rozdělení jako v shaderu
    const cabin = Math.floor(data(people, id) / 2), off = Math.floor((cabin + 0.5) / 65), shadow = Math.floor((cabin + 0.5) / (65 * 33));
    expect(data(people, id) - 2 * cabin).toBe(1); expect(cabin - off * 65).toBe(32);
    expect(shadow).toBe(16); expect(off - 33 * Math.floor((off + 0.5) / 33)).toBe(16);
    expect(data(people, other)).toBe(whole);
    expect(people.slots.active[id]).toBe(1);
    people.update(0.41, camera);
    expect(people.slots.active[id]).toBe(0); expect(done).toHaveBeenCalledTimes(1); expect(people.count).toBe(1);
    expect([people.mesh.material, people.mesh.customDepthMaterial]).toEqual([people.material, people.depthMaterial]);
    // uvolněné id začíná jako celá postava
    expect(people.nearOf(people.add({ arch: 0, scale: 1, palette }, 0, 0, -8))).toBe(1);
    people.dispose();
  });
  it('shadery: běžný stín masku nemá, stín při prolnutí ano', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const depth = (m: THREE.Material) => { const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader }; m.onBeforeCompile(sh as never, null as never); return sh; };
    expect(depth(people.depthMaterial).fragmentShader).not.toContain('discard');
    const f = depth(people.fadeDepth);
    expect(f.vertexShader).toContain('vShow = 1.0 - floor((cabin + 0.5) / 2145.0) / 32.0;');
    expect(f.fragmentShader).toContain('>= vShow) discard');
    people.dispose();
  });
  it('vzdálená postava má i zblízka nejhrubší model bez stínu a ostatním nebere místa', () => {
    const slots = new PeopleSlots(8, { maxLod0: 1, maxShadow: 1 });
    slots.add(0, 0, 1); slots.z[0] = -4; slots.add(1, 0, 1); slots.z[1] = -6;
    slots.distant.add(0); slots.step(0.1, 0, 1, 0);
    expect([slots.lodOf(0), slots.isCaster(0), slots.isVisible(0)]).toEqual([2, false, true]);
    expect([slots.lodOf(1), slots.isCaster(1)]).toEqual([0, true]);
    slots.distant.delete(0); slots.step(0.1, 0, 1, 0);
    expect([slots.lodOf(0), slots.isCaster(0)]).toEqual([0, true]);
    slots.distant.add(0); slots.remove(0);
    expect(slots.distant.size).toBe(0);
  });
  it('v Ultra mizí podrobná postava stejně, její díly přestanou vrhat stín a vzdálená podrobná není', async () => {
    const slots = new PeopleSlots(8), camera = eye(), c = new UltraCrowd(slots, () => palette), body = new THREE.Mesh(), group = new THREE.Group().add(body), faded: number[][] = [];
    body.castShadow = true;
    const create = vi.spyOn(UltraFigure, 'create').mockResolvedValue({ group, setFade: (...a: number[]) => { faded.push(a); }, move() {}, near() {}, cast: (on: boolean) => { body.castShadow = on; }, *shadeSteps() {}, dispose() {} } as unknown as UltraFigure);
    slots.add(0, 0, 1, STATE.STAND); slots.z[0] = -5; slots.add(1, 0, 1, STATE.STAND); slots.z[1] = -5; slots.distant.add(1);
    const run = async (n: number) => { for (let i = 0; i < n; i++) { slots.step(0.1, 0, 1.6, 0); c.update(0.1, camera); await new Promise((q) => setImmediate(q)); } };
    await run(6);
    expect(c.covers(0)).toBe(true); expect(c.size).toBe(1); expect(body.castShadow).toBe(true);
    slots.show[0] = 0.5; await run(1);
    expect(faded.at(-1)).toEqual([1, 0.5]); expect(body.castShadow).toBe(false);
    slots.show[0] = 1; await run(1);
    expect(body.castShadow).toBe(true);
    create.mockRestore(); c.dispose();
  });
});
