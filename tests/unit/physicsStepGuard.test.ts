import { describe, expect, it } from 'vitest';
import { PHYSICS_STEP, PhysicsWorld, type RWorld } from '../../src/physics/PhysicsWorld';
import { PhysicsProps } from '../../src/physics/PhysicsProps';

describe('PhysicsWorld.step ochrana před NaN a záporným dt', () => {
  it('po NaN nebo záporném kroku se akumulátor nerozbije a simulace běží dál', () => {
    let steps = 0;
    const pw = new PhysicsWorld(() => true);
    pw.world = { step: () => { steps++; } } as unknown as RWorld;
    expect(pw.step(NaN)).toBe(0);
    expect(pw.step(-1)).toBe(0);
    expect(pw.step(0)).toBe(0);
    expect(pw.step(PHYSICS_STEP)).toBe(1);
    expect(steps).toBe(1);
  });
});

describe('PhysicsProps.transferOwner ochrana před indexOf === -1', () => {
  it('chybějící předmět ve staré dlaždici nesmaže jiný předmět na konci pole', () => {
    const other = { tile: '0,0' };
    const q = { tile: '0,0', x: 600, z: 10 };
    const oldArr = [other];
    const nextArr: unknown[] = [];
    const fake = {
      ctx: { world: { manifest: { tileSize: 500 } } },
      awaitingTile: new Set(),
      byTile: new Map<string, unknown[]>([['0,0', oldArr], ['1,0', nextArr]]),
    };
    (PhysicsProps.prototype as unknown as { transferOwner(this: typeof fake, p: typeof q): void }).transferOwner.call(fake, q);
    expect(oldArr).toEqual([other]);
    expect(nextArr).toEqual([q]);
    expect(q.tile).toBe('1,0');
  });
});
