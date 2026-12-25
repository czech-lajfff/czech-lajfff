// Rozmístění na Karlově mostě (čistá logika, tests/unit/charlesLayout.test.ts): rámce soch podle uzlů OSM
// promítnutých na osu mostu, pilíře pod sochami a plynové lucerny na parapetech.
import type { CharlesStatue } from '../data/charlesBridge';
/** Hloubka podstavce kolmo k mostu (m). Výpočty polohy nezávisí na modulu 3D modelů. */
export const PEDESTAL_DEPTH = 2.0;

/** šířka podstavce podél mostu podle počtu postav */
export function pedestalWidth(st: CharlesStatue): number {
  if (st.kind === 'bruncvik') return 1.2;
  const n = st.kind === 'group' ? (st.cast?.length ?? 3) : st.kind === 'saint' ? 1 + [...(st.cast ?? '').slice(1)].filter((c) => c !== 'c').length : 3;
  return n <= 1 ? 2.3 : n === 2 ? 2.9 : 3.6;
}

/** osa mostu: lomená čára (x, z), výška desky ve vrcholech a poloviční šířka */
export interface DeckLine { pts: ArrayLike<number>; heights: number[]; hw: number }

export interface DeckHit {
  /** index čáry a vzdálenost podél ní (m) */
  line: number;
  s: number;
  /** nejbližší bod osy, výška desky v něm a jednotkový směr osy */
  px: number; pz: number; y: number;
  ax: number; az: number;
  /** vzdálenost od osy a strana (1 = vlevo od směru osy, tj. ve směru normály (−az, ax)) */
  dist: number;
  side: 1 | -1;
  hw: number;
}

export function nearestOnDeck(lines: DeckLine[], x: number, z: number): DeckHit | null {
  let best: DeckHit | null = null;
  lines.forEach((l, li) => {
    const p = l.pts, n = p.length / 2;
    let cum = 0;
    for (let i = 0; i < n - 1; i++) {
      const x0 = p[i * 2], z0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dz = p[i * 2 + 3] - z0;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      const ax = dx / len, az = dz / len;
      const t = Math.max(0, Math.min(len, (x - x0) * ax + (z - z0) * az));
      const px = x0 + ax * t, pz = z0 + az * t;
      const ox = x - px, oz = z - pz, dist = Math.hypot(ox, oz);
      if (!best || dist < best.dist) {
        const y = l.heights[i] + (l.heights[i + 1] - l.heights[i]) * (t / len);
        best = { line: li, s: cum + t, px, pz, y, ax, az, dist, side: -az * ox + ax * oz >= 0 ? 1 : -1, hw: l.hw };
      }
      cum += len;
    }
  });
  return best;
}

export interface StatueFrame {
  statue: CharlesStatue;
  /** střed podstavce, výška desky a natočení (rotation.y: lokální +z míří k ose mostu) */
  x: number; z: number; y: number; rotY: number;
  hit: DeckHit;
}

/**
 * Rámce soch: podstavec stojí na rozšíření parapetu nad pilířem, vnitřní líc v rovině vnitřního líce parapetu
 * (parapet 0,5 m silný u kraje desky; podstavec o 0,1 m dál do chodníku, aby líce nesplývaly), čelem k chodníku. Bruncvík stojí na uzlu OSM (sloup u pilíře pod mostem).
 * Sochy dál než 12 m od osy vynechá (jiná data).
 */
export function statueFrames(lines: DeckLine[], statues: CharlesStatue[], local: (lat: number, lon: number) => [number, number]): StatueFrame[] {
  const out: StatueFrame[] = [];
  for (const st of statues) {
    const [x, z] = local(st.lat, st.lon);
    const hit = nearestOnDeck(lines, x, z);
    if (!hit || hit.dist > 12) continue;
    const nx = -hit.az * hit.side, nz = hit.ax * hit.side;
    const off = st.kind === 'bruncvik' ? Math.max(hit.dist, hit.hw + 0.9) : hit.hw - 0.6 + PEDESTAL_DEPTH / 2;
    // čelem k ose (lokální +z = −normála strany); Bruncvík hledí od mostu po proudu
    const fx = st.kind === 'bruncvik' ? nx : -nx, fz = st.kind === 'bruncvik' ? nz : -nz;
    out.push({ statue: st, x: hit.px + nx * off, z: hit.pz + nz * off, y: hit.y, rotY: Math.atan2(fx, fz), hit });
  }
  return out;
}

