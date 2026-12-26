import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '../../src/core/util';
import { Crowd } from '../../src/attractions/crowd';
import { Occupancy, company, midnightCheer, placeCompany, shouldPrepareCheer } from '../../src/attractions/newYearCrowd';
import { NewYear } from '../../src/attractions/NewYear';
import { CROWD_POSE, type CrowdSpot } from '../../src/people/crowdLayout';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { STATE } from '../../src/people/rig';

const FREE = new Set<number>([STATE.STAND, STATE.LISTEN, CROWD_POSE.HAND_L, CROWD_POSE.HAND_R]);

describe('skupinky na Silvestra', () => {
  const rnd = mulberry32(8), groups = Array.from({ length: 3000 }, () => company(rnd)), people = groups.flatMap((g) => g.members);

  it('skoro všichni stojí s někým a nejvíc je dvojic', () => {
    const sizes = [0, 0, 0, 0, 0, 0];
    for (const g of groups) sizes[g.members.length]++;
    expect(sizes[1] / people.length).toBeLessThan(0.06);
    expect(Math.max(...sizes)).toBe(sizes[2]);
    expect(sizes[3] + sizes[4] + sizes[5]).toBeGreaterThan(groups.length * 0.35);
  });

  it('většina má ruce volně podél těla; předměty a telefon jen někdo, tleskat nezačne nikdo', () => {
    const share = (f: (pose: number) => boolean) => people.filter((m) => f(m.pose)).length / people.length;
    expect(share((p) => FREE.has(p))).toBeGreaterThan(0.6);
    for (const p of [CROWD_POSE.GLASS, CROWD_POSE.PHONE, CROWD_POSE.SPARKLER]) { expect(share((q) => q === p)).toBeGreaterThan(0.03); expect(share((q) => q === p)).toBeLessThan(0.12); }
    expect(share((p) => p === STATE.CLAP)).toBe(0);
  });

  it('nikdo nestojí v druhém, skupinka se vejde do svého poloměru a nikdo v oblouku nekouká ven', () => {
    for (const { members: m, reach } of groups) {
      for (let i = 0; i < m.length; i++) {
        expect(Math.hypot(m[i].x, m[i].z)).toBeLessThanOrEqual(reach);
        for (let j = i + 1; j < m.length; j++) expect(Math.hypot(m[i].x - m[j].x, m[i].z - m[j].z)).toBeGreaterThan(0.55);
        // pohled směřuje přes střed skupinky, ne od něj
        if (m.length > 2) expect(Math.sin(m[i].turn) * -m[i].x + Math.cos(m[i].turn) * -m[i].z).toBeGreaterThan(0);
      }
    }
  });

  it('umístění drží rozestupy, natočení i výšku země', () => {
    const { members } = { members: [{ x: -0.3, z: 0, turn: 0.2, pose: 1 }, { x: 0.3, z: 0, turn: -0.2, pose: 2 }] };
    // skupinka hledí na východ (+x), první stojí po její pravé ruce jako v místní soustavě
    const [a, b] = placeCompany(members, 10, 20, Math.PI / 2, (x, z) => x + z);
    expect(a[0]).toBeCloseTo(10); expect(a[2]).toBeCloseTo(20.3); expect(b[2]).toBeCloseTo(19.7);
    expect(a[1]).toBeCloseTo(30.3); expect(a[3]).toBeCloseTo(Math.PI / 2 + 0.2); expect(b[4]).toBe(2);
  });

  it('mřížka obsazených míst hlídá 0,7 m i přes hranu buňky a u záporných souřadnic', () => {
    const o = new Occupancy();
    o.add(-0.05, 3.98);
    expect(o.free(0.3, 4.2)).toBe(false);
    expect(o.free(0.7, 4.2)).toBe(true);
    expect(o.free(-0.05, 3.2)).toBe(true);
  });

  it('tleská se jen krátce po půlnoci', () => {
    expect(midnightCheer(-1)).toBe(0);
    expect(midnightCheer(5)).toBe(1);
    expect(midnightCheer(23)).toBeGreaterThan(0.3); expect(midnightCheer(23)).toBeLessThan(0.7);
    expect(midnightCheer(35)).toBe(0); expect(midnightCheer(3600)).toBe(0);
  });

  it('předpečení tleskání běží 31. 12. od 23:45 do 1. 1. 2:00', () => {
    expect(shouldPrepareCheer({ m: 12, d: 31 }, 22)).toBe(false);
    expect(shouldPrepareCheer({ m: 12, d: 31 }, 23.74)).toBe(false);
    expect(shouldPrepareCheer({ m: 12, d: 31 }, 23.75)).toBe(true);
    expect(shouldPrepareCheer({ m: 1, d: 1 }, 0)).toBe(true);
    expect(shouldPrepareCheer({ m: 1, d: 1 }, 1 / 60)).toBe(true);
    expect(shouldPrepareCheer({ m: 1, d: 1 }, 1.99)).toBe(true);
    expect(shouldPrepareCheer({ m: 1, d: 1 }, 2)).toBe(false);
  });
});

