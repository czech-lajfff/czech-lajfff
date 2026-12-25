// Čistá logika vzdáleného nočního provozu (F5 A4, bez three.js): úseky hlavních silnic pro proudy světel aut,
// jejich výšky z terénu a mostů, výběr podle polohy kamery a poloha aut na úseku (stejný výpočet dělá vertex shader
// v NightTraffic.ts).
import { EDGE, ROAD_CLASSES, type RoadGraphData } from '../data/roadCodec.mjs';
import type { WeatherType } from '../city/weatherModel';
import { hourFactor, laneOffset, lanesPerDirection, WEATHER_TRAFFIC } from './trafficLogic';

/**
 * třídy silnic s proudy světel a rozestup aut v jednom pruhu ve špičce (m); tertiary navíc oproti plánu (trunk,
 * primary, secondary): nábřeží, Revoluční, Lannova a další ulice v centru, které je vidět z Letné a z Hradu, jsou v OSM
 * tertiary
 */
export const FAR_SPACING: Readonly<Record<string, number>> = { trunk: 24, primary: 30, secondary: 40, tertiary: 55 };
/** nejvýš proudů (pruhů) v jednom směru */
export const FAR_MAX_LANES = 2;
/**
 * nejdelší úsek (m): nejvýš rozestup třídy (pieceLength), aby na úseku bylo nejvýš jedno auto; výška se mezi konci
 * úseku interpoluje, takže kratší úsek lépe sleduje terén
 */
export const FAR_MAX_PIECE = 40;

/** nejdelší úsek pro rozestup D pravého pruhu (levý pruh má rozestup větší) */
export const pieceLength = (D: number) => Math.min(D, FAR_MAX_PIECE);
/** světla nad vozovkou (m) */
export const FAR_LIGHT_Y = 0.65;
/** prolnutí se skutečnými auty: světla přibývají mezi 340 a 420 m vodorovně od kamery (auta do 380 m) */
export const FAR_FADE: readonly [number, number] = [340, 420];
/** buňka mřížky úseků (m) a polovina strany vybraného čtverce kolem kamery */
export const FAR_CELL = 400;
export const FAR_RANGE = 3200;
/** posun kamery (m), po kterém se výběr obnoví; světla se kreslí do FAR_RANGE − FAR_REFRESH */
export const FAR_REFRESH = 200;
/** prolnutí na konci hrany (m): auto v uzlu zhasne a na navazující hraně se rozsvítí jiné */
export const FAR_EDGE_FADE = 4;

/** čísla na vrchol: poloha A (3), B (3), s0, s1, délka hrany, rychlost, rozestup, seed, strana (+1 přední, −1 zadní), rezerva */
export const FAR_STRIDE = 14;

/**
 * Úseky proudů (struktura polí). Úsek = část lomené čáry hrany v jednom směru a pruhu, posunutá vpravo do pruhu;
 * s0, s1 = vzdálenost konců úseku od začátku hrany ve směru jízdy. Úseky jednoho proudu (hrana, směr, pruh) leží za
 * sebou: proud p má úseky streamStart[p] … streamStart[p+1] a konce hrany streamEnds[p*4 …]; stream = proud úseku.
 */
export interface FarPieces {
  n: number;
  ax: Float32Array; az: Float32Array;
  bx: Float32Array; bz: Float32Array;
  s0: Float32Array; s1: Float32Array; len: Float32Array;
  v: Float32Array; D: Float32Array; seed: Float32Array;
  stream: Uint32Array;
  streams: number;
  streamStart: Uint32Array;
  /** konce hrany ve směru jízdy na ose pruhu [x0, z0, x1, z1] */
  streamEnds: Float32Array;
  streamBridge: Uint8Array;
}

