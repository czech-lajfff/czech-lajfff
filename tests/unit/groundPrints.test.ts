// Stopy v pauze, posádky aut a záznam, který se vyprázdnil a hned zase naplnil (#1408).
import { Color } from 'three';
import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { STATE } from '../../src/people/rig';
import { GroundPrints, type PrintSources } from '../../src/world/groundPrints';
import { PRINT, PrintLog } from '../../src/world/printLog';
import { puddleAt } from '../../src/world/puddles';
import { PUFF, PUFF_FIELDS, type Stir } from '../../src/world/stir';
import { trail } from '../../src/world/trodden';
import { PrintMap } from '../../src/world/ultra/printMap';

const renderer = {
  capabilities: { getMaxAnisotropy: () => 1 }, shadowMap: { autoUpdate: true }, autoClear: true, properties: { get: () => ({}) },
  getRenderTarget: () => null, setRenderTarget: vi.fn(), getClearAlpha: () => 1, getClearColor: vi.fn(), setClearColor: vi.fn(), clear: vi.fn(), render: vi.fn(), getContext: () => ({}),
} as unknown as THREE.WebGLRenderer;
const eye = { x: 0, y: 1.7, z: -15 }, south = { x: 0, z: 1 };
const people = (over: object) => ({ n: 0, ids: [], x: [], y: [], z: [], heading: [], scale: [], arch: [], state: [], hidden: [], riders: new Set<number>(), ...over });
function prints(over: Partial<PrintSources> = {}) {
  const g = new GroundPrints(renderer, {
    player: () => null, sled: () => null, driven: () => null, people: () => people({}), dogs: () => [], cars: () => [], height: () => 0, deck: () => null,
    trails: () => [trail([-60, 0, 60, 0], 4, 20), trail([0, -60, 0, 60], 4, 20)], stalls: () => null, weather: () => ({ wet: 0, snowCover: 1, snow: 0, rain: 0, temp: 0 }), facing: () => 0, size: () => 1, air: () => ({ windX: 0, windZ: 0, light: new Color(), sunY: 0.5 }), ground: () => ({ painted: null, litter: 0, litterAge: 0 }), ...over,
  });
  const map = new PrintMap(renderer, g.log);
  (g as unknown as { map: PrintMap }).map = map;
  return { g, map };
}

