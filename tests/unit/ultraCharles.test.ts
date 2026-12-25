// Karlův most v Ultra: sousoší i těleso mostu se postaví z vydaných dat bez vadných čísel a drží rozpočet.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHARLES_STATUES } from '../../src/data/charlesBridge';
import { iceGuard, iceOutline, pierHeads, type CharlesBody } from '../../src/world/Bridges';
import { Mason, unpack, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { CHARLES_MODELS, charlesKey } from '../../src/world/ultra/landmarks/charles';
import { bridge } from '../../src/world/ultra/landmarks/bridge';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const raw = inflateSync(readFileSync('public/models/ultra/sochy-most.bin'));
const statues = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const span = (g: PackedGeometry | null, axis: number): [number, number] => { let lo = Infinity, hi = -Infinity; for (let i = axis; g && i < g.position.length; i += 3) { lo = Math.min(lo, g.position[i]); hi = Math.max(hi, g.position[i]); } return [lo, hi]; };
const sane = (g: PackedGeometry | null) => { if (g) { expect(g.position.every(Number.isFinite)).toBe(true); expect(g.aTex.every(Number.isFinite)).toBe(true); expect(g.index.every((i) => i < g.position.length / 3)).toBe(true); } };

describe('zhlaví pilířů a ledolamy Karlova mostu', () => {
  for (const [ax, az] of [[1, 0], [0.98, 0.199], [-1, 0], [-0.98, 0.199], [0, 1]]) it(`osa ${ax}, ${az}`, () => {
    // stříška je poslední díl: každý trojúhelník musí být vidět shora
    const p = pierHeads(10, -20, ax, az, 5, -3, 0, 9).at(-1)!.getAttribute('position'), t = new THREE.Triangle(), n = new THREE.Vector3();
    expect(p.count).toBe(24);
    for (let i = 0; i < p.count; i += 3) { t.setFromAttributeAndIndices(p, i, i + 1, i + 2).getNormal(n); expect(n.y, `trojúhelník ${i / 3}`).toBeGreaterThan(0.1); }
    // kolizní obrys leží přes klády: stejný střed i směr od pilíře
    const box = new THREE.Box2(), v = new THREE.Vector2(), hull = new THREE.Box2();
    for (const g of iceGuard(10, -20, ax, az, 5, 0)) { const q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) box.expandByPoint(v.set(q.getX(i), q.getZ(i))); }
    for (const [x, z] of iceOutline(10, -20, ax, az, 5)) hull.expandByPoint(v.set(x, z));
    expect(hull.getCenter(new THREE.Vector2()).distanceTo(box.getCenter(new THREE.Vector2()))).toBeLessThan(1);
    expect(hull.getSize(new THREE.Vector2()).distanceTo(box.getSize(new THREE.Vector2()))).toBeLessThan(1.5);
  });
});

