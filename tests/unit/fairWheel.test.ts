import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { FerrisWheel, WHEEL_SPEED } from '../../src/attractions/FerrisWheel';
import { Fair } from '../../src/attractions/Fair';
import { FairStalls } from '../../src/attractions/FairStalls';
import { fairStalls, FAIR_RIDES, FAIR_WHEEL_RIDE_SECONDS } from '../../src/attractions/fairLogic';
import { STALL_KINDS, stallGeometry } from '../../src/attractions/fairStall';
import { SwingRide, SWING_SPEED } from '../../src/attractions/SwingRide';
import { SWING, swingAngle, swingBase, swingCrown, swingSeat } from '../../src/attractions/swingModel';
import { GONDOLA, GONDOLA_COLORS, gondolaGeometry, WHEEL, wheelRotor, wheelStand } from '../../src/attractions/wheelModel';

const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const view = { camera: new THREE.Vector3(0, 2, 20), open: true, night: 0, ultra: false };

describe('ruské kolo', () => {
  it('drží rozpočet trojúhelníků a gondoly projedou nad nástupištěm i mezi věnci', () => {
    expect(tris(wheelStand(1)) + tris(wheelRotor(1)) + WHEEL.gondolas * tris(gondolaGeometry(GONDOLA_COLORS[0], 1))).toBeLessThan(24_000);
    expect(tris(wheelStand(2)) + tris(wheelRotor(2))).toBeLessThan(60_000);
    for (const detail of [1, 2] as const) {
      const g = box(gondolaGeometry(GONDOLA_COLORS[0], detail));
      expect(WHEEL.hubY - WHEEL.r + g.min.y).toBeGreaterThan(WHEEL.deckY + 0.05);
      expect(Math.max(Math.abs(g.min.x), g.max.x) * 2).toBeLessThan(2 * WHEEL.r * Math.sin(Math.PI / WHEEL.gondolas));
      expect(-WHEEL.hubY - box(wheelRotor(detail)).min.y).toBeLessThan(-WHEEL.deckY);
    }
  });

  it('gondoly visí na věnci, hráč nastoupí dole a po polovině otáčky je nahoře', () => {
    const w = new FerrisWheel(10, 5, 20), eye = new THREE.Vector3();
    w.update(1, view);
    const low = w.lowest();
    expect(w.eye(low, eye).y - 5).toBeLessThan(WHEEL.hubY - WHEEL.r + 0.6);
    for (let t = 0; t < Math.PI / WHEEL_SPEED; t += 0.1) w.update(0.1, view);
    expect(w.eye(low, eye).y - 5).toBeGreaterThan(WHEEL.hubY + WHEEL.r - 1.6);
    expect(w.object.children).toHaveLength(1);
    expect(FAIR_WHEEL_RIDE_SECONDS * WHEEL_SPEED / (Math.PI * 2)).toBeCloseTo(2, 1);
  });

  it('zdálky má gondola stejné rozměry a zlomek trojúhelníků, na hranici neprobliká', () => {
    const far = gondolaGeometry(GONDOLA_COLORS[0], 0), near = box(gondolaGeometry(GONDOLA_COLORS[0], 1)), b = box(far);
    expect(tris(far)).toBeLessThan(170);
    expect(b.min.y).toBeCloseTo(near.min.y, 1); expect(b.max.x).toBeCloseTo(near.max.x, 1); expect(b.max.z).toBeCloseTo(near.max.z, 1);
    const w = new FerrisWheel(0, 0, 0), seen: number[] = [], at = (z: number) => { w.update(0.1, { ...view, camera: new THREE.Vector3(0, 0, z) }); seen.push((w as unknown as { far: boolean }).far ? 1 : 0); };
    for (const z of [90, 105, 115, 105, 95]) at(z);
    expect(seen).toEqual([0, 0, 1, 1, 0]);
  });

  it('cestující sedí na lavici čelem do středu', () => {
    const w = new FerrisWheel(0, 0, 0), a = new THREE.Vector3(), b = new THREE.Vector3();
    const h = w.seat(3, Math.PI / 2, a); w.seat(3, Math.PI * 1.5, b);
    expect(a.distanceTo(b)).toBeCloseTo(1.36, 2);
    b.sub(a).normalize();
    expect(b.x * Math.sin(h) + b.z * Math.cos(h)).toBeCloseTo(1, 5);
    expect(GONDOLA.seat - GONDOLA.floor).toBeGreaterThan(0.4);
  });
});

