import { existsSync, readFileSync } from 'node:fs';
import { BatchedMesh, Box3, BoxGeometry, Color, DoubleSide, Mesh, Raycaster, ShaderLib, Triangle, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { deckFrame } from '../../src/world/bridgeEdges';
import { Bridges } from '../../src/world/Bridges';
import { canalInset, canalOf, raiseBanks } from '../../src/world/canal';
import { kampaNorth } from '../../src/world/kampaNorth';
import { KAMPA_GLSL, KAMPA_PAVING, kampaHalf, kampaRaise } from '../../src/world/kampaPaving';
import { pointInRing } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin')), canal = canalOf(base.water)!;
raiseBanks(dmr, canal, base.water); // břehy Čertovky jako ve hře
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  bbox: base.bbox, water,
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
  waterLevelAsl: dmr.waterLevelAsl,
};
const road = base.bridges.find(r => r.id === 28702005)!;
const [ax, az, bx, bz] = road.p;
const { length, ux, uz, station } = deckFrame(ax, az, bx, bz);
const at = (s: number, n = 0): [number, number] => [ax + s * ux - n * uz, az + s * uz + n * ux];
const build = (r: typeof road) => new Bridges({ ...base, bridges: [r], bridgeRails: [] }, terrain as Terrain);
const bridges = build(road);
const original = build({ ...road, id: -1 });
const collision = new Collision(terrain as Terrain, bridges);

function ray(bridge: Bridges, [x, z]: number[], up = false) {
  return new Raycaster(new Vector3(x, up ? 0 : 7, z), new Vector3(0, up ? 1 : -1, 0), 0, 10)
    .intersectObject(bridge.group, true)[0]?.point.y;
}