/** polohy pilířů podél čáry `line` (m od začátku): pod sochami na parapetech, dvojice z protějších stran jako jeden */
export function pierStations(frames: StatueFrame[], line: number, merge = 8): number[] {
  const s = frames.filter((f) => f.hit.line === line && f.statue.kind !== 'bruncvik').map((f) => f.hit.s).sort((a, b) => a - b);
  const out: number[][] = [];
  for (const v of s) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1] < merge) last.push(v);
    else out.push([v]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** (nx, nz) = jednotkový směr od lucerny přes desku k protějšímu parapetu (kruh světla na desce) */
export interface LampSpot { x: number; z: number; y: number; nx: number; nz: number }

/**
 * Plynové lucerny: uzly OSM do 2 m za parapet, posunuté do osy parapetu (lucerny stojí na něm), bez těch
 * v podstavcích soch. Výška = deska mostu (patka kandelábru je skrytá v parapetu).
 */
export function lampSpots(lines: DeckLine[], lamps: [number, number][], frames: StatueFrame[], local: (lat: number, lon: number) => [number, number]): LampSpot[] {
  const out: LampSpot[] = [];
  for (const [lat, lon] of lamps) {
    const [x, z] = local(lat, lon);
    const hit = nearestOnDeck(lines, x, z);
    if (!hit || hit.dist < 2 || hit.dist > hit.hw + 2) continue;
    const off = hit.hw - 0.25, nx = -hit.az * hit.side, nz = hit.ax * hit.side;
    const lx = hit.px + nx * off, lz = hit.pz + nz * off;
    const inPedestal = frames.some((f) => f.hit.line === hit.line && f.hit.side === hit.side && f.statue.kind !== 'bruncvik'
      && Math.abs(f.hit.s - hit.s) < pedestalWidth(f.statue) / 2 + 0.4);
    if (inPedestal || out.some((o) => Math.hypot(o.x - lx, o.z - lz) < 3)) continue;
    out.push({ x: lx, z: lz, y: hit.y, nx: -nx, nz: -nz });
  }
  return out;
}

/**
 * Obdélník kolem soch na parapetech (zóna ztlumení nočního nasvícení, world/floodlight.ts): osa od krajní sochy ke
 * krajní, o `along` m dál za ně, napříč k vnějšímu líci podstavců a `across` m dál. Mostecké věže zůstávají venku.
 */
export function statueZone(frames: StatueFrame[], along = 4, across = 2): { x: number; z: number; angle: number; hx: number; hz: number } | null {
  const fs = frames.filter((f) => f.statue.kind !== 'bruncvik');
  if (fs.length < 2) return null;
  const a0 = fs[0].hit;
  const proj = (f: StatueFrame) => (f.hit.px - a0.px) * a0.ax + (f.hit.pz - a0.pz) * a0.az;
  let lo = fs[0], hi = fs[0];
  for (const f of fs) { if (proj(f) < proj(lo)) lo = f; if (proj(f) > proj(hi)) hi = f; }
  const dx = hi.hit.px - lo.hit.px, dz = hi.hit.pz - lo.hit.pz, len = Math.hypot(dx, dz);
  const c = dx / len, s = dz / len;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const f of fs) {
    const u = f.x * c + f.z * s, v = -f.x * s + f.z * c;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  // střed podstavce je PEDESTAL_DEPTH / 2 od vnějšího líce
  return { x: um * c - vm * s, z: um * s + vm * c, angle: Math.atan2(s, c), hx: (u1 - u0) / 2 + along, hz: (v1 - v0) / 2 + PEDESTAL_DEPTH / 2 + across };
}

/** oblouk mostu mezi líci podpor (m po ose) */
export interface ArchSpan { s0: number; s1: number }

/**
 * Oblouky Karlova mostu: mezi líci sousedních pilířů (`half` = poloviční délka pilíře po ose) a od opěr (místo, kde
 * deska dosedne na břeh; null = bez krajního oblouku) k prvnímu a poslednímu pilíři. Kratší než `minSpan` vynechá.
 */
export function archSpans(stations: number[], half: number, abut0: number | null, abut1: number | null, minSpan = 4): ArchSpan[] {
  const st = [...stations].sort((a, b) => a - b);
  const out: ArchSpan[] = [];
  const push = (s0: number, s1: number) => { if (s1 - s0 >= minSpan) out.push({ s0, s1 }); };
  if (st.length && abut0 !== null) push(abut0, st[0] - half);
  for (let i = 0; i + 1 < st.length; i++) push(st[i] + half, st[i + 1] - half);
  if (st.length && abut1 !== null) push(st[st.length - 1] + half, abut1);
  return out;
}

/**
 * Segmentový oblouk (intrados) nad rozpětím s0–s1 s vrcholem ve výšce `crown` a vzepětím `rise` (nejvýš polovina
 * rozpětí = půlkruh): výška v bodě s a jednotková normála k ose oblouku (ns po ose mostu, ny svisle).
 */
export function archAt(s0: number, s1: number, crown: number, rise: number, s: number): { y: number; ns: number; ny: number } {
  const c = s1 - s0, r = Math.max(0.05, Math.min(rise, c / 2));
  const R = (c * c / 4 + r * r) / (2 * r), mid = (s0 + s1) / 2, cy = crown - R;
  const d = Math.max(-c / 2, Math.min(c / 2, s - mid));
  const y = cy + Math.sqrt(Math.max(0, R * R - d * d));
  return { y, ns: -d / R, ny: (cy - y) / R };
}

/** výška schodu venkovního schodiště (m; běžně 15 cm): schody z Kampy na Karlův most, OSM step_count */
export const STAIR_RISE = 0.15;
/** sklon nájezdů od mosteckých věží na plošinu Karlova mostu */
export const CHARLES_SLOPE = 0.06;

/** hladké minimum: zlom zaoblený v pásu, kde se a a b liší o méně než k */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/**
 * Výška desky Karlova mostu ve vzdálenosti `s` od začátku osy délky `L`: od konců (úroveň ulice u mosteckých věží,
 * `endA` a `endB`) stoupá se sklonem `slope` na plošinu `top`, zlomy zaoblené. Plošina = výška nad Kampou podle
 * schodiště (staletapraha.cz: oblouky se světlostí 8,5–10,8 m; charles700.cuni.cz: most 13 m nad hladinou).
 */
export function charlesProfile(s: number, L: number, endA: number, endB: number, top: number, slope = CHARLES_SLOPE): number {
  return smin(smin(top, endA + slope * s, 1.5), endB + slope * (L - s), 1.5);
}

/** rameno schodiště, podesta (steps 0) nebo nástup na most: osa a–b, výšky na koncích, poloviční šířka */
export interface StairRun { ax: number; az: number; bx: number; bz: number; ha: number; hb: number; hw: number; steps: number }

/** poloviční šířka ramene schodiště na Kampu (sousední ramena z OSM jsou 2,5 m od sebe) */
export const STAIR_HW = 1.2;

/**
 * Schodiště z mostu na Kampu: ramena z OSM po dvojicích (dolní z paty na podestu, horní z podesty k mostu), výška
 * po STAIR_RISE od `footH` (terén v patě). Horní ramena leží v OSM v líci mostu, celé schodiště se proto posune
 * od osy (`deck` = osa mostu, `hw` = poloviční šířka mostu) tak, aby horní ramena stála vně. Vrací ramena, podesty
 * (spojnice dolního a horního ramene) a nástup z horního konce na desku mostu.
 */
export function stairRuns(flights: { from: [number, number]; to: [number, number]; steps: number }[], footH: number, deck: DeckLine): StairRun[] {
  const hit = nearestOnDeck([deck], flights[0].from[0], flights[0].from[1]);
  if (!hit) return [];
  const nx = -hit.az * hit.side, nz = hit.ax * hit.side;
  const upper = flights.filter((_, i) => i % 2 === 1).flatMap((f) => [f.from, f.to]);
  const minDist = Math.min(...upper.map(([x, z]) => nearestOnDeck([deck], x, z)!.dist));
  const shift = Math.max(0, deck.hw + STAIR_HW + 0.05 - minDist);
  const mv = ([x, z]: [number, number]): [number, number] => [x + nx * shift, z + nz * shift];
  const out: StairRun[] = [];
  for (let i = 0; i + 1 < flights.length; i += 2) {
    const lo = flights[i], up = flights[i + 1];
    const [l0, l1, u0, u1] = [mv(lo.from), mv(lo.to), mv(up.from), mv(up.to)];
    const mid = footH + lo.steps * STAIR_RISE, top = mid + up.steps * STAIR_RISE;
    out.push({ ax: l0[0], az: l0[1], bx: l1[0], bz: l1[1], ha: footH, hb: mid, hw: STAIR_HW, steps: lo.steps });
    out.push({ ax: l1[0], az: l1[1], bx: u0[0], bz: u0[1], ha: mid, hb: mid, hw: STAIR_HW, steps: 0 });
    out.push({ ax: u0[0], az: u0[1], bx: u1[0], bz: u1[1], ha: mid, hb: top, hw: STAIR_HW, steps: up.steps });
  }
  // nástup: z horního konce (společného oběma ramenům) kolmo k ose do mostu
  const last = out[out.length - 1];
  const h = nearestOnDeck([deck], last.bx, last.bz)!;
  const ex = h.px + (last.bx - h.px) * ((deck.hw - 1) / h.dist), ez = h.pz + (last.bz - h.pz) * ((deck.hw - 1) / h.dist);
  out.push({ ax: last.bx, az: last.bz, bx: ex, bz: ez, ha: last.hb, hb: last.hb, hw: STAIR_HW, steps: 0 });
  return out;
}
