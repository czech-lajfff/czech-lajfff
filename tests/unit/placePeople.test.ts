// Lidé na nových místech (C2c #66): zastávky MHD (počty podle hodiny, nástup a výstup, dveře), interiéry
// (obsazenost, výběr postav, vstup a odchod bez poškození chodců venku), skupina postav a návštěvníci Zoo.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  MAX_ALIGHT, MAX_WAIT, alightCount, arrivalDelay, boarders, doorOffsets, nearestDoor, pickRoutes, stopDemand, waitSlot, waitingTarget,
} from '../../src/transit/stopCrowd';
import { buildPlatforms } from '../../src/transit/StopPeople';
import { INTERIOR_MAX, castPeople, occupancy, type InteriorCast } from '../../src/interiors/interiorPeople';
import { PeopleGroup, seatedY } from '../../src/people/PlacePeople';
import { PeopleRenderer, figureGeometries } from '../../src/people/PeopleRenderer';
import { STATE, gaitStride } from '../../src/people/rig';
import { BODIES } from '../../src/people/archetypes';
import { PedRender } from '../../src/city/PedRender';
import { Interiors } from '../../src/interiors/Interiors';
import { InteriorCrowd } from '../../src/interiors/InteriorCrowd';
import { fenceSlots, penVisitors, PEN_MAX } from '../../src/attractions/zooVisitors';
import { Polyline } from '../../src/core/util';
import type { GameCtx } from '../../src/core/ctx';
import type { Line } from '../../src/transit/Transit';
import { offsetPolyline } from '../../src/transit/trackGeom';

const look = { temp: 15, month: 5 };

describe('zastávky MHD: počty podle hodiny', () => {
  it('špička víc než poledne, noc nejméně', () => {
    expect(stopDemand(7.5)).toBeGreaterThan(stopDemand(12));
    expect(stopDemand(17)).toBeGreaterThan(stopDemand(12));
    expect(stopDemand(3)).toBeLessThan(stopDemand(23));
    expect(stopDemand(24 + 7.5)).toBeCloseTo(stopDemand(7.5));
  });
  it('čekající: strop druhu, bez jedoucí linky nikdo, víc linek víc lidí', () => {
    for (let h = 0; h < 24; h += 0.5) for (const k of ['tram', 'bus', 'trolleybus'] as const) {
      const n = waitingTarget(h, k, 4);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(MAX_WAIT[k]);
      expect(waitingTarget(h, k, 0)).toBe(0);
    }
    expect(waitingTarget(8, 'tram', 3)).toBeGreaterThan(waitingTarget(3, 'tram', 3));
    expect(waitingTarget(8, 'tram', 4)).toBeGreaterThanOrEqual(waitingTarget(8, 'tram', 1));
    expect(waitingTarget(8, 'tram', 3, 0.5)).toBeLessThanOrEqual(waitingTarget(8, 'tram', 3, 1));
  });
  it('vystupující: v rozsahu, ve špičce víc než v noci', () => {
    for (let r = 0; r <= 1; r += 0.1) {
      expect(alightCount(8, 'tram', r)).toBeLessThanOrEqual(MAX_ALIGHT.tram);
      expect(alightCount(3, 'bus', r)).toBeGreaterThanOrEqual(0);
      expect(alightCount(8, 'tram', r)).toBeGreaterThanOrEqual(alightCount(3, 'tram', r));
    }
    expect(alightCount(8, 'tram', 0.9)).toBeGreaterThan(0);
  });
  it('příchod dalšího čekajícího jen do cíle', () => {
    expect(arrivalDelay(4, 4, 0.5)).toBe(Infinity);
    expect(arrivalDelay(6, 1, 0.5)).toBeLessThan(arrivalDelay(6, 5, 0.5));
  });
});

