import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DOOR, DoorMarkers, MARKER_LIMIT, MARKER_NIGHT, MarkerChoice, VISIT, markerFade, markerPixels, type Sight } from '../../src/activities/doorMarker';
import { canReachPlaceDoor } from '../../src/activities/placesDoor';

const EYE = { x: 0, y: 2, z: 0 }, free: Sight = () => null;
const run = (choice: MarkerChoice, touch = false) => { for (let i = 0; i < 40; i++) choice.update(EYE, .05, touch, .0016); };
const at = (m: DoorMarkers, i = 0) => [...m.mesh.instanceMatrix.array.slice(16 * i + 12, 16 * i + 15)].map(v => +v.toFixed(2));

describe('značka vchodu', () => {
  it('do 15 m je celá, dál se ztrácí a u dveří s nabídkou není', () => {
    for (const d of [0, 1, 2.2, 25, 45]) expect(markerFade(d), `${d} m`).toBe(0);
    for (const d of [3, 7, 15]) expect(markerFade(d), `${d} m`).toBe(1);
    for (let d = 15.5; d < 25; d += .5) expect(markerFade(d)).toBeLessThan(markerFade(d - .5));
    // kde platí nabídka na E, značka není vidět
    for (let d = 0; d < 5; d += .05) if (canReachPlaceDoor(d, 0, 0)) expect(markerFade(d), `${d} m`).toBe(0);
    for (const d of [0, 2.4, 35]) expect(markerFade(d, VISIT), `${d} m`).toBe(0);
    for (const d of [3, 7, 15]) expect(markerFade(d, VISIT), `${d} m`).toBe(1);
  });

  it('ze 7 m má 24 bodů, na telefonu 28, a do 3 m plynule vyroste na 34', () => {
    for (const d of [7, 12, 30]) { expect(markerPixels(d, false)).toBe(24); expect(markerPixels(d, true)).toBe(28); }
    for (const d of [1, 3]) { expect(markerPixels(d, false)).toBe(34); expect(markerPixels(d, true)).toBe(34); }
    for (let d = 3; d < 8; d += .1) expect(Math.abs(markerPixels(d + .1, false) - markerPixels(d, false))).toBeLessThan(.5);
  });

  it('nejvýš tři nejbližší, dveře a atrakce dohromady', () => {
    const doors = new DoorMarkers(), visits = new DoorMarkers(VISIT), choice = new MarkerChoice([doors, visits], free);
    for (const d of [4, 6, 9, 12]) doors.add(d, 0, 0, d);
    visits.add(0, 0, 5, 5); doors.add(1, 0, 0, 1);
    run(choice);
    expect(doors.mesh.count + visits.mesh.count).toBe(MARKER_LIMIT);
    expect([at(doors)[0], at(doors, 1)[0], at(visits)[2]]).toEqual([4, 6, 5]);
    doors.clear(); visits.clear(); run(choice);
    expect(doors.mesh.count + visits.mesh.count).toBe(0);
  });

  it('visí nad středem nakreslených dveří, za překážkou na viditelném okraji', () => {
    const m = new DoorMarkers(), door = { x: 0, z: 8, nx: 0, nz: -1 };
    m.add(1.2, 0, 7.1, 7.2, door);
    run(new MarkerChoice([m], free));
    expect(at(m)).toEqual([0, 2.6, 7.8]);
    // pilíř zakrývá vše vlevo od x = 0,5
    run(new MarkerChoice([m], (_x, _y, _z, x) => x < .5 ? 3 : null));
    expect(at(m)[0]).toBeCloseTo(.7);
    // celé dveře zakryté: bod nabídky před domem
    run(new MarkerChoice([m], (_x, _y, _z, _x1, _y1, z) => z > 7.5 ? 3 : null));
    expect(at(m)).toEqual([1.2, 2.6, 7.1]);
  });

  it('když roh zakrývá její bok, vybere místo, kde je vidět celá', () => {
    const m = new DoorMarkers(), door = { x: 0, z: 8, nx: 0, nz: -1 };
    m.add(1.2, 0, 7.1, 7.2, door);
    // střed (x = 0) vidět je, levý bok už ne
    run(new MarkerChoice([m], (_x, _y, _z, x) => x < -.05 ? 3 : null));
    expect(at(m)[0]).toBeCloseTo(.7);
    // celá vidět není odnikud: zůstane u středu dveří
    run(new MarkerChoice([m], (_x, _y, _z, x) => [0, .7, -.7, 1.2].some(c => Math.abs(x - c) < 1e-6) ? null : 3));
    expect(at(m)[0]).toBeCloseTo(0);
  });

  it('fotorežim ji skryje a v noci nepřezáří', () => {
    const m = new DoorMarkers();
    m.add(0, 0, 8, 8); run(new MarkerChoice([m], free));
    m.view(true, 1, 720);
    expect(m.mesh.visible).toBe(false);
    m.view(false, 1, 720);
    expect(m.mesh.visible).toBe(true);
    const { uLight, uPaper } = (m.mesh.material as THREE.ShaderMaterial).uniforms;
    expect(uLight.value).toBe(MARKER_NIGHT);
    expect(uLight.value * uPaper.value.r).toBeLessThan(.55);
  });
});
