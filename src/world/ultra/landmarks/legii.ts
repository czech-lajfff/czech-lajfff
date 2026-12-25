// Most Legií v Ultra: klenby se zdivem na podhledu, střídavě světlé a tmavé klenáky, kvádry pískovcových poprsních zdí,
// bosované žulové pilíře rozšířené k hladině, růžové polosloupy a římsa na konzolách. Osu, výšky, klenby a pilíře předává
// Bridges.ts, takže průjezdy i kolize jsou stejné jako u běžného mostu. Deska, vozovka, arkýře, zábradlí, domky a lampy
// zůstávají běžné. A. Balšánek, 1901. Předlohy: docs/visuals/mosty-cechuv-legii.md.
import * as THREE from 'three';
import { CONSOLE, legiiArch, NOSE, RING, SPANDREL } from '../../legiiFacing';
import { bridgeKit, level, random, range, type Path } from './bridgeKit';
import { KIND, type Mason, type P2, type Stone } from './mason';

export interface LegiiSpan { a: number; b: number; crown: number; rise: number; cover: number; flat: boolean }
/** žula od dna po `foot`, nad ní růžový polosloup po `top`; `river` pilíř ve vodě nese arkýř */
export interface LegiiPier { s: number; half: number; bottom: number; foot: number; top: number; river: boolean }
/** zlomy mostovky s výškami, klenby, pilíře a hladina; `origin` je začátek osy a `u` její směr [x, z] */
export interface LegiiBody { origin: [number, number]; u: [number, number]; hw: number; breaks: number[]; heights: number[]; spans: LegiiSpan[]; piers: LegiiPier[]; water: number }

type V3 = THREE.Vector3;
export const LEGII_VOUSSOIRS = 45;
const COURSE = 0.55;
/** pod mostovku dopadá z lamp nad ní jen pětina světla, stejně jako u běžného mostu */
const SHADE = 0.8;
const stones = (colors: string[], more: Partial<Stone> = {}) => colors.map((color): Stone => ({ color, soot: 0.3, shade: SHADE, ...more }));
/** odstíny čtené z fotografií: žlutý pískovec místy zčernalý, růžová a tmavá žula, světlé a tmavé klenáky */
const SPANDRELS = stones(['#9a8d73', '#a4967b', '#8e8268', '#aa9e84', '#887e69', '#797266', '#968971', '#9f9278', '#6a655d', '#91856c']);
const PINK = stones(['#8f7466', '#86695c', '#987c6d', '#785f55', '#846e64', '#9a7e70']);
const BASE = stones(['#454950', '#3d4149', '#4e5258', '#383d45', '#565a5f', '#474b51'], { soot: 0.45 });
const LIGHT = stones(['#98917f', '#918a79', '#9f9887', '#8f8978'], { soot: 0.25 });
const DARK = stones(['#746e63', '#6c675e', '#79746a', '#68635b'], { soot: 0.30 });
const JOINT: Stone = { color: '#3b3832', soot: 0.5, shade: SHADE }, VAULT: Stone = { color: '#6b655b', kind: KIND.ashlar, soot: 0.45, shade: SHADE };
const TRIM: Stone = { color: '#57554f', kind: KIND.granite, soot: 0.4, shade: SHADE }, CORBEL: Stone = { ...TRIM, color: '#4d4b46' }, WET: Stone = { color: '#3d3e35', rough: 0.55, soot: 0.5, shade: SHADE };

