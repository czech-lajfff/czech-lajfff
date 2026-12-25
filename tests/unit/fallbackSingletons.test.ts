import { describe, expect, it } from 'vitest';
import { InstancePlanBuilder, InstancePlanInput } from '../../src/core/fallbackInstancePlan';
import { compactPlan, newPlan } from '../../src/core/multiDrawFallback';

const starts = Int32Array.of(48, 0, 60, 0, 24, 24);
const counts = Int32Array.of(3, 6, 3, 6, 6, 6);
const ids = Uint32Array.of(3, 1, 0, 8, 9, 2);
const slots = [3, 0, 1, 2, 0, 0, 0, 0, 0, 1].map(geometryIndex => ({ geometryIndex }));

describe('zhuštění geometrií s vlastními daty instance', () => {
  it('ponechá opakování instancovaná a mapuje vrcholy unikátů na správné instance', () => {
    const plan = newPlan(6), single = newPlan(4), lookup = new Uint32Array(14);
    new InstancePlanBuilder(6, 4).build(6, ids, starts, counts, slots, plan, single, lookup, 10);
    expect(plan.count).toBe(2);
    expect([...plan.ids.subarray(0, 2)]).toEqual([0, 2]);
    expect([...plan.instances.subarray(0, 2)]).toEqual([2, 2]);
    expect([...lookup.subarray(0, 4)]).toEqual([1, 8, 9, 2]);
    expect([...lookup.subarray(12)]).toEqual([3, 0]);
    expect([...single.starts.subarray(0, single.count)]).toEqual([48, 60]);
  });

  it('nevyjme jediný unikát a při prázdném vstupu nezůstane stará skupina', () => {
    const plan = newPlan(6), single = newPlan(4), lookup = new Uint32Array(14);
    const builder = new InstancePlanBuilder(6, 4);
    builder.build(2, ids, starts, counts, slots, plan, single, lookup, 10);
    expect(single.count).toBe(2);
    expect(plan.count).toBe(0);
    builder.build(1, ids, starts, counts, slots, plan, single, lookup, 10);
    expect(single.count).toBe(0);
    expect(plan.count).toBe(1);
    expect(lookup[0]).toBe(3);
    builder.build(0, ids, starts, counts, slots, plan, single, lookup, 10);
    expect(plan.count).toBe(0);
    expect(single.count).toBe(0);
  });

  it('cache rozlišuje viditelnost, rozsah i mapu slotů mezi dvěma průchody', () => {
    const main = new InstancePlanInput(6), shadow = new InstancePlanInput(6);
    const raw = ids.slice(), ranges = starts.slice();
    const localSlots = slots.map(slot => ({ ...slot }));
    expect(main.update(6, raw, ranges, counts, localSlots)).toBe(true);
    expect(shadow.update(4, raw, ranges, counts, localSlots)).toBe(true);
    expect(main.update(6, raw, ranges, counts, localSlots)).toBe(false);
    raw[5] = 4;
    expect(main.update(6, raw, ranges, counts, localSlots)).toBe(true);
    expect(shadow.update(4, raw, ranges, counts, localSlots)).toBe(false);
    localSlots[3].geometryIndex = 0;
    expect(shadow.update(4, raw, ranges, counts, localSlots)).toBe(true);
    ranges[0] = 32;
    expect(shadow.update(4, raw, ranges, counts, localSlots)).toBe(true);
    expect(shadow.update(0, raw, ranges, counts, localSlots)).toBe(true);
    expect(shadow.update(0, raw, ranges, counts, localSlots)).toBe(false);
  });
});

describe('hranice složeného indexu', () => {
  it.each([
    { ArrayType: Uint16Array, hi: 65_534, wrongType: Uint32Array },
    { ArrayType: Uint32Array, hi: 0xffff_fffe, wrongType: Uint16Array },
  ])('zachová vrcholové indexy až po $hi a nepřepíše je užší typ', ({ ArrayType, hi, wrongType }) => {
    const bpe = ArrayType.BYTES_PER_ELEMENT;
    const plan = newPlan(2);
    plan.count = 2;
    plan.starts.set([3 * bpe, 9 * bpe]);
    plan.counts.fill(3);
    plan.instances.fill(1);
    const index = new ArrayType([0, 0, 0, hi - 2, hi - 1, hi, 0, 0, 0, 3, 5, 6]);
    const wrong = new wrongType(6);
    const c = compactPlan(plan, index, bpe, () => true, wrong)!;
    expect(c.data).toBeInstanceOf(ArrayType);
    expect(c.data).not.toBe(wrong);
    expect([...c.data.subarray(0, c.count)]).toEqual([hi - 2, hi - 1, hi, 3, 5, 6]);
  });
});
