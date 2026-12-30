import { preparedTest } from '../lib/preparedTest';
// Palackého most v Ultra: těleso z vydaných dat bez vadných čísel, v obrysu běžného mostu, v rozpočtu a s líci ven.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { PALACKEHO_APRON, PALACKEHO_FACE, PALACKEHO_FRAME as f, PALACKEHO_PIER_HALF, PALACKEHO_PIERS } from '../../src/world/palackehoLayout';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { Mason, unpack, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const near = (r: { p: ArrayLike<number> }) => Array.from({ length: r.p.length / 2 }, (_, i) => f.station(r.p[i * 2], r.p[i * 2 + 1]))
  .some((s, i) => s > -3 && s < f.length + 3 && Math.abs(f.offset(r.p[i * 2], r.p[i * 2 + 1])) < 10);
const bridges = new Bridges({ ...base, bridges: base.bridges.filter(near), bridgeRails: base.bridgeRails.filter(near) }, terrain);
const body = bridges.palackehoBody!;
const mason = new Mason(0);
MODELS.palackehoBridge.build(mason, new Map(), structuredClone(body));
const model = mason.pack();
const [ox, oz] = body.origin;
const deckAt = (s: number) => {
  const { breaks: b, heights: h } = body, next = b.findIndex((v, k) => k > 0 && v >= s), i = next < 0 ? b.length - 1 : next;
  return h[i - 1] + (h[i] - h[i - 1]) * (s - b[i - 1]) / (b[i] - b[i - 1]);
};

