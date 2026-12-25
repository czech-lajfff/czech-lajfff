import { describe, expect, it } from 'vitest';
import { advanceAutoLife, interruptAutoLife, type AutoCheckpoint, type AutoLimits, type AutoOpportunity } from '../../src/auto/autoLife';

const start = 1_800_000_000_000;
const opportunity = (overrides: Partial<AutoOpportunity> = {}): AutoOpportunity => ({
  id: 'walk-1', kind: 'walk', effort: 'walk', availableFromMs: start, availableUntilMs: start + 4 * 3_600_000,
  durationMs: 3_600_000, priority: 1, costCents: 250, incomeCents: 700, distanceMeters: 1_200, ...overrides,
});
const checkpoint = (overrides: Partial<AutoCheckpoint> = {}): AutoCheckpoint => ({
  atMs: start, energy: { level: 70, at: start, rest: 'awake' }, fitnessPoints: 0,
  moneyCents: 10_000, spentCents: 0, seed: 51, decision: 0, usedOpportunityIds: [], active: null,
  ...overrides,
});
const limits = (overrides: Partial<AutoLimits> = {}): AutoLimits => ({
  allowedKinds: ['sleep', 'work', 'meal', 'walk', 'transit', 'leisure'],
  maxTransactionCents: 2_000, maxSpendCents: 5_000, protectedBalanceCents: 1_000,
  ...overrides,
});

function joinedBlocks(...results: ReturnType<typeof advanceAutoLife>[]) {
  const byId = new Map<string, ReturnType<typeof advanceAutoLife>['blocks'][number]>();
  for (const result of results) for (const block of result.blocks) {
    const old = byId.get(block.id);
    if (old) {
      old.fromMs = Math.min(old.fromMs, block.fromMs);
      old.toMs = Math.max(old.toMs, block.toMs);
      old.complete ||= block.complete;
      old.distanceMeters += block.distanceMeters;
    } else byId.set(block.id, { ...block });
  }
  return [...byId.values()].sort((a, b) => a.fromMs - b.fromMs);
}

