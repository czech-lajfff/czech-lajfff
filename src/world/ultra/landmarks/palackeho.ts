// Palackého most v Ultra: bosované pilíře s půlválcovým zhlavím, růžové polosloupy, kvádry poprsních zdí, klenáky,
// plastické konzoly pod chodníky, arkýře a kuželkové zábradlí. Osu, výšky, klenby a pilíře předává Bridges.ts, takže
// obrys, průjezdy i kolize jsou stejné jako u běžného mostu. Vozovka, chodníky a opěry zůstávají běžné.
// Předlohy: docs/visuals/palackeho-most.md.
import * as THREE from 'three';
import { archAt } from '../../charlesLayout';
import {
  PALACKEHO_FACE as FACE, PALACKEHO_FRAME as f, PALACKEHO_PARAPET as parapet, PALACKEHO_PIER_HALF as HALF, PALACKEHO_PIERS,
  PALACKEHO_UNDERPASS as END, type PalackehoSpan,
} from '../../palackehoLayout';
import { bridgeKit, level, random, range, type Path, type Spot } from './bridgeKit';
import { KIND, type Mason, type P2, type Stone } from './mason';

/** zlomy mostovky s výškami, klenby, pilíře od dna po patu kleneb a hladina; počátek souřadnic je [x, z] */
export interface PalackehoBody { origin: [number, number]; breaks: number[]; heights: number[]; spans: PalackehoSpan[]; piers: { s: number; bottom: number; top: number }[]; water: number }

type V3 = THREE.Vector3;
const COURSE = 0.55, SLAB = 0.45, RING = 0.95;
/** pod mostovku dopadá z lamp nad ní jen pětina světla, stejně jako u běžného mostu */
const SHADE = 0.8;
const stones = (colors: string[], more: Partial<Stone> = {}) => colors.map((color): Stone => ({ color, soot: 0.3, shade: SHADE, ...more }));
/**
 * Odstíny čtené z fotografií: zašlý pískovec, růžová žula, světlejší patka, tmavá žula pilířů. Textura kamene barvu
 * otepluje, žula je proto o něco chladnější, než má výsledně být.
 */
const SPANDREL = stones(['#988b70', '#a3967b', '#8f836c', '#a89b82', '#877d6b', '#78726a', '#68645f', '#878074', '#8d7b69', '#948b78', '#5c5956', '#8d826c']);
const PINK = stones(['#897369', '#806960', '#917d73', '#736059', '#7f6f68', '#957c73', '#685c58']);
const FOOT = stones(['#5d626a', '#51555c', '#666c73', '#474c58', '#585c62'], { soot: 0.4 });
const BASE = stones(['#3e4149', '#373b45', '#484c52', '#323741', '#505459', '#40444a'], { kind: KIND.boss, soot: 0.45 });
const ARCH = stones(['#494e58', '#3c414b', '#525760', '#424652', '#5a5e65'], { kind: KIND.boss, soot: 0.4 });
const JOINT: Stone = { color: '#393632', soot: 0.5, shade: SHADE }, VAULT: Stone = { color: '#57534d', kind: KIND.ashlar, soot: 0.45, shade: SHADE };
const RAIL: Stone = { color: '#434448', kind: KIND.granite, soot: 0.45 }, DARK: Stone = { ...RAIL, shade: SHADE }, MOSS: Stone = { ...DARK, color: '#494a3f', soot: 0.5 };
const POST: Stone = { color: '#665d50', kind: KIND.granite, soot: 0.35 }, BALUSTER: Stone = { color: '#b3a78f', soot: 0.18 };

