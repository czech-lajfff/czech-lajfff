import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { RoadGraph } from '../../src/roads/RoadGraph';
import type { Ped } from '../../src/city/Pedestrians';
import { PedHazards, pedHazardMemory } from '../../src/city/PedHazards';
import { roadHazard } from '../../src/city/pedHazard';
import { STATE } from '../../src/people/rig';

function setup(wall = false, secondaryRoad = false) {
  const collision = {
    rayDistance: vi.fn((x: number, z: number, x1: number, z1: number) => Math.hypot(x1 - x, z1 - z)),
    groundAt: () => ({ y: 0, water: false }), feetAt: () => 0,
    resolve: (x: number) => ({ hit: wall && x > 0.9 && x < 1.65 }),
  };
  const graph = {
    d: { edges: { flags: [1], way: [0] }, ways: { w: [2] } },
    edgesNear: () => secondaryRoad ? [0] : [],
    forEachSeg: (_e: number, add: (ax: number, az: number, bx: number, bz: number) => void) => add(2.4, 0, 2.4, 20),
  } as unknown as RoadGraph;
  const ped = { x: 0.6, y: 0, z: 10, h: 0, vx: 0, vz: 0, path: { bridge: false }, hazard: pedHazardMemory() } as Ped;
  const hazard = new PedHazards({ collision } as unknown as GameCtx);
  const step = (t: number, car = roadHazard(0, 0, 0, 0, 10, 2, 0.9)) => {
    hazard.prepare(car, null);
    return hazard.step(ped, 0.1, t, car, null, false, graph, () => {});
  };
  return { ped, step, collision };
}

describe('bezpečnost úkroku', () => {
  it('ani se nedotazuje na kolizi, pokud je chodec mimo dosah', () => {
    const { ped, step, collision } = setup();
    expect(step(0, roadHazard(200, 0, 0, 0, 10, 2, 0.9))).toBe(false);
    expect(ped.hazard.active).toBe(false);
    expect(collision.rayDistance).not.toHaveBeenCalled();
  });

  it('změní čekání na úkrok, pokud vozidlo stočí přímo na chodce', () => {
    const { ped, step } = setup();
    ped.x = 2.5;
    ped.vx = -1.3;
    expect(step(0)).toBe(true);
    expect(ped.x).toBe(2.5);
    expect(step(0.1, roadHazard(2, 0, 0, 0, 10, 2, 0.9))).toBe(true);
    expect(ped.x).toBeGreaterThan(2.5);
  });

  it('ověřuje i cestu k cíli, neprojde úzkou zdí', () => {
    const { ped, step } = setup(true);
    expect(step(0)).toBe(true);
    expect(ped.x).toBe(0.6);
    expect(ped.state).toBe(STATE.STAND);
  });

  it('nevstoupí na sousední vozovku', () => {
    const { ped, step } = setup(false, true);
    expect(step(0)).toBe(true);
    expect(ped.x).toBe(0.6);
  });

  it('ustoupí volnou stranou a nevrátí se pod zastavený vůz', () => {
    const { ped, step } = setup();
    expect(step(0)).toBe(true);
    expect(ped.x).toBeGreaterThan(0.6);
    expect(ped.state).toBe(STATE.RUN);
    const parked = roadHazard(0, 0, 10, 0, 0, 2, 0.9);
    for (let t = 0.1; t < 2; t += 0.1) step(t, parked);
    expect(ped.x).toBeCloseTo(1.7);
    const gone = roadHazard(0, 0, 25, 0, 10, 2, 0.9);
    for (let t = 2; t < 4; t += 0.1) step(t, gone);
    expect(ped.x).toBeCloseTo(0.6);
    expect(ped.hazard.active).toBe(false);
  });

  it('při úkroku přes obrubník, vestoje i při návratu jsou podrážky na nakresleném povrchu', () => {
    const { ped, step, collision } = setup();
    // vozovka je nakreslená 4 cm a chodník 12 cm nad výškou z kolizí
    const footLift = (x: number) => x > 1 ? 0.12 : 0.04;
    Object.assign(collision, { footLift });
    ped.y = 0.04;
    let kerbs = 0, stood = 0, before = ped.x;
    const check = () => {
      expect(Math.abs(ped.y - footLift(ped.x)), `x ${ped.x}`).toBeLessThanOrEqual(0.02);
      if ((before > 1) !== (ped.x > 1)) kerbs++;
      if (ped.x > 1 && ped.vx === 0) stood++;
      before = ped.x;
    };
    step(0); check();
    for (let t = 0.1; t < 2; t += 0.1) { step(t, roadHazard(0, 0, 10, 0, 0, 2, 0.9)); check(); }
    for (let t = 2; t < 4; t += 0.1) { step(t, roadHazard(0, 0, 25, 0, 10, 2, 0.9)); check(); }
    expect(kerbs).toBe(2);
    expect(stood).toBeGreaterThan(5);
  });

  it('před hráčem uhne po bezpečné trase a při kontaktu zakolísá bez průchodu zdí', () => {
    const { ped, collision } = setup();
    const hazard = new PedHazards({ collision } as unknown as GameCtx);
    const graph = {
      d: { edges: { flags: [], way: [] }, ways: { w: [] } },
      edgesNear: () => [],
      forEachSeg: () => {},
    } as unknown as RoadGraph;
    ped.x = 0.6; ped.z = 10; ped.y = 0;
    const dodge = hazard.reactToPlayer(ped, 0.1, 0, { x: 0.6, y: 0, z: 8, vx: 0, vz: 2.4 }, graph, () => {});
    expect(dodge).toBe(true);
    expect(ped.hazard.playerDodgeActive).toBe(true);
    expect(ped.x).toBe(0.6);
    hazard.reactToPlayer(ped, 0.1, 0.25, { x: 0.6, y: 0, z: 8.6, vx: 0, vz: 2.4 }, graph, () => {});
    expect(ped.x).toBeGreaterThan(0.6);

    const blocked = setup(true);
    const blockedHazard = new PedHazards({ collision: blocked.collision } as unknown as GameCtx);
    blocked.ped.x = 0.6; blocked.ped.z = 10; blocked.ped.vx = blocked.ped.vz = 0;
    const hit = blockedHazard.reactToPlayer(blocked.ped, 0.1, 2, { x: 0, y: 0, z: 10, vx: 4, vz: 0 }, graph, () => {});
    expect(hit).toBe(true);
    expect(blocked.ped.state).toBe(STATE.STUMBLE);
    expect(blocked.ped.x).toBeGreaterThan(0.6);
    expect(blocked.ped.x).toBeLessThanOrEqual(0.9);
  });

  it('silný přímý kontakt srazí chodce i mimo běžnou reakci na trase a nastaví ochrannou prodlevu', () => {
    const { ped, collision } = setup();
    const hazard = new PedHazards({ collision } as unknown as GameCtx);
    const onKnockdown = vi.fn(() => true);
    hazard.onKnockdown = onKnockdown;
    ped.x = 0.6; ped.y = 0; ped.z = 10;
    const player = { x: 0.6, y: 0, z: 9.35, vx: 0, vz: 6.2 };
    expect(hazard.knockDownOnContact(ped, 0, player)).toBe(true);
    expect(onKnockdown).toHaveBeenCalledWith(ped, 0, 1, 6.2);
    expect(ped.hazard.playerCooldown).toBe(3);
    expect(hazard.knockDownOnContact(ped, 1, player)).toBe(false);
  });
});
