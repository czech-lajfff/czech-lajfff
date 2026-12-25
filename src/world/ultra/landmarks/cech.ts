// Čechův most v Ultra: osm nýtovaných obloukových žeber s příčníky, podélníky a ztužením, příhradové čelo s reliéfními
// poli, litinová římsa a kamenné pilíře s bosovaným zhlavím a průchodem. Osu, výšky, oblouky a obrys pilířů předává
// Bridges.ts, takže průjezdy i kolize jsou stejné jako u běžného mostu. Deska, vozovka, zábradlí a sloupy zůstávají běžné.
// Architekt J. Koula, 1908; podstavce světlonošek zůstávají bez soch (K. Opatrný † 1961), reliéfní pole jsou jen obecná.
// Předlohy: docs/visuals/mosty-cechuv-legii.md.
import * as THREE from 'three';
import { archAt } from '../../charlesLayout';
import { hydra as carving } from './hydra';
import { KIND, LAYER, roundArch, type Mason, type P2, type Stone } from './mason';

export interface CechSpan { a: number; b: number; crown: number; rise: number; cover: number }
/** `left` a `right` jsou líce zhlaví (odsazení od osy), `river` pilíř ve vodě */
export interface CechPier { s: number; half: number; bottom: number; top: number; left: number; right: number; river: boolean }
/** zlomy mostovky s výškami, oblouky, pilíře a hladina; `origin` je začátek osy a `u` její směr [x, z] */
export interface CechBody { origin: [number, number]; u: [number, number]; hw: number; breaks: number[]; heights: number[]; spans: CechSpan[]; piers: CechPier[]; water: number }

type V3 = THREE.Vector3;
/** pod mostovku dopadá z lamp nad ní jen pětina světla, stejně jako u běžného mostu */
const SHADE = 0.8;
export const CECH_RIBS = 8;
/** výška stojiny žebra, spodek desky a výška čelního nosníku pod ní */
const RIB = 0.72, SLAB = 0.6, GIRDER = 0.42;
const iron = (color: string, soot = 0.2): Stone => ({ color, kind: KIND.granite, soot, rough: 0.55, shade: SHADE });
const FACE = iron('#84a592', 0.12), EDGE = iron('#6d9280'), INNER = iron('#587a69', 0.3), LACE = iron('#4e6e5e', 0.35), CEILING = iron('#38483f', 0.45);
const RIM: Stone = { color: '#8f9a8b', kind: KIND.granite, soot: 0.3, rough: 0.6 }, RELIEF: Stone = { color: '#5a4b41', kind: KIND.granite, soot: 0.35, rough: 0.6, shade: SHADE };
const SOCKET: Stone = { color: '#25211f', rough: 0.6, shade: SHADE }, BULB: Stone = { color: '#e4e2da', rough: 0.35, shade: SHADE };
const block = (color: string, more: Partial<Stone> = {}): Stone => ({ color, layer: LAYER.stone, soot: 0.35, shade: SHADE, ...more });
const DRUM = ['#8b8a84', '#7f7e79', '#94928b', '#86847c', '#8f8b83'].map((c) => block(c)), WET = block('#4d4d42', { rough: 0.55, soot: 0.5 });
const JOINT = block('#4a4844', { soot: 0.5 }), BODY = block('#918e87', { kind: KIND.ashlar }), VAULT = block('#84817a', { soot: 0.45 }), CONE = block('#9a968d', { kind: KIND.ashlar });