describe('Severní vjezd na Kampu · OSM 28702005', () => {
  it('napojí oba konce na souš bez kolizního půlkruhu, pouze u ověřené osy', () => {
    const reversed = build({ ...road, p: new Float32Array([bx, bz, ax, az]) });
    for (const sign of [-1, 1]) for (const n of [-1.5, 0, 1.5]) {
      const q = (d: number) => at((sign > 0 ? length : 0) + sign * d, n);
      expect(original.deckAt(...q(4))).toBeNull();
      expect(reversed.deckAt(...q(4))).toBeNull();
      expect(bridges.deckAt(...q(7.81))).toBeNull();
      expect(terrain.isWater(...q(7.81))).toBe(false);
      expect(Math.abs(bridges.deckAt(...q(7.79))! - terrain.heightAt(...q(7.81)))).toBeLessThan(0.06);
      for (const d of [0.4, 1.56, 3.4, 4, 6, 7.79]) {
        const h = bridges.deckAt(...q(d));
        expect(h).not.toBeNull();
        expect(ray(bridges, q(d))).toBeCloseTo(h!, 3);
      }
    }
  });

  it('dlažba předpolí leží všude nad terénem, i mezi vrcholy sítě', () => {
    let n = 0;
    for (const [from, to, side] of [[-7.8, -0.35, 2.95], [length + 0.35, length + 7.8, 3.5]]) for (let s = from; s <= to; s += 0.1) for (let q = -side; q <= side; q += 0.1) {
      const [x, z] = at(s, q), h = bridges.deckAt(x, z);
      if (h === null) continue;
      n++;
      expect(h - terrain.heightAt(x, z), `${s.toFixed(1)}, ${q.toFixed(1)}`).toBeGreaterThan(0.015);
    }
    expect(n).toBeGreaterThan(8000);
  });

  /** křídla zábradlí na břehu: [s, n] u kamenného sloupku a na konci */
  const north = (d: number) => length + d;
  const lines = [
    [[1.5, -2.96], [1.53, -5.98], [2.55, -5.92], [1.85, -12.18], [0.72, -13.15]],
    [[1.3, 2.96], [1.24, 5.71], [-0.2, 10.26], [-1.63, 10.94], [-2.57, 16.25], [0.23, 25.19]],
    [[north(-1.2), -2.96], [north(-0.88), -6.8], [north(-0.92), -12.07], [north(-11.37), -34.45]],
    [[north(-1.6), 2.96], [north(-1.7), 4.35]],
  ];
  const wings = lines.flatMap((l) => l.slice(1).map((b, i) => [...l[i], ...b]));

  it('chrání oba boky na mostě, ulice za sloupky je volná', () => {
    for (const s of [2, length / 2, length - 2]) for (const side of [-1, 1]) {
      const p = at(s, 2.86 * side), h = bridges.deckAt(...p)!;
      expect(collision.resolve(...p, 0.35, h).hit).toBe(true);
      expect(ray(bridges, at(s, 2.96 * side))).toBeGreaterThan(h + 0.5);
    }
    // přechod u severního konce i chůze podél mostku v ulici: žádná klec ani volný konec v dlažbě
    for (const [s, n] of [-4, -2.9, 0, 2.38, 3.4].map((n) => [length + 1.565, n]).concat([[length + 0.6, 2.96], [length + 0.6, 3.5], [-3, 2.9], [-3, -2.9], [-6, -2.9]])) {
      const q = at(s, n), h = bridges.deckAt(...q);
      expect(h, `${s}, ${n}`).not.toBeNull();
      expect(collision.resolve(...q, 0.35, h!).hit, `${s}, ${n}`).toBe(false);
      expect(ray(bridges, q), `${s}, ${n}`).toBeCloseTo(h!, 1);
    }
  });

  it('na Kampě je napříč rovný, chodníky jsou o výšku obrubníku výš', () => {
    for (const d of [0.4, 1, 2, 3, 4, 5]) {
      const row = [-3, -2.7, -1.5, 0, 1, 1.5, 2.7, 3].map(n => bridges.deckAt(...at(-d, n))! - (Math.abs(n) > kampaHalf(-d) ? kampaRaise(-d) : 0));
      expect(Math.max(...row) - Math.min(...row), `řez ${d} m`).toBeLessThan(0.03);
    }
  });

  it('vozovka se od mostku rozšíří na šířku ulice, zvednuté chodníky doběhnou k zemi', () => {
    expect([-7.8, -2, length / 2, length + 7.8].map((s) => +kampaHalf(s).toFixed(3))).toEqual([2.75, 1.9, 1.9, 2.75]);
    expect([-7.8, -5, -2, length / 2, length - 1.2, length, length + 3].map((s) => +kampaRaise(s).toFixed(3))).toEqual([0, 0, 0.12, 0.12, 0.12, 0, 0]);
    for (const s of [-4.5, -3, -1, 1, length / 2, length - 1]) for (const side of [-1, 1]) {
      const edge = kampaHalf(s), road = bridges.deckAt(...at(s, side * (edge - 0.05)))!, walk = bridges.deckAt(...at(s, side * (edge + 0.1)))!;
      expect(walk - road, `obrubník ${s}, ${side}`).toBeCloseTo(kampaRaise(s), 2);
      // co je vidět, na tom se stojí (kreslená dlažba na desce leží o 2 cm výš)
      for (const n of [edge - 0.1, edge + 0.1, edge + 0.4]) expect(Math.abs(ray(bridges, at(s, side * n))! - bridges.deckAt(...at(s, side * n))!), `${s}, ${side * n}`).toBeLessThan(0.03);
    }
  });

  it('dlažba mostku přechází do předpolí bez viditelné hrany', () => {
    for (const s of [0, length]) for (const n of [-1.2, 0, 1.2]) {
      const ys = Array.from({ length: 60 }, (_, i) => ray(bridges, at(s + (s ? 1 : -1) * (0.1 + i * 0.01), n))!);
      for (let i = 1; i < ys.length; i++) expect(Math.abs(ys[i] - ys[i - 1]), `${s}, ${n}, ${i}`).toBeLessThan(0.015); // dřív stála na konci desky hrana 2 cm
    }
  });

  it('povrch má jednu barvu dávky a přidá nejvýš 500 trojúhelníků', () => {
    const seg = { ax, az, bx, bz, ha: 3.3, hb: 3.3, hw: 3.05 }, slab = new BoxGeometry(6.1, 0.4, length + 0.6).rotateY(Math.atan2(ux, uz)).translate((ax + bx) / 2, 3.1, (az + bz) / 2);
    const walks = kampaNorth(seg as Parameters<typeof kampaNorth>[0], slab, terrain, 0.12)!.paving[3];
    expect(walks.index!.count / 3).toBeLessThan(120);
    const up = walks.attributes.normal, top = Array.from({ length: up.count }, (_, i) => up.getY(i));
    expect(Math.min(...top)).toBeGreaterThan(-0.05); // žádné líc neleží rubem nahoru
    const shader = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} as Record<string, { value: unknown }> };
    bridges.weatherMaterial.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader).toContain(KAMPA_GLSL);
    expect((shader.uniforms.uKampa.value as Color).getHexString()).toBe(KAMPA_PAVING.slice(1));
  });

  it('od sloupků pokračuje zábradlí po břehu těsně u vody', () => {
    for (const [s0, n0, s1, n1] of wings) for (const t of [0.15, 0.4, 0.65, 0.9]) {
      const p = at(s0 + (s1 - s0) * t, n0 + (n1 - n0) * t), inset = canalInset(canal, ...p), where = `${s0.toFixed(1)}, ${n0}, ${t}`;
      expect(inset, where).toBeLessThan(-0.05);
      expect(inset, where).toBeGreaterThan(-0.75);
      expect(ray(bridges, p)! - terrain.heightAt(...p), where).toBeCloseTo(1.08, 1);
    }
    for (const [[s, n]] of lines) expect(ray(bridges, at(s, n))! - bridges.deckAt(...at(s, n * 0.95))!, `sloupek ${s}, ${n}`).toBeCloseTo(1.15, 1);
  });

  it('křídla končí u domu nebo pod klenbou Karlova mostu, k vodě se u mostku nedá spadnout', () => {
    const houses = [-4, -3, -2, -1].flatMap((i) => [-2, -1, 0].flatMap((j) => existsSync('public/data/world/' + tileFile(i, j)) ? decodeTile(data('world/' + tileFile(i, j))).buildings : []));
    const last = lines.map((l) => l.at(-1)!), inHouse = ([s, n]: number[]) => [0, 0.5].some((far) => houses.some((b) => [0, 1, 2, 3, 4, 5, 6, 7].some((k) => pointInRing(...at(s + far * Math.cos(k * Math.PI / 4), n + far * Math.sin(k * Math.PI / 4)), b.p))));
    expect(last.slice(1).map(inHouse)).toEqual([true, true, true]);
    // klenba nad koncem u jihozápadního křídla je nižší než zábradlí
    const charles = new Bridges({ ...base, bridges: [base.bridges.find((b) => b.id === 132415117)!], bridgeRails: [] }, terrain as Terrain), [x, z] = at(last[0][0] - 0.2, last[0][1] - 0.2);
    charles.group.traverse((o) => { if (o instanceof Mesh) for (const m of [o.material].flat()) m.side = DoubleSide; });
    const roof = new Raycaster(new Vector3(x, terrain.heightAt(x, z) + 0.05, z), new Vector3(0, 1, 0), 0, 10).intersectObject(charles.group, true)[0];
    expect(roof.point.y - terrain.heightAt(x, z)).toBeLessThan(1.1);
    // souvislá zeď pro chodce: každých 25 cm mezi břehem a vodou
    for (const [s0, n0, s1, n1] of wings) for (let t = 0, l = Math.hypot(s1 - s0, n1 - n0); t <= l; t += 0.25) {
      const q = at(s0 + (s1 - s0) * t / l, n0 + (n1 - n0) * t / l), y = Math.max(bridges.deckAt(...q) ?? -9, terrain.heightAt(...q));
      expect(collision.resolve(...q, 0.35, y).hit, `${s0}, ${n0}, ${t}`).toBe(true);
    }
  });

  it('zábradlí celého mostku se vejde do 2 100 trojúhelníků', () => {
    const [seg] = [{ ax, az, bx, bz, ha: 3.3, hb: 3.3, hw: 3.05 }], flat = new BoxGeometry(6.1, 0.4, length + 0.6).rotateY(Math.atan2(ux, uz)).translate((ax + bx) / 2, 3.1, (az + bz) / 2);
    const made = kampaNorth(seg as Parameters<typeof kampaNorth>[0], flat, terrain, 0.12)!;
    expect(made.rails.reduce((n, g) => n + g.index!.count / 3, 0)).toBeLessThan(2100);
  });

  it('nemění nízký podhled ani vodní přístup do Čertovky', () => {
    for (const s of [-1.5, 0, 1.5]) for (const n of [-3, 0, 3]) {
      const p = at(length / 2 + s, n);
      const g = collision.groundAt(...p, -Infinity);
      expect(g.water && !g.bridge).toBe(true);
      expect(collision.resolve(...p, 1.8, g.level - 0.5, 1.5).hit).toBe(false);
      expect(collision.hitsBridgeNavigation(...p, 1.8, g.level, 3.4)).toBe(false);
      expect(bridges.deckAt(...p)).toBeCloseTo(original.deckAt(...p)! + (n ? 0.12 : 0), 9); // u kraje zvednutý chodník
      expect(ray(bridges, p, true)).toBeCloseTo(ray(original, p, true)!, 6);
    }
    // se zvednutými břehy Čertovky leží mostek o metr výš než nad svahem z výškopisu (1,190)
    expect(ray(bridges, at(length / 2), true)).toBeCloseTo(2.218, 3);
  });

  it('nepřidá nad vodní buňky ani část trojúhelníku nájezdu či parapetu', () => {
    const { bbox, cell } = water;
    const cells: Box3[] = [];
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      const x = bbox.minX + (Math.floor((ax - bbox.minX) / cell) + i) * cell;
      const z = bbox.minZ + (Math.floor((az - bbox.minZ) / cell) + j) * cell;
      if (water.isWater(x, z)) cells.push(new Box3(new Vector3(x, -10, z), new Vector3(x + cell, 10, z + cell)));
    }
    const overWater = (bridge: Bridges) => {
      const mesh = bridge.group.children[0] as BatchedMesh, g = mesh.geometry;
      const points = g.attributes.position, indices = g.index!;
      const vertex = (i: number) => new Vector3().fromBufferAttribute(points, indices.getX(i));
      const hits = new Set<string>();
      // Jen úrovně kreslené do 1,5 km: za nimi se vrcholy slučují po 10 a 20 m a přesah nad vodu je menší než pár pixelů.
      const drawn = (bridge as unknown as { cells: { levels: number[] }[] }).cells.flatMap(c => c.levels.slice(0, 2)).filter(id => id >= 0);
      expect(drawn.length).toBeGreaterThan(0);
      for (const id of new Set(drawn)) for (let { start: i, count } = mesh.getGeometryRangeAt(id)!, end = i + count; i < end; i += 3) {
        const a = vertex(i);
        if (Math.hypot(a.x - ax, a.z - az) > 24) continue;
        const t = new Triangle(a, vertex(i + 1), vertex(i + 2));
        // zábradlí a dlažba na samotném mostě nad vodu patří, deska přesahuje o 0,3 m
        if (bridge === bridges && [t.a, t.b, t.c].every(p => station(p.x, p.z) > -0.35 && station(p.x, p.z) < length + 0.35)) continue;
        // zábradlí na břehu: rastr po 4 m je hrubší než skutečný obrys koryta
        if (bridge === bridges && [t.a, t.b, t.c].every(p => canalInset(canal, p.x, p.z) < -0.05)) continue;
        if (cells.some(cell => cell.intersectsTriangle(t))) hits.add(JSON.stringify(t));
      }
      return hits;
    };
    const before = overWater(original);
    expect(before.size).toBeGreaterThan(0);
    for (const hit of overWater(bridges)) expect(before.has(hit), hit).toBe(true);
  });

  it('dlažba na samotném mostě je vidět shora, 2 cm nad deskou', () => {
    for (const s of [-0.2, 1, length / 2, length - 1, length + 0.2]) for (const n of [-2, 0.3, 2]) {
      const [x, z] = at(s, n), hit = new Raycaster(new Vector3(x, 7, z), new Vector3(0, -1, 0), 0, 10).intersectObject(bridges.group, true)[0];
      expect(hit.point.y - bridges.deckAt(x, z)!).toBeCloseTo(0.02, 2);
      expect(hit.face!.normal.y).toBeGreaterThan(0.99);
    }
  });
});