export function legii(m: Mason, d: LegiiBody): void {
  const { breaks, heights, water, hw } = d, [ux, uz] = d.u;
  const height = (s: number) => {
    let i = 1;
    while (i < breaks.length - 1 && breaks[i] < s) i++;
    return heights[i - 1] + (heights[i] - heights[i - 1]) * (s - breaks[i - 1]) / (breaks[i] - breaks[i - 1]);
  };
  const at = (s: number, o: number, y: number): V3 => new THREE.Vector3(s * ux + o * uz, y, s * uz - o * ux), dir = (s: number, y: number, o: number): V3 => at(s, o, y);
  const { quad, patch, sweep, row, half } = bridgeKit(m, at, dir);
  const line = (side: number, o: number): Path => (s) => ({ s, o: side * o, ns: 0, no: side });
  const END = d.piers[d.piers.length - 1].s;

  // ---- pilíře ----
  for (const [i, p] of d.piers.entries()) {
    const { s, bottom, foot, top } = p, shoulder = foot - 0.3, r = p.half;
    for (const side of [-1, 1]) {
      const nose = half(s, side, hw, r, NOSE), long = r * Math.PI, arc = range(0, long, long / 14);
      for (let k = 1; k < arc.length; k++) patch(nose, arc[k - 1], arc[k], level(bottom), level(shoulder), p.river ? (shoulder - bottom) * 0.035 : 0, 0, JOINT);
      for (let c = Math.floor(Math.max(bottom, water - 1.2) / COURSE); c * COURSE < shoulder - 0.05; c++) {
        const y0 = Math.max(bottom, c * COURSE), y1 = Math.min(shoulder, (c + 1) * COURSE);
        if (y1 - y0 < 0.08) continue;
        // zhlaví se k hladině kuželovitě rozšiřuje
        const grow = 0.02 + (p.river ? Math.max(0, shoulder - y1) * 0.035 : 0), wet = p.river && y0 < water + 0.3;
        row(nose, range(0, long, 1.05, c % 2 ? 0.52 : 0), 0.4, level(y0), level(y1), grow, 0.06, (j) => (wet ? WET : BASE[Math.floor(random(c * 7 + j, i * 3 + side) * BASE.length)]));
      }
      // krycí římsa žulového zhlaví a ústupek k polosloupu
      sweep(nose, arc, [[0, 0], [0.09, 0.05], [0.15, 0.1], [0.15, 0.2], [0.02, 0.32], [-0.16, 0.36]], level(shoulder), TRIM);
      const neck = top - (p.river ? 0.55 : 0.1), shaft = half(s, side, hw - 0.05, r - 0.2, NOSE - 0.12), round = (r - 0.2) * Math.PI, steps = range(0, round, round / 14);
      for (let k = 1; k < steps.length; k++) patch(shaft, steps[k - 1], steps[k], level(foot), level(neck), -0.012, -0.012, JOINT);
      for (let c = Math.floor(foot / COURSE); c * COURSE < neck - 0.05; c++)
        row(shaft, range(0, round, 1, c % 2 ? 0.5 : 0), 0.36, level(Math.max(foot, c * COURSE)), level(Math.min(neck, (c + 1) * COURSE)), 0, 0.025, (j) => PINK[Math.floor(random(c * 5 + j, i * 11 + side) * PINK.length)]);
      // krakorec arkýře
      sweep(shaft, steps, p.river ? [[0, 0], [0.08, 0.05], [0.08, 0.13], [0.03, 0.17], [0.14, 0.36], [0.3, 0.55]] : [[0, 0], [0.08, 0.04], [0.08, 0.1]], level(neck), TRIM);
      // bok pilíře pod patou klenby
      const span = side < 0 ? d.spans[i - 1] : d.spans[i];
      if (!span) continue;
      const flank: Path = (t) => ({ s: s + side * r, o: t, ns: side, no: 0 }), spring = legiiArch(span.a, span.b, span.crown, span.rise, span.flat, side < 0 ? span.b : span.a).y;
      const out = (y: number) => 0.08 + (p.river ? Math.max(0, shoulder - y) * 0.035 : 0);
      if (spring > bottom) {
        patch(flank, -hw - 0.07, hw + 0.07, level(bottom), level(spring), out(bottom), out(spring), VAULT, [0.7, 0.55]);
        patch(flank, -hw - 0.07, hw + 0.07, level(spring), level(spring), out(spring), 0, TRIM);
        // čelo boku: bez něj je spárami zhlaví vidět skrz pilíř
        for (const o of [-1, 1]) {
          const c = (g: number, y: number) => at(s + side * (r + g), o * (hw + 0.07), y);
          quad([c(-0.1, bottom), c(out(bottom), bottom), c(out(spring), spring), c(-0.1, spring)], dir(0, 0, o), JOINT);
        }
      }
      // zeď za užším polosloupem
      for (const o of [-1, 1]) patch(line(o, hw + 0.05), s + side * (r - 0.6), s + side * r, level(Math.min(spring, foot)), (t) => height(t) + SPANDREL, 0, 0, SPANDRELS[3]);
    }
  }

  // ---- klenby a poprsní zdi ----
  d.spans.forEach((span, k) => {
    const { a, b } = span, face = hw + 0.05, count = LEGII_VOUSSOIRS;
    const arch = (s: number) => {
      const q = legiiArch(a, b, span.crown, span.rise, span.flat, Math.max(a, Math.min(b, s)));
      return { ...q, y: Math.min(q.y, height(q.s) - span.cover) };
    };
    const stations = Array.from({ length: count + 1 }, (_, i) => a + (b - a) * i / count), top = (s: number) => height(s) + SPANDREL;
    for (const side of [-1, 1]) {
      const wall = line(side, face), n = dir(0, 0, side), low = (s: number) => arch(s).y;
      for (let i = 1; i < stations.length; i++) patch(wall, stations[i - 1], stations[i], low, top, -0.015, -0.015, JOINT);
      // kvádry po řadách, dole je kryje věnec klenáků, nahoře konzoly
      const from = Math.min(low(a), low(b)), to = Math.max(...breaks.filter((s) => s > a && s < b).map(top), top(a), top(b));
      for (let c = Math.floor(from / COURSE); c * COURSE < to; c++) {
        const stops = range(a, b, 1.1, (c % 2 ? 0.55 : 0) + 0.3 * random(c, k));
        for (let i = 1; i < stops.length; i++) {
          const u = stops[i - 1], v = stops[i], lo = (s: number) => Math.max(c * COURSE, low(s)), hi = (s: number) => Math.min((c + 1) * COURSE, top(s));
          if (hi(u) - lo(u) < 0.03 || hi(v) - lo(v) < 0.03) continue;
          row(wall, [u, v], 5, lo, hi, 0, 0, () => SPANDRELS[Math.floor(random(c * 13 + i, k * 5 + side) * SPANDRELS.length)]);
        }
      }
      // klenáky: světlé hladké, tmavé vystupují a mají sražené hrany
      for (let i = 0; i < count; i++) {
        const u = stations[i] + 0.006, v = stations[i + 1] - 0.006, dark = i % 2 === 0, st = (dark ? DARK : LIGHT)[Math.floor(random(i, k * 7 + side) * 4)], g = dark ? 0.13 : 0.07;
        const p = (s: number, r: number, out: number) => {
          const e = arch(s), cap = Math.min(r, (top(s) - e.y) / Math.max(0.3, -e.ny));
          return at(Math.max(a, Math.min(b, s - e.ns * cap)), side * (face + out), e.y - e.ny * cap);
        };
        const w = v - u, e = 0.05, outer: [V3, V3, V3, V3] = [p(u, 0, g), p(v, 0, g), p(v, RING, g), p(u, RING, g)];
        if (dark) {
          const inner: [V3, V3, V3, V3] = [p(u + w * 0.09, e, g + 0.06), p(v - w * 0.09, e, g + 0.06), p(v - w * 0.09, RING - e, g + 0.06), p(u + w * 0.09, RING - e, g + 0.06)];
          for (let j = 0; j < 4; j++) { const l = (j + 1) % 4; quad([outer[j], outer[l], inner[l], inner[j]], n, st); }
          quad(inner, n, st);
          for (const [s, sign] of [[u, -1], [v, 1]]) quad([p(s, 0, 0.06), p(s, 0, g), p(s, RING, g), p(s, RING, 0.06)], dir(sign, 0, 0), st);
        } else quad(outer, n, st);
        const q = arch((u + v) / 2);
        if (top((u + v) / 2) - q.y > -q.ny * RING + 0.05) quad([p(u, RING, g), p(v, RING, g), p(v, RING, -0.02), p(u, RING, -0.02)], dir(0, 1, 0), st);
        quad([p(u, 0, g), p(v, 0, g), p(v, 0, -0.02), p(u, 0, -0.02)], dir(q.ns, q.ny, 0), st);
      }
    }
    // podhled: řady kvádrů napříč mostem, od čel dovnitř tmavne
    const cols = [-face, -face * 0.72, 0, face * 0.72, face], light = [0.85, 0.5, 0.36, 0.5, 0.85];
    let run = 0;
    for (let i = 0; i < count; i++) {
      const p = arch(stations[i]), q = arch(stations[i + 1]), l = Math.hypot(q.s - p.s, q.y - p.y), np = dir(p.ns, p.ny, 0), nq = dir(q.ns, q.ny, 0);
      for (let c = 1; c < cols.length; c++) quad([at(p.s, cols[c - 1], p.y), at(q.s, cols[c - 1], q.y), at(q.s, cols[c], q.y), at(p.s, cols[c], p.y)], [np, nq, nq, np], VAULT,
        [[cols[c - 1], run], [cols[c - 1], run + l], [cols[c], run + l], [cols[c], run]], [light[c - 1], light[c - 1], light[c], light[c]]);
      run += l;
    }
  });

  // ---- římsa na konzolách ----
  for (const side of [-1, 1]) {
    const edge = line(side, hw), stops = [...new Set([...range(0, END, 8), ...breaks.filter((s) => s > 0 && s < END)])].sort((x, y) => x - y);
    sweep(edge, stops, [[0.05, SPANDREL - 0.06], [0.11, SPANDREL - 0.02], [0.11, SPANDREL + 0.06], [0.07, SPANDREL + 0.08], [0.07, CONSOLE - 0.02], [0.2, CONSOLE], [0.26, CONSOLE + 0.05], [0.26, -0.04], [0.21, 0], [0.21, 0.05], [-0.02, 0.05]] as P2[], height, TRIM);
    m.fine(() => {
      for (let s = 0.6; s < END - 0.3; s += 0.95) {
        if (d.piers.some((p) => p.river && Math.abs(s - p.s) < p.half)) continue;
        const y = height(s), w = 0.16, c = (k: number, o: number, h: number) => at(s + k * w, side * (hw + o), y + h);
        quad([c(-1, 0.23, CONSOLE - 0.12), c(1, 0.23, CONSOLE - 0.12), c(1, 0.23, CONSOLE + 0.02), c(-1, 0.23, CONSOLE + 0.02)], dir(0, 0, side), CORBEL);
        quad([c(-1, 0.07, SPANDREL + 0.08), c(1, 0.07, SPANDREL + 0.08), c(1, 0.23, CONSOLE - 0.12), c(-1, 0.23, CONSOLE - 0.12)], dir(0, -0.7, side * 0.7), CORBEL);
        for (const k of [-1, 1]) quad([c(k, 0.07, SPANDREL + 0.08), c(k, 0.23, CONSOLE - 0.12), c(k, 0.23, CONSOLE + 0.02), c(k, 0.07, CONSOLE + 0.02)], dir(k, 0, 0), CORBEL, null, [0.7, 0.9, 0.7, 0.55]);
      }
    });
  }
}