/** deterministický pseudonáhodný hash celého čísla do [0, 1) */
export function hash01(i: number): number {
  let h = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Úseky proudů světel z grafu: hrany tříd FAR_SPACING s provozem aut, v každém povoleném směru jeden až FAR_MAX_LANES
 * proudů (pravý pruh a pruh vedle něj), lomená čára rozdělená na úseky nejvýš pieceLength m. Čistá funkce
 * nad daty grafu: běží ve workeru silnic (roadsPrep.ts).
 */
export function buildFarPieces(d: RoadGraphData): FarPieces {
  const clsSpacing = new Float32Array(ROAD_CLASSES.length);
  for (const [c, s] of Object.entries(FAR_SPACING)) clsSpacing[ROAD_CLASSES.indexOf(c)] = s;
  const E = d.edges.a.length;
  // 1. průchod: počty úseků a proudů
  let nP = 0, nS = 0;
  const px: number[] = [], pz: number[] = [];
  const polyline = (e: number, fwd: boolean) => {
    px.length = pz.length = 0;
    const a = d.edges.a[e], b = d.edges.b[e];
    px.push(d.nodes.x[a]); pz.push(d.nodes.z[a]);
    for (let k = d.edges.shapeStart[e]; k < d.edges.shapeStart[e + 1]; k++) { px.push(d.shape[k * 2]); pz.push(d.shape[k * 2 + 1]); }
    px.push(d.nodes.x[b]); pz.push(d.nodes.z[b]);
    if (!fwd) { px.reverse(); pz.reverse(); }
  };
  const lanesOf = (e: number) => {
    const w = d.edges.way[e], f = d.edges.flags[e];
    const oneway = (f & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B);
    return { oneway, n: Math.min(FAR_MAX_LANES, lanesPerDirection(d.ways.lanes[w], oneway)) };
  };
  const dirs = (e: number) => [d.edges.flags[e] & EDGE.CAR_F ? 1 : 0, d.edges.flags[e] & EDGE.CAR_B ? 1 : 0];
  for (let e = 0; e < E; e++) {
    if (d.tunnels?.has(e)) continue;
    const D = clsSpacing[d.ways.cls[d.edges.way[e]]];
    if (!D) continue;
    const [f, b] = dirs(e);
    if (!f && !b) continue;
    const lanes = lanesOf(e).n;
    polyline(e, true);
    let k = 0;
    for (let i = 1; i < px.length; i++) k += Math.max(1, Math.ceil(Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]) / pieceLength(D)));
    nP += k * lanes * (f + b);
    nS += lanes * (f + b);
  }
  const F = () => new Float32Array(nP);
  const p: FarPieces = {
    n: nP, ax: F(), az: F(), bx: F(), bz: F(), s0: F(), s1: F(), len: F(), v: F(), D: F(), seed: F(), stream: new Uint32Array(nP),
    streams: nS, streamStart: new Uint32Array(nS + 1), streamEnds: new Float32Array(nS * 4), streamBridge: new Uint8Array(nS),
  };
  // 2. průchod: úseky
  let i = 0, si = 0;
  for (let e = 0; e < E; e++) {
    if (d.tunnels?.has(e)) continue;
    const w = d.edges.way[e];
    const D0 = clsSpacing[d.ways.cls[w]];
    if (!D0) continue;
    const [f, b] = dirs(e);
    if (!f && !b) continue;
    const { oneway, n: lanes } = lanesOf(e);
    const vBase = (d.ways.speed[w] / 3.6) * 0.85 * (0.92 + 0.16 * hash01(e * 7 + 3));
    for (let dir = 0; dir < 2; dir++) {
      if (!(dir === 0 ? f : b)) continue;
      polyline(e, dir === 0);
      let L = 0;
      for (let k = 1; k < px.length; k++) L += Math.hypot(px[k] - px[k - 1], pz[k] - pz[k - 1]);
      for (let lane = 0; lane < lanes; lane++) {
        // levý pruh rychlejší a řidší
        const D = D0 * (lane ? 1.25 : 1), v = vBase * (lane ? 1.08 : 1);
        const off = laneOffset(d.ways.w[w], d.ways.lanes[w], oneway, lane);
        const seed = hash01(e * 4 + dir * 2 + lane);
        p.streamStart[si] = i;
        p.streamBridge[si] = d.edges.flags[e] & EDGE.BRIDGE ? 1 : 0;
        let cum = 0;
        for (let k = 1; k < px.length; k++) {
          const dx = px[k] - px[k - 1], dz = pz[k] - pz[k - 1];
          const sl = Math.hypot(dx, dz);
          // vpravo od směru jízdy (x = východ, z = jih): (−dz, dx)
          const rx = sl > 0 ? (-dz / sl) * off : 0, rz = sl > 0 ? (dx / sl) * off : 0;
          if (k === 1) { p.streamEnds[si * 4] = px[0] + rx; p.streamEnds[si * 4 + 1] = pz[0] + rz; }
          if (k === px.length - 1) { p.streamEnds[si * 4 + 2] = px[k] + rx; p.streamEnds[si * 4 + 3] = pz[k] + rz; }
          const parts = Math.max(1, Math.ceil(sl / pieceLength(D0)));
          for (let q = 0; q < parts; q++) {
            const t0 = q / parts, t1 = (q + 1) / parts;
            p.ax[i] = px[k - 1] + dx * t0 + rx; p.az[i] = pz[k - 1] + dz * t0 + rz;
            p.bx[i] = px[k - 1] + dx * t1 + rx; p.bz[i] = pz[k - 1] + dz * t1 + rz;
            p.s0[i] = cum + sl * t0; p.s1[i] = cum + sl * t1;
            p.len[i] = L; p.v[i] = v; p.D[i] = D; p.seed[i] = seed; p.stream[i] = si;
            i++;
          }
          cum += sl;
        }
        si++;
      }
    }
  }
  p.streamStart[si] = i;
  return p;
}