describe('Palackého most v Ultra', () => {
  it('má platná čísla a drží rozpočet', () => {
    for (const g of [model.base, model.fine, model.far] as PackedGeometry[]) {
      expect(g.position.every(Number.isFinite)).toBe(true);
      expect(g.aTex.every(Number.isFinite)).toBe(true);
    }
    expect(model.triangles).toBeGreaterThan(60_000);
    expect(model.triangles).toBeLessThan(300_000);
    expect(model.far!.index.length / 3).toBeLessThan(3000);
  });

  it('nepřesahuje obrys běžného mostu', () => {
    const top = Math.max(...body.heights), low = Math.min(...body.piers.map(p => p.bottom));
    let [min, max, side] = [Infinity, -Infinity, 0];
    for (const g of [model.base!, model.fine!]) for (let i = 0; i < g.position.length; i += 3) {
      min = Math.min(min, g.position[i + 1]); max = Math.max(max, g.position[i + 1]);
      side = Math.max(side, Math.abs(f.offset(g.position[i] + ox, g.position[i + 2] + oz)));
    }
    expect(max).toBeLessThan(top + 1.2);
    expect(min).toBeGreaterThan(low - 0.01);
    expect(side).toBeLessThan(9.15);
  });

  it('má líce ven: pilíř jako půlválec, zeď, klenba zespodu, konzola i zábradlí', () => {
    const solid = [model.base!, model.fine!].map(g => new THREE.Mesh(unpack(g), new THREE.MeshBasicMaterial()));
    const hit = (from: [number, number, number], to: [number, number, number]) => {
      const p = (s: number, o: number, y: number) => { const q = f.at(s, o); return new THREE.Vector3(q.x - ox, y, q.z - oz); };
      const a = p(...from), first = new THREE.Raycaster(a, p(...to).sub(a).normalize()).intersectObjects(solid)[0];
      return first && { s: f.station(first.point.x + ox, first.point.z + oz), o: f.offset(first.point.x + ox, first.point.z + oz), y: first.point.y };
    };
    const s = PALACKEHO_PIERS[3], y = body.water + 1.6, { crown } = body.spans[3], mid = (body.spans[3].a + body.spans[3].b) / 2;
    // z chodníku je vidět vnitřní líc krycí desky i soklu, rovně i v arkýři
    for (const side of [-1, 1]) for (const [q, o, plate, foot] of [[s + 12.3, 7.1, 0.225, 0.14], [s, 8.9, 0.225, 0.14]]) for (const [h, half] of [[1, plate], [0.1, foot]]) {
      const face = hit([q, side * 5.6, deckAt(q) + h], [q, side * 9.5, deckAt(q) + h]);
      expect(face, `vnitřní líc, staničení ${q}, výška ${h}`).toBeDefined();
      expect(face.o * side).toBeCloseTo(o - half, 1);
    }
    // čelo duté krycí desky zábradlí na koncích arkýře
    for (const end of [-1, 1]) {
      const q = s + end * 2.15, h = deckAt(s) + 1.02, face = hit([q, 6, h], [q, 9, h]);
      expect(face, `konec ${end}`).toBeDefined();
      expect(face.o).toBeCloseTo(6.75, 1);
    }
    for (const side of [-1, 1]) {
      const nose = hit([s, side * 30, y], [s, 0, y])!, corner = hit([s + 1.8, side * 30, y], [s + 1.8, 0, y])!;
      expect(Math.abs(nose.o)).toBeGreaterThan(PALACKEHO_FACE + 2.3);
      // půlválec: ve dvou třetinách šířky ustoupí, ale nezkosí se
      expect(Math.abs(corner.o)).toBeGreaterThan(PALACKEHO_FACE + 1.5);
      expect(Math.abs(corner.o)).toBeLessThan(Math.abs(nose.o) - 0.4);
      const flank = hit([s + side * 12, 0, y], [s, 0, y])!;
      expect(Math.abs(flank.s - s)).toBeGreaterThan(PALACKEHO_PIER_HALF - 0.05);
      expect(Math.abs(hit([s + 5, side * 30, crown], [s + 5, 0, crown])!.o)).toBeCloseTo(PALACKEHO_FACE, 0);
      expect(hit([mid + 0.3, side * 6.8, body.water], [mid + 0.3, side * 6.8, 30])!.y).toBeLessThan(crown + 2);
      const h = hit([mid, side * 30, crown + 2.75], [mid, 0, crown + 2.75])!;
      expect(Math.abs(h.o)).toBeGreaterThan(6.8);
    }
    expect(hit([mid, 0, body.water], [mid, 0, 30])!.y).toBeCloseTo(crown, 1);
  });

  describe('zdivo pod mostovkou bere z lamp pětinu světla, zábradlí celé', () => {
    // stín každého vrcholu pod mostovkou a na zábradlí; skupiny se připraví předem a testy je jen čtou
    const PARTS = 8, under: number[] = [], rail: number[] = [];
    for (const g of [model.base!, model.fine!]) for (let i = 0; i < g.position.length / 3; i++) {
      const s = f.station(g.position[i * 3] + ox, g.position[i * 3 + 2] + oz), y = g.position[i * 3 + 1] - deckAt(s), shade = g.aKind[i * 4 + 2] / 255;
      // římsa arkýře drží výšku jeho středu, na rampě je tak až o 0,22 m níž než mostovka vedle
      if (y < -0.75) under.push(shade);
      if (y > 0.3) rail.push(shade);
    }
    const part = (list: number[], k: number) => list.slice(Math.floor(list.length * k / PARTS), Math.floor(list.length * (k + 1) / PARTS));
    it.each(Array.from({ length: PARTS }, (_, k) => k))('část %i', (k) => {
      for (const shade of part(under, k)) expect(shade).toBeCloseTo(0.8, 2);
      for (const shade of part(rail, k)) expect(shade).toBe(0);
    });
    it('obojího je dost', () => { expect(Math.min(under.length, rail.length)).toBeGreaterThan(10_000); });
  });

  preparedTest('těleso běžného mostu se skryje a vrátí beze změny', 2, function* () {
    const mesh = bridges.group.getObjectByName('bridges') as THREE.BatchedMesh, a = mesh.geometry.attributes.position.array as Float32Array, before = a.slice();
    bridges.showBody('charles', false);
    expect(a).toEqual(before);
    yield;
    bridges.showBody('palackeho', false);
    let moved = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== before[i]) moved++;
    expect(moved).toBeGreaterThan(1000);
    // vozovka, chodník i podlaha arkýře zůstávají z běžného mostu
    for (const [s, o] of [[120, 0], [120, 6.2], [PALACKEHO_PIERS[3], 7.8], [PALACKEHO_PIERS[3], -7.8]] as const) {
      const p = f.at(s, o), y = bridges.deckAt(p.x, p.z)!, from = new THREE.Vector3(p.x, y + 0.5, p.z);
      bridges.updateVisibility(from);
      expect(new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0), 0, 1).intersectObject(mesh, false)[0]?.point.y).toBeCloseTo(y, 0);
    }
    yield;
    // opěry podrobný model nestaví: bok smíchovské i líc u náplavky musí zůstat vidět
    for (const [s, o, t] of [[230, 9, 230], [232, -9, 232], [236, 9, 236], [6, 2, 0.8]] as const) {
      const a = f.at(s, o), b = f.at(t, s === t ? 0 : o), y = body.water + 3, from = new THREE.Vector3(a.x, y, a.z);
      bridges.updateVisibility(from);
      const hit = new THREE.Raycaster(from, new THREE.Vector3(b.x, y, b.z).sub(from).normalize(), 0, 8).intersectObject(mesh, false)[0];
      expect(hit, `opěra u ${s}`).toBeTruthy();
      if (s === t) expect(Math.abs(f.offset(hit.point.x, hit.point.z))).toBeCloseTo(PALACKEHO_FACE, 1);
    }
    // zídky předmostí na náměstí ani smíchovskou opěru (s = 251,4) podrobný model nenahrazuje: musí v Ultra zůstat
    {
      const { far: [s1, , w1] } = PALACKEHO_APRON, y = body.heights[0], midS = s1 / 2;
      for (const side of [-1, 1]) {
        const oMid = side * (7.1 + (w1 - 0.25)) / 2;
        for (const [fromO, toO, want] of [[0, side * 20, Math.abs(oMid) - 0.225], [side * 20, 0, Math.abs(oMid) + 0.225]] as const) {
          const p = f.at(midS, fromO), q = f.at(midS, toO), from = new THREE.Vector3(p.x, y + 0.55, p.z);
          bridges.updateVisibility(from);
          const hit = new THREE.Raycaster(from, new THREE.Vector3(q.x, y + 0.55, q.z).sub(from).normalize(), 0, 22).intersectObject(mesh, false)[0];
          expect(hit, `zídka předmostí v Ultra side=${side} ${fromO}→${toO}`).toBeTruthy();
          expect(Math.abs(f.offset(hit!.point.x, hit!.point.z))).toBeCloseTo(want, 1);
        }
      }
      const pa = f.at(240, 0), pb = f.at(254, 0), from = new THREE.Vector3(pa.x, body.water + 3, pa.z);
      bridges.updateVisibility(from);
      const hitAbut = new THREE.Raycaster(from, new THREE.Vector3(pb.x, from.y, pb.z).sub(from).normalize(), 0, 20).intersectObject(mesh, false)[0];
      expect(hitAbut && f.station(hitAbut.point.x, hitAbut.point.z), 'smíchovská opěra v Ultra').toBeCloseTo(251.4, 1);
      // podjezd Hořejšího nábřeží (s > 236,5): podrobný model spodek mostovky nekreslí, musí v Ultra zůstat z běžného mostu
      for (const s of [238, 242, 246, 250]) for (const o of [-6.5, 0, 6.5]) {
        const p = f.at(s, o), under = new THREE.Vector3(p.x, body.water + 2, p.z);
        bridges.updateVisibility(under);
        const hit = new THREE.Raycaster(under, new THREE.Vector3(0, 1, 0), 0, 20).intersectObject(mesh, false)[0];
        expect(hit, `spodek mostovky v Ultra s=${s} o=${o}`).toBeTruthy();
        expect(hit!.point.y, `výška spodku s=${s} o=${o}`).toBeCloseTo(deckAt(s) - 0.45, 1);
      }
      // zadní líc nábřežní opěry (s = 236,5) musí těsně pod deskou navazovat po celé šířce bez spáry
      for (const o of [-5.4, -3, 0, 3, 5.4]) {
        const y = deckAt(236.5) - 0.45 - 0.005;
        const pa = f.at(240, o), pb = f.at(230, o), from = new THREE.Vector3(pa.x, y, pa.z);
        bridges.updateVisibility(from);
        const hit = new THREE.Raycaster(from, new THREE.Vector3(pb.x, y, pb.z).sub(from).normalize(), 0, 10).intersectObject(mesh, false)[0];
        expect(hit && f.station(hit.point.x, hit.point.z), `zadní líc opěry s=236,5 o=${o} těsně pod deskou`).toBeCloseTo(236.5, 1);
      }
    }
    bridges.showBody('palackeho', true);
    expect(a).toEqual(before);
  });
});