describe('stopy v záběru', () => {
  it('v pauze a ve fotorežimu se dokreslí celé okno', () => {
    const run = (dt: number) => { const { g, map } = prints(); for (let i = 0; i < 120; i++) g.update(dt, 1 / 60, eye, south); return [g.log.past.total, map.stats.prints]; };
    const [filled, drawn] = run(0);
    expect(filled).toBeGreaterThan(1500);
    expect(drawn).toBeGreaterThan(1000);
    expect(run(1 / 60)).toEqual([filled, drawn]);
  });
  it('v pauze se vyplnění zkusí znovu, když trasy ještě nejsou postavené', () => {
    let ready = false;
    const { g } = prints({ trails: () => (ready ? [trail([-60, 0, 60, 0], 4, 20)] : null) });
    for (let i = 0; i < 10; i++) g.update(0, 1 / 60, eye, south);
    expect(g.log.past.total).toBe(0);
    ready = true;
    for (let i = 0; i < 60; i++) g.update(0, 1 / 60, eye, south);
    expect(g.log.past.total).toBeGreaterThan(500);
  });
  it('pod střechou se nic neotiskne a na mapu střech se počká', () => {
    let ready = false;
    const roofed = (x: number, _z: number, y: number) => (ready ? x > 0 && y < 3 : undefined);
    const at = { n: 2, ids: [0, 1], x: [-3, 3], y: [0, 0], z: [0, 0], heading: [0, 0], scale: [1, 1], arch: [0, 0], state: [STATE.STAND, STATE.STAND], hidden: [0, 0], riders: new Set() };
    const { g } = prints({ roofed, people: () => people(at) });
    for (let i = 0; i < 10; i++) g.update(0, 1 / 60, eye, south);
    expect(g.log.past.total).toBe(0);
    ready = true;
    for (let i = 0; i < 90; i++) g.update(1 / 60, 1 / 60, eye, south);
    const d = g.log.past.data;
    expect(g.log.past.total).toBeGreaterThan(300);
    for (let i = 0; i < g.log.past.total; i++) expect(d[i * 10]).toBeLessThanOrEqual(0);
    for (let i = 0; i < g.log.boots.total; i++) expect(g.log.boots.data[i * 10]).toBeLessThan(0);
  });
  it('běžkař nenechá otisky bot, po sundání lyží zase ano', () => {
    const run = (skis: boolean) => {
      const at = { x: 0, y: 0, z: 0 }, { g } = prints({ player: () => at, skis: () => (skis ? { ...at, yaw: 0, poles: [] } : null), trails: () => [] });
      for (let i = 0; i < 120; i++) { at.z += 1.4 / 60; g.update(1 / 60, 1 / 60, eye, south); }
      return [g.log.boots.total, g.log.tyres.total];
    };
    expect(run(true)[0]).toBe(0);
    expect(run(true)[1]).toBeGreaterThan(6);
    expect(run(false)[0]).toBeGreaterThan(1);
    expect(run(false)[1]).toBe(0);
  });
  it('lyže vytlačí dvě souvislé rýhy a každé zapíchnutí hole jeden vpich', () => {
    const at = { x: 0, y: 0, z: 0 }, poles = [{ x: 0.34, z: 0, down: false }, { x: -0.34, z: 0, down: false }];
    let on = true;
    const { g } = prints({ player: () => at, skis: () => (on ? { ...at, yaw: 0, poles } : null), trails: () => [] });
    const go = (frames: number) => { for (let i = 0; i < frames; i++) { at.z += 0.05; g.update(1 / 60, 1 / 60, eye, south); } };
    const rows = (r: { data: Float32Array; total: number }) => Array.from({ length: r.total }, (_, i) => [...r.data.slice(i * 10, i * 10 + 10)]);
    for (let i = 0; i < 3; i++) { Object.assign(poles[0], { z: at.z, down: true }); go(20); poles[0].down = false; go(20); }
    const holes = rows(g.log.boots), grooves = rows(g.log.tyres);
    expect(holes.map((r) => r[5])).toEqual([PRINT.hole, PRINT.hole, PRINT.hole]);
    holes.forEach((r, i) => { expect(r[0]).toBeCloseTo(0.34, 5); expect(r[1]).toBeCloseTo(i * 2, 4); });
    for (const side of [-0.1, 0.1]) {
      const line = grooves.filter((r) => Math.abs(r[0] - side) < 1e-5);
      expect(line.length).toBeGreaterThan(8);
      for (const r of line) { expect(r[5]).toBe(PRINT.ski); expect(r[3]).toBeLessThan(0.77); }
      for (let i = 1; i < line.length; i++) expect(line[i][1] - line[i][3] / 2).toBeCloseTo(line[i - 1][1] + line[i - 1][3] / 2, 4);
    }
    // sundané lyže rýhu přetrhnou: po novém nasazení nezačne úsečkou od starého místa
    on = false; go(20); on = true; go(1);
    const before = g.log.tyres.total; go(20);
    for (const r of rows(g.log.tyres).slice(before)) expect(r[1] - r[3] / 2).toBeGreaterThan(6.9);
  });
  it('upravená stopa se do sněhu vytlačí jednou, i když se načte až po vyplnění', () => {
    let lanes: { x: number; z: number; yaw: number; len: number }[] | null = null;
    const { g } = prints({ trails: () => [trail([-60, 0, 60, 0], 4, 6)], lanes: () => lanes }), skis = () => Array.from({ length: g.log.past.total }, (_, i) => [...g.log.past.data.slice(i * 10, i * 10 + 10)]).filter((r) => r[5] === PRINT.ski);
    for (let i = 0; i < 60; i++) g.update(0, 1 / 60, eye, south);
    const trodden = g.log.past.total, cleared = g.log.past.cleared, first = { x: 3, z: 2, yaw: 0, len: 2 };
    expect(trodden).toBeGreaterThan(100); expect(skis().length).toBe(0);
    lanes = [first, { x: 300, z: 4, yaw: 0, len: 2 }];
    for (let i = 0; i < 120; i++) g.update(0, 1 / 60, eye, south);
    expect(skis().length).toBe(2);
    // další dlaždice přidá jen svůj díl a prošlapaný sníh nesmaže
    lanes = [first, { x: 3, z: 4, yaw: 0, len: 2 }];
    for (let i = 0; i < 120; i++) g.update(0, 1 / 60, eye, south);
    expect(g.log.past.cleared).toBe(cleared); expect(g.log.past.total).toBe(trodden + 4);
    for (const r of skis()) expect(Math.abs(r[0] - 3)).toBeCloseTo(0.1, 5);
  });
  it('spolujezdec v nízkém voze stopu nenechá, sedící na lavičce ano', () => {
    const at = { n: 2, ids: [0, 1], x: [2, 5], y: [0.1, 0.1], z: [0, 0], heading: [0, 0], scale: [1, 1], arch: [0, 0], state: [STATE.SIT, STATE.SIT], hidden: [0, 0], riders: new Set([0]) };
    const { g } = prints({ people: () => people(at), trails: () => [] });
    for (let i = 0; i < 90; i++) g.update(1 / 60, 1 / 60, eye, south);
    expect(g.log.boots.total).toBe(2);
    for (const i of [0, 1]) expect(g.log.boots.data[i * 10]).toBeGreaterThan(4);
  });
  it('dítě má menší otisk než dospělý a dýchá níž', () => {
    const boy = ARCHETYPES.findIndex((a) => BODIES[a.body].id === 'boy'), man = ARCHETYPES.findIndex((a) => BODIES[a.body].id === 'man');
    const at = { n: 2, ids: [0, 1], x: [2, 5], y: [0, 0], z: [0, 0], heading: [0, 0], scale: [1, 1], arch: [boy, man], state: [STATE.STAND, STATE.STAND], hidden: [0, 0], riders: new Set() };
    const { g } = prints({ people: () => people(at), trails: () => [] });
    Object.assign(g, { puffs: { update: () => {} } });
    for (let i = 0; i < 400; i++) g.update(1 / 60, 1 / 60, { ...eye, z: -5 }, south);
    const length = (x: number) => { const d = g.log.boots.data; for (let i = 0; i < g.log.boots.total; i++) if (Math.abs(d[i * 10] - x) < 0.3) return d[i * 10 + 3]; return 0; };
    expect(length(2) / length(5)).toBeCloseTo(1.32 / 1.79, 1);
    const { ring } = (g as unknown as { stir: Stir }).stir, mouths = { 2: 0, 5: 0 };
    for (let i = 0; i < ring.total; i++) mouths[Math.round(ring.data[i * 12]) as 2 | 5] = ring.data[i * 12 + 1];
    expect(mouths[2]).toBeGreaterThan(1.05); expect(mouths[2]).toBeLessThan(1.3); // nad hlavou dítěte (1,32 m) dech být nesmí
    expect(mouths[5]).toBeGreaterThan(1.5);
  });
  it('menší hráč dýchá níž než dospělý, dech mu neleží na čele', () => {
    const mouth = (size: number) => {
      const { g } = prints({ player: () => ({ x: 2, y: 0, z: 0 }), size: () => size, trails: () => [] });
      Object.assign(g, { puffs: { update: () => {} } });
      for (let i = 0; i < 400; i++) g.update(1 / 60, 1 / 60, { ...eye, z: -5 }, south);
      const { ring } = (g as unknown as { stir: Stir }).stir;
      expect(ring.total).toBeGreaterThan(0);
      return ring.data[1];
    };
    expect(mouth(0.94) / mouth(1)).toBeCloseTo(0.94, 2);
  });
  it('trh postavený po vyplnění: v mapě jsou všechny otisky z nového vyplnění', () => {
    const stalls = [{ x: -6, z: 0, heading: 0 }, { x: 6, z: 0, heading: Math.PI }];
    let built = false;
    const { g, map } = prints({ stalls: () => (built ? stalls : null), trails: () => [trail([-60, 0, 60, 0], 4, 6)] });
    g.update(0, 1 / 60, eye, south);
    built = true;
    const before = map.stats.full;
    g.update(0, 1, eye, south);
    expect(map.stats.full).toBe(before + 1);
  });
});