describe('zastávky MHD: nástup a výstup', () => {
  it('linky čekajícího jen z jedoucích, jedna až tři', () => {
    const active = [0, 2, 5];
    for (let a = 0; a < 1; a += 0.13) for (let b = 0; b < 1; b += 0.17) {
      const m = pickRoutes(active, a, b);
      const bits = [...Array(8).keys()].filter((i) => m & (1 << i));
      expect(bits.length).toBeGreaterThanOrEqual(1);
      expect(bits.length).toBeLessThanOrEqual(3);
      for (const i of bits) expect(active).toContain(i);
    }
    expect(pickRoutes([], 0.5, 0.5)).toBe(0);
    expect(pickRoutes(active, 0.3, 0.7)).toBe(pickRoutes(active, 0.3, 0.7));
  });
  it('nastoupí jen ti, kdo jedou touto linkou a ještě nenastupují', () => {
    const w = [{ routes: 0b001 }, { routes: 0b010 }, { routes: 0b011 }, { routes: 0b010, boarding: true }, { routes: 0 }];
    expect(boarders(w, 1)).toEqual([1, 2]);
    expect(boarders(w, 0)).toEqual([0, 2]);
    expect(boarders(w, 2)).toEqual([]);
    expect(boarders(w, -1)).toEqual([]);
  });
  it('dveře leží uvnitř soupravy, nejbližší dveře k místu čekání', () => {
    const tram = doorOffsets('tram', 31);
    expect(tram.length).toBeGreaterThanOrEqual(4);
    for (const d of tram) { expect(d).toBeGreaterThan(0); expect(d).toBeLessThan(31); }
    expect(doorOffsets('bus', 12)).toHaveLength(3);
    // dvojice krátkých tramvají: dveře v obou vozech, žádné v mezeře
    const pair = doorOffsets('tram', 15, 2, 1);
    expect(pair).toHaveLength(6);
    for (const d of pair) expect(d < 15 || d > 16).toBe(true);
    expect(nearestDoor([2, 9, 16], 10)).toBe(1);
    expect(nearestDoor([2, 9, 16], 30)).toBe(2);
  });
  it('místa čekání podél vozu za označníkem, mimo kolej', () => {
    for (let i = 0; i < 20; i++) {
      const s = waitSlot(i, 'tram', (i * 0.37) % 1);
      expect(s.along).toBeGreaterThan(0.5);
      expect(s.along).toBeLessThan(31);
      expect(s.side).toBeGreaterThan(2);
    }
  });
  it('nástupiště: zastávky linek tramvají a autobusů, sloučené linky, strana dveří vpravo ve směru jízdy', () => {
    const mk = (mode: string, short: string, pts: number[], stops: number[]): Line => {
      const track = new Polyline(pts);
      return { route: { mode, short } as Line['route'], variant: {} as Line['variant'], poly: track, track, stopS: stops } as Line;
    };
    // dvě linky po stejné koleji na sever (−z), autobus na východ, lanovka se nepočítá
    const a = mk('tram', '9', [0, 100, 0, -100], [50, 150]);
    const b = mk('tram', '22', [0, 100, 0, -100], [50]);
    const c = mk('bus', '176', [-100, 0, 100, 0], [100]);
    const d = mk('funicular', 'LD', [0, 0, 10, 10], [5]);
    const { list, byLine } = buildPlatforms([a, b, c, d], () => 0);
    expect(list).toHaveLength(3);
    const p = byLine.get(a)!.get(0)!;
    expect(byLine.get(b)!.get(0)).toBe(p);
    expect(p.routes.map((r) => r.short)).toEqual(['9', '22']);
    expect(byLine.has(d)).toBe(false);
    // jízda na sever (dz = −1): strana nástupu je strana, na kterou offsetPolyline odsadí kolej od osy trasy
    expect(p.dz).toBeCloseTo(-1);
    const off = offsetPolyline([0, 100, 0, -100], 1.4);
    expect(Math.sign(off[0])).toBe(Math.sign(p.nx));
    expect(p.nz).toBeCloseTo(0);
  });
});

