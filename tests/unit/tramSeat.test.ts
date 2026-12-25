import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Polyline } from '../../src/core/util';
import { ART_PROFILE, tramGeometry, TRAM_TYPES, type TramKind } from '../../src/transit/models';
import { rideGeometry } from '../../src/transit/rideCabin';
import { railAxis, seatSections, TRAM_SEATS, type RailHit, type SeatMemory, type SeatPlan, type SectionPose } from '../../src/transit/tramSeat';
import { JOINT, RIDE_JOINT, splitBody, TramSeat } from '../../src/transit/tramSections';
import { COACH_PARTS, COACHES } from '../../src/vehicles/ultra/coachTypes';

const R = 20;
/** oblouk o poloměru r se středem v počátku, po směru růstu úhlu */
const arc = (r: number, from = -1.5, to = 1.5) => { const p: number[] = []; for (let a = from; a <= to; a += 0.01) p.push(r * Math.sin(a), r * Math.cos(a)); return p; };
/** koleje z lomených čar jako v TramOverhead */
const rails = (...lines: number[][]) => (x: number, z: number, h: number): RailHit[] => lines.flatMap((p) => {
  const out: RailHit[] = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz;
    if ((dx * Math.sin(h) + dz * Math.cos(h)) ** 2 < 0.7 * l2) continue;
    const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2)), q = { x: p[i] + t * dx, z: p[i + 1] + t * dz, y: 5 };
    if (Math.hypot(q.x - x, q.z - z) < 3) out.push(q);
  }
  return out;
});
const at = (p: SectionPose, dz: number) => ({ x: p.x + Math.sin(p.h) * dz, z: p.z + Math.cos(p.h) * dz });
const seat = (plan: SeatPlan, track: Polyline, s: number, r: ReturnType<typeof rails>) => seatSections(plan, railAxis((t) => track.sample(t), track.length, s, plan.half, r));
const middle = (plan: SeatPlan, i: number) => (plan.sections[i].z0 + plan.sections[i].z1) / 2;

