import type { Rect } from './groundPaint';

export const GROUND_MATERIAL = {
  none: 0, ground: 1, path: 2, sett: 3, paving: 4, mosaic: 5, asphalt: 6, concrete: 7, unpaved: 8, shoulder: 9,
  /** kreslí se jako none; Ultra podle něj pozná rozmazaný okraj záhonu (groundPatch.ts) */
  bed: 10,
  /** umělý trávník i s čárami hřiště; základní shader ho kreslí jako none, Ultra mu dá vlákna */
  turf: 11,
} as const;

export const MATERIAL_EDGE_BIT = 0x80;
/** dolní čtyři bity jsou číslo materiálu */
export const MATERIAL_ID = 0x0f;
/** Bity 4–6: kolik krajnímu bodu do plného krytí chybí, po čtrnáctinách. Většinu bodu má vždy jeho materiál. */
export const MATERIAL_GAP_SHIFT = 4;
export const MATERIAL_GAP_STEPS = 14;

/** Řádek masky se zkouší ve čtyřech výškách, vodorovně je krytí přesné. Hranice se odchýlí nejvýš o 0,22 bodu (osm výšek: 0,15, ale o 70 ms déle). */
const SUBROWS = 4;

/** Tyhle materiály nemění dlažbu z mapy, zakryjí jen neoznačenou zem a stezky. */
const isSoft = (material: number): boolean => material === GROUND_MATERIAL.path || material === GROUND_MATERIAL.shoulder;

/** Skutečná čísla materiálů v centrech texelů, se stejnou projekcí jako barevná textura terénu. */
export class GroundMaterialMask {
  readonly data: Uint8Array;
  private readonly sx: number;
  private readonly sz: number;
  /** pracovní pole: krytí jednoho řádku, začátek a počet průsečíků v dílčích řádcích a jejich polohy */
  private readonly line: Float64Array;
  private readonly start: Int32Array;
  private readonly count: Int32Array;
  private cross = new Float64Array(1024);

  constructor(private readonly rect: Rect, readonly px: number) {
    this.data = new Uint8Array(px * px).fill(GROUND_MATERIAL.ground);
    this.line = new Float64Array(px + 2);
    this.start = new Int32Array(px * SUBROWS);
    this.count = new Int32Array(px * SUBROWS);
    this.sx = px / (rect.maxX - rect.minX);
    this.sz = px / (rect.maxZ - rect.minZ);
  }

  /** Zapíše materiál s krytím 0–1; menšinový podíl jen ubere bodu, který už svůj materiál má. */
  private put(i: number, share: number, material: number, soft: boolean): void {
    const stored = this.data[i], current = stored & MATERIAL_ID;
    // Neoznačená stezka zakreslená přes kamenné náměstí nemění jeho materiál.
    if (soft && current !== GROUND_MATERIAL.ground && current !== GROUND_MATERIAL.path && current !== material) return;
    const gap = Math.round((1 - share) * MATERIAL_GAP_STEPS), old = stored >> MATERIAL_GAP_SHIFT, most = MATERIAL_GAP_STEPS / 2;
    // díly téže plochy se překrývají, platí proto lepší krytí, ne součet
    if (current === material) { if (gap < old) this.data[i] = material | gap << MATERIAL_GAP_SHIFT; }
    else if (share >= 0.5) this.data[i] = material | Math.min(gap, most) << MATERIAL_GAP_SHIFT;
    else this.data[i] = current | Math.max(old, Math.min(MATERIAL_GAP_STEPS - gap, most)) << MATERIAL_GAP_SHIFT;
  }