describe('interiéry: obsazenost a výběr postav', () => {
  const cast: InteriorCast = {
    kind: 'pub',
    staff: [{ x: 0, z: -5, heading: 0 }, { x: 1, z: -5, heading: 0 }, { x: 2, z: -5, heading: 0 }],
    seats: Array.from({ length: 24 }, (_, i) => ({ x: i % 6, z: Math.floor(i / 6), heading: 0, top: 0.46 })),
    stands: Array.from({ length: 6 }, (_, i) => ({ x: i, z: 3, heading: Math.PI })),
    routes: [[{ x: 0, z: 0 }, { x: 0, z: 6 }]],
  };
  it('hospoda večer plnější než ráno, kavárna dopoledne, muzeum v noci prázdné', () => {
    expect(occupancy('pub', 21)).toBeGreaterThan(occupancy('pub', 8));
    expect(occupancy('cafe', 10)).toBeGreaterThan(occupancy('cafe', 2));
    expect(occupancy('museum', 2)).toBeLessThan(0.05);
    expect(occupancy('terminal', 7)).toBeGreaterThan(occupancy('terminal', 2));
    for (let h = 0; h < 24; h += 0.25) { const o = occupancy('theatre', h); expect(o).toBeGreaterThanOrEqual(0); expect(o).toBeLessThanOrEqual(1); }
  });
  it('obsluha vždy (i v noci, nejvýš podle druhu), hosté podle hodiny, deterministicky, nejvýš strop', () => {
    const night = castPeople(cast, 4, 7), eve = castPeople(cast, 21, 7);
    expect(night.filter((p) => p.role === 'staff')).toHaveLength(2);
    expect(eve.filter((p) => p.role === 'seat').length).toBeGreaterThan(night.filter((p) => p.role === 'seat').length);
    expect(castPeople(cast, 21, 7)).toEqual(eve);
    expect(eve.length).toBeLessThanOrEqual(INTERIOR_MAX);
    expect(castPeople(cast, 21, 7, 5)).toHaveLength(5);
    // každé sedadlo nejvýš jednou, sedící dostanou výšku sedáku
    const seats = eve.filter((p) => p.role === 'seat');
    expect(new Set(seats.map((p) => `${p.x},${p.z}`)).size).toBe(seats.length);
    for (const s of seats) expect(s.top).toBe(0.46);
    // chodec začíná na bodu trasy a jde na další
    const walk = eve.find((p) => p.role === 'walk');
    if (walk) expect(walk.route!.length).toBe(2);
  });
  it('výška sedící postavy: sedák na sedadle, nohy nejvýš 2 cm pod podlahou', () => {
    expect(seatedY(0.46, 0.42)).toBeCloseTo(0.04);
    expect(seatedY(0.46, 0.3)).toBeCloseTo(0.16);
    expect(seatedY(0.46, 0.6)).toBe(-0.02);
  });
  it('na hraně náplavky nechá nohy viset přes okraj bez ohledu na výšku postavy', () => {
    for (const seat of [0.3, 0.42, 0.47]) expect(seatedY(0, seat) + seat).toBeCloseTo(0);
  });
});

