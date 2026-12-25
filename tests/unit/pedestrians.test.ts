// Vzhled chodců (src/city/pedLogic.ts pedUmbrella, src/people/generator.ts) a jejich zápis do postav
// (src/city/PedRender.ts → src/people/PeopleRenderer.ts).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { densityCullCandidates, pedUmbrella, UMBRELLA_COLORS } from '../../src/city/pedLogic';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson } from '../../src/people/generator';
import { PALETTE_SIZE, PART, STATE, gaitDip, PIVOTS_PER_ARCH, packRGB, type PersonState } from '../../src/people/rig';
import { PAINT_TEXELS } from '../../src/people/carried';
import { HOLD_HAND, ARCHETYPES, PIVOTS, walkingGait } from '../../src/people/archetypes';

type P = PedPose & { x: number; y: number; z: number; h: number; state: PersonState; umbrella: boolean };
const WEATHER = { temp: 12, month: 10 };
const ped = (seed: number, x = 0, umbrella = true): P =>
  ({ seed, x, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella, look: generatePerson(seed, WEATHER), umbrellaColor: pedUmbrella(seed), draw: null });
const CAM = { x: 0, y: 2, z: -10 };
/** paleta postavy s id `id` z datové textury vykreslovače (zabalené barvy) */
const paletteAt = (r: PeopleRenderer, id: number) => {
  const d = (r as unknown as { pal: THREE.DataTexture }).pal.image.data as Float32Array;
  return Array.from(d.subarray(id * PAINT_TEXELS * 4, id * PAINT_TEXELS * 4 + PALETTE_SIZE));
};
// bez šály má díl SPARE barvu ACCENT (PeopleRenderer.writePalette)
const packed = (p: PedPose) => p.look.palette.map((c, i, all) => packRGB(i === PART.SPARE ? c || all[PART.ACCENT] : c));
const colorAt = (m: THREE.InstancedMesh, i: number) => { const c = new THREE.Color(); m.getColorAt(i, c); return c.getHex(); };

describe('vzhled chodce', () => {
  it('deštník je daný jen semínkem', () => {
    expect(pedUmbrella(12345)).toBe(pedUmbrella(12345));
    const seen = new Set<number>();
    for (let s = 0; s < 500; s++) {
      const u = pedUmbrella(s * 7919);
      expect(Number.isInteger(u) && u >= 0 && u < UMBRELLA_COLORS.length).toBe(true);
      seen.add(u);
    }
    expect(seen.size).toBe(UMBRELLA_COLORS.length);
  });

  it('Mikuláš má berlu i jako jednoduchá postava; stojí na zemi a v pádu zmizí i se zvednutou rukou', () => {
    let seed = 1;
    const look = () => generatePerson(seed, WEATHER, 'adult', 'local', 'mikulas');
    while (look().wear?.costume !== 'mikulas') seed++;
    const people = new PeopleRenderer({ capacity: 16 }), r = new PedRender(people, 8), m = new THREE.Matrix4(), santa = { ...ped(seed, 0, false), look: look() };
    r.write([santa, ped(5, 2, false)], false, 0.016, CAM);
    expect(r.crosiers.count).toBe(1); expect(people.slots.hold[santa.draw!.id]).toBe(1);
    r.crosiers.getMatrixAt(0, m);
    const box = new THREE.Box3().setFromBufferAttribute(r.crosiers.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(m);
    expect(Math.abs(box.min.y)).toBeLessThan(0.01); expect(box.max.y).toBeGreaterThan(1.6);
    expect(r.crosiers.geometry.getAttribute('position').count / 3).toBeLessThan(700);
    r.write([{ ...santa, state: STATE.DOWN }], false, 0.016, CAM);
    expect(r.crosiers.visible).toBe(false); expect(people.slots.hold[santa.draw!.id]).toBe(0);
  });

  it('chodec si drží postavu a vzhled po zániku souseda (id i paleta se nemění)', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const r = new PedRender(people, 8);
    const a = ped(111, 1), b = ped(222, 2), c = ped(333, 3);
    r.write([a, b, c], false, 0.016, CAM);
    expect(people.count).toBe(3);
    const ids = [a, b, c].map((p) => p.draw!.id);
    expect(new Set(ids).size).toBe(3);
    for (const p of [a, b, c]) expect(paletteAt(people, p.draw!.id)).toEqual(packed(p));
    // a zanikne (vypadne ze seznamu): b a c mají v seznamu jiný index, ale stejné id a vzhled
    r.write([b, c], false, 0.016, CAM);
    expect(people.count).toBe(2);
    expect(a.draw!.id).toBe(-1);
    expect([b.draw!.id, c.draw!.id]).toEqual([ids[1], ids[2]]);
    for (const p of [b, c]) expect(paletteAt(people, p.draw!.id)).toEqual(packed(p));
    // nový chodec dostane uvolněné id se svou paletou, ne paletou předchůdce
    const d = ped(444, 4);
    r.write([b, c, d], false, 0.016, CAM);
    expect(people.count).toBe(3);
    expect(paletteAt(people, d.draw!.id)).toEqual(packed(d));
    for (const p of [b, c]) expect(paletteAt(people, p.draw!.id)).toEqual(packed(p));
  });

  it('fáze kroku podle ujeté dráhy, stav a natočení bez skoku', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const r = new PedRender(people, 4);
    const a = ped(5);
    r.write([a], false, 0.016, CAM);
    const id = a.draw!.id, { stride, amp, phase } = walkingGait(a.seed, a.look.arch, a.look.scale);
    a.z += stride / 4;
    r.write([a], false, 0.016, CAM);
    expect(people.slots.phase[id]).toBeCloseTo(phase + Math.PI / 2, 5);
    expect(people.slots.amp[id]).toBeCloseTo(amp, 6);
    // stání: fáze se dráhou neposouvá
    a.state = STATE.WAIT;
    a.z += 1;
    r.write([a], false, 0.016, CAM);
    expect(people.slots.state[id]).toBe(STATE.WAIT);
    expect(people.slots.amp[id]).toBe(0);
    // obrat o 180°: vykreslené natočení se dotáčí
    a.h = 3;
    r.write([a], false, 0.05, CAM);
    expect(people.slots.heading[id]).toBeGreaterThan(0.1);
    expect(people.slots.heading[id]).toBeLessThan(2.9);
  });

  it('deštníky jen v dešti, u chodců s deštníkem a v ruce postavy', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const r = new PedRender(people, 4);
    const a = ped(1, 0), b = ped(2, 3, false);
    r.write([a, b], false, 0.016, CAM);
    expect(r.umbrellas.count).toBe(0);
    expect(r.umbrellas.visible).toBe(false);
    expect(people.slots.hold[a.draw!.id]).toBe(0);
    r.write([b, a], true, 0.016, CAM);
    expect(r.umbrellas.count).toBe(1);
    expect(people.slots.hold[a.draw!.id]).toBe(1);
    expect(people.slots.hold[b.draw!.id]).toBe(0);
    expect(colorAt(r.umbrellas, 0)).toBe(new THREE.Color(UMBRELLA_COLORS[a.umbrellaColor]).getHex());
    // deštník začíná v úchopu pravé ruky (vpravo = −x při pohledu na +z, před tělem, nad pasem)
    const m = new THREE.Matrix4();
    r.umbrellas.getMatrixAt(0, m);
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    const body = ARCHETYPES[a.look.arch].body, sc = a.look.scale;
    expect(at.x).toBeCloseTo(HOLD_HAND[body * 3] * sc, 5);
    const d = a.draw!.id, dip = gaitDip(STATE.WALK, people.slots.phase[d], people.slots.amp[d]) * PIVOTS[(body * PIVOTS_PER_ARCH + 2) * 4];
    expect(dip).toBeLessThan(0);
    expect(at.y).toBeCloseTo((HOLD_HAND[body * 3 + 1] + dip) * sc, 5);
    expect(at.z).toBeCloseTo(HOLD_HAND[body * 3 + 2] * sc, 5);
    expect(at.x).toBeLessThan(0);
    expect(at.z).toBeGreaterThan(0.15);
    expect(at.y).toBeGreaterThan(a.look.height * 0.55);
    // chodci mimo dohled deštník nemají
    r.write([b, a], true, 0.016, { x: 0, y: 2, z: -400 });
    expect(r.umbrellas.count).toBe(0);
  });

  it('skrytí chodců uvolní postavy, po zobrazení vzniknou se stejným vzhledem', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const r = new PedRender(people, 4);
    const a = ped(9);
    r.write([a], false, 0.016, CAM);
    r.setVisible(false);
    r.write([a], false, 0.016, CAM);
    expect(people.count).toBe(0);
    r.setVisible(true);
    r.write([a], false, 0.016, CAM);
    expect(people.count).toBe(1);
    expect(paletteAt(people, a.draw!.id)).toEqual(packed(a));
  });
});