describe('žárovky', () => {
  it('kola a stánků se při růstu v noci zvětší celé: stěny sdílejí vrcholy a míří ven', () => {
    for (const g of [wheelRotor(1), stallGeometry('hearts', 1)]) {
      const { position: p, normal: n, aFinish: f } = g.attributes, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3(), seen = new Set<string>();
      let bulbs = 0;
      for (let i = 0; i < g.index!.count; i += 3) {
        const [i0, i1, i2] = [0, 1, 2].map((k) => g.index!.getX(i + k));
        if (f.getX(i0) < 2.9) continue;
        bulbs++;
        a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1).sub(a); c.fromBufferAttribute(p, i2).sub(a); b.cross(c);
        for (const k of [i0, i1, i2]) { expect(q.fromBufferAttribute(n, k).dot(b)).toBeGreaterThan(0); seen.add(`${k}`); }
      }
      expect(bulbs).toBeGreaterThan(80);
      expect(seen.size / bulbs).toBeCloseTo(6 / 8, 5);
    }
  });
});

describe('stánky pouti', () => {
  it('mají čtyři druhy ve třech podrobnostech a stejný půdorys', () => {
    for (const kind of STALL_KINDS) {
      const [far, mid, fine] = ([0, 1, 2] as const).map((d) => stallGeometry(kind, d));
      expect(tris(far)).toBeLessThan(300); expect(tris(mid)).toBeLessThan(2000); expect(tris(fine)).toBeLessThan(25_000);
      for (const g of [mid, fine]) for (const k of ['x', 'z'] as const) expect(Math.abs(box(g).max[k] - box(far).max[k])).toBeLessThan(0.2);
      for (const v of fine.attributes.position.array) if (!Number.isFinite(v)) throw new Error('neplatný vrchol');
    }
  });

  it('podrobné jsou jen nejbližší v Ultra', () => {
    const places = fairStalls().map((p) => ({ ...p, y: 0 })), s = new FairStalls(places), n = () => (s as unknown as { geometry: Map<string, number> }).geometry.size;
    const camera = new THREE.Vector3(places[0].x, 1.7, places[0].z - 3), before = n();
    s.update(0.016, { ...view, camera }); expect(n()).toBe(before);
    s.update(0.016, { ...view, camera, ultra: true }); expect(n()).toBe(before + 1);
    expect(s.object.children).toHaveLength(1);
  });
});

describe('řetízkový kolotoč', () => {
  it('sedačky se odklánějí podle rychlosti, neopustí ohradu a nohy zůstanou nad ní', () => {
    expect(swingAngle(0)).toBeCloseTo(0, 5);
    const a = swingAngle(SWING_SPEED), r = SWING.hangR + SWING.chain * Math.sin(a);
    expect(Math.tan(a)).toBeCloseTo((SWING_SPEED ** 2 * r) / 9.81, 3);
    expect(r).toBeLessThan(SWING.fenceR - 0.35);
    // chodidla asi 0,5 m pod sedákem
    expect(SWING.hangY - SWING.chain * Math.cos(a) - 0.5).toBeGreaterThan(1.2);
    // v klidu dosáhne sedící na pódium
    expect(SWING.hangY - SWING.chain - SWING.floorY).toBeGreaterThan(0.4);
    expect(SWING.hangY - SWING.chain - SWING.floorY).toBeLessThan(0.7);
  });

  it('jezdec letí se sedákem a ohrada stojí mimo kolotoč s koníky i boudy', () => {
    const s = new SwingRide(0, 0, 0), p = new THREE.Vector3();
    s.run = true;
    for (let i = 0; i < 200; i++) s.update(0.05, view);
    const h = s.seat(4, p);
    expect(Math.hypot(p.x, p.z)).toBeGreaterThan(9.4);
    const q = new THREE.Vector3(); s.update(0.02, view); s.seat(4, q); q.sub(p).setY(0).normalize();
    expect(q.x * Math.sin(h) + q.z * Math.cos(h)).toBeGreaterThan(0.99);
    const { swing, carousel } = FAIR_RIDES;
    expect(Math.hypot(swing.x - carousel.x, swing.z - carousel.z)).toBeGreaterThan(SWING.fenceR + 7.6 + 2);
    // parkové cesty z OSM: chodci by jinak procházeli ohradou
    const { roads } = decodeTile(readFileSync(`public/data/world/${tileFile(0, -5)}`));
    for (const r of roads) for (let i = 0; i + 3 < r.p.length; i += 2) for (let k = 0; k <= 8; k++) {
      const x = r.p[i] + (r.p[i + 2] - r.p[i]) * k / 8, z = r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * k / 8;
      expect(Math.hypot(x - swing.x, z - swing.z)).toBeGreaterThan(SWING.fenceR + r.w / 2 + 1);
    }
    for (const b of fairStalls()) expect(Math.hypot(b.x - swing.x, b.z - swing.z)).toBeGreaterThan(SWING.fenceR + 2.5);
  });

  it('drží rozpočet trojúhelníků', () => {
    expect(tris(swingBase(1, 0)) + tris(swingCrown(1)) + SWING.seats * tris(swingSeat(1))).toBeLessThan(10_000);
    expect(tris(swingBase(2, 0)) + tris(swingCrown(2))).toBeLessThan(60_000);
  });
});