/** náhrada game.people s rukama a dvojicemi */
function fakePeople() {
  const alive = new Map<number, { state: number; look: unknown }>(), partner = new Map<number, number>();
  let next = 0;
  return {
    alive, partner, slots: { partner, link: new Uint8Array(4096), show: new Float32Array(4096).fill(1) },
    add: (look: unknown, _x: number, _y: number, _z: number, _h: number, state: number) => { alive.set(next, { state, look }); return next++; },
    remove: (id: number) => { alive.delete(id); partner.delete(id); },
    setState: (id: number, state: number) => { alive.get(id)!.state = state; },
    setGait() {}, setHold() {},
    holdHands: (a: number, b: number) => { partner.set(a, b); partner.set(b, a); },
    handPoint: (_id: number, out: THREE.Vector3) => out.set(0, 1, 0),
    posedHandPoint: (_id: number, out: THREE.Vector3) => out.set(0, 1.4, 0),
  };
}
const camera = (x: number, z: number, lx: number, lz: number) => { const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 3000); c.position.set(x, 1.7, z); c.lookAt(lx, 1, lz); c.updateMatrixWorld(); return c; };
function bakeAll(c: Crowd, cam: THREE.Camera): void { c.update(cam, 0.016); for (let k = 0; k < 2000 && !c.ready; k++) c.update(cam, 0.016); expect(c.ready).toBe(true); }
function render(c: Crowd, cam: THREE.PerspectiveCamera): void { c.mesh.onBeforeRender({} as never, null as never, cam, c.mesh.geometry, c.mesh.material as THREE.Material, null as never); }
/** 60 skupinek na náměstí 40 × 40 m */
function party(seed = 4): CrowdSpot[] {
  const rnd = mulberry32(seed), taken = new Occupancy(), out: CrowdSpot[] = [];
  for (let i = 0; out.length < 160 && i < 2000; i++) {
    const g = placeCompany(company(rnd).members, rnd() * 40 - 20, rnd() * 40 - 20, rnd() * 6.28, () => 0);
    if (!g.every(([x, , z]) => taken.free(x, z))) continue;
    for (const [x, , z] of g) taken.add(x, z);
    out.push(...g);
  }
  return out;
}