describe('řídnutí davu při změně hustoty', () => {
  it('ponechá hledanou osobu v posledním známém místě, i když se v noci zmenší dav', () => {
    const target = { id: 'target', x: 150, z: 0, missionHold: true };
    const far = { id: 'far', x: 120, z: 0 };
    const crossing = { id: 'crossing', x: 130, z: 0, xing: { walking: true } };

    expect(densityCullCandidates([target, far, crossing], { x: 0, z: 0 }, 2)).toEqual([far]);
    expect(densityCullCandidates([target], { x: 0, z: 0 }, 1)).toEqual([]);
  });
});

describe('chodec těsně u kamery', () => {
  it('s ním zmizí i deštník, telefon a kufr; koho hráč oslovil, zůstane celý i s nimi', () => {
    const people = new PeopleRenderer({ capacity: 64 }), r = new PedRender(people, 8);
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 100); camera.position.set(0, 1.6, 0); camera.updateMatrixWorld();
    const wet = { ...ped(1), luggage: true }, calling = { ...ped(2, 0.1), phone: true }, far = { ...ped(3), z: -8, luggage: true };
    wet.z = calling.z = -0.45;
    const step = () => { r.write([wet, calling, far], true, 0.1, camera.position); people.update(0.1, camera); };
    const drawn = () => [r.umbrellas.count, r.phones.count, r.luggage.count];
    step(); step();
    expect([wet, calling, far].map((p) => p.draw!.gone)).toEqual([true, true, false]);
    expect(drawn()).toEqual([1, 0, 1]);
    const talk = [wet, calling] as { talkLeft?: number }[];
    for (const p of talk) p.talkLeft = 4;
    for (let i = 0; i < 12; i++) step();
    expect(drawn()).toEqual([2, 1, 2]);
    // po rozhovoru se u kamery zase rozplynou, plynule za čtvrt sekundy
    for (const p of talk) p.talkLeft = -0.1;
    step();
    expect(drawn()).toEqual([2, 1, 2]);
    for (let i = 0; i < 4; i++) step();
    expect(drawn()).toEqual([1, 0, 1]);
    people.dispose();
  });
});