describe('Karlův most v Ultra', () => {
  it('každá socha má hrubou podobu do dálky', () => {
    for (const [id, s] of statues) if (!id.endsWith('~')) {
      const far = statues.get(`${id}~`)!;
      expect(far, id).toBeTruthy();
      expect(far.geometry.getIndex()!.count, id).toBeLessThan(s.geometry.getIndex()!.count / 3);
    }
  });
  for (const st of CHARLES_STATUES) it(`${st.name} stojí na podstavci`, () => {
    const m = new Mason(st.kind === 'bruncvik' ? 9 : 1.5);
    CHARLES_MODELS[charlesKey(st.id)].build(m, statues);
    const p = m.pack(), [low] = span(p.base, 1), [, top] = span(p.fine, 1), [x0, x1] = span(p.fine, 0), far = span(p.far, 1)[1];
    sane(p.base); sane(p.fine); sane(p.far);
    expect(p.triangles).toBeGreaterThan(8000); expect(p.triangles).toBeLessThan(130_000);
    expect((p.far?.index.length ?? 0) / 3).toBeLessThan(18_000);
    expect(low).toBeLessThan(-1.4);
    expect(top).toBeGreaterThan(st.kind === 'bruncvik' ? 2.8 : 4.6); expect(top).toBeLessThan(8);
    // z dálky zůstává výška i šířka
    expect(Math.abs(far - top)).toBeLessThan(1.2);
    expect(x1 - x0).toBeLessThan(4.6);
  });
  it('těleso drží šířku mostu a mezeru nad schodištěm', () => {
    const body: CharlesBody = {
      p: [0, 0, 60, 4, 120, 0], heights: [8, 9, 8], hw: 5, water: 0, gap: { s: 60, side: 1, half: 1.6 },
      piers: [{ s: 30, water: true, bot: -5, from: 26.8, to: 33.2 }, { s: 60, water: false, bot: 1, from: 56.8, to: 63.2 }],
      arches: [{ s: [33.2, 40, 45, 50, 56.8], y: [1, 5, 6.2, 5, 1] }], solids: [{ s0: 70, s1: 80, lo: [new Array(11).fill(1), new Array(11).fill(1)] }],
    };
    const m = new Mason(0);
    bridge(m, body);
    const p = m.pack();
    // pod patou klenby má pilíř líc po celé šířce, od dna až k oblouku
    const wall = Array.from({ length: p.base!.position.length / 3 }, (_, i) => [...p.base!.position.slice(i * 3, i * 3 + 3)]).filter(([x, y]) => Math.abs(x - 33.2) < 0.4 && y < 1.01);
    expect(Math.min(...wall.map((v) => v[1]))).toBeLessThan(-4.9); expect(Math.max(...wall.map((v) => v[2])) - Math.min(...wall.map((v) => v[2]))).toBeGreaterThan(9.9);
    sane(p.base); sane(p.fine);
    expect(p.triangles).toBeGreaterThan(1500); expect(p.triangles).toBeLessThan(60_000);
    const [low, top] = span(p.base, 1);
    expect(low).toBeLessThan(-4.9); expect(top).toBeLessThan(10.6);
    // líce jsou vidět ze správné strany: parapet zvenku i z mostovky, čelo klenby z obou břehů, podhled zdola
    const solid = new THREE.Mesh(unpack(p.base!), new THREE.MeshBasicMaterial());
    const hit = (o: [number, number, number], d: [number, number, number]) => new THREE.Raycaster(new THREE.Vector3(...o), new THREE.Vector3(...d)).intersectObject(solid)[0]?.point;
    const mid = (x: number) => (x < 60 ? x / 15 : (120 - x) / 15);
    // pilíř na souši stojí na svém staničení (dřív se přičetlo dvakrát a kvádr trčel uprostřed oblouku)
    for (const e of [1, -1]) expect(Math.abs(hit([60, 2, e * 30], [0, 0, -e])!.z - mid(60) - e * 5)).toBeLessThan(0.25);
    expect(span(p.base, 0)[1]).toBeLessThan(121);
    for (const e of [1, -1] as const) {
      expect(Math.abs(hit([42, 9.3, e * 30], [0, 0, -e])!.z - mid(42) - e * 5)).toBeLessThan(0.25);
      expect(Math.abs(hit([42, 7.4, e * 30], [0, 0, -e])!.z - mid(42) - e * 5)).toBeLessThan(0.25);
      expect(Math.abs(hit([42, 9.3, mid(42)], [0, 0, e])!.z - mid(42) - e * 4.48)).toBeLessThan(0.1);
    }
    expect(hit([45, -3, mid(45)], [0, 1, 0])!.y).toBeCloseTo(6.2, 1);
    // suchozemský pilíř stojí na svém místě od země a za půdorysem mostu nic nevisí
    for (const e of [1, -1] as const) expect(hit([60, 2, 4 + e * 30], [0, 0, -e])!.z - 4).toBeCloseTo(e * 5, 0);
    for (let i = 0; i < p.base!.position.length; i += 3) if (p.base!.position[i] > 40) expect(Math.abs(p.base!.position[i + 2] - 2)).toBeLessThan(9.5);
  });
  it('v ohybu osy nezůstane mezi obloukem a opěrákem škvíra', () => {
    const m = new Mason(0);
    bridge(m, {
      p: [0, 0, 32, 0, 70, 6], heights: [8, 8, 8], hw: 5, water: 0, gap: null, piers: [{ s: 30, water: true, bot: -5, from: 26.8, to: 33.2 }],
      arches: [{ s: [10, 18, 26.8], y: [1, 5, 1] }, { s: [33.2, 42, 50], y: [1, 5, 1] }], solids: [],
    });
    const solid = new THREE.Mesh(unpack(m.pack().base!), new THREE.MeshBasicMaterial());
    // šikmo na spáru z obou stran a z obou břehů: paprsek se zastaví o líc, neproletí pod mostovku
    for (const e of [1, -1]) for (const k of [1, -1]) for (const y of [2.5, 5, 7]) for (let x = -0.6; x <= 0.6; x += 0.04) {
      const o = new THREE.Vector3(30 + k * (3.2 + x) + k * 2, y, e * 7), d = new THREE.Vector3(-k * 2, 0, -e * 2).normalize();
      const h = new THREE.Raycaster(o, d).intersectObject(solid)[0];
      expect(h?.distance ?? Infinity, `strana ${e}, konec ${k}, výška ${y}, posun ${x.toFixed(2)}`).toBeLessThan(5);
    }
  });
});
