import type { FarSlot, NearRange } from './buildingGeometry';

/** Neměnný zdroj jen pro příponu indexu. Do GPU se při překročení hranice
 * vzdálenosti přepíší pouze indexy viditelných detailů, nikoli celý kvadrant. */
export class NearFacadeIndex {
  readonly start: number;
  private source: Uint32Array | Uint16Array;
  private shown: Uint8Array;
  count = 0;
  constructor(private ranges: NearRange[], index: Uint32Array | Uint16Array) {
    this.start = ranges[0].start;
    this.source = index.slice(this.start);
    this.shown = new Uint8Array(ranges.length);
  }
  select(cam: { x: number; y: number; z: number }, radius: number, index: { set(a: ArrayLike<number>, at: number): void }, ultra = false): boolean {
    let changed = false;
    for (let i = 0; i < this.ranges.length; i++) {
      const r = this.ranges[i];
      const show = Number((r.ultra ?? ultra) === ultra && (r.x - cam.x) ** 2 + (r.y - cam.y) ** 2 + (r.z - cam.z) ** 2 < radius * radius);
      if (show !== this.shown[i]) { changed = true; this.shown[i] = show; }
    }
    if (!changed) return false;
    let n = 0;
    for (let i = 0; i < this.ranges.length; i++) if (this.shown[i]) {
      const r = this.ranges[i], off = r.start - this.start;
      index.set(this.source.subarray(off, off + r.count), this.start + n);
      n += r.count;
    }
    this.count = n;
    return true;
  }
}

/**
 * Jednoduché podoby portálů do dálky. Leží přímo v pásech těla domů, takže se ořezávají podle záběru s okolními domy a nic nestojí
 * navíc. V dosahu detailů je nahradí podoba zblízka: jejich trojice se přepíšou prázdnými.
 */
export class FarSlotIndex {
  private source: { at: number; tris: Uint32Array | Uint16Array }[][];
  private shown: Uint8Array;
  constructor(private slots: readonly FarSlot[], index: Uint32Array | Uint16Array) {
    this.source = slots.map((s) => s.runs.map(([at, count]) => ({ at, tris: index.slice(at, at + count) })));
    this.shown = new Uint8Array(slots.length).fill(1);
  }
  /** `close` = kreslí se i podoby zblízka; vrací, zda se index změnil */
  select(cam: { x: number; y: number; z: number }, radius: number, index: Uint32Array | Uint16Array, close: boolean): boolean {
    let changed = false;
    this.slots.forEach((s, i) => {
      const show = Number(!(close && (s.x - cam.x) ** 2 + (s.y - cam.y) ** 2 + (s.z - cam.z) ** 2 < radius * radius));
      if (show === this.shown[i]) return;
      this.shown[i] = show;
      changed = true;
      for (const { at, tris } of this.source[i]) if (show) index.set(tris, at); else index.fill(tris[0], at, at + tris.length);
    });
    return changed;
  }
  /** úseky indexu, které se mění [začátek, počet] */
  get runs(): [number, number][] { return this.slots.flatMap((s) => s.runs); }
}
