import type { FallbackPlan } from './multiDrawFallback';

/** Nezávislé vstupy jednoho průchodu, v pořadí slotů po cullingu. */
export class InstancePlanInput {
  private n = -1;
  private readonly ids: Uint32Array;
  private readonly starts: Int32Array;
  private readonly counts: Int32Array;
  private readonly geos: Uint32Array;

  constructor(capacity: number) {
    this.ids = new Uint32Array(capacity);
    this.starts = new Int32Array(capacity);
    this.counts = new Int32Array(capacity);
    this.geos = new Uint32Array(capacity);
  }

  update(n: number, ids: Uint32Array, starts: Int32Array, counts: Int32Array, slots: readonly { geometryIndex: number }[]): boolean {
    let i = 0;
    if (this.n === n) {
      while (i < n && this.ids[i] === ids[i] && this.starts[i] === starts[i] && this.counts[i] === counts[i] &&
          this.geos[i] === slots[ids[i]].geometryIndex) i++;
      if (i === n) return false;
    }
    this.n = n;
    for (; i < n; i++) {
      this.ids[i] = ids[i]; this.starts[i] = starts[i]; this.counts[i] = counts[i];
      this.geos[i] = slots[ids[i]].geometryIndex;
    }
    return true;
  }
}

/** Stabilní skupiny slotů podle geometrie, bez třídění a bez dočasného pole pro každý plán. */
export class InstancePlanBuilder {
  private readonly heads: Int32Array;
  private readonly tails: Int32Array;
  private readonly lengths: Int32Array;
  private readonly next: Int32Array;

  constructor(capacity: number, geometries: number) {
    this.heads = new Int32Array(geometries);
    this.tails = new Int32Array(geometries);
    this.lengths = new Int32Array(geometries);
    this.next = new Int32Array(capacity);
  }

  build(n: number, ids: Uint32Array, starts: Int32Array, counts: Int32Array,
    slots: readonly { geometryIndex: number }[], draws: FallbackPlan, single: FallbackPlan,
    indirect: Uint32Array, first: number): void {
    const { heads, tails, lengths, next } = this;
    lengths.fill(0);
    let unique = 0;
    for (let i = 0; i < n; i++) {
      const g = slots[ids[i]].geometryIndex, len = lengths[g]++;
      if (len === 0) { heads[g] = i; unique++; }
      else { next[tails[g]] = i; if (len === 1) unique--; }
      tails[g] = i;
    }
    let draw = 0, s = 0, entry = 0;
    for (let g = 0; g < lengths.length; g++) {
      const len = lengths[g];
      if (!len) continue;
      let i = heads[g];
      if (len === 1 && unique >= 2) {
        single.starts[s] = starts[i]; single.counts[s++] = counts[i];
        indirect[first + g] = ids[i];
      } else {
        draws.starts[draw] = starts[i]; draws.counts[draw] = counts[i];
        draws.ids[draw] = entry; draws.instances[draw++] = len;
        for (let k = 0; k < len; k++) { indirect[entry++] = ids[i]; i = next[i]; }
      }
    }
    draws.count = draw;
    single.count = s;
  }
}
