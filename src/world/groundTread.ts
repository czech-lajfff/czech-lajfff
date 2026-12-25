// Kudy se ve sněhu chodí (úroveň Ultra): pěší cesty z OSM a pulty stánků nejblíž kameře, předané shaderu země jako uniformy.
// Terén je v noci na hranici 16 textur, proto úsečky a ne mapa.
import { DataTexture, Vector4, type Texture } from 'three';
import type { RoadRec } from '../data/types';

/** sníh terénu mimo Ultra; v Ultra ho groundPatch.ts vymění */
export const TERRAIN_SNOW = '#define GROUND_SNOW(base, mask, cover) mask = mix(mask, cover * (0.03 + nMid.r * 0.06), dw * paintedPath)';
export const TREAD_MAX = 24, SLUSH_MAX = 16;
const FOOT = new Set(['footway', 'pedestrian', 'path', 'living_street']);
/** dál od kamery už vyšlapaný pás nerozeznáš; přepočet po tolika metrech pohybu */
const REACH = 90, MOVE = 4;

export const treadUniforms = {
  uTread: { value: Array.from({ length: TREAD_MAX }, () => new Vector4()) }, uTreadN: { value: 0 },
  /** bit i = úsečka i vede parkem nebo lesem */
  uTreadGreen: { value: 0 },
  uSlush: { value: Array.from({ length: SLUSH_MAX }, () => new Vector4()) }, uSlushN: { value: 0 },
};
/** mapa stop kolem hráče (ultra/printMap.ts): textura a okno (střed x, z, 1/hrana, zapnuto); mimo Ultra musí zůstat vypnuté, `new Vector4()` má w = 1 */
export const printUniforms = { uPrints: { value: new DataTexture(new Uint8Array(4), 1, 1) as Texture }, uPrintAt: { value: new Vector4(0, 0, 0, 0) } };
printUniforms.uPrints.value.needsUpdate = true;
/** konce a příznak cesty v zeleni */
type Seg = readonly [number, number, number, number, 1?];
export interface Stall { x: number; z: number; heading: number }

/** nejbližších `max` úseček; `d` = vzdálenost bodu od úsečky */
export function nearestSegments(segs: Iterable<Seg>, x: number, z: number, max: number, reach = REACH): Seg[] {
  const found: { s: Seg; d: number }[] = [];
  for (const s of segs) {
    const ex = s[2] - s[0], ez = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * ex + (z - s[1]) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
    const d = Math.hypot(x - s[0] - ex * t, z - s[1] - ez * t);
    if (d < reach) found.push({ s, d });
  }
  return found.sort((a, b) => a.d - b.d).slice(0, max).map((f) => f.s);
}

export class GroundTread {
  private tiles = new Map<string, Seg[]>();
  private at: [number, number] | null = null;
  private seen: readonly Stall[] | null = null;
  /** stánky, které právě stojí */
  stalls: () => readonly Stall[] | null = () => null;

  add(key: string, roads: readonly RoadRec[]): void {
    const segs: Seg[] = [];
    for (const r of roads) if (FOOT.has(r.t) && !r.bridge && !r.tunnel) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push([r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.green]);
    this.tiles.set(key, segs); this.at = null;
  }
  remove(key: string): void { this.tiles.delete(key); this.at = null; }

  update(x: number, z: number): void {
    const stalls = this.stalls();
    if (this.at && stalls === this.seen && Math.hypot(x - this.at[0], z - this.at[1]) < MOVE) return;
    this.at = [x, z]; this.seen = stalls;
    const all = [...this.tiles.values()].flat(), u = treadUniforms, segs = nearestSegments(all, x, z, TREAD_MAX);
    let green = 0;
    segs.forEach((s, i) => { u.uTread.value[i].set(s[0], s[1], s[2], s[3]); if (s[4]) green |= 1 << i; }); u.uTreadN.value = segs.length; u.uTreadGreen.value = green;
    // břečka před pultem: pás na šířku stánku 1,9 m před jeho středem
    const front = (stalls ?? []).map((s): Seg => {
      const fx = Math.sin(s.heading), fz = Math.cos(s.heading), cx = s.x + fx * 1.9, cz = s.z + fz * 1.9;
      return [cx - fz * 1.3, cz + fx * 1.3, cx + fz * 1.3, cz - fx * 1.3];
    });
    const near = nearestSegments(front, x, z, SLUSH_MAX);
    near.forEach((s, i) => u.uSlush.value[i].set(s[0], s[1], s[2], s[3])); u.uSlushN.value = near.length;
  }
}