describe('usazení tramvaje na podvozcích', () => {
  it.each(Object.entries(TRAM_SEATS))('%s: v oblouku 20 m stojí podvozky na koleji, i když je trasa 1 m vedle', (_, plan) => {
    const track = new Polyline(arc(R + 1)), poses = seat(plan, track, track.length / 2, rails(arc(R)));
    poses.forEach((p, i) => { for (const b of plan.sections[i].bogies) { const q = at(p, b - middle(plan, i)); expect(Math.abs(Math.hypot(q.x, q.z) - R)).toBeLessThan(0.03); } });
    // klouby drží články pohromadě
    for (let i = 0; i + 1 < poses.length; i++) {
      const a = at(poses[i], plan.sections[i].z0 - middle(plan, i)), b = at(poses[i + 1], plan.sections[i + 1].z1 - middle(plan, i + 1));
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.16);
    }
  });

  it('dvě souběžné koleje: oba podvozky zůstanou na jedné', () => {
    const line = (x: number) => [x, 0, x, 100], track = new Polyline([1.4, 0, 1.6, 100]); // trasa přejde přes střed mezi kolejemi
    for (let s = 20; s < 80; s += 2) { const [p] = seat(TRAM_SEATS.short, track, s, rails(line(0), line(3))); expect(Math.abs(p.h)).toBeLessThan(0.01); expect(Math.min(Math.abs(p.x), Math.abs(p.x - 3))).toBeLessThan(0.01); }
  });

  it('bez kolejí vede trasa a za jejím koncem vůz pokračuje rovně', () => {
    const track = new Polyline([0, 0, 0, 100]), [p] = seat(TRAM_SEATS.short, track, 0, () => []);
    expect(p).toMatchObject({ x: 0, h: 0 }); expect(p.z).toBeCloseTo(0, 6);
    expect(railAxis((t) => track.sample(t), 100, 50, 7, () => []).y).toBeNull();
  });

  it('při přechodu na souběžnou kolej vůz přejede plynule a skončí na ní', () => {
    // první kolej končí, trasa pokračuje po druhé o 0,8 m vedle
    const track = new Polyline([0, 0, 0, 120]), both = rails([0.4, -5, 0.4, 62], [-0.4, 58, -0.4, 125]), plan = TRAM_SEATS.short, memory = {};
    const x = (s: number, m?: object) => seatSections(plan, railAxis((t) => track.sample(t), track.length, s, plan.half, both, undefined, m))[0].x;
    let last = x(30, memory), step = 0;
    for (let s = 30.5; s <= 90; s += 0.5) { const now = x(s, memory); step = Math.max(step, Math.abs(now - last)); last = now; }
    expect(step).toBeLessThan(0.2);
    expect(last).toBeCloseTo(-0.4, 2);
    // stojící vůz přechod dokončí a po přesunu jinam žádný starý posun nezbyde
    expect(x(30, memory)).toBeCloseTo(0.4, 5);
  });

  it('stojící vůz dokončí přechod podle času, ne podle počtu snímků', () => {
    const track = new Polyline([0, 0, 0, 120]), plan = TRAM_SEATS.short;
    const after = (dt: number) => {
      const memory: SeatMemory = { dt }, x = (r: ReturnType<typeof rails>) => seatSections(plan, railAxis((t) => track.sample(t), track.length, 60, plan.half, r, undefined, memory))[0].x;
      x(rails([0.4, -5, 0.4, 125]));
      let last = 0;
      for (let t = 0; t < 1 - 1e-9; t += dt) last = x(rails([-0.4, -5, -0.4, 125]));
      return { x: last, left: memory.axis!.left };
    };
    const slow = after(1 / 20), fast = after(1 / 120);
    expect(slow.x).toBeCloseTo(fast.x, 3);
    expect(slow.left).toBeCloseTo(0.8 * Math.exp(-1 / 0.55), 3);
  });

  it.each([['T3', TRAM_SEATS.short], ['14T', TRAM_SEATS.articulated]])('%s: na hrubě lomené trase i koleji vůz neposkočí dopředu', (_, plan) => {
    const chords = (r: number, step: number, from: number) => { const p: number[] = [r * Math.sin(from), r * Math.cos(from)]; for (let a = from + step; a < 2.4; a += step) p.push(r * Math.sin(a), r * Math.cos(a)); return p; };
    const track = new Polyline(chords(R + 0.7, 0.3, -2)), rail = rails(chords(R, 0.12, -2.35)), memory = {}, mid = plan.sections.length >> 1;
    let last: SectionPose | null = null;
    for (let s = plan.half + 2; s < track.length - plan.half - 2; s += 0.5) {
      const p = seatSections(plan, railAxis((t) => track.sample(t), track.length, s, plan.half, rail, undefined, memory))[mid];
      if (last) expect(Math.abs(Math.hypot(p.x - last.x, p.z - last.z) - 0.5 * R / (R + 0.7))).toBeLessThan(0.12);
      last = p;
    }
  });

  it('chybí-li kolej pod částí vozu, drží zbytek posun známé části', () => {
    const track = new Polyline([1, 0, 1, 100]), [p] = seat(TRAM_SEATS.short, track, 50, rails([0, 0, 0, 49]));
    expect(p.x).toBeCloseTo(0, 6); expect(p.h).toBeCloseTo(0, 6);
  });

  it('články sedí na rozměry vozů v nízké kvalitě i v Ultra', () => {
    for (const kind of Object.keys(ART_PROFILE) as Exclude<TramKind, 'short'>[]) {
      const plan = TRAM_SEATS[kind], half = TRAM_TYPES[kind].carLength / 2;
      expect(plan.sections.length).toBe(COACH_PARTS[kind].length);
      expect([plan.sections[0].z1, plan.sections[plan.sections.length - 1].z0]).toEqual([half, -half]);
      COACH_PARTS[kind].forEach((part, i) => {
        const s = plan.sections[i];
        expect(half - part.from).toBeLessThanOrEqual(s.z1 + 1e-6); expect(half - part.to).toBeGreaterThanOrEqual(s.z0 - 1e-6);
        for (const b of COACHES[part.key].bogies ?? []) if (s.bogies.length) expect(Math.abs(half - (part.from + part.to) / 2 + b - s.bogies[0])).toBeLessThan(0.5);
      });
    }
  });
});