/**
 * Výška vozovky v bodě úseku: mimo most terén, na mostě deska (Bridges.deckAt, mosty z base.bin pro celé město, ne
 * jen načtené dlaždice), a když deska chybí, lineárně mezi konci hrany (endA, endB) podle podílu délky `frac`.
 */
export function roadHeight(bridge: boolean, ground: number, deck: number | null, endA: number, endB: number, frac: number): number {
  if (!bridge) return ground;
  if (deck !== null) return deck;
  return endA + (endB - endA) * Math.min(1, Math.max(0, frac));
}

/**
 * Vrcholy (2 na úsek: přední a zadní světlo, formát FAR_STRIDE) seřazené po buňkách mřížky FAR_CELL; buňka (i, j)
 * = j * nx + i. Výšky (y obou konců) jsou NaN, doplní je fillFarHeights na hlavním vlákně (terén a mosty).
 */
export interface FarGrid {
  data: Float32Array;
  /** vrcholy buňky k: cellStart[k] … cellStart[k+1] */
  cellStart: Uint32Array;
  x0: number; z0: number; nx: number; nz: number;
  vertices: number;
  /** proud úseku v pořadí mřížky (úsek i = vrcholy 2i a 2i + 1) */
  pieceStream: Uint32Array;
  streams: number;
  streamEnds: Float32Array;
  streamBridge: Uint8Array;
}

/** seřadí úseky po buňkách (podle středu) a zapíše vrcholy ve formátu FAR_STRIDE (bez výšek) */
export function packFarGrid(p: FarPieces): FarGrid {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.n; i++) {
    const x = (p.ax[i] + p.bx[i]) / 2, z = (p.az[i] + p.bz[i]) / 2;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (!p.n) x0 = z0 = x1 = z1 = 0;
  const nx = Math.floor((x1 - x0) / FAR_CELL) + 1, nz = Math.floor((z1 - z0) / FAR_CELL) + 1;
  const cell = new Uint32Array(p.n);
  const cellStart = new Uint32Array(nx * nz + 1);
  for (let i = 0; i < p.n; i++) {
    const ci = Math.floor(((p.ax[i] + p.bx[i]) / 2 - x0) / FAR_CELL), cj = Math.floor(((p.az[i] + p.bz[i]) / 2 - z0) / FAR_CELL);
    cell[i] = cj * nx + ci;
    cellStart[cell[i] + 1]++;
  }
  for (let k = 0; k < nx * nz; k++) cellStart[k + 1] += cellStart[k];
  const fill = cellStart.slice(0, nx * nz);
  const data = new Float32Array(p.n * 2 * FAR_STRIDE);
  const pieceStream = new Uint32Array(p.n);
  for (let i = 0; i < p.n; i++) {
    const q = fill[cell[i]]++;
    pieceStream[q] = p.stream[i];
    for (let side = 0; side < 2; side++) {
      const o = (q * 2 + side) * FAR_STRIDE;
      data[o] = p.ax[i]; data[o + 1] = NaN; data[o + 2] = p.az[i];
      data[o + 3] = p.bx[i]; data[o + 4] = NaN; data[o + 5] = p.bz[i];
      data[o + 6] = p.s0[i]; data[o + 7] = p.s1[i]; data[o + 8] = p.len[i]; data[o + 9] = p.v[i];
      data[o + 10] = p.D[i]; data[o + 11] = p.seed[i]; data[o + 12] = side ? -1 : 1;
    }
  }
  // buňky v počtech vrcholů
  for (let k = 0; k <= nx * nz; k++) cellStart[k] *= 2;
  return { data, cellStart, x0, z0, nx, nz, vertices: p.n * 2, pieceStream, streams: p.streams, streamEnds: p.streamEnds, streamBridge: p.streamBridge };
}

/** úseky proudů hlavních silnic seřazené do mřížky (ve workeru silnic) */
export function prepareFar(d: RoadGraphData): FarGrid {
  return packFarGrid(buildFarPieces(d));
}

/** buffery mřížky k předání z workeru */
export function farGridBuffers(g: FarGrid): ArrayBuffer[] {
  return [g.data, g.cellStart, g.pieceStream, g.streamEnds, g.streamBridge].map((a) => a.buffer as ArrayBuffer);
}