export function cech(m: Mason, d: CechBody): void {
  const { breaks, heights, water, hw } = d, [ux, uz] = d.u;
  const height = (s: number) => {
    let i = 1;
    while (i < breaks.length - 1 && breaks[i] < s) i++;
    return heights[i - 1] + (heights[i] - heights[i - 1]) * (s - breaks[i - 1]) / (breaks[i] - breaks[i - 1]);
  };
  const at = (s: number, o: number, y: number): V3 => new THREE.Vector3(s * ux + o * uz, y, s * uz - o * ux), dir = (s: number, y: number, o: number): V3 => at(s, o, y);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  /** čtyřúhelník lícem k normále; se čtyřmi normálami se stínuje hladce */
  const quad = (p: [V3, V3, V3, V3], n: V3 | [V3, V3, V3, V3], st: Stone, uv: [P2, P2, P2, P2] | null = null, ao: [number, number, number, number] = [1, 1, 1, 1]) => {
    const out = Array.isArray(n) ? n[0].clone().add(n[2]) : n;
    const back = e1.subVectors(p[2], p[0]).cross(e2.subVectors(p[3], p[1])).dot(out) < 0, [i, j, k, l] = back ? [0, 3, 2, 1] : [0, 1, 2, 3];
    for (const [a, b, c] of [[i, j, k], [i, k, l]])
      if (e1.subVectors(p[b], p[a]).cross(e2.subVectors(p[c], p[a])).lengthSq() > 1e-10) m.tri(p[a], p[b], p[c], st, Array.isArray(n) ? [n[a], n[b], n[c]] : null, uv && [uv[a], uv[b], uv[c]], [ao[a], ao[b], ao[c]]);
  };
  /** válcovaný prut: hranol s šířkou `w` napříč mostem nebo k ose `across` a tloušťkou `t` */
  const bar = (a: V3, b: V3, w: number, t: number, st: Stone, across: V3) => {
    const axis = b.clone().sub(a).normalize(), side = across.clone().addScaledVector(axis, -across.dot(axis)).normalize(), up = axis.clone().cross(side);
    const c = (p: V3, i: number, j: number) => p.clone().addScaledVector(side, i * w / 2).addScaledVector(up, j * t / 2);
    for (const [i, j, k, l, n] of [[-1, 1, 1, 1, up], [-1, -1, 1, -1, up.clone().negate()], [1, -1, 1, 1, side], [-1, -1, -1, 1, side.clone().negate()]] as const)
      quad([c(a, i, j), c(b, i, j), c(b, k, l), c(a, k, l)], n, st);
  };
  const ACROSS = dir(0, 0, 1), ALONG = dir(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
  const ribs = Array.from({ length: CECH_RIBS }, (_, i) => (i / (CECH_RIBS - 1) * 2 - 1) * (hw - 0.17));

  // ---- ocelová pole ----
  for (const [k, span] of d.spans.entries()) {
    const { a, b } = span, panels = Math.round((b - a) / 2.45 / 2) * 2, step = (b - a) / panels, sub = 2;
    const low = (s: number) => Math.min(archAt(a, b, span.crown, span.rise, s).y, height(s) - span.cover);
    const beam = (s: number) => height(s) - SLAB, girder = (s: number) => beam(s) - GIRDER, top = (s: number) => Math.min(low(s) + RIB, beam(s) - 0.04);
    const nodes = Array.from({ length: panels + 1 }, (_, i) => a + i * step), arc = Array.from({ length: panels * sub + 1 }, (_, i) => a + i * step / sub);
    const slope = (s: number) => { const e = 0.05, t = (low(Math.min(b, s + e)) - low(Math.max(a, s - e))) / (Math.min(b, s + e) - Math.max(a, s - e)), l = Math.hypot(1, t); return dir(-t / l, 1 / l, 0); };
    for (const [i, o] of ribs.entries()) {
      const side = i === 0 ? -1 : i === ribs.length - 1 ? 1 : 0, web = side ? FACE : INNER, w = 0.2;
      let run = 0;
      for (let j = 1; j < arc.length; j++) {
        const p = arc[j - 1], q = arc[j], l = Math.hypot(q - p, low(q) - low(p)), np = slope(p), nq = slope(q), dn = [np.clone().negate(), nq.clone().negate()];
        for (const f of [-1, 1]) {
          const t = o + f * 0.02;
          quad([at(p, t, low(p)), at(q, t, low(q)), at(q, t, top(q)), at(p, t, top(p))], dir(0, 0, f), f === side ? FACE : INNER, [[run, 0], [run + l, 0], [run + l, RIB], [run, RIB]]);
          // svislé hrany pásnic
          for (const [y, st] of [[low, side ? EDGE : INNER], [(s: number) => top(s) - 0.035, side ? EDGE : INNER]] as const)
            quad([at(p, o + f * w, y(p)), at(q, o + f * w, y(q)), at(q, o + f * w, y(q) + 0.035), at(p, o + f * w, y(p) + 0.035)], dir(0, 0, f), st);
        }
        const flange = (y: (s: number) => number, n: [V3, V3], st: Stone) => quad([at(p, o - w, y(p)), at(q, o - w, y(q)), at(q, o + w, y(q)), at(p, o + w, y(p))], [n[0], n[1], n[1], n[0]], st, [[run, 0], [run + l, 0], [run + l, 0.4], [run, 0.4]]);
        flange(low, [dn[0], dn[1]], web); flange(top, [np, nq], web);
        flange((s) => low(s) + 0.035, [np, nq], web); flange((s) => top(s) - 0.035, [dn[0], dn[1]], web);
        run += l;
      }
    }
    // svislice a diagonály: u podpěr klesají od desky k vrcholu, uprostřed čel jsou plná reliéfní pole
    const gap = (s: number) => girder(s) - top(s), solid = (i: number) => Math.min(gap(nodes[i]), gap(nodes[i + 1])) < 0.95;
    for (const [i, o] of ribs.entries()) {
      const side = i === 0 ? -1 : i === ribs.length - 1 ? 1 : 0, st = side ? FACE : INNER;
      for (const [j, s] of nodes.entries()) {
        const x = Math.max(a + 0.1, Math.min(b - 0.1, s));
        if (beam(x) - top(x) > 0.1) bar(at(x, o, top(x) - 0.02), at(x, o, beam(x)), 0.16, 0.18, st, ACROSS);
        // výztuhy stojiny žebra
        if (side) bar(at(x, o + side * 0.05, low(x) + 0.03), at(x, o + side * 0.05, top(x) - 0.03), 0.07, 0.09, EDGE, ACROSS);
        if (j === panels || side && solid(j)) continue;
        const left = (s + step / 2) < (a + b) / 2, from = left ? s : nodes[j + 1], to = left ? nodes[j + 1] : s;
        if (gap(from) > 0.45) bar(at(from + (left ? 0.1 : -0.1), o, girder(from) + (side ? 0 : 0.2)), at(to - (left ? 0.1 : -0.1), o, top(to)), 0.13, 0.15, st, ACROSS);
      }
      if (!side) continue;
      for (let j = 0; j < panels; j++) if (solid(j)) relief(nodes[j] + 0.09, nodes[j + 1] - 0.09, (s) => top(s) - 0.01, (s) => girder(s) + 0.01, o - side * 0.02, side, j + k * 31);
    }
    // příčníky pod deskou, podélníky mezi žebry a tmavý podhled
    for (const s of nodes) {
      const x = Math.max(a + 0.12, Math.min(b - 0.12, s)), y = beam(x), h = Math.min(0.44, Math.max(0.12, y - low(x) - 0.1));
      bar(at(x, -hw + 0.2, y - h / 2), at(x, hw - 0.2, y - h / 2), 0.03, h, LACE, ALONG);
      bar(at(x, -hw + 0.2, y - h), at(x, hw - 0.2, y - h), 0.24, 0.035, INNER, ALONG);
    }
    for (let j = 1; j < nodes.length; j++) {
      const p = nodes[j - 1], q = nodes[j];
      quad([at(p, -hw, beam(p) - 0.01), at(q, -hw, beam(q) - 0.01), at(q, hw, beam(q) - 0.01), at(p, hw, beam(p) - 0.01)], DOWN, CEILING, null, [0.6, 0.6, 0.6, 0.6]);
      for (let i = 1; i < ribs.length; i++) { const o = (ribs[i] + ribs[i - 1]) / 2; bar(at(p, o, beam(p) - 0.12), at(q, o, beam(q) - 0.12), 0.12, 0.22, LACE, ACROSS); }
    }
    // ztužení: rozpěry a kříže v ploše spodních pásnic, příčné kříže mezi svislicemi
    for (let i = 1; i < ribs.length; i++) {
      const l = ribs[i - 1] + 0.05, r = ribs[i] - 0.05;
      for (const [j, s] of nodes.entries()) {
        const x = Math.max(a + 0.15, Math.min(b - 0.15, s)), y = low(x) + 0.12, t = Math.min(top(x) + 0.05, beam(x) - 0.5), h = beam(x) - 0.45;
        bar(at(x, l, y), at(x, r, y), 0.1, 0.1, INNER, ALONG);
        if (h - t > 0.7) {
          bar(at(x, l, t), at(x, r, h), 0.08, 0.08, LACE, ALONG); bar(at(x + 0.05, l, h), at(x + 0.05, r, t), 0.08, 0.08, LACE, ALONG);
          bar(at(x, l, t), at(x, r, t), 0.09, 0.09, LACE, ALONG);
        }
        if (j === panels) continue;
        const z = Math.min(b - 0.15, nodes[j + 1]);
        m.fine(() => { bar(at(x, l, y + 0.03), at(z, r, low(z) + 0.15), 0.09, 0.05, INNER, dir(0, 0, 1)); bar(at(x, r, y - 0.03), at(z, l, low(z) + 0.09), 0.09, 0.05, INNER, dir(0, 0, 1)); });
      }
    }
    for (const side of [-1, 1]) {
      const o = side * (hw - 0.17), out = dir(0, 0, side);
      // dvojice žárovek v kruhových objímkách na stojině čelního žebra
      m.fine(() => {
        for (let j = 0; j < panels; j++) for (const f of [0.34, 0.66]) {
          const s = nodes[j] + step * f, y = (low(s) + top(s)) / 2, r = 0.19;
          const ring = (q: number, rr: number, g: number) => at(s + rr * Math.cos(q * Math.PI / 5), o + side * g, y + rr * Math.sin(q * Math.PI / 5));
          for (let q = 0; q < 10; q++) for (const [r0, g0, r1, g1, st] of [[r, 0.02, r, 0.06, SOCKET], [r, 0.06, 0.1, 0.045, SOCKET], [0.09, 0.045, 0.085, 0.14, BULB], [0.085, 0.14, 0, 0.19, BULB]] as const) {
            const n = ring(q + 0.5, 1, 0).sub(at(s, o, y)).multiplyScalar(r0 === r1 ? 1 : 0.35).addScaledVector(out, r0 === r1 ? 0 : 1);
            quad([ring(q, r0, g0), ring(q + 1, r0, g0), ring(q + 1, r1, g1), ring(q, r1, g1)], n, st);
          }
        }
      });
    }
  }

  /** bronzové pole s obecným reliéfem (vlny a hřbety), v dálce hladké */
  function relief(p: number, q: number, y0: (s: number) => number, y1: (s: number) => number, o: number, side: number, seed: number): void {
    if (Math.max(y1(p) - y0(p), y1(q) - y0(q)) < 0.08) return;
    const n = 12, r = 5, depth = (u: number, v: number) => {
      const wave = Math.sin(u * 7 + seed * 1.7 + 2.2 * Math.sin(v * 3 + seed)) * Math.cos(v * 5 - u * 3 + seed * 0.6);
      return 0.055 * wave * Math.sin(Math.PI * u) ** 0.4 * Math.sin(Math.PI * v) ** 0.4;
    };
    const pos = (u: number, v: number, g = depth(u, v)) => { const s = p + (q - p) * u, lo = y0(s); return at(s, o + side * g, lo + Math.max(0.02, y1(s) - lo) * v); };
    const out = dir(0, 0, side);
    m.far(() => quad([pos(0, 0, 0), pos(1, 0, 0), pos(1, 1, 0), pos(0, 1, 0)], out, RELIEF));
    m.fine(() => {
      const normal = (i: number, j: number) => {
        const u = i / n, v = j / r, e = 0.02, du = pos(Math.min(1, u + e), v).sub(pos(Math.max(0, u - e), v)), dv = pos(u, Math.min(1, v + e)).sub(pos(u, Math.max(0, v - e))), c = du.cross(dv).normalize();
        return c.dot(out) < 0 ? c.negate() : c;
      };
      for (let i = 0; i < n; i++) for (let j = 0; j < r; j++)
        quad([pos(i / n, j / r), pos((i + 1) / n, j / r), pos((i + 1) / n, (j + 1) / r), pos(i / n, (j + 1) / r)], [normal(i, j), normal(i + 1, j), normal(i + 1, j + 1), normal(i, j + 1)], RELIEF);
    });
  }

  // ---- čelní nosník a litinová římsa mezi pilíři ----
  const ends = d.piers.map((p) => [p.s - p.half, p.s + p.half]);
  for (let k = 1; k < ends.length; k++) for (const side of [-1, 1]) {
    const a = ends[k - 1][1], b = ends[k][0], cuts = [a, ...breaks.filter((s) => s > a + 0.1 && s < b - 0.1), b], out = dir(0, 0, side);
    const profile: [number, number, Stone][] = [[-0.12, -SLAB - GIRDER, FACE], [0.06, -SLAB - GIRDER, FACE], [0.06, -SLAB - GIRDER + 0.04, FACE], [-0.1, -SLAB - GIRDER + 0.04, FACE], [-0.1, -SLAB - 0.04, FACE],
      [0.1, -SLAB - 0.04, FACE], [0.1, -SLAB, FACE], [0.04, -SLAB, RIM], [0.05, -0.42, RIM], [0.12, -0.3, RIM], [0.26, -0.2, RIM], [0.3, -0.18, RIM], [0.3, -0.04, RIM], [0.24, 0.01, RIM], [-0.05, 0.02, RIM]];
    for (let i = 1; i < cuts.length; i++) for (let j = 1; j < profile.length; j++) {
      const [g0, h0] = profile[j - 1], [g1, h1, st] = profile[j], p = cuts[i - 1], q = cuts[i], n = dir(0, -(g1 - g0), side * (h1 - h0)).normalize();
      // profil jde zdola nahoru a ven, vodorovné plochy míří od středu nosníku
      if (Math.abs(h1 - h0) < 1e-6) n.set(0, g1 > g0 ? -1 : 1, 0);
      quad([at(p, side * (hw + g0), height(p) + h0), at(q, side * (hw + g0), height(q) + h0), at(q, side * (hw + g1), height(q) + h1), at(p, side * (hw + g1), height(p) + h1)], n, st);
    }
    quad([at(a, side * (hw - 0.14), height(a) - SLAB - GIRDER), at(b, side * (hw - 0.14), height(b) - SLAB - GIRDER), at(b, side * (hw - 0.14), height(b) - SLAB), at(a, side * (hw - 0.14), height(a) - SLAB)], out.clone().negate(), INNER);
    // drobné konzolky římsy
    m.fine(() => {
      for (let s = a + 0.3, n = 0; s < b - 0.2; s += 0.49, n++) {
        const big = n % 5 === 0, w = big ? 0.14 : 0.05;
        bar(at(s, side * (hw + 0.05), height(s) - (big ? 0.56 : 0.48)), at(s, side * (hw + (big ? 0.33 : 0.27)), height(s) - (big ? 0.12 : 0.16)), w, big ? 0.12 : 0.05, RIM, ALONG);
      }
    });
  }

  // ---- pilíře ----
  const drumTop = (i: number) => Math.min(...[d.spans[i - 1], d.spans[i]].map((q) => q.crown - q.rise)) - 0.2;
  for (const [i, p] of d.piers.entries()) {
    const { s, half } = p;
    if (!p.river) { // opěra na břehu
      const o = hw + 0.3, c = [[-half, -o], [half, -o], [half, o], [-half, o]] as const;
      for (let e = 0; e < 4; e++) {
        const [a0, b0] = c[e], [a1, b1] = c[(e + 1) % 4], n = dir((a0 + a1) / 2 / half, 0, (b0 + b1) / 2 / o), l = Math.hypot(a1 - a0, b1 - b0);
        const y0 = p.bottom, t0 = height(s + a0) - 0.05, t1 = height(s + a1) - 0.05;
        quad([at(s + a0, b0, y0), at(s + a1, b1, y0), at(s + a1, b1, t1), at(s + a0, b0, t0)], n, BODY, [[0, y0], [l, y0], [l, t1], [0, t0]]);
      }
      continue;
    }
    const cap = drumTop(i), face = hw + 0.55, wall = 6.2, foot = water - 0.9;
    // bosované zhlaví: vrstvy s hlubokou spárou, dole se rozšiřuje
    const NOSE = 3.4, SEG = 16, courses = Math.round((cap - foot) / 0.62), rise = (cap - foot) / courses;
    const grow = (y: number) => 0.95 * Math.max(0, Math.min(1, (cap - y) / (cap - water))) ** 1.4;
    for (const side of [-1, 1]) {
      const tip = Math.abs(side < 0 ? p.left : p.right) + 0.15, c = tip - NOSE;
      /** obvod zhlaví: bok od průchodu, půlelipsa a druhý bok; `g` rozšíření, `t` 0 až 1 */
      const path = Array.from({ length: SEG + 1 }, (_, j) => j * Math.PI / SEG);
      const point = (j: number, g: number, y: number): V3 => {
        if (j < -1 || j > SEG + 1) return at(s + (j < 0 ? 1 : -1) * (half - 0.3), side * wall, y); // návrat k líci středu pilíře
        if (j < 0 || j > SEG) return at(s + (j < 0 ? 1 : -1) * (half + g * 0.35), side * wall, y);
        return at(s + (half + g * 0.35) * Math.cos(path[j]), side * (c + (NOSE + g) * Math.sin(path[j])), y);
      };
      const normal = (j: number): V3 => j < 0 || j > SEG ? dir(j < 0 ? 1 : -1, 0, 0) : dir(Math.cos(path[j]) / half, 0, side * Math.sin(path[j]) / NOSE).normalize();
      const ring = (y0: number, g0: number, y1: number, g1: number, st: Stone | ((j: number) => Stone), ao = 1) => {
        for (let j = -2; j <= SEG + 1; j++) {
          const cheek = j < -1 || j > SEG, n0 = cheek ? dir(0, 0, -side) : normal(j), n1 = cheek ? n0.clone() : normal(j + 1), tilt = (g0 - g1) / Math.max(0.02, y1 - y0);
          for (const n of [n0, n1]) { n.y = Math.max(-1.5, Math.min(1.5, tilt)); n.normalize(); }
          quad([point(j, g0, y0), point(j + 1, g0, y0), point(j + 1, g1, y1), point(j, g1, y1)], [n0, n1, n1, n0], typeof st === 'function' ? st(j) : st,
            [[j * 0.6, y0], [j * 0.6 + 0.6, y0], [j * 0.6 + 0.6, y1], [j * 0.6, y1]], [ao, ao, 1, 1]);
        }
      };
      ring(p.bottom, grow(foot), foot, grow(foot), WET);
      for (let k = 0; k < courses; k++) {
        const y0 = foot + k * rise, y1 = y0 + rise, g0 = grow(y0), g1 = grow(y1), wet = y0 < water + 0.05;
        ring(y0, g0 - 0.07, y0 + 0.05, g0 - 0.07, JOINT, 0.5);
        ring(y0 + 0.05, g0 - 0.07, y0 + 0.1, g0 + 0.03, wet ? WET : DRUM[k % DRUM.length], 0.7);
        const tone = (j: number) => wet ? WET : DRUM[(Math.floor((j + 1 + (k % 2) * 2) / 4) * 3 + k * 2) % DRUM.length];
        ring(y0 + 0.1, g0 + 0.03, y1 - 0.05, g1 + 0.03, tone);
        ring(y1 - 0.05, g1 + 0.03, y1, g1 - 0.07, tone);
      }
      // hladký pás nad zhlavím; po proudu kartuš s hydrami, proti proudu kužel k pylonu a užší pylon
      const hydra = side < 0, band = cap + (hydra ? 1.25 : 0.4), crown = height(s) - 1.15;
      ring(cap, -0.07, cap + 0.06, 0.06, BODY); ring(cap + 0.06, 0.06, cap + 0.24, 0.06, BODY); ring(cap + 0.24, 0.06, cap + 0.3, -0.05, BODY); ring(cap + 0.3, -0.05, band, -0.05, BODY);
      const reach = hydra ? c + NOSE - 2.0 : c + NOSE - 0.05, width = hydra ? 0.62 : 1, rows = 9;
      if (hydra) for (let j = -1; j <= SEG; j++) m.tri(...(side < 0 ? [point(j + 1, -0.05, band), point(j, -0.05, band)] : [point(j, -0.05, band), point(j + 1, -0.05, band)]) as [V3, V3], at(s, side * (face - 0.4), band), BODY, [UP, UP, UP]);
      const shell = (t: number, q: number): V3 => {
        const far = face - 0.3 + (reach - face + 0.3) * (1 - t ** 1.5), w = (half - 0.05) * width * (1 - 0.5 * t), y = band + (crown - band) * t, bulge = Math.min(NOSE, far - (face - 0.35));
        const base = far - bulge;
        if (q <= 0 || q >= 1) return at(s + (q <= 0 ? w : -w), side * (face - 0.4), y);
        const a = (q - 0.1) / 0.8 * Math.PI;
        return at(s + w * Math.cos(a), side * (base + bulge * Math.max(0, Math.sin(a))), y);
      };
      const stops = [0, ...Array.from({ length: 13 }, (_, j) => 0.1 + 0.8 * j / 12), 1];
      /** hladká normála kužele z okolních bodů */
      const bend = (r: number, j: number): V3 => {
        const q = stops[Math.max(1, Math.min(stops.length - 2, j))], f = r / rows, e = 0.02;
        const n = shell(f, Math.min(0.9, q + e)).sub(shell(f, Math.max(0.1, q - e))).cross(shell(Math.min(1, f + e), q).sub(shell(Math.max(0, f - e), q))).normalize();
        return n.dot(shell(f, q).sub(at(s, side * (face - 0.4), band + (crown - band) * f - 0.5))) < 0 ? n.negate() : n;
      };
      for (let r = 0; r < rows; r++) for (let j = 1; j < stops.length; j++) {
        const q: [V3, V3, V3, V3] = [shell(r / rows, stops[j - 1]), shell(r / rows, stops[j]), shell((r + 1) / rows, stops[j]), shell((r + 1) / rows, stops[j - 1])];
        quad(q, [bend(r, j - 1), bend(r, j), bend(r + 1, j), bend(r + 1, j - 1)], CONE, q.map((v, e) => [stops[e === 0 || e === 3 ? j - 1 : j] * 7, v.y]) as [P2, P2, P2, P2]);
      }
      // po proudu kartuš s hydrami, proti proudu zůstává světlonoška bez sochy: jen volutová konzola
      if (hydra) {
        // předek kartuše 0,55 m za hranou římsy; líc pod ní má tvar půlelipsy zhlaví
        const front = tip - 0.55, axes = new THREE.Matrix4().makeBasis(dir(half, 0, 0), dir(0, half, 0), dir(0, 0, side * half)).setPosition(at(s, side * front, band));
        carving(m, axes, half, CONE, SHADE, (x) => (c + (NOSE - 0.05) * Math.sqrt(1 - x * x) - front) / half);
      } else {
        const spiral = Array.from({ length: 22 }, (_, j) => { const a = 0.5 + j * 0.36, r = 0.62 - j * 0.024; return [tip + 0.35 + r * Math.cos(a), cap + 1.3 + r * Math.sin(a)] as P2; });
        m.fine(() => {
          for (let j = 1; j < spiral.length; j++) bar(at(s, side * spiral[j - 1][0], spiral[j - 1][1]), at(s, side * spiral[j][0], spiral[j][1]), 0.8, 0.14, CONE, ALONG);
          bar(at(s, side * (tip - 0.05), cap + 0.1), at(s, side * spiral[0][0], spiral[0][1]), 0.8, 0.35, CONE, ALONG);
        });
      }
    }
    // střed pilíře s klenutým průchodem
    const hole = 4.7, spring = water + 0.75, mouth = roundArch(hole, spring - p.bottom, 14);
    for (const f of [-1, 1]) {
      const frame = new THREE.Matrix4().makeBasis(dir(0, 0, -f), UP, dir(f, 0, 0)).setPosition(at(s + f * (half - 0.03), 0, p.bottom));
      if (frame.determinant() < 0) frame.makeBasis(dir(0, 0, f), UP, dir(f, 0, 0)).setPosition(at(s + f * (half - 0.03), 0, p.bottom));
      m.wall(frame, [[-wall, 0], [wall, 0], [wall, cap - p.bottom + 0.06], [-wall, cap - p.bottom + 0.06]], [mouth], VAULT);
      m.reveal(frame, mouth, 0, -(half - 0.03), VAULT);
    }
    // blok nad ním nese desku, v líci mostu z něj vystupuje pylon se sloupkem zábradlí
    for (const f of [-1, 1]) {
      const y0 = cap, y1 = height(s + f * half) - 0.03;
      quad([at(s + f * half, -face, y0), at(s + f * half, face, y0), at(s + f * half, face, y1), at(s + f * half, -face, y1)], dir(f, 0, 0), BODY, [[0, y0], [face * 2, y0], [face * 2, y1], [0, y1]]);
      quad([at(s - half, f * face, y0), at(s + half, f * face, y0), at(s + half, f * face, height(s + half) - 0.03), at(s - half, f * face, height(s - half) - 0.03)], dir(0, 0, f), BODY, [[0, y0], [half * 2, y0], [half * 2, y1], [0, y1]]);
      const y = Math.max(height(s - half), height(s + half)), side = f * (hw + 0.17), c = at(s, side, 0), yaw = Math.atan2(-uz, ux);
      m.box(c.x, c.z, half * 2 + 0.06, 0.78, y - 0.7, y + 1.12, BODY, yaw);
      m.box(c.x, c.z, half * 2 + 0.3, 1.0, y + 1.12, y + 1.26, CONE, yaw);
      m.box(c.x, c.z, half * 2 + 0.2, 0.94, y - 0.12, y + 0.1, CONE, yaw);
    }
  }
}