describe('články karoserie v oblouku', () => {
  it.each(['articulated', '52t', 'kt8', '15t'] as const)('%s: díly mají celou karoserii a nepřesahují kloub', (kind) => {
    const plan = TRAM_SEATS[kind];
    for (const [body, joint] of [[tramGeometry(kind, 0), JOINT], [tramGeometry(kind, 1), JOINT], [rideGeometry(kind), RIDE_JOINT]] as const) {
      const parts = splitBody(body, plan, joint), full = new THREE.Box3().setFromBufferAttribute(body.getAttribute('position') as THREE.BufferAttribute);
      expect(parts.length).toBe(plan.sections.length);
      parts.forEach((g, i) => {
        const half = (plan.sections[i].z1 - plan.sections[i].z0) / 2, box = g.boundingBox!;
        if (i) expect(box.max.z).toBeLessThan(half + 0.25);
        if (i < parts.length - 1) expect(box.min.z).toBeGreaterThan(-half - 0.25);
        expect(Array.from(g.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
      });
      expect(parts[0].boundingBox!.max.z + middle(plan, 0)).toBeCloseTo(full.max.z, 4);
      expect(Math.max(...parts.map((g) => g.boundingBox!.max.y))).toBeCloseTo(full.max.y, 4);
    }
  });

  it('místo ve voze jde do světa a zpět přes článek, ve kterém leží', () => {
    const plan = TRAM_SEATS.articulated, seat0 = new TramSeat(plan), track = new Polyline(arc(R));
    seat0.set(seat(plan, track, track.length / 2, rails(arc(R))));
    expect(seat0.bent).toBe(true);
    for (const [x, z] of [[0.74, 12], [-0.74, 5], [0.2, 0], [0.74, -9]]) {
      const w = { x: 0, z: 0 };
      seat0.place(x, z, w);
      expect(Math.abs(Math.hypot(w.x, w.z) - R)).toBeLessThan(1.4); // tuhý vůz by měl konce přes 5 m od koleje
      const back = seat0.local(w.x, w.z);
      expect(back.x).toBeCloseTo(x, 5); expect(back.z).toBeCloseTo(z, 5);
    }
  });

  it('matice článku dává stejné místo jako place a vůz srovnaný podle čela má řidiče nad kolejí', () => {
    const plan = TRAM_SEATS.articulated, bent = new TramSeat(plan), track = new Polyline(arc(R)), w = { x: 0, z: 0 };
    bent.set(seat(plan, track, track.length / 2, rails(arc(R))));
    for (const [x, z] of [[0.74, 12], [-0.3, 0], [0.74, -9]]) {
      const v = new THREE.Vector3(x, 1, z).applyMatrix4(bent.sectionMatrix(bent.section(z), 5, new THREE.Matrix4()));
      bent.place(x, z, w);
      expect(v.x).toBeCloseTo(w.x, 5); expect(v.y).toBeCloseTo(6, 5); expect(v.z).toBeCloseTo(w.z, 5);
    }
    const node = new THREE.Object3D(), front = plan.half - 1;
    bent.alignFront(node); node.updateMatrixWorld();
    const eye = new THREE.Vector3(0, 0, front).applyMatrix4(node.matrixWorld);
    bent.place(0, front, w);
    expect(eye.x).toBeCloseTo(w.x, 5); expect(eye.z).toBeCloseTo(w.z, 5);
  });

  it('na přímé koleji zůstává vůz celý', () => {
    const plan = TRAM_SEATS['15t'], s = new TramSeat(plan), track = new Polyline([0, 0, 0, 100]);
    const p = s.set(seat(plan, track, 50, rails([0.5, 0, 0.5, 100])));
    expect(s.bent).toBe(false); expect(p.x).toBeCloseTo(0.5, 6); expect(p.z).toBeCloseTo(50, 6); expect(p.h).toBeCloseTo(0, 6);
  });
});
