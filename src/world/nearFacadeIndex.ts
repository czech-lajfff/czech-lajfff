import type { FarSlot, NearRange } from './buildingGeometry';

/** Neměnný zdroj jen pro příponu indexu. Do GPU se při překročení hranice
 * vzdálenosti přepíší pouze indexy viditelných detailů, nikoli celý kvadrant. */
export class NearFacadeIndex {
  readonly start: number;
  readonly fading: NearRange[];
  private source: Uint32Array | Uint16Array;
  private readonly cornices: number;
  private fixedCount = 0;
  private shown: Uint8Array;
  count = 0;
  shadowCount = 0;
  cast = false;
  constructor(private ranges: NearRange[], index: Uint32Array | Uint16Array, detailStart = ranges[0].start) {
    this.fading = ranges.filter(r => r.fade);
    // Jen u kvadrantu s přiblížením lze zobrazit příponu i mimo dosah
    // pevných říms. V tom případě je při skládání indexu přeskočíme.
    this.start = this.fading.length ? detailStart : ranges[0].start;
    this.cornices = ranges[0].start - this.start;
    this.source = index.slice(this.start);
    this.shown = new Uint8Array(ranges.length);
  }
  select(cam: { x: number; y: number; z: number }, radius: number, index: { set(a: ArrayLike<number>, at: number): void }, ultra = false, zoomRadius = radius, close = true): boolean {
    const fixed = close ? this.cornices : 0;
    let changed = this.fixedCount !== fixed;
    this.fixedCount = fixed;
    for (let i = 0; i < this.ranges.length; i++) {
      const r = this.ranges[i];
      const limit = r.fade ? zoomRadius : radius;
      const show = Number((r.ultra ?? ultra) === ultra && (r.x - cam.x) ** 2 + (r.y - cam.y) ** 2 + (r.z - cam.z) ** 2 < limit * limit);
      if (show !== this.shown[i]) { changed = true; this.shown[i] = show; }
    }
    if (!changed) return false;
    // Stínový průchod může prodloužit rozsah těla jedině o souvislý úsek.
    let n = 0;
    if (this.fading.length) for (let i = 0; i < this.ranges.length; i++) {
      const r = this.ranges[i];
      if (!this.shown[i] || !r.fade || !r.shadowCount) continue;
      const off = r.start - this.start;
      index.set(this.source.subarray(off, off + r.shadowCount), this.start + n);
      n += r.shadowCount;
    }
    this.shadowCount = n;
    if (fixed) index.set(this.source.subarray(0, fixed), this.start + n);
    n += fixed;
    for (let i = 0; i < this.ranges.length; i++) if (this.shown[i]) {
      const r = this.ranges[i], off = r.start - this.start;
      const skip = r.fade ? r.shadowCount ?? 0 : 0;
      index.set(this.source.subarray(off + skip, off + r.count), this.start + n);
      n += r.count - skip;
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