describe('silvestrovský dav', () => {
  const AUGUST = { temp: 29, month: 8 }, FROST = { temp: -2, month: 1 };
  const light = (c: Crowd) => c.looks.filter((l) => l.outfit.top === 'tshirt' || l.outfit.top === 'shirt').length;

  it('po skoku ze srpna na 1. ledna nestojí nikdo v tričku, a to hned i v záběru; lidé jsou ti samí', () => {
    const people = fakePeople(), c = new Crowd(party(), mulberry32(3), { company: true, cheer: true, weather: AUGUST, people: people as unknown as PeopleRenderer }), cam = camera(0, 26, 0, 0);
    bakeAll(c, cam); c.update(cam, 1);
    expect(light(c)).toBeGreaterThan(c.looks.length / 2);
    expect(people.alive.size).toBeGreaterThan(0);
    const before = c.looks;
    expect(c.dressFor({ ...FROST, jumped: true }, cam)).toBe(true);
    // žádná živá postava nezůstane ve starém oblečení
    expect(people.alive.size).toBe(0);
    expect(light(c)).toBe(0);
    expect(c.looks.map((l) => [l.body, l.scale])).toEqual(before.map((l) => [l.body, l.scale]));
    bakeAll(c, cam); c.update(cam, 1);
    for (const { look } of people.alive.values()) expect(c.looks).toContain(look);
    // každá viditelná postava má novou podobu a místo po staré se vrátilo
    expect(c.dressFor(FROST, cam)).toBe(false);
    render(c, cam);
    expect(c.stats().shown + c.liveCount).toBeGreaterThan(0);
    c.dispose();
  });

  it('běžný přechod 31. 12. → 1. 1. nikoho nepřevléká; velkou změnu počasí dav počká, až ho nikdo nevidí', () => {
    const c = new Crowd(party(), mulberry32(3), { company: true, weather: { temp: 1, month: 12 } }), cam = camera(0, 26, 0, 0), away = camera(0, 26, 0, 60);
    bakeAll(c, cam);
    const before = c.looks;
    expect(c.dressFor({ temp: -1, month: 1 }, cam)).toBe(false);
    expect(c.dressFor({ temp: 12, month: 4 }, cam)).toBe(false);
    expect(c.looks).toBe(before);
    expect(c.dressFor({ temp: 12, month: 4 }, away)).toBe(true);
    expect(c.looks).not.toBe(before);
    c.dispose();
  });

  it('sedící zůstanou po převlečení na sedáku', () => {
    const c = new Crowd([[0, 1.2, 0, 0, STATE.SIT], ...party()], mulberry32(3), { weather: AUGUST }), was = c.pos[1];
    c.dressFor({ ...FROST, jumped: true }, camera(0, 26, 0, 0));
    expect(c.pos[1]).toBeCloseTo(was, 5);
    c.dispose();
  });

  it('předměty přidají jediné volání, kreslí se jen nablízku a dvojice se drží za ruce', () => {
    const people = fakePeople(), c = new Crowd(party(), mulberry32(3), { company: true, cheer: true, weather: FROST, people: people as unknown as PeopleRenderer }), cam = camera(0, 26, 0, 0);
    bakeAll(c, cam); render(c, cam); c.update(cam, 1); render(c, cam); c.update(cam, 0.016);
    const meshes: THREE.Object3D[] = [];
    c.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o); });
    expect(meshes.map((m) => m.name).sort()).toEqual(['crowd-props', 'crowd-static']);
    // variant je nejvýš čtyři na vzhled a úroveň
    expect(c.stats().variants).toBeLessThanOrEqual(c.looks.length * 5 * 2);
    // z dálky zůstane jen dav
    const far = camera(0, 260, 0, 0);
    render(c, far); c.update(far, 1); render(c, far); c.update(far, 0.016);
    expect(c.getObjectByName('crowd-props')!.visible).toBe(false);
    // uprostřed davu
    const inside = camera(0, 0, 0, -20);
    c.update(inside, 1);
    expect(people.partner.size % 2).toBe(0);
    c.dispose();
  });

  it('o půlnoci tleská jen část lidí a potlesk doznívá', () => {
    const people = fakePeople(), c = new Crowd(party(), mulberry32(3), { company: true, cheer: true, weather: FROST, people: people as unknown as PeopleRenderer }), cam = camera(0, 3, 0, -20);
    bakeAll(c, cam); c.update(cam, 1);
    const beforeCheer = c.stats().variants;
    const clapping = () => [...people.alive.values()].filter((p) => p.state === STATE.CLAP).length;
    expect(clapping()).toBe(0);
    c.setCheer(1); const full = clapping();
    expect(c.ready).toBe(false); // tleskající statické varianty se dopečou až při oslavě
    bakeAll(c, cam);
    expect(c.stats().variants).toBeGreaterThan(beforeCheer);
    expect(full).toBeGreaterThan(0); expect(full).toBeLessThan(people.alive.size);
    c.setCheer(0.4); expect(clapping()).toBeLessThanOrEqual(full);
    c.setCheer(0); expect(clapping()).toBe(0);
    c.dispose();
  });

  it('bez multi_draw stačí jedna póza na vzhled a žádné předměty', () => {
    const c = new Crowd(party(), mulberry32(3), { company: true, weather: FROST, fewerVariants: true }), cam = camera(0, 26, 0, 0);
    bakeAll(c, cam);
    expect(c.stats().variants).toBeLessThanOrEqual(6);
    expect(c.getObjectByName('crowd-props')).toBeUndefined();
    c.dispose();
  });

  const makeNewYear = (day: { y: number; m: number; d: number }, hour: number, cam: THREE.PerspectiveCamera, autoTick = true) => {
    const scene = new THREE.Scene(), state = { day, hour };
    const a = {
      get day() { return state.day; },
      get hour() { return state.hour; },
      ready: () => true,
      night: 1,
      ctx: { scene, player: { pos: new THREE.Vector3(0, 0, 2500) }, camera: cam, collision: { groundAt: () => ({ y: 0 }) }, hud: { notify() {} }, audio: { context: null, muted: true, chime() {}, bell() {}, volumes: { effects: 0 } } },
      deps: { bridges: { named: [] } },
      crowdOpts: (o: object) => ({ ...o, weather: FROST }),
      tickCrowd: (c: Crowd | null, dt: number) => { if (autoTick) c?.update(cam, dt); },
    };
    const ny = new NewYear(a as unknown as ConstructorParameters<typeof NewYear>[0]);
    return { ny, state, scene };
  };

  it('dav postavený ve 22:00 má v 0:00:00 všechny tleskající podoby hotové a setCheer nic nedopéká', () => {
    const cam = camera(-200, 1400, -150, 1400);
    const { ny, state } = makeNewYear({ y: 2026, m: 12, d: 31 }, 22, cam);
    // postavit dav na náměstí (Staroměstské náměstí)
    const site = (ny as unknown as { crowds: { x: number; z: number } }).crowds;
    const playerPos = (ny as unknown as { a: { ctx: { player: { pos: THREE.Vector3 } } } }).a.ctx.player.pos;
    playerPos.set(site.x, 0, site.z);
    cam.position.set(site.x, 1.7, site.z + 26); cam.lookAt(site.x, 1, site.z); cam.updateMatrixWorld();
    ny.update(0.016);
    const c = ny.crowd!;
    expect(c).toBeTruthy();
    bakeAll(c, cam);
    const baseVariants = c.stats().variants;
    expect(c.ready).toBe(true);
    // před 23:45 se tleskající varianty ještě nepečou
    state.hour = 23.7;
    ny.update(0.016);
    expect(c.ready).toBe(true);
    expect(c.stats().variants).toBe(baseVariants);
    // od 23:45 se rozběhne fronta tleskajících variant a do půlnoci se upečou všechny
    // řízené hodiny: v jednom snímku se upeče jediná varianta, aby test nezávisel na rychlosti stroje
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 3));
    try {
      state.hour = 23.75;
      ny.update(0.016);
      expect(c.ready).toBe(false);
    } finally {
      clock.mockRestore();
    }
    bakeAll(c, cam);
    const preparedVariants = c.stats().variants;
    expect(preparedVariants).toBeGreaterThan(baseVariants);
    // o půlnoci 0:00:00 už setCheer(1) nic nepřidává do fronty
    state.day = { y: 2027, m: 1, d: 1 };
    state.hour = 0;
    ny.update(0.016);
    expect(c.ready).toBe(true);
    expect(c.stats().variants).toBe(preparedVariants);
    c.dispose();
  });

  it('dav postavený v 0:01 dostane tleskající podoby v běžné frontě a nikdo při tom nezmizí', () => {
    const cam = camera(0, 26, 0, 0);
    const { ny } = makeNewYear({ y: 2027, m: 1, d: 1 }, 1 / 60, cam, false);
    const site = (ny as unknown as { crowds: { x: number; z: number } }).crowds;
    const playerPos = (ny as unknown as { a: { ctx: { player: { pos: THREE.Vector3 } } } }).a.ctx.player.pos;
    playerPos.set(site.x, 0, site.z);
    cam.position.set(site.x, 1.7, site.z + 26); cam.lookAt(site.x, 1, site.z); cam.updateMatrixWorld();
    ny.update(0.016);
    const c = ny.crowd!;
    expect(c).toBeTruthy();
    const priv = c as unknown as { cheerQueued: boolean; queue: number[]; variants: number[]; cheerVariants: number[] };
    expect(priv.cheerQueued).toBe(true);
    // běžné statické varianty stojí ve frontě před tleskajícími
    expect(priv.queue.indexOf(priv.variants[0])).toBe(0);
    expect(priv.queue.indexOf(priv.cheerVariants[0])).toBeGreaterThan(priv.queue.indexOf(priv.variants[priv.variants.length - 1]));
    // i při oslavě (0:00:01) nikdo během dopékání nezmizí
    c.setCheer(1);
    let prevShown = 0;
    for (let k = 0; k < 2000 && !c.ready; k++) {
      c.update(cam, 0.016);
      render(c, cam);
      const shown = c.stats().shown;
      expect(shown).toBeGreaterThanOrEqual(prevShown);
      prevShown = shown;
    }
    expect(c.ready).toBe(true);
    expect(prevShown).toBeGreaterThan(0);
    c.dispose();
  });
});
