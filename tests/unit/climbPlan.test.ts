import { describe, expect, it } from 'vitest';
import { planClimbables, shareOf, type Climbable, type PlanProbe } from '../../src/climb/climbPlan';
import { beginLadder, CLIMB_SPEED, deckNear, grabYaw, ladderPose, RUNG, stepLadder, type LadderState } from '../../src/climb/ladderMotion';
import { pointInRing } from '../../src/core/util';

const house = [0, 0, 14, 0, 14, 10, 0, 10];
/** dům s okapem `eave` na terénu 200 m, volitelně soused těsně za jeho východní zdí */
const probe = (eave: number, neighbour?: number[]): PlanProbe => ({
  height: () => 200,
  roof: (x, z) => pointInRing(x, z, house) ? 200 + eave : undefined,
  inside: (x, z, y) => y < 200 + eave && (pointInRing(x, z, house) || !!neighbour && pointInRing(x, z, neighbour)),
});
const idWhere = (ok: (id: number) => boolean) => { let id = 1; while (!ok(id)) id++; return id; };
const plain = idWhere((id) => shareOf(id, 1) > 0.5 && shareOf(id, 2) < 0.5);
const pipe: Climbable = { kind: 'pipe', x: 0, z: 0, nx: 0, nz: 1, ground: 200, top: 212 };

describe('místa ke šplhu', () => {
  it('svod visí na líci zdi, míří ven a končí u okapu', () => {
    const found = planClimbables({ id: plain, p: house, flat: false }, probe(12));
    expect(found).toHaveLength(2);
    for (const c of found) {
      expect(c.kind).toBe('pipe');
      expect(c.top).toBe(212);
      expect(pointInRing(c.x + c.nx * 0.1, c.z + c.nz * 0.1, house)).toBe(false);
      expect(pointInRing(c.x - c.nx * 0.1, c.z - c.nz * 0.1, house)).toBe(true);
    }
    expect(planClimbables({ id: plain, p: house, flat: false }, probe(12))).toEqual(found);
  });
  it('obrácený směr obrysu nemění stranu zdi', () => {
    const p = [0, 10, 14, 10, 14, 0, 0, 0];
    for (const c of planClimbables({ id: plain, p, flat: false }, probe(12)))
      expect(pointInRing(c.x + c.nx * 0.1, c.z + c.nz * 0.1, house)).toBe(false);
  });
  it('na společnou zeď se sousedem svod nepřijde', () => {
    const all = planClimbables({ id: plain, p: house, flat: false }, probe(12, [-20, 10, 40, 10, 40, 30, -20, 30]));
    expect(all.length).toBeGreaterThan(0);
    for (const c of all) expect(c.nz).toBeLessThan(0.5);
  });
  it('plochá střecha má žebřík, kostel, památka se jménem a věžák nic', () => {
    expect(planClimbables({ id: plain, p: house, flat: true }, probe(9)).map((c) => c.kind)).toEqual(['ladder']);
    expect(planClimbables({ id: plain, p: house, flat: false, t: 'church' }, probe(12))).toEqual([]);
    expect(planClimbables({ id: plain, p: house, flat: false, name: 'Palác' }, probe(12))).toEqual([]);
    expect(planClimbables({ id: plain, p: house, flat: true }, probe(40))).toEqual([]);
  });
  it('žebřík nevisí na průčelí do ulice a drží se u nároží mimo okna', () => {
    // ulice podél jižní (z < 0) i východní stěny
    const street = (x: number, z: number) => Math.abs(z + 8) < 3 || Math.abs(x - 22) < 3;
    const [c] = planClimbables({ id: plain, p: house, flat: true }, { ...probe(9), street });
    expect(c.nx < -0.5 || c.nz > 0.5).toBe(true);
    expect(Math.min(Math.hypot(c.x, c.z), Math.hypot(c.x, c.z - 10), Math.hypot(c.x - 14, c.z - 10))).toBeCloseTo(0.6);
    expect(planClimbables({ id: plain, p: house, flat: true }, { ...probe(9), street: () => true })).toEqual([]);
  });
  it('lešení má podlahy po dvou metrech, horní pod okapem a pod dolní se projde', () => {
    const id = idWhere((n) => shareOf(n, 1) < 0.006);
    const [c] = planClimbables({ id, p: house, flat: false }, probe(12));
    expect(c.kind).toBe('scaffold');
    expect(c.decks![c.decks!.length - 1]).toBeCloseTo(211.65);
    expect(c.decks![0] - c.ground).toBeGreaterThan(2);
    expect(c.length! % 2.5).toBe(0);
    // celé lešení leží podél zdi, ne za rohem
    const end = { x: c.x + c.nz * (c.length! - 1.25), z: c.z - c.nx * (c.length! - 1.25) };
    expect(end.x).toBeGreaterThan(-0.01); expect(end.x).toBeLessThan(14.01);
    expect(deckNear(c, c.decks![1] + 0.3)).toBe(c.decks![1]);
  });
});

