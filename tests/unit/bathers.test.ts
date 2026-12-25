import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { STAIRS } from '../../src/attractions/riverBeachLogic';
import { RiverBathers } from '../../src/city/bathers';
import { bathing, laneAt, laneClear, leaveStep, type Lane, type Leaver } from '../../src/city/batherLogic';
import { generatePerson, swimWeather, type DressWeather } from '../../src/people/generator';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';
import { BODIES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import type { Occasion } from '../../src/people/wear';

const HOT: DressWeather = { temp: 30, month: 7 };
const crowd = (w: DressWeather, why: Occasion, n = 600) => Array.from({ length: n }, (_, i) => generatePerson(1000 + i * 7919, w, undefined, 'local', why));

describe('léto u vody', () => {
  it('plavky mají jen dospělí u vody; děti jsou vždy v tričku a kraťasech', () => {
    const beach = crowd(HOT, 'beach');
    const swim = beach.filter((p) => p.wear?.swim), adults = beach.filter((p) => BODIES[p.body].kind !== 'child');
    expect(swim.length / adults.length).toBeGreaterThan(0.65);
    expect(swim.length).toBeLessThan(adults.length);
    expect(swim.every((p) => BODIES[p.body].kind !== 'child')).toBe(true);
    for (const why of ['beach', 'bathe'] as const) for (const p of crowd(HOT, why)) if (BODIES[p.body].kind === 'child') {
      expect(p.outfit).toMatchObject({ top: 'tshirt', bottom: 'shorts' });
      expect(p.palette[PART.TOP]).not.toBe(p.palette[PART.SKIN]);
    }
    for (const why of ['everyday', 'park', 'tourist', 'office', 'evening', 'run'] as const) expect(crowd(HOT, why).some((p) => p.wear?.swim)).toBe(false);
  });
  it('všechny čtyři druhy plavek, muži a ženy podle těla, nic přes ně', () => {
    const swim = crowd(HOT, 'bathe').filter((p) => p.wear?.swim);
    expect(new Set(swim.map((p) => p.wear!.swim!.style)).size).toBe(4);
    for (const p of swim) {
      expect(['onepiece', 'bikini'].includes(p.wear!.swim!.style)).toBe(BODIES[p.body].female);
      expect(p.wear).toMatchObject({ head: null, scarf: null, gloves: null, bag: null, sunglasses: false });
      const o = ultraOutfit(p.arch, undefined, p.palette, true, p.wear);
      // každý má buď šortky, nebo plavky na kůži
      expect(o.garments.includes('shorts') !== o.swimsuit).toBe(true);
    }
  });
  it('jen v červnu až srpnu, za tepla a sucha', () => {
    expect(swimWeather(HOT)).toBe(true);
    for (const w of [{ temp: 24, month: 7 }, { temp: 30, month: 5 }, { temp: 30, month: 9 }, { temp: 30, month: 7, rain: 0.5 }, { ...HOT, sheltered: true }, { ...HOT, indoors: true }]) {
      expect(swimWeather(w)).toBe(false);
      expect(bathing(15, w)).toBe(0);
      expect(crowd(w, 'bathe', 60).some((p) => p.wear?.swim)).toBe(false);
    }
    expect(bathing(15, HOT)).toBeGreaterThan(0.7);
    expect(bathing(8, HOT)).toBe(0);
    expect(bathing(20, HOT)).toBe(0);
  });
  it('tělo a výška člověka u vody jsou stejné jako jinde', () => {
    const a = crowd(HOT, 'everyday', 80), b = crowd(HOT, 'bathe', 80);
    a.forEach((p, i) => { expect([b[i].body, b[i].scale, b[i].palette[PART.SKIN]]).toEqual([p.body, p.scale, p.palette[PART.SKIN]]); });
  });
  it('plavec se pohybuje plynule po uzavřené dráze a dívá se dopředu', () => {
    const l: Lane = { x: 10, z: 20, ax: 0.6, az: 0.8, half: 5, width: 1.5, seed: 9 };
    for (let s = 0; s < 40; s += 0.5) {
      const p = laneAt(l, s), q = laneAt(l, s + 0.01), d = Math.hypot(q.x - p.x, q.z - p.z);
      expect(d).toBeLessThan(0.02);
      expect((Math.sin(p.heading) * (q.x - p.x) + Math.cos(p.heading) * (q.z - p.z)) / d).toBeGreaterThan(0.99);
    }
    expect(laneClear(l, () => true)).toBe(true);
    expect(laneClear(l, (x) => x > 10)).toBe(false);
  });
});

describe('konec koupání', () => {
  const lane: Lane = { x: 0, z: 0, ax: 0, az: 1, half: 5, width: 1.5, seed: 1 };
  it('plavec odplouvá podél břehu od hráče a do břehu ani do lodi nenarazí', () => {
    // řeka x od −4 do 12, v z 30 až 36 přes půl řeky zakotvená loď
    const water = (x: number, z: number) => x > -4 && x < 12 && !(z > 30 && z < 36 && x < 5);
    let p: Leaver = laneAt(lane, 0); const me = { x: -6, z: -3 };
    for (let t = 0; t < 180; t += 0.05) { p = leaveStep(p, lane, me, 0.05, water); expect(water(p.x, p.z)).toBe(true); }
    expect(Math.hypot(p.x - me.x, p.z - me.z)).toBeGreaterThan(60);
  });
  it('v uzavřené zátoce zůstane ve vodě a pohyb je plynulý', () => {
    const water = (x: number, z: number) => Math.hypot(x, z) < 6;
    let p: Leaver = laneAt(lane, 0);
    for (let i = 0; i < 2000; i++) {
      const q = leaveStep(p, lane, { x: -8, z: 0 }, 0.05, water), turn = Math.atan2(Math.sin(q.heading - p.heading), Math.cos(q.heading - p.heading));
      expect(water(q.x, q.z)).toBe(true);
      expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(0.03);
      expect(Math.abs(turn)).toBeLessThan(0.05);
      p = q;
    }
  });

  /** plavci v širé řece, hráč na břehu u schodů Žlutých lázní */
  function river() {
    const state = { weather: HOT as DressWeather | null, live: new Map<number, { x: number; z: number }>(), removed: [] as { x: number; z: number }[] };
    let n = 0;
    const people = {
      slots: { phase: new Float32Array(500), amp: new Float32Array(500), arch: new Uint16Array(500), scale: new Float32Array(500).fill(1) },
      add: () => { state.live.set(++n, { x: 0, z: 0 }); return n; },
      remove: (id: number) => { state.removed.push(state.live.get(id)!); state.live.delete(id); },
      setTransform: (id: number, x: number, _y: number, z: number) => { state.live.set(id, { x, z }); },
    };
    const ctx = { terrain: { isWater: () => true, heightAt: () => 0, waterLevelAt: () => 0 }, collision: { inside: () => false }, time: { hours: 15, abs: 1000 }, player: { pos: { x: STAIRS.x + 1000, z: STAIRS.z } } };
    const bathers = new RiverBathers(ctx as never, people as never, { forEachSeat: () => {}, boatNear: () => false } as never, () => state.weather);
    const camera = new PerspectiveCamera(60, 1.6, 0.1, 1000), me = { x: STAIRS.x, z: STAIRS.z };
    const look = (x: number, z: number) => { camera.position.set(me.x, 2, me.z); camera.lookAt(x, 0, z); camera.updateMatrixWorld(true); };
    look(STAIRS.x + STAIRS.dx * 19, STAIRS.z + STAIRS.dz * 19);
    const run = (s: number, each?: () => void) => { for (let t = 0; t < s; t += 0.1) { ctx.time.abs += 0.1; bathers.update(0.1, camera); each?.(); } };
    run(0.1); ctx.player.pos = me; run(0.7); // po skoku na místo jsou ve vodě hned
    /** je bod v záběru, nebo jen kousek za jeho okrajem? */
    const inView = (p: { x: number; z: number }) => { const v = new Vector3(p.x, 0, p.z).project(camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1; };
    return { state, ctx, bathers, look, run, me, inView };
  }
  it('v dešti i po setmění odplavou, před očima hráče nikdo nezmizí', () => {
    for (const end of ['dest', 'vecer'] as const) {
      const { state, ctx, run, me, bathers, inView } = river();
      expect(state.live.size).toBeGreaterThan(1);
      if (end === 'dest') state.weather = { temp: 17, month: 7, rain: 0.8 }; else ctx.time.hours = 20;
      const watched = [...state.live.values()].filter(inView).length;
      expect(watched).toBeGreaterThan(1);
      run(5);
      expect([...state.live.values()].filter(inView).length).toBeGreaterThan(1); // hráč se na ně dívá
      run(400);
      expect(state.live.size).toBe(0);
      expect(state.removed.every((p) => !inView(p) || Math.hypot(p.x - me.x, p.z - me.z) > 95)).toBe(true);
      expect([...bathers.swimming()]).toHaveLength(0);
    }
  });
  it('mimo záběr zmizí hned', () => {
    const { state, look, run } = river();
    expect(state.live.size).toBeGreaterThan(1);
    state.weather = { temp: 17, month: 7, rain: 0.8 };
    look(STAIRS.x - STAIRS.dx * 50, STAIRS.z - STAIRS.dz * 50);
    run(1);
    expect(state.live.size).toBe(0);
  });
});