describe('kroky bez otisků', () => {
  const pool = (() => { for (let x = 0; ; x += 0.1) if ([0, 1, 2, 3].every((k) => puddleAt(x, k * 0.3) === 1)) return x; })();
  /** 5 s chůze po zeleni nebo po dlažbě; vrátí druhy kousků ve vzduchu a počty otisků */
  const walk = (wet: number, litter: number, green: boolean, x = 0, seconds = 5) => {
    const pos = { x, y: 0, z: 0 }, now = { wet };
    const { g, map } = prints({ player: () => pos, trails: () => [], weather: () => ({ wet: now.wet, snowCover: 0, snow: 0, rain: 0, temp: 10 }), ground: () => ({ painted: null, litter, litterAge: 0 }) });
    const inner = g as unknown as { puffs: object; green: object; stir: Stir };
    Object.assign(inner.stir, { water: { feet: true, wheels: true } }); inner.puffs = { update: () => {} }; inner.green = { update: () => {}, at: () => green };
    const go = (s: number) => { for (let i = 0; i < s * 60; i++) { pos.z += 1.3 / 60; g.update(1 / 60, 1 / 60, { x, y: 1.7, z: pos.z - 2 }, south); } };
    go(seconds);
    const { ring } = inner.stir, kinds = new Set(Array.from({ length: Math.min(ring.total, ring.capacity) }, (_, i) => ring.data[i * PUFF_FIELDS + 10]));
    return { g, map, now, go, kinds, boots: g.log.boots.total };
  };
  it('za sucha i na vlhku krok vyhodí listí, bez listí nic; otisky nevznikají', () => {
    for (const wet of [0, 0.2]) {
      const w = walk(wet, 1, true);
      expect(w.kinds).toEqual(new Set([PUFF.leaf])); expect(w.boots).toBe(0); expect(w.map.stats.prints).toBe(0);
    }
    expect(walk(0, 0, true).kinds.size).toBe(0);
    expect(walk(0, 1, false).kinds.size).toBe(0);
  });
  it('kaluž stříká už při mokru 0,2, na suchu ne', () => {
    const w = walk(0.2, 0, false, pool, 1);
    expect(w.kinds).toEqual(new Set([PUFF.drop, PUFF.ring, PUFF.sheet])); expect(w.boots).toBe(0);
    expect(walk(0, 0, false, pool, 1).kinds.size).toBe(0);
  });
  it('po přechodu do bláta začnou otisky od nuly', () => {
    const w = walk(0.2, 1, true);
    w.now.wet = 0.6; w.go(2);
    expect(w.g.log.boots.total).toBeGreaterThan(1); expect(w.g.log.boots.total).toBeLessThan(6);
    w.now.wet = 0; w.go(1);
    expect(w.g.log.boots.total).toBe(0);
  });
});