describe('konec pouti během jízdy', () => {
  it('pouť po skoku hodin zmizí, až hráč dojede', () => {
    const spawned: number[] = [], player = { pos: new THREE.Vector3(FAIR_RIDES.wheel.x, 0, FAIR_RIDES.wheel.z), mode: 'cutscene', setVisible: () => {}, spawn: (x: number) => { spawned.push(x); } };
    const rig = { target: new THREE.Vector3(), yaw: 0, pitch: 0, firstPerson: true, setMode: () => {}, snap: () => {} };
    // červen: pouť už není v kalendáři
    const a = { day: { y: 2026, m: 6, d: 15 }, today: '2026-06-15', hour: 12, night: 0, ready: () => true, tickCrowd: () => {}, deps: {},
      ctx: { player, rig, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), offerInteraction: () => {}, collision: { removeTile: () => {} }, fade: (f: () => void) => { f(); } } };
    const fair = new Fair(a as never), priv = fair as unknown as { site: { obj: THREE.Object3D | null }; riding: unknown };
    priv.site.obj = new THREE.Group();
    priv.riding = { ride: fair.rides[0], t: 0, len: 1, horse: 0, gondola: 0, previousYaw: 0, previousPitch: 0 };
    fair.update(0.5);
    expect(fair.built && fair.rideActive).toBe(true);
    fair.update(0.6);
    expect(player.mode).toBe('foot');
    expect(spawned).toHaveLength(1);
    fair.update(0.05);
    expect(fair.built).toBe(false);
  });
});

it('řetízkový kolotoč, který dobrzdil v dálce, stojí po návratu srovnaný', () => {
  const s = new SwingRide(0, 0, 0), priv = s as unknown as { batch: { mesh: THREE.BatchedMesh }; crown: number }, m = new THREE.Matrix4(), far = { ...view, camera: new THREE.Vector3(0, 2, 400) };
  const drawn = () => { priv.batch.mesh.getMatrixAt(priv.crown, m); return Math.atan2(-m.elements[2], m.elements[0]); };
  s.run = false; s.update(0.05, view); s.update(0.05, view);
  const before = drawn();
  s.run = true; for (let t = 0; t < 10; t += 0.05) s.update(0.05, far);
  s.run = false; for (let t = 0; t < 10; t += 0.05) s.update(0.05, far);
  expect(s.speed).toBe(0);
  expect(drawn()).toBeCloseTo(before, 5);
  s.update(0.05, view);
  expect(Math.cos(drawn() - s.turn)).toBeCloseTo(1, 5);
  expect(Math.abs(s.turn - before)).toBeGreaterThan(0.01);
});

it('kdo se v Ultra přemístí rovnou od řetízkového kolotoče, nechá za sebou jeho hrubou podobu', () => {
  const s = new SwingRide(0, 0, 0), priv = s as unknown as { batch: { mesh: THREE.BatchedMesh }; base: number; crown: number; seats: number[] };
  const drawn = () => [priv.base, priv.crown, ...priv.seats].reduce((n, id) => n + priv.batch.mesh.getGeometryRangeAt(priv.batch.mesh.getGeometryIdAt(id))!.count / 3, 0);
  const plain = drawn(), near = { ...view, ultra: true, camera: new THREE.Vector3(0, 3, 10) };
  for (let i = 0; i < 6; i++) s.update(0.05, near);
  expect(drawn()).toBeGreaterThan(plain * 2);
  s.update(0.05, { ...near, camera: new THREE.Vector3(0, 3, 400) });
  expect(drawn()).toBe(plain);
});