  /** Even-odd: vnější polygon i vnitřní prstence se společně protínají s řádky masky. */
  polygon(outline: ArrayLike<number>, holes: readonly ArrayLike<number>[], material: number, soft = isSoft(material)): void {
    const { rect, sx, count } = this, sz = this.sz * SUBROWS, most = this.px * SUBROWS;
    let top = most, bottom = 0, total = 0;
    // dvakrát totéž: nejdřív počet průsečíků v každém dílčím řádku, potom jejich polohy
    for (let pass = 0; pass < 2; pass++) {
      for (let h = -1; h < holes.length; h++) {
        const ring = h < 0 ? outline : holes[h];
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const a = (ring[j + 1] - rect.minZ) * sz, b = (ring[i + 1] - rect.minZ) * sz;
          if (a === b) continue;
          const from = Math.max(0, Math.ceil(Math.min(a, b) - 0.5)), to = Math.min(most, Math.ceil(Math.max(a, b) - 0.5));
          if (to <= from) continue;
          if (pass === 0) {
            top = Math.min(top, from); bottom = Math.max(bottom, to); total += to - from;
            for (let row = from; row < to; row++) count[row]++;
          } else {
            const x = (ring[j] - rect.minX) * sx, slope = (ring[i] - ring[j]) * sx / (b - a);
            // vkládání do seřazeného seznamu: průsečíků v řádku bývá pár
            for (let row = from; row < to; row++) {
              const crossing = x + (row + 0.5 - a) * slope;
              let k = this.start[row] + count[row]++;
              for (; k > this.start[row] && this.cross[k - 1] > crossing; k--) this.cross[k] = this.cross[k - 1];
              this.cross[k] = crossing;
            }
          }
        }
      }
      if (pass > 0 || !total) break;
      if (this.cross.length < total) this.cross = new Float64Array(total * 2);
      for (let row = top, at = 0; row < bottom; row++) { this.start[row] = at; at += count[row]; count[row] = 0; }
    }
    this.fill(top, bottom, material, soft);
  }

  /** dílčí řádky `top` ≤ r < `bottom`: vnitřek úseku zapíše najednou, krytí počítá jen na jeho krajích */
  private fill(top: number, bottom: number, material: number, soft: boolean): void {
    const { px, start, count, cross } = this;
    for (let row = Math.floor(top / SUBROWS); row * SUBROWS < bottom; row++) {
      const first = row * SUBROWS;
      let from = 0, to = px;
      for (let r = first; r < first + SUBROWS; r++) {
        if (count[r] !== 2) { to = 0; break; }
        from = Math.max(from, Math.ceil(cross[start[r]])); to = Math.min(to, Math.floor(cross[start[r] + 1]));
      }
      if (to > from) {
        const at = row * px;
        if (!soft) this.data.fill(material, at + from, at + to);
        else for (let x = from; x < to; x++) this.put(at + x, 1, material, soft);
        this.blend(row, 0, from, material, soft);
        this.blend(row, to, px, material, soft);
      } else this.blend(row, 0, px, material, soft);
      for (let r = first; r < first + SUBROWS; r++) count[r] = 0;
    }
  }

  /** body `from` ≤ x < `to` jednoho řádku podle krytí sečteného z dílčích řádků */
  private blend(row: number, from: number, to: number, material: number, soft: boolean): void {
    const { line, start, count, cross } = this;
    let first = to, last = from - 1;
    for (let r = row * SUBROWS; r < (row + 1) * SUBROWS; r++) for (let i = start[r], end = i + count[r]; i + 1 < end; i += 2) {
      const x0 = Math.max(from, cross[i]), x1 = Math.min(to, cross[i + 1]);
      if (x1 <= x0) continue;
      // přírůstky krytí: součet zleva dá v každém bodě délku úseku, který v něm leží
      const a = Math.floor(x0), b = Math.floor(x1), fa = x0 - a, fb = x1 - b;
      line[a] += 1 - fa; line[a + 1] += fa;
      line[b] -= 1 - fb; line[b + 1] -= fb;
      first = Math.min(first, a); last = Math.max(last, b);
    }
    let sum = 0;
    for (let x = first; x <= last + 1; x++) {
      sum += line[x]; line[x] = 0;
      const share = sum / SUBROWS;
      if (x < to && share > 0.03) this.put(row * this.px + x, Math.min(1, share), material, soft);
    }
  }

  /** Úsečky s oblými spoji pro malované stezky a silnice; `soft` = jen přes neoznačenou zem a stezky. */
  stroke(points: ArrayLike<number>, width: number, material: number, round = true, soft = isSoft(material)): void {
    const radius = Math.max(width, 1 / this.sx) / 2;
    for (let i = 2; i < points.length; i += 2) {
      const ax = points[i - 2], az = points[i - 1], bx = points[i], bz = points[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length === 0) continue;
      const dx = (bz - az) / length * radius, dz = (ax - bx) / length * radius;
      this.polygon([ax - dx, az - dz, ax + dx, az + dz, bx + dx, bz + dz, bx - dx, bz - dz], [], material, soft);
    }
    for (let i = round ? 0 : 2; i < points.length - (round ? 0 : 2); i += 2) {
      const x = (points[i] - this.rect.minX) * this.sx, z = (points[i + 1] - this.rect.minZ) * this.sz;
      const rz = radius * this.sz, rx = radius * this.sx;
      const top = Math.max(0, Math.ceil((z - rz) * SUBROWS - 0.5)), bottom = Math.min(this.px * SUBROWS, Math.ceil((z + rz) * SUBROWS - 0.5));
      if (bottom <= top) continue;
      if (this.cross.length < 2 * (bottom - top)) this.cross = new Float64Array(4 * (bottom - top));
      for (let row = top; row < bottom; row++) {
        const offset = ((row + 0.5) / SUBROWS - z) / rz;
        const half = rx * Math.sqrt(Math.max(0, 1 - offset * offset));
        const k = this.start[row] = 2 * (row - top);
        this.count[row] = 2; this.cross[k] = x - half; this.cross[k + 1] = x + half;
      }
      this.fill(top, bottom, material, soft);
    }
  }

  /** Shader hledá sousedy jen v texelech na styku materiálů. */
  markEdges(): void {
    const { data, px } = this, id = MATERIAL_ID;
    for (let z = 1; z < px - 1; z++) for (let x = 1; x < px - 1; x++) {
      const i = z * px + x, current = data[i] & id;
      if ((data[i - 1] & id) !== current || (data[i + 1] & id) !== current
        || (data[i - px] & id) !== current || (data[i + px] & id) !== current) {
        data[i] |= MATERIAL_EDGE_BIT;
      }
    }
  }

}