describe('mapa stop', () => {
  it('záznam vyprázdněný a hned naplněný víc než předtím se nakreslí celý', () => {
    const log = new PrintLog(), map = new PrintMap(renderer, log), put = (n: number) => { for (let i = 0; i < n; i++) log.past.push(i * 0.1, 0, 0, 0.3, 0.1, PRINT.boot, 1, 0); };
    put(10); map.update(0, 0, true, 1);
    expect(map.stats).toEqual({ full: 1, prints: 10 });
    log.past.clear(); put(25); map.update(0, 0, true, 1);
    expect(map.stats).toEqual({ full: 2, prints: 35 });
  });
  it('kamera těsně u výšky mostovky nepřekresluje mapu pořád dokola', () => {
    const log = new PrintLog(), map = new PrintMap(renderer, log);
    log.past.push(0, 0, 0, 0.3, 0.1, PRINT.boot, 1, 0, { side: 1, deck: 8 });
    for (let i = 0; i < 40; i++) map.update(0, 0, true, 1 / 60, 8 + (i % 2 ? 0.1 : -0.1));
    expect(map.stats.full).toBe(1);
    map.update(0, 0, true, 1 / 60, 9.7);
    expect(map.stats.full).toBe(2);
  });
});

describe('posádky aut', () => {
  it('po odebrání postavy její číslo už za posádku neplatí', () => {
    const slots = new PeopleSlots();
    slots.add(3, 0, 1, STATE.SIT); slots.riders.add(3);
    slots.remove(3); slots.add(3, 0, 1, STATE.SIT);
    expect(slots.riders.has(3)).toBe(false);
  });
});