describe('advanceAutoLife', () => {
  it('uses the same seeded tie-break regardless of input order', () => {
    const options = [opportunity({ id: 'walk-a', priority: 2 }), opportunity({ id: 'walk-b', priority: 2 })];
    const a = advanceAutoLife(checkpoint(), start + 1_000, options, limits());
    const b = advanceAutoLife(checkpoint(), start + 1_000, [...options].reverse(), limits());
    expect(a.events[0]).toEqual(b.events[0]);
    expect(a.events[0]?.activity).toMatch('walk');
    expect(a.checkpoint.active?.opportunity.id).toBe(b.checkpoint.active?.opportunity.id);
  });

  it('fails closed on duplicate fact IDs instead of making an order-dependent choice', () => {
    const source = checkpoint();
    const result = advanceAutoLife(source, start + 1_000,
      [opportunity({ id: 'same', kind: 'meal' }), opportunity({ id: 'same', kind: 'walk' })], limits());
    expect(result.limited).toBe(true);
    expect(result.checkpoint).toEqual(source);
    expect(result.events).toEqual([]);
  });

  it('splits a block at an arbitrary checkpoint without duplicate cost or income', () => {
    const facts = [opportunity()];
    const whole = advanceAutoLife(checkpoint(), start + 2 * 3_600_000, facts, limits());
    const half = advanceAutoLife(checkpoint(), start + 30 * 60_000, facts, limits());
    expect(half.checkpoint.moneyCents).toBe(9_750);
    expect(half.checkpoint.energy.level).toBeCloseTo(65);
    expect(half.events.map(e => e.kind)).toEqual(['started']);
    const resumed = advanceAutoLife(half.checkpoint, start + 2 * 3_600_000, facts, limits());
    expect(resumed.checkpoint).toEqual(whole.checkpoint);
    expect([...half.events, ...resumed.events]).toEqual(whole.events);
    expect(joinedBlocks(half, resumed)).toEqual(whole.blocks);
    expect(resumed.checkpoint.moneyCents).toBe(10_450);
    expect(resumed.checkpoint.spentCents).toBe(250);
    expect(resumed.checkpoint.energy.level).toBeCloseTo(53.75);
    expect(resumed.events.map(e => [e.id, e.kind, e.deltaMoneyCents])).toEqual([
      [`${half.checkpoint.active!.id}:complete`, 'completed', 700],
    ]);
  });

  it('keeps money above the protected reserve and never starts a disallowed activity', () => {
    const result = advanceAutoLife(checkpoint({ moneyCents: 1_100 }), start + 20_000,
      [opportunity({ costCents: 200 }), opportunity({ id: 'work', kind: 'work', costCents: 0 })],
      limits({ allowedKinds: ['meal'] }));
    expect(result.events).toEqual([]);
    expect(result.checkpoint.moneyCents).toBe(1_100);
    expect(result.checkpoint.active).toBeNull();
    expect(result.blocks[0]?.kind).toBe('wait');
  });

  it('waits for a future availability boundary using awake energy once', () => {
    const late = opportunity({ availableFromMs: start + 30 * 60_000, availableUntilMs: start + 2 * 3_600_000 });
    const result = advanceAutoLife(checkpoint(), start + 40 * 60_000, [late], limits());
    expect(result.blocks.map(b => [b.kind, b.fromMs, b.toMs])).toEqual([
      ['wait', start, start + 30 * 60_000], ['walk', start + 30 * 60_000, start + 40 * 60_000],
    ]);
    expect(result.checkpoint.energy.level).toBeCloseTo(65.2083333333);
  });

  it('treats the checkpoint cursor as authoritative for energy elapsed time', () => {
    const result = advanceAutoLife(checkpoint({ energy: { level: 70, at: start - 3_600_000, rest: 'awake' } }),
      start + 3_600_000, [opportunity()], limits());
    expect(result.checkpoint.energy.level).toBeCloseTo(60);
    expect(result.checkpoint.energy.at).toBe(start + 3_600_000);
  });

  it('applies an activity energy effect once, only when the activity completes', () => {
    const meal = opportunity({ id: 'breakfast', kind: 'meal', effort: 'awake', durationMs: 30 * 60_000,
      availableUntilMs: start + 60 * 60_000, costCents: 0, incomeCents: 0, distanceMeters: 0, energyDelta: 5 });
    const half = advanceAutoLife(checkpoint({ energy: { level: 40, at: start, rest: 'awake' } }),
      start + 15 * 60_000, [meal], limits());
    expect(half.checkpoint.energy.level).toBeCloseTo(38.4375);
    expect(half.events[0]?.deltaEnergy).toBe(0);
    const done = advanceAutoLife(half.checkpoint, start + 30 * 60_000, [meal], limits());
    expect(done.checkpoint.energy.level).toBeCloseTo(41.875);
    expect(done.events).toMatchObject([{ kind: 'completed', deltaEnergy: 5 }]);
  });

  it('can interrupt an in-progress block at the cursor without refunding a confirmed start', () => {
    const active = advanceAutoLife(checkpoint(), start + 20 * 60_000, [opportunity()], limits()).checkpoint;
    const stopped = interruptAutoLife(active);
    expect(stopped.checkpoint.active).toBeNull();
    expect(stopped.checkpoint.usedOpportunityIds).toEqual(['walk-1']);
    expect(stopped.checkpoint.energy).toMatchObject({ at: start + 20 * 60_000, rest: 'awake' });
    expect(stopped.event).toMatchObject({ kind: 'interrupted', activity: 'walk', atMs: start + 20 * 60_000, deltaMoneyCents: 0 });
  });

  it('stops cleanly at the configured work bound and ignores backward time', () => {
    const many = [opportunity({ id: 'a', durationMs: 1_000 }), opportunity({ id: 'b', durationMs: 1_000 })];
    const result = advanceAutoLife(checkpoint(), start + 5_000, many, limits({ maxBlocks: 1 }));
    expect(result.limited).toBe(true);
    expect(result.checkpoint.atMs).toBe(start + 1_000);
    const backwards = advanceAutoLife(result.checkpoint, start, many, limits());
    expect(backwards.checkpoint).toEqual(result.checkpoint);
    expect(backwards.events).toEqual([]);
  });
});