describe('skupina postav (PeopleGroup)', () => {
  it('dojde k cíli, změní stav a natočení; po příchodu se umí odebrat; odložená akce', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const g = new PeopleGroup(people, () => look);
    const p = g.spawn({ seed: 3, x: 0, z: 0 });
    expect(people.count).toBe(1);
    g.walkTo(p, 0, 2, 1, STATE.WAIT, Math.PI);
    expect(p.state).toBe(STATE.WALK);
    for (let i = 0; i < 40; i++) g.update(0.1);
    expect(p.z).toBeCloseTo(2, 1);
    expect(p.state).toBe(STATE.WAIT);
    expect(p.heading).toBeCloseTo(Math.PI);
    expect(p.phase).toBeGreaterThan(0);
    let fired = 0;
    g.after(p, 0.25, () => { fired++; p.arrive = () => true; g.walkTo(p, 1, 2); });
    for (let i = 0; i < 30; i++) g.update(0.1);
    expect(fired).toBe(1);
    expect(g.size).toBe(0);
    expect(people.count).toBe(0);
  });
  it('běžící postava má delší dvojkrok než jdoucí, takže jí boty nekloužou', () => {
    const g = new PeopleGroup(new PeopleRenderer({ capacity: 64 }), () => look), phase = (state: typeof STATE.WALK | typeof STATE.RUN) => {
      const p = g.spawn({ seed: 3, x: 0, z: 0 });
      g.walkTo(p, 0, 50, 3);
      g.setState(p, state);
      for (let i = 0; i < 10; i++) g.update(0.1);
      expect(p.state).toBe(state);
      return p.phase;
    };
    expect(phase(STATE.WALK) / phase(STATE.RUN)).toBeCloseTo(gaitStride(STATE.RUN));
    expect(gaitStride(STATE.RUN)).toBeGreaterThan(1);
  });
  it('ve frontě nikdo nedrží prázdnou ruku před sebou a sousedé nečekají ve stejné póze', () => {
    const people = new PeopleRenderer({ capacity: 64 }), r = new PedRender(people, 64), cam = { x: 0, y: 2, z: 0 };
    let phones = 0, umbrellas = 0;
    for (let line = 0; line < 12; line++) {
      let rain = 0;
      const g = new PeopleGroup(people, () => ({ ...look, rain }));
      g.seasonal = g.carry = true;
      for (let i = 0; i < 4; i++) g.spawn({ seed: 87102 + line * 4 + i, x: 0, z: -i, state: STATE.WAIT });
      const pose = () => g.list.map((p) => `${people.slots.state[p.id]}:${people.slots.hold[p.id]}`);
      r.write([], false, 0.016, cam);
      for (const [i, p] of pose().entries()) if (i) expect(p, `fronta ${line}, místo ${i}`).not.toBe(pose()[i - 1]);
      // v ruce je vždy vidět telefon
      expect(r.phones.count).toBe(g.list.filter((p) => people.slots.hold[p.id]).length);
      phones += r.phones.count; expect(r.umbrellas.count).toBe(0);
      rain = 0.8;
      r.write([], true, 0.016, cam);
      const held = g.list.filter((p) => people.slots.hold[p.id]);
      expect(r.umbrellas.count).toBe(held.length); expect(r.phones.count).toBe(0);
      for (const p of held) { expect(p.umbrella).toBe(true); expect(people.slots.state[p.id]).toBe(STATE.STAND); expect(BODIES[p.look.body].kind).not.toBe('child'); }
      for (const a of held) for (const b of held) if (a !== b) expect(Math.abs(a.z - b.z)).toBeGreaterThan(1.2);
      umbrellas += held.length;
      // po dešti se deštníky zavřou, po odchodu nikdo nic nedrží
      r.write([], false, 0.016, cam); expect(r.umbrellas.count).toBe(0);
      g.clear(); expect(people.props.size).toBe(0);
    }
    expect(phones).toBeGreaterThan(3); expect(umbrellas).toBeGreaterThan(6);
  });
  it('sedící postava sedí (stav a výška podle těla), obsluha má jednotný vršek', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const g = new PeopleGroup(people, () => look);
    const s = g.spawn({ seed: 11, x: 1, z: 1, y: 0, seat: 0.46 });
    expect(s.state).toBe(STATE.SIT);
    expect(s.y).toBeGreaterThanOrEqual(-0.02);
    const st = g.spawn({ seed: 12, x: 1, z: 1, uniform: 0x123456 });
    expect(st.look.palette[2]).toBe(0x123456);
    g.clear();
    expect(people.count).toBe(0);
  });
  it('trasa: chodí po bodech s pauzou', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const g = new PeopleGroup(people, () => look);
    const p = g.spawn({ seed: 5, x: 0, z: 0 });
    g.setRoute(p, [{ x: 0, z: 1 }, { x: 0, z: 0 }], 1, 0.5);
    let stood = false, back = false;
    for (let i = 0; i < 80; i++) { g.update(0.05); if (p.state === STATE.STAND) stood = true; if (stood && p.z < 0.2) back = true; }
    expect(stood).toBe(true);
    expect(back).toBe(true);
  });
});

/** kontext hry jen s tím, co Interiors potřebuje */
function fakeCtx(): GameCtx {
  const scene = new THREE.Scene();
  const avatar = { root: new THREE.Group() };
  scene.add(avatar.root);
  const ctx = {
    scene,
    camera: new THREE.PerspectiveCamera(),
    time: { hours: 20 },
    player: { collision: null, avatar, heading: 0, mode: 'foot', drunk: 0, stamina: 1, pos: new THREE.Vector3(), sync() {}, spawn() {}, recolor() {} },
    rig: { collision: null, yaw: 0, setMode() {}, target: new THREE.Vector3(), snap() {} },
    hud: { notify() {}, dialog() {} },
    economy: { spend: () => true },
    audio: { coin() {}, chime() {} },
    fade: (cb: () => void, ready?: Promise<unknown>) => (ready ?? Promise.resolve()).then(cb),
    offerInteraction() {},
  };
  return ctx as unknown as GameCtx;
}