describe('pohyb po žebříku', () => {
  const run = (c: Climbable, seconds: number, dt: number, move: number, fast = false, s: LadderState = beginLadder(c, c.ground)) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) s = stepLadder(s, c, dt, move, fast);
    return s;
  };
  it('výška nezávisí na snímkové frekvenci', () => {
    const at60 = run(pipe, 8, 1 / 60, 1).y, at20 = run(pipe, 8, 1 / 20, 1).y;
    expect(at20).toBeCloseTo(at60, 2);
    expect(at60 - 200.15).toBeCloseTo(8 * CLIMB_SPEED.pipe, 1);
  });
  it('nahoře přejde do výlezu a dole postaví na zem', () => {
    expect(run({ ...pipe, kind: 'ladder' }, 30, 1 / 30, 1)).toMatchObject({ phase: 'top', t: 1 });
    expect(run(pipe, 3, 1 / 30, -1).phase).toBe('ground');
  });
  it('okap unaví ruce, žebřík ne', () => {
    expect(run(pipe, 100, 1 / 30, 0).phase).toBe('slip');
    expect(run({ ...pipe, kind: 'ladder' }, 100, 1 / 30, 0)).toMatchObject({ phase: 'climb', grip: 100 });
    // nejvyšší svod se dá vylézt na jeden zátah
    expect(run({ ...pipe, top: 219 }, 62, 1 / 30, 1).phase).not.toBe('slip');
  });
  it('kamera se při úchopu neocitne mezi postavou a zdí', () => {
    for (const wall of [0, 2, 3.1, -3]) {
      expect(grabYaw(wall + 0.5, wall)).toBe(wall + 0.5);
      for (const off of [1.5, -1.5, 3, -3]) {
        const yaw = grabYaw(wall + off, wall);
        // kamera je za pohledem: kladný průmět směru pohledu ke zdi ji drží venku
        expect(Math.cos(yaw - wall)).toBeGreaterThan(0.8);
        expect(Math.sign(Math.sin(yaw - wall))).toBe(Math.sign(off));
      }
    }
  });
  it('ruce drží příčky pevně ve světě a drží se v dosahu', () => {
    for (let y = 0; y < 3; y += 0.01) {
      const p = ladderPose(y, 'ladder', 1);
      for (const [v] of [p.leftHand, p.rightHand]) { expect(v).toBeGreaterThan(1.45); expect(v).toBeLessThan(1.82); }
      for (const [v] of [p.leftFoot, p.rightFoot]) { expect(v).toBeGreaterThan(-0.05); expect(v).toBeLessThan(0.32); }
    }
    expect(ladderPose(1, 'pipe', 1).width).toBe(0);
    expect(ladderPose(1, 'ladder', 1).width).toBeUndefined();
    const a = ladderPose(1.21, 'ladder', 1).leftHand[0] + 1.21, b = ladderPose(1.4, 'ladder', 1).leftHand[0] + 1.4;
    expect(a).toBeCloseTo(b, 5);
    expect((a / RUNG) % 1).toBeCloseTo(0, 5);
  });
});
