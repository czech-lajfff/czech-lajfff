/** Mostní koleje, po kterých v datech PID nic nejezdí: kolejnice a lože dostanou tam, kde je nekreslí žádná linka.
 * Koleje v kolejištích nádraží kreslí `Transit` zvlášť; zrušené tratě v datech nejsou (`fetch-osm.mjs`). */
import { Polyline } from '../core/util';
import { inRailYard } from '../roads/railYards';
import { noveSpojeniRails } from '../world/noveSpojeniViaduct';
import { seifertovaRails } from '../world/seifertovaViaduct';
import { negrelliAxis, negrelliBranches, negrelliRails } from '../world/negrelliViaduct';
import type { RailRec } from '../data/types';

/** Blíž k nakreslené tětivě (m), souběžně a ve stejné výšce: kolej už nakreslená je. */
const SHARED = 0.5;
/** O víc (m) se během dílu odstup nemění, jinak tětiva kolej jen kříží (6 m pod necelé 3°). */
const SKEW = 0.3;
/** Do tohoto odstupu (m) jde o tutéž osu; přechod dál na opačnou stranu je křížení, i pod malým úhlem. */
const NOISE = 0.05;
/** O víc (m) se kolej nad tunelem nebo pod mostem neshoduje, i když vede v téže stopě. */
const LAYER = 1;

/** Skutečně nakreslený díl lože: od a do b, tak jak ho `Transit.railGeometry` vydal. */
export interface RailChord { ax: number; ay: number; az: number; bx: number; by: number; bz: number }

export interface BareBridgeTrack { id: number; track: Polyline; drawn: [number, number][] }

const CELL = 16;

function chordGrid(chords: readonly RailChord[]) {
  const cells = new Map<string, RailChord[]>();
  for (const c of chords) {
    for (let x = Math.floor((Math.min(c.ax, c.bx) - SHARED) / CELL); x <= Math.floor((Math.max(c.ax, c.bx) + SHARED) / CELL); x++)
      for (let z = Math.floor((Math.min(c.az, c.bz) - SHARED) / CELL); z <= Math.floor((Math.max(c.az, c.bz) + SHARED) / CELL); z++) {
        const key = `${x}_${z}`, cell = cells.get(key);
        if (cell) cell.push(c); else cells.set(key, [c]);
      }
  }
  return cells;
}

/** Úseky staničení koleje, které už kryjí nakreslené tětivy; konce jsou přesně průměty konců tětiv. */
function coveredSpans(track: Polyline, cells: Map<string, RailChord[]>, height: (x: number, z: number) => number | null) {
  const near = new Set<RailChord>();
  for (let s = 0; ; s = Math.min(s + CELL / 2, track.length)) {
    const [x, z] = track.sample(s), i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const c of cells.get(`${i + di}_${j + dj}`) ?? []) near.add(c);
    if (s >= track.length) break;
  }
  const spans: [number, number][] = [];
  /** příčný odstup bodu od koleje se znaménkem strany */
  const offset = (x: number, z: number) => {
    const [px, pz, angle] = track.sample(track.project(x, z).s);
    return (x - px) * Math.cos(angle) - (z - pz) * Math.sin(angle);
  };
  for (const c of near) {
    // Křížící kolej nekryje; přes tu vede pás dál jako u dvou linek.
    const first = offset(c.ax, c.az), last = offset(c.bx, c.bz);
    if (Math.abs(first - last) > SKEW || Math.min(first, last) < -NOISE && Math.max(first, last) > NOISE) continue;
    const length = Math.hypot(c.bx - c.ax, c.bz - c.az), steps = Math.max(1, Math.ceil(length / 0.25));
    let from = Infinity, to = -Infinity;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, x = c.ax + (c.bx - c.ax) * t, z = c.az + (c.bz - c.az) * t;
      const { s, d } = track.project(x, z);
      if (d >= SHARED) continue;
      const y = height(x, z);
      if (y !== null && Math.abs(y - (c.ay + (c.by - c.ay) * t)) > LAYER) continue;
      from = Math.min(from, s); to = Math.max(to, s);
    }
    if (to > from) spans.push([from, to]);
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

/** Mostní koleje mimo kolejiště svazek nad Seifertovou a estakádu (ty kreslí dlaždice) s úseky `drawn` (od, do), které ještě nikdo nenakreslil. */
export function bareBridgeTracks(rails: readonly RailRec[], chords: readonly RailChord[],
  height: (x: number, z: number, id: number) => number | null = () => null): BareBridgeTrack[] {
  const cells = chordGrid(chords), result: BareBridgeTrack[] = [];
  for (const r of rails) {
    if (r.t !== 'rail' || !r.bridge || r.tunnel || negrelliBranches.has(r.id) || seifertovaRails.has(r.id) || noveSpojeniRails.has(r.id) || inRailYard(r.p[0], r.p[1])) continue;
    const p = negrelliRails.has(r.id) ? negrelliAxis(r.id, r.p) : r.p;
    const track = new Polyline(Array.from(p)), drawn: [number, number][] = [];
    let from = 0;
    for (const [a, b] of [...coveredSpans(track, cells, (x, z) => height(x, z, r.id)), [track.length, track.length]]) {
      // Zbytek kratší než půl metru je jen nepřesnost dvou zápisů téže koleje.
      if (a - from >= 0.5) drawn.push([from, a]);
      from = Math.max(from, b);
    }
    if (drawn.length) result.push({ id: r.id, track, drawn });
  }
  return result;
}