/**
 * Doplní výšky světel (vozovka + FAR_LIGHT_Y) úsekům mřížky od `from`, dokud `budget()` vrací true (kontrola po 256
 * úsecích); vrátí index dalšího úseku (g.vertices / 2 = hotovo). ground = výška terénu, deck = výška desky mostu
 * nebo null. `ends` = výšky konců hran mostních proudů (2 na proud), spočítají se při from = 0.
 */
export function fillFarHeights(g: FarGrid, ends: Float32Array, from: number, ground: (x: number, z: number) => number, deck: (x: number, z: number) => number | null, budget: () => boolean = () => true): number {
  const E = g.streamEnds, B = g.streamBridge, data = g.data, S = FAR_STRIDE;
  if (from === 0) {
    for (let s = 0; s < g.streams; s++) {
      if (!B[s]) continue;
      ends[s * 2] = deck(E[s * 4], E[s * 4 + 1]) ?? ground(E[s * 4], E[s * 4 + 1]);
      ends[s * 2 + 1] = deck(E[s * 4 + 2], E[s * 4 + 3]) ?? ground(E[s * 4 + 2], E[s * 4 + 3]);
    }
  }
  const n = g.vertices / 2;
  let i = from;
  for (; i < n; i++) {
    if (i > from && (i - from) % 256 === 0 && !budget()) break;
    const s = g.pieceStream[i], bridge = B[s] === 1;
    const o = i * 2 * S;
    const L = data[o + 8] || 1;
    for (let end = 0; end < 2; end++) {
      const x = data[o + end * 3], z = data[o + end * 3 + 2], sAt = data[o + 6 + end];
      const y = roadHeight(bridge, bridge ? 0 : ground(x, z), bridge ? deck(x, z) : null, ends[s * 2], ends[s * 2 + 1], sAt / L) + FAR_LIGHT_Y;
      data[o + end * 3 + 1] = y;
      data[o + S + end * 3 + 1] = y;
    }
  }
  return i;
}

/**
 * Výběr vrcholů ve čtverci o polovině strany `half` kolem (x, z): souvislé rozsahy vrcholů po řádcích mřížky,
 * zapsané jako dvojice [od, do) do `out`. Vrátí počet rozsahů.
 */
export function selectFarRanges(g: FarGrid, x: number, z: number, half: number, out: Uint32Array): number {
  const i0 = Math.max(0, Math.floor((x - half - g.x0) / FAR_CELL)), i1 = Math.min(g.nx - 1, Math.floor((x + half - g.x0) / FAR_CELL));
  const j0 = Math.max(0, Math.floor((z - half - g.z0) / FAR_CELL)), j1 = Math.min(g.nz - 1, Math.floor((z + half - g.z0) / FAR_CELL));
  let n = 0;
  if (i0 > i1) return 0;
  for (let j = j0; j <= j1 && n * 2 + 1 < out.length; j++) {
    const a = g.cellStart[j * g.nx + i0], b = g.cellStart[j * g.nx + i1 + 1];
    if (b <= a) continue;
    // navazující rozsah (sousední řádek bez mezery) spojit
    if (n && out[n * 2 - 1] === a) out[n * 2 - 1] = b;
    else { out[n * 2] = a; out[n * 2 + 1] = b; n++; }
  }
  return n;
}

/**
 * Auto na úseku [s0, s1) v čase t (stejně jako vertex shader): auta proudu jsou v rozestupech D na pozicích
 * k·D + t·v + seed·D (k celé = identita auta), takže auto plynule přejde z úseku na další úsek téže hrany.
 * Vrátí polohu s od začátku hrany a identitu k, nebo null, když na úseku právě žádné auto není.
 */
export function carOnPiece(s0: number, s1: number, t: number, v: number, D: number, seed: number): { s: number; k: number } | null {
  const off = t * v + seed * D;
  const k = Math.ceil((s0 - off) / D);
  const s = k * D + off;
  return s < s1 ? { s, k } : null;
}

/** podíl jedoucích aut v proudu podle hodiny a počasí (0–1): v noci řídké, ve špičce plné */
export function farDensity(hour: number, weather: WeatherType): number {
  return Math.min(1, (0.1 + 0.9 * hourFactor(hour)) * (WEATHER_TRAFFIC[weather] ?? 1));
}

/** jas proudů podle míry noci: od prahu světel aut (NIGHT_LIGHTS) plynule nahoru */
export function farIntensity(night: number, threshold: number): number {
  if (night < threshold) return 0;
  return Math.min(1, 0.35 + ((night - threshold) / 0.25) * 0.65);
}