export function palackeho(m: Mason, d: PalackehoBody): void {
  const { breaks, heights, water } = d;
  const height = (s: number) => {
    let i = 1;
    while (i < breaks.length - 1 && breaks[i] < s) i++;
    return heights[i - 1] + (heights[i] - heights[i - 1]) * (s - breaks[i - 1]) / (breaks[i] - breaks[i - 1]);
  };
  const at = (s: number, o: number, y: number): V3 => { const { x, z } = f.at(s, o); return new THREE.Vector3(x - d.origin[0], y, z - d.origin[1]); };
  const dir = (s: number, y: number, o: number): V3 => new THREE.Vector3(s * f.ux + o * f.uz, y, s * f.uz - o * f.ux);
  const { quad, patch, sweep, row, half } = bridgeKit(m, at, dir);
  const line = (side: number, o: number): Path => s => ({ s, o: side * o, ns: 0, no: side });

  // ---- pilíře ----
  for (const [i, { s, bottom, top }] of d.piers.entries()) {
    const noseLength = HALF * Math.PI, capTop = top, body = top - 0.36;
    for (const side of [-1, 1]) {
      const nose = half(s, side, FACE, HALF, 2.4), flank: Path = t => ({ s: s + side * HALF, o: t, ns: side, no: 0 });
      const arc = range(0, noseLength, noseLength / 12);
      for (const [path, stops, step] of [[nose, arc, 0.4], [flank, [-FACE, FACE], 20]] as const) {
        for (let k = 1; k < stops.length; k++) patch(path, stops[k - 1], stops[k], level(bottom), level(body), 0, 0, JOINT);
        const from = Math.floor(Math.max(bottom, water - 1.2) / COURSE), to = Math.ceil(body / COURSE);
        for (let c = from; c < to; c++) {
          const y0 = Math.max(bottom, c * COURSE), y1 = Math.min(body, (c + 1) * COURSE);
          if (y1 - y0 < 0.08) continue;
          // dřík se dolů rozšiřuje a u hladiny je porostlý
          const grow = 0.02 + Math.max(0, body - y1) * 0.022, wet = y0 < water + 0.3;
          row(path, path === nose ? range(0, noseLength, 1.04, c % 2 ? 0.52 : 0) : range(-FACE, FACE, 1.12, c % 2 ? 0.56 : 0), step,
            level(y0), level(y1), grow, 0.045, j => wet ? { ...BASE[1], color: '#3b3c33', rough: 0.55 } : BASE[Math.floor(random(c * 7 + j, i * 3 + side + step) * BASE.length)]);
        }
        // krycí římsa pilíře, nahoře s mechem
        sweep(path, [...stops], [[0, 0], [0.1, 0.05], [0.2, 0.09], [0.22, 0.14], [0.22, 0.27], [0.12, 0.36]], level(body), k => k > 3 ? MOSS : DARK);
      }
      // horní plocha římsy
      const rim = arc.map(nose);
      for (let k = 1; k < rim.length; k++) {
        const [a, b] = [rim[k - 1], rim[k]], p = (q: Spot) => at(q.s + q.ns * 0.12, q.o + q.no * 0.12, capTop);
        m.tri(...(side > 0 ? [p(a), p(b)] : [p(b), p(a)]) as [V3, V3], at(s, side * FACE, capTop), DARK);
      }
      quad([at(s, 0, capTop), at(s + side * (HALF + 0.12), 0, capTop), at(s + side * (HALF + 0.12), FACE, capTop), at(s, FACE, capTop)], dir(0, 1, 0), DARK, null, [0.5, 0.5, 0.8, 0.8]);
      quad([at(s, 0, capTop), at(s + side * (HALF + 0.12), 0, capTop), at(s + side * (HALF + 0.12), -FACE, capTop), at(s, -FACE, capTop)], dir(0, 1, 0), DARK, null, [0.5, 0.5, 0.8, 0.8]);

      // polosloup: patka s prstencem, růžový dřík po kvádrech, nahoře krakorec arkýře
      const y = height(s), neck = y - 1.95, foot = Math.floor(Math.min(top + 1.5, y - 2.2) / COURSE) * COURSE;
      const column = (r: number, c = FACE - 0.05) => half(s, side, c, r);
      const steps = (r: number, n = 14) => range(0, Math.PI * r, Math.PI * r / n);
      const plinth = column(1.5);
      sweep(plinth, steps(1.5), [[0.2, 0], [0.2, 0.3], [0.13, 0.36], [0.13, 0.46], [0.02, 0.55]], level(top), DARK);
      const shaft = (r: number, y0: number, y1: number, tones: Stone[], seed: number) => {
        const path = column(r);
        for (const [a, b] of steps(r).slice(1).map((t, k) => [steps(r)[k], t])) patch(path, a, b, level(y0), level(y1), -0.012, -0.012, JOINT);
        for (let c = Math.floor(y0 / COURSE); c * COURSE < y1 - 0.05; c++)
          row(path, range(0, Math.PI * r, 0.98, c % 2 ? 0.49 : 0), 0.34, level(Math.max(y0, c * COURSE)), level(Math.min(y1, (c + 1) * COURSE)), 0, 0,
            j => tones[Math.floor(random(c * 5 + j, seed + i * 11 + side) * tones.length)]);
      };
      if (foot > top + 0.55) shaft(1.5, top + 0.5, foot, FOOT, 3);
      sweep(column(1.38), steps(1.38), [[0.12, 0], [0, 0.02]], level(foot), DARK);
      if (neck > foot) shaft(1.38, foot, neck, PINK, 9);
      balcony(s, side, y, neck);
    }
  }

  // ---- arkýř nad pilířem: mísa z prstenců, krakorce, římsa a zábradlí ----
  function balcony(s: number, side: number, y: number, neck: number): void {
    const R = 2.15, C = 6.75, N = 18;
    // prstence se zvětšují a jejich střed se posouvá od líce zdi k arkýři
    const rings: [number, number, number][] = [[1.38, FACE - 0.05, neck], [1.52, FACE, neck + 0.04], [1.56, FACE + 0.05, neck + 0.2], [1.5, FACE + 0.08, neck + 0.26],
      [1.62, FACE + 0.2, neck + 0.42], [1.74, FACE + 0.42, neck + 0.62], [1.78, FACE + 0.5, neck + 0.86], [1.92, FACE + 0.78, neck + 1.1], [2.02, FACE + 0.98, neck + 1.3], [R, C, y - SLAB],
      [R + 0.1, C, y - SLAB + 0.05], [R + 0.13, C, y - 0.28], [R + 0.05, C, y - 0.2], [R + 0.05, C, y - 0.08], [R, C, y + 0.04]];
    for (let k = 1; k < rings.length; k++) {
      const [r0, c0, y0] = rings[k - 1], [r1, c1, y1] = rings[k];
      for (let j = 0; j < N; j++) {
        const p = (r: number, c: number, h: number, q: number) => { const a = q * Math.PI / N; return at(s + r * Math.cos(a), side * (c + r * Math.sin(a)), h); };
        const n = (q: number) => { const a = q * Math.PI / N, dr = r1 - r0 + (c1 - c0) * Math.sin(a), l = Math.hypot(dr, y1 - y0) || 1; return dir(Math.cos(a) * (y1 - y0) / l, -dr / l, side * Math.sin(a) * (y1 - y0) / l); };
        const [na, nb] = [n(j), n(j + 1)], len = R * Math.PI / N;
        quad([p(r0, c0, y0, j), p(r0, c0, y0, j + 1), p(r1, c1, y1, j + 1), p(r1, c1, y1, j)], [na, nb, nb, na], k < 10 ? DARK : RAIL, [[j * len, y0], [(j + 1) * len, y0], [(j + 1) * len, y1], [j * len, y1]], k < 10 ? [0.75, 0.75, 0.75, 0.75] : undefined);
      }
    }
    m.fine(() => {
      for (let q = 0; q < 7; q++) {
        const a = (q + 0.5) * Math.PI / 7, c = Math.cos(a), o = Math.sin(a), w = 0.17;
        const p = (r: number, k: number, h: number) => at(s + r * c - k * o, side * (FACE + 0.55 + r * o + k * c), h);
        corbel([[1.6, neck + 0.75], [1.78, neck + 0.72], [2.02, neck + 1.0], [2.12, y - 0.62], [2.2, y - 0.62], [2.2, y - SLAB]], y - SLAB,
          (r, k, h) => p(r, k * w, h), DARK);
      }
    });
    const rail = half(s, side, C, R), long = R * Math.PI, all = range(0, long, long / N);
    railing(rail, all, [0.02, long / 3, long * 2 / 3, long - 0.02], () => y);
  }

  /** konzola: spodní obrys [vyložení, výška] od zdi, rovný vršek; `p` převádí vyložení, stranu ±1 a výšku */
  function corbel(profile: P2[], topY: number, p: (r: number, k: number, y: number) => V3, st: Stone): void {
    const mid = p(profile[1][0], 0, topY - 0.2), lit: Stone = { ...st, color: '#4d4e51' };
    const toward = (q: V3) => q.clone().sub(mid);
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1], [r1, y1] = profile[i], a = p(r0, -1, y0), b = p(r0, 1, y0), c = p(r1, 1, y1), e = p(r1, -1, y1);
      const under = p(r1, 0, y1).sub(p(r0, 0, y0)).cross(b.clone().sub(a));
      if (under.dot(toward(p((r0 + r1) / 2, 0, (y0 + y1) / 2))) < 0) under.negate();
      quad([a, b, c, e], under, lit);
      for (const k of [-1, 1]) if (r1 - r0 > 1e-3)
        quad([p(r0, k, y0), p(r1, k, y1), p(r1, k, topY), p(r0, k, topY)], p(r0, k, topY).sub(p(r0, 0, topY)), st, null, [0.7, 0.9, 0.7, 0.55]);
    }
  }

  /** zábradlí na dráze: sokl, krycí deska, sloupky v `posts` a mezi nimi kuželky */
  function railing(path: Path, stops: number[], posts: number[], up: (s: number) => number): void {
    const w = parapet.width / 2, h = parapet.height;
    const coping: P2[] = [[0.13, 0.93], [w, 0.95], [w, h - 0.05], [w - 0.06, h], [0.06 - w, h], [-w, h - 0.05], [-w, 0.95], [-0.13, 0.93]];
    sweep(path, stops, [[0.14, 0], [0.14, 0.17], [-0.14, 0.17], [-0.14, 0]], up, POST);
    sweep(path, stops, [...coping, coping[0]], up, RAIL);
    // čela krycí desky, tažený profil je dutý; konce soklu zakrývají sloupky
    for (const [t, sign] of [[stops[0], -1], [stops[stops.length - 1], 1]]) {
      const q = path(t), r = path(t - sign * 0.05), y = up(q.s), n = dir(q.s - r.s, 0, q.o - r.o).normalize();
      for (const k of [[1, 2, 5, 6], [2, 3, 4, 5], [6, 7, 0, 1]])
        quad(k.map(i => at(q.s + q.ns * coping[i][0], q.o + q.no * coping[i][0], y + coping[i][1])) as [V3, V3, V3, V3], n, RAIL);
    }
    const place = (t: number) => { const q = path(t), y = up(q.s), c = at(q.s, q.o, y), n = dir(q.ns, 0, q.no); return { y, c, yaw: Math.atan2(n.x, n.z) }; };
    for (const t of posts) { const { c, y, yaw } = place(t); m.box(c.x, c.z, 0.42, 0.34, y, y + 0.94, POST, yaw); }
    m.fine(() => {
      for (let i = 1; i < posts.length; i++) {
        const a = posts[i - 1] + 0.21, b = posts[i] - 0.21, n = Math.max(1, Math.round((b - a) / 0.356));
        for (let j = 0; j < n; j++) {
          const { c, y, yaw } = place(a + (b - a) * (j + 0.5) / n);
          m.loft(c.x, c.z, [[0.13, y + 0.17], [0.13, y + 0.23], [0.075, y + 0.28], [0.17, y + 0.68], [0.17, y + 0.72], [0.08, y + 0.77], [0.14, y + 0.84], [0.14, y + 0.94]], 4, BALUSTER, yaw + Math.PI / 4);
        }
      }
    });
    // z dálky místo kuželek souvislá výplň v jejich průměrném odstínu
    m.far(() => { for (const k of [-1, 1]) sweep(path, stops, k > 0 ? [[0.05, 0.17], [0.05, 0.93]] : [[-0.05, 0.93], [-0.05, 0.17]], up, { ...BALUSTER, color: '#857c6b' }); });
  }

  // ---- klenby a poprsní zdi ----
  const arch = ({ a, b, crown, rise }: PalackehoSpan, s: number) => archAt(a, b, crown, rise, Math.max(a, Math.min(b, s)));
  d.spans.forEach((span, k) => {
    const { a, b } = span, count = 39, stations = Array.from({ length: count + 1 }, (_, i) => a + (b - a) * i / count);
    for (const side of [-1, 1]) {
      const wall = line(side, FACE), n = dir(0, 0, side), top = (s: number) => height(s) - SLAB;
      const left = k ? d.piers[k - 1].s : a, right = k < d.piers.length ? d.piers[k].s : b;
      const low = (s: number) => s <= a || s >= b ? span.crown - span.rise : arch(span, s).y;
      const cuts = [...new Set([left, ...stations, right])].sort((x, y) => x - y);
      for (let i = 1; i < cuts.length; i++) patch(wall, cuts[i - 1], cuts[i], low, top, -0.015, -0.015, JOINT);
      // kvádry po řadách, dole je kryje věnec klenáků, nahoře konzoly
      const y0 = span.crown - span.rise, y1 = Math.max(top(left), top(right), top((a + b) / 2));
      for (let c = Math.floor(y0 / COURSE); c * COURSE < y1; c++) {
        const stops = range(left, right, 1.1, (c % 2 ? 0.55 : 0) + 0.3 * random(c, k));
        for (let i = 1; i < stops.length; i++) {
          const u = stops[i - 1], v = stops[i], lo = (s: number) => Math.max(c * COURSE, low(s)), hi = (s: number) => Math.min((c + 1) * COURSE, top(s));
          if (hi(u) - lo(u) < 0.03 || hi(v) - lo(v) < 0.03) continue;
          row(wall, [u, v], 5, lo, hi, 0, 0, () => SPANDREL[Math.floor(random(c * 13 + i, k * 5 + side) * SPANDREL.length)]);
        }
      }
      // klenáky: hladký lem a vystouplé bosované pole
      for (let i = 0; i < count; i++) {
        const u = stations[i], v = stations[i + 1], q = (s: number, r: number, g: number) => {
          const e = arch(span, s), cap = Math.min(r, (top(s) - e.y) / Math.max(0.3, -e.ny));
          return at(Math.max(a - 0.8, Math.min(b + 0.8, s - e.ns * cap)), side * (FACE + g), e.y - e.ny * cap);
        };
        const st = ARCH[Math.floor(random(i, k * 7 + side) * ARCH.length)], w = (v - u), s0 = u + 0.006, s1 = v - 0.006, i0 = u + w * 0.13, i1 = v - w * 0.13;
        const outer: [V3, V3, V3, V3] = [q(s0, 0, 0.06), q(s1, 0, 0.06), q(s1, RING, 0.06), q(s0, RING, 0.06)], inner: [V3, V3, V3, V3] = [q(i0, 0.08, 0.13), q(i1, 0.08, 0.13), q(i1, RING - 0.08, 0.13), q(i0, RING - 0.08, 0.13)];
        for (let e = 0; e < 4; e++) { const g = (e + 1) % 4; quad([outer[e], outer[g], inner[g], inner[e]], n, st); }
        quad(inner, n, st);
        // vršek věnce a lem k podhledu
        const e = arch(span, (u + v) / 2);
        if (top((u + v) / 2) - e.y > -e.ny * RING + 0.05) quad([q(u, RING, 0.06), q(v, RING, 0.06), q(v, RING, -0.02), q(u, RING, -0.02)], dir(0, 1, 0), st);
        quad([q(u, 0, 0.06), q(v, 0, 0.06), q(v, 0, -0.02), q(u, 0, -0.02)], dir(e.ns, e.ny, 0), st);
      }
    }
    // Sousední klenby začínají v různé výšce, vyšší patu nese stěna na pilíři.
    for (const [e, k1, side] of [[a, k - 1, 1], [b, k, -1]] as const) {
      const pier = d.piers[k1], spring = span.crown - span.rise;
      if (pier && spring - pier.top > 0.02) patch(t => ({ s: e, o: t, ns: side, no: 0 }), -FACE, FACE, level(pier.top), level(spring), 0, 0, VAULT, [0.6, 0.5]);
    }
    // podhled: hladká klenba, od čel dovnitř tmavne
    const cols = [-FACE, -FACE * 0.72, 0, FACE * 0.72, FACE], light = [0.85, 0.5, 0.36, 0.5, 0.85];
    let run = 0;
    for (let i = 0; i < count; i++) {
      const p = arch(span, stations[i]), q = arch(span, stations[i + 1]), l = Math.hypot(stations[i + 1] - stations[i], q.y - p.y), np = dir(p.ns, p.ny, 0), nq = dir(q.ns, q.ny, 0);
      for (let c = 1; c < cols.length; c++) quad([at(stations[i], cols[c - 1], p.y), at(stations[i + 1], cols[c - 1], q.y), at(stations[i + 1], cols[c], q.y), at(stations[i], cols[c], p.y)], [np, nq, nq, np], VAULT,
        [[cols[c - 1], run], [cols[c - 1], run + l], [cols[c], run + l], [cols[c], run]], [light[c - 1], light[c - 1], light[c], light[c]]);
      run += l;
    }
  });

  // ---- chodníky na konzolách, římsa a zábradlí ----
  const bays = PALACKEHO_PIERS.map(s => [s - 2.02, s + 2.02]);
  const runs = [0, ...bays.flat(), f.length].reduce<[number, number][]>((out, s, i, all) => i % 2 ? [...out, [all[i - 1], s]] : out, []);
  for (const side of [-1, 1]) {
    const edge = line(side, f.hw), rail = line(side, parapet.offset);
    for (const [a, b] of runs) {
      const stops = [...new Set([...range(a, b, 6), ...breaks.filter(s => s > a && s < b)])].sort((x, y) => x - y);
      sweep(edge, stops, [[0, -SLAB], [0.09, -SLAB + 0.05], [0.12, -0.28], [0.04, -0.2], [0.04, -0.08], [0, 0.03]], height, RAIL);
      const n = Math.max(1, Math.round((b - a) / 2.2));
      railing(rail, stops, Array.from({ length: n + 1 }, (_, i) => a + 0.21 + (b - a - 0.42) * i / n), height);
    }
    for (let i = 1; i < breaks.length; i++) {
      const a = breaks[i - 1], b = Math.min(END, breaks[i]);
      if (b - a > 0.01) quad([at(a, side * FACE, height(a) - SLAB), at(b, side * FACE, height(b) - SLAB), at(b, side * f.hw, height(b) - SLAB), at(a, side * f.hw, height(a) - SLAB)], dir(0, -1, 0), DARK, null, [0.35, 0.35, 0.75, 0.75]);
    }
    for (let s = 0.7; s < END - 0.3; s += 1.35) {
      if (PALACKEHO_PIERS.some(p => Math.abs(s - p) < 2.05)) continue;
      const y = height(s) - SLAB;
      corbel([[0, y - 0.95], [0.16, y - 0.93], [0.42, y - 0.78], [0.72, y - 0.5], [1.05, y - 0.3], [1.3, y - 0.24], [1.32, y - 0.3], [1.62, y - 0.3], [1.62, y - 0.02]], y,
        (r, k, h) => at(s + k * 0.21, side * (FACE + r), h), DARK);
    }
  }
}