describe('interiéry: vstup a odchod nezničí chodce venku', () => {
  it('postavy venku zůstanou, sdílené geometrie se neuvolní, interiér se vyprázdní', async () => {
    const ctx = fakeCtx();
    const outdoor = new PeopleRenderer({ capacity: 64 });
    ctx.scene.add(outdoor.mesh);
    const og = new PeopleGroup(outdoor, () => look);
    for (let i = 0; i < 6; i++) og.spawn({ seed: 100 + i, x: i, z: 0, y: 0 });
    const disposed: string[] = [];
    const watch = (g: THREE.BufferGeometry, name: string) => g.addEventListener('dispose', () => disposed.push(name));
    watch(outdoor.mesh.geometry, 'chodci');
    figureGeometries().forEach((row, a) => row.forEach((g, l) => watch(g, `archetyp ${a}/${l}`)));
    const interiors = new Interiors(ctx);
    const crowd = (interiors.crowd = new InteriorCrowd(null, null, () => ({ temp: 21 })));
    // nový účes může dávku zvětšit a three.js při tom starou geometrii nahradí; uvolnit se nesmí ta, která se právě kreslí
    const mesh = crowd.people.mesh, resize = mesh.setGeometrySize.bind(mesh), gone = new Set<THREE.BufferGeometry>();
    const follow = () => { const g = mesh.geometry; g.addEventListener('dispose', () => gone.add(g)); };
    mesh.setGeometrySize = (v, i) => { const out = resize(v, i); follow(); return out; };
    follow();
    for (const type of ['pub', 'church', 'museum'] as const) {
      interiors.enter(type, 'Test', 0, 0, 42);
      // stavba a předkompilace běží v úlohách po stisku, scéna se zobrazí po nich
      for (let k = 0; k < 200 && !interiors.scene; k++) await new Promise((r) => setTimeout(r, 10));
      expect(interiors.scene).not.toBeNull();
      expect(crowd.count).toBeGreaterThan(0);
      expect(crowd.people.mesh.parent).toBe(interiors.scene);
      // jeden snímek uvnitř
      crowd.update(1 / 60, ctx.camera, true);
      let own = 0;
      interiors.scene!.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.geometry.userData.shared) { own++; m.geometry.addEventListener('dispose', () => own--); } });
      await interiors.exit();
      expect(interiors.scene).toBeNull();
      expect(crowd.count).toBe(0);
      expect(crowd.people.mesh.parent).toBeNull();
      // vlastní geometrie interiéru se uvolnily, sdílené ne
      expect(own).toBe(0);
    }
    expect(disposed).toEqual([]);
    expect(gone.has(mesh.geometry)).toBe(false);
    expect(outdoor.count).toBe(6);
    expect(og.size).toBe(6);
    expect(outdoor.mesh.parent).toBe(ctx.scene);
  });
});

describe('Zoo: návštěvníci u výběhů', () => {
  it('počty podle hodiny a sezóny, zavřeno nikdo, strop výběhu', () => {
    expect(penVisitors(12, 7, false, 1, 15)).toBe(0);
    expect(penVisitors(12, 7, true, 1, 15)).toBeGreaterThan(penVisitors(9, 7, true, 1, 15));
    expect(penVisitors(12, 7, true, 1, 15)).toBeGreaterThanOrEqual(penVisitors(12, 1, true, 1, 15));
    for (let h = 0; h < 24; h++) expect(penVisitors(h, 7, true, 1, 40)).toBeLessThanOrEqual(PEN_MAX);
  });
  it('místa u plotu vně výběhu, natočená dovnitř, nevhodná vynechaná', () => {
    const pen = { x: 10, z: -5, r: 8, fence: 1.5 };
    const s = fenceSlots(pen, 10, 1);
    expect(s).toHaveLength(10);
    for (const q of s) {
      const d = Math.hypot(q.x - pen.x, q.z - pen.z);
      expect(d).toBeGreaterThan(pen.r + 0.5);
      expect(d).toBeLessThan(pen.r + 2);
      // pohled zhruba ke středu
      const to = Math.atan2(pen.x - q.x, pen.z - q.z);
      expect(Math.abs(Math.atan2(Math.sin(q.heading - to), Math.cos(q.heading - to)))).toBeLessThan(0.3);
    }
    expect(fenceSlots(pen, 10, 1, (x) => x > 10).every((q) => q.x > 10)).toBe(true);
  });
});
