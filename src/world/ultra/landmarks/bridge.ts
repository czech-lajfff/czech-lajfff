// Těleso Karlova mostu v Ultra: mostovka z žulových kostek, parapety s krycími deskami, čela a podhledy oblouků
// s jednotlivými klenáky, pilíře se zhlavím a stříškou, opěráky pod sochami a ledolamy. Osu, výšky, oblouky a pilíře
// předává Bridges.ts, obrys, průchody i kolize jsou proto stejné jako u běžného mostu.
import * as THREE from 'three';
import { ICE, type CharlesApproach, type CharlesBody } from '../../Bridges';
import { IRON } from './gothic';
import { KIND, LAYER, type Mason, type P2, type Stone } from './mason';

// barvy podle fotografií: šedohnědý pískovec s černými a načervenalými kvádry, horní řady parapetu tmavší, podhled v kouři
const WALL: Stone = { color: '#847866', kind: KIND.courses, soot: 0.3 }, INNER: Stone = { color: '#746e64', kind: KIND.calm, soot: 0.28 }, COPING: Stone = { color: '#8a8275', kind: KIND.ashlar, soot: 0.3 }, PARAPET: Stone = { color: '#665e53', kind: KIND.calm, soot: 0.36 };
const DAMP: Stone = { color: '#4f4c3f', kind: KIND.ashlar, soot: 0.5, rough: 0.7 }, SOFFIT: Stone = { color: '#857b6a', kind: KIND.courses, soot: 0.3 }, ROOF: Stone = { color: '#5c5442', kind: KIND.ashlar, soot: 0.52 };
const SETTS: Stone = { color: '#8d8a86', kind: KIND.setts, rough: 0.82 }, GUTTER: Stone = { color: '#8b857c', kind: KIND.granite, rough: 0.8 }, WOOD: Stone = { color: '#8f8778', layer: LAYER.wood, rough: 0.95 }, FRESH: Stone = { color: '#b08a55', layer: LAYER.wood, rough: 0.9 };
const VOUSSOIR = ['#7d7363', '#5f574b', '#8b806d', '#4a443c', '#736858'].map((color): Stone => ({ color, soot: 0.36 }));
/** kámen nad hladinou: do 0,35 m mokrý a porostlý, do 1,7 m postupně vysychá */
const WET = [0, 1, 2, 3, 4], blend = (s: Stone): Stone[] => WET.map((i) => ({ ...s, color: `#${new THREE.Color(DAMP.color!).lerp(new THREE.Color(s.color!), i / 4).getHexString()}`, rough: THREE.MathUtils.lerp(0.42, s.rough ?? 0.9, i / 4), soot: THREE.MathUtils.lerp(0.5, s.soot ?? 0.3, i / 4) }));
/** chrliče na čele oblouku: podíl rozpětí; stékance pod nimi mají tmavší a zčernalejší kámen */
const SPOUTS = [0.22, 0.78], SOAKED: Stone = { ...WALL, color: '#5f574b', soot: 0.5 }, SOAKED_EDGE: Stone = { ...WALL, color: '#736959', soot: 0.4 };
const TIDE = new Map([WALL, SOFFIT].map((s) => [s, blend(s)]));
const tide = (s: Stone, above: number): Stone => TIDE.get(s)![Math.max(0, Math.min(4, Math.ceil((above - 0.35) / 0.34)))];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** výška parapetu nad deskou a jeho tloušťka, tloušťka klenby, polovina pilíře po ose */
const RAIL = 1.12, THICK = 0.52, RING = 0.82, HALF = 3.2;
const northAt = (north: number[], cum: number[], s: number) => {
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < s) i++;
  const t = Math.max(0, Math.min(1, (s - cum[i]) / (cum[i + 1] - cum[i] || 1)));
  return north[i] + (north[i + 1] - north[i]) * t;
};
const southAt = (south: number[], cum: number[], s: number) => {
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < s) i++;
  const t = Math.max(0, Math.min(1, (s - cum[i]) / (cum[i + 1] - cum[i] || 1)));
  return -(south[i] + (south[i + 1] - south[i]) * t);
};
/** parapet nájezdu: kámen zevnitř i zvenku, v mezeře kovová branka */
function approachRails(m: Mason, a: CharlesApproach): void {
  const wall = (pts: [number, number, number, number][]) => {
    const dir = (i: number): P2 => {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az) || 1;
      return [-(bz - az) / len, (bx - ax) / len];
    };
    const miter = pts.map((_, i): P2 => {
      const a = dir(Math.max(0, i - 1)), c = dir(Math.min(pts.length - 2, i));
      const k = 1 / Math.max(0.5, 1 + a[0] * c[0] + a[1] * c[1]);
      return [(a[0] + c[0]) * k * 0.26, (a[1] + c[1]) * k * 0.26];
    });
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az, ay, af] = pts[i], [bx, bz, by, bf] = pts[i + 1];
      const [anx, anz] = miter[i], [bnx, bnz] = miter[i + 1];
      const P = (x: number, z: number, y: number) => V(x, y, z);
      m.quad(P(ax + anx, az + anz, af), P(bx + bnx, bz + bnz, bf), P(bx + bnx, bz + bnz, by + RAIL), P(ax + anx, az + anz, ay + RAIL), PARAPET);
      m.quad(P(bx - bnx, bz - bnz, bf), P(ax - anx, az - anz, af), P(ax - anx, az - anz, ay + RAIL), P(bx - bnx, bz - bnz, by + RAIL), INNER);
      m.quad(P(ax + anx, az + anz, ay + RAIL), P(bx + bnx, bz + bnz, by + RAIL), P(bx - bnx, bz - bnz, by + RAIL), P(ax - anx, az - anz, ay + RAIL), COPING);
      if (i === 0) m.quad(P(ax - anx, az - anz, af), P(ax + anx, az + anz, af), P(ax + anx, az + anz, ay + RAIL), P(ax - anx, az - anz, ay + RAIL), PARAPET);
      if (i + 2 === pts.length) m.quad(P(bx + bnx, bz + bnz, bf), P(bx - bnx, bz - bnz, bf), P(bx - bnx, bz - bnz, by + RAIL), P(bx + bnx, bz + bnz, by + RAIL), PARAPET);
    }
  };
  for (const run of a.north) wall(run);
  if (a.south.length > 1) wall(a.south);
  if (a.terrace.length > 1) {
    for (let i = 0; i + 1 < a.terrace.length; i++) {
      const [ax, az, ay] = a.terrace[i], [bx, bz, by] = a.terrace[i + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      if (len > 1.6) continue;
      m.rod(V(ax, ay + 0.12, az), V(bx, by + 0.12, bz), 0.03, IRON, 5);
      m.rod(V(ax, ay + RAIL, az), V(bx, by + RAIL, bz), 0.03, IRON, 5);
      const n = Math.ceil(len / 0.22);
      for (let j = 0; j <= n; j++) {
        const next = a.terrace[i + 2];
        if (j === n && next && Math.hypot(next[0] - bx, next[1] - bz) <= 1.6) continue;
        const t = j / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t;
        m.rod(V(x, y, z), V(x, y + RAIL, z), 0.018, IRON, 5);
      }
    }
  }
  const { ax, az, bx, bz, y } = a.gate, len = Math.hypot(bx - ax, bz - az) || 1;
  m.quad(V(ax, y, az), V(bx, y, bz), V(bx, y + RAIL, bz), V(ax, y + RAIL, az), IRON);
  m.fine(() => {
    for (let s = 0.08; s <= len - 0.08 + 1e-6; s += 0.22) {
      const t = Math.min(1, s / len), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      m.rod(V(x, y, z), V(x, y + RAIL, z), 0.018, IRON, 5);
    }
  });
}

export function bridge(m: Mason, b: CharlesBody): void {
  const { p, heights, hw } = b, n = heights.length, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
  const L = cum[n - 1];
  const line = (s: number) => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < s) i++;
    const len = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / len, ax = (p[i * 2 + 2] - p[i * 2]) / len, az = (p[i * 2 + 3] - p[i * 2 + 1]) / len, h = Math.max(0, Math.min(1, t));
    return { x: p[i * 2] + ax * len * t, z: p[i * 2 + 1] + az * len * t, ax, az, y: heights[i] + (heights[i + 1] - heights[i]) * h };
  };
  const deck = (s: number) => line(s).y;
  /** bod ve staničení s, odsazení o od osy (kladné = strana normály osy) a výšce y */
  /** pokos ve vrcholech osy: rovnoběžka s osou je lomená čára, takže plochy s různým dělením na sebe přesně navazují */
  const miter = Array.from({ length: n }, (_, i): P2 => {
    const dir = (j: number): P2 => { const l = cum[j + 1] - cum[j] || 1; return [-(p[j * 2 + 3] - p[j * 2 + 1]) / l, (p[j * 2 + 2] - p[j * 2]) / l]; };
    const a = dir(Math.max(0, i - 1)), c = dir(Math.min(n - 2, i)), k = 1 / Math.max(0.5, 1 + a[0] * c[0] + a[1] * c[1]);
    return [(a[0] + c[0]) * k, (a[1] + c[1]) * k];
  });
  const at = (s: number, o: number, y: number) => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < s) i++;
    const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1), h = Math.max(0, Math.min(1, t)), mix = (k: 0 | 1) => p[i * 2 + k] + (p[i * 2 + 2 + k] - p[i * 2 + k]) * t + (miter[i][k] + (miter[i + 1][k] - miter[i][k]) * h) * o;
    return V(mix(0), y, mix(1));
  };
  const pave = b.paving ?? b, pn = pave.heights.length, pcum = [0];
  for (let i = 1; i < pn; i++) pcum.push(pcum[i - 1] + Math.hypot(pave.p[i * 2] - pave.p[i * 2 - 2], pave.p[i * 2 + 1] - pave.p[i * 2 - 1]));
  const pL = pcum[pn - 1];
  const paveMiter = Array.from({ length: pn }, (_, i): P2 => {
    const dir = (j: number): P2 => { const l = pcum[j + 1] - pcum[j] || 1; return [-(pave.p[j * 2 + 3] - pave.p[j * 2 + 1]) / l, (pave.p[j * 2 + 2] - pave.p[j * 2]) / l]; };
    const a = dir(Math.max(0, i - 1)), c = dir(Math.min(pn - 2, i)), k = 1 / Math.max(0.5, 1 + a[0] * c[0] + a[1] * c[1]);
    return [(a[0] + c[0]) * k, (a[1] + c[1]) * k];
  });
  const paveDeck = (s: number) => {
    let i = 0;
    while (i < pn - 2 && pcum[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - pcum[i]) / (pcum[i + 1] - pcum[i] || 1)));
    return pave.heights[i] + (pave.heights[i + 1] - pave.heights[i]) * t;
  };
  /** výška dlažby ve staničení a odsazení; nájezd u věže sleduje terén napříč */
  const paveY = (s: number, o: number) => {
    const cross = b.paving?.cross;
    if (!cross) return paveDeck(s);
    let i = 0;
    while (i < pn - 2 && pcum[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - pcum[i]) / (pcum[i + 1] - pcum[i] || 1)));
    // příčný profil nájezdu je v ose pásu `deckRibbon`, jejíž kladné odsazení je opačné než u Ultra
    const o0 = -o, offs0 = -hw, u = (Math.max(-hw, Math.min(hw, o0)) - offs0) / 0.5, j = Math.max(0, Math.min(cross[i].length - 2, Math.floor(u))), f = Math.max(0, Math.min(1, u - j));
    const h00 = cross[i][j], h10 = cross[i + 1][j], h11 = cross[i + 1][j + 1], h01 = cross[i][j + 1];
    return t >= f ? h00 + t * (h10 - h00) + f * (h11 - h10) : h00 + f * (h01 - h00) + t * (h11 - h01);
  };
  const paveAt = (s: number, o: number, y: number) => {
    let i = 0;
    while (i < pn - 2 && pcum[i + 1] < s) i++;
    const t = (s - pcum[i]) / (pcum[i + 1] - pcum[i] || 1), h = Math.max(0, Math.min(1, t)), mix = (k: 0 | 1) => pave.p[i * 2 + k] + (pave.p[i * 2 + 2 + k] - pave.p[i * 2 + k]) * t + (paveMiter[i][k] + (paveMiter[i + 1][k] - paveMiter[i][k]) * h) * o;
    return V(mix(0), y, mix(1));
  };
  /** plocha s lícem ke `side` (±1) mezi dvěma staničeními */
  const face = (side: number, a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, s: Stone, uv: [P2, P2, P2, P2], ao?: [number, number, number, number]) =>
    side < 0 ? m.quad(c, a, e, d, s, [uv[1], uv[0], uv[3], uv[2]], ao && [ao[1], ao[0], ao[3], ao[2]]) : m.quad(a, c, d, e, s, uv, ao);
  /** svislý pás na odsazení o mezi výškami lo(s) a hi(s) */
  const band = (ss: number[], o: number, lo: (s: number) => number, hi: (s: number) => number, side: number, st: Stone, ao?: [number, number]) => {
    for (let i = 0; i + 1 < ss.length; i++) {
      const u = ss[i], v = ss[i + 1], y = [lo(u), lo(v), hi(v), hi(u)];
      face(side, at(u, o, y[0]), at(v, o, y[1]), at(v, o, y[2]), at(u, o, y[3]), st, [[u, y[0]], [v, y[1]], [v, y[2]], [u, y[3]]], ao && [ao[0], ao[0], ao[1], ao[1]]);
    }
  };
  /** vodorovný pás (lícem vzhůru, nebo dolů) mezi odsazeními a výškami */
  const shelf = (ss: number[], o0: number, y0: (s: number) => number, o1: number, y1: (s: number) => number, up: boolean, st: Stone, uvY = 0) => {
    const [a0, h0, a1, h1] = o0 < o1 ? [o0, y0, o1, y1] : [o1, y1, o0, y0];
    for (let i = 0; i + 1 < ss.length; i++) {
      const u = ss[i], v = ss[i + 1], A = at(u, a0, h0(u)), B = at(v, a0, h0(v)), C = at(v, a1, h1(v)), E = at(u, a1, h1(u)), uv: P2[] = [[u, uvY + a0], [v, uvY + a0], [v, uvY + a1], [u, uvY + a1]];
      if (up) m.quad(A, E, C, B, st, [uv[0], uv[3], uv[2], uv[1]]); else m.quad(A, B, C, E, st, [uv[0], uv[1], uv[2], uv[3]]);
    }
  };
  const range = (a: number, c: number, step: number) => { const k = Math.max(1, Math.round((c - a) / step)), cuts = cum.filter((s) => s > a + 0.05 && s < c - 0.05); return [...Array.from({ length: k + 1 }, (_, i) => a + (c - a) * i / k), ...cuts].sort((x, y) => x - y); };

  // ---- mostovka: kostky, u parapetů žulový žlábek; nájezd k břehu sahá dál než parapety ----
  const endS = b.paving?.cross ? pL : pL + 0.3;
  const all = range(-0.3, endS, 2), inner = hw - THICK;
  // nájezd má řezy po 0,5 m jako kolize; bez nich by Ultra mezi dvoumetrovými řezy ujela od chůze
  const paveSs = b.paving?.cross
    ? [...new Set([-0.3, ...pcum.filter((s) => s >= -0.3 - 1e-6 && s <= endS + 1e-6), endS])].sort((a, c) => a - c)
    : all;
  const paveShelf = (ss: number[], o0: number, o1: number, st: Stone) => {
    const [a0, a1] = o0 < o1 ? [o0, o1] : [o1, o0];
    const cuts = [a0];
    if (b.paving?.cross) for (let o = Math.ceil(a0 / 0.5) * 0.5; o < a1 - 1e-6; o += 0.5) if (o > a0 + 1e-6) cuts.push(o);
    cuts.push(a1);
    for (let c = 0; c + 1 < cuts.length; c++) for (let i = 0; i + 1 < ss.length; i++) {
      const b0 = cuts[c], b1 = cuts[c + 1], u = ss[i], v = ss[i + 1];
      const A = paveAt(u, b0, paveY(u, b0)), B = paveAt(v, b0, paveY(v, b0)), C = paveAt(v, b1, paveY(v, b1)), E = paveAt(u, b1, paveY(u, b1));
      // stejná úhlopříčka jako bankRibbon: kladné odsazení Ultra je opačné než u pásu kolize
      m.quad(B, A, E, C, st, [[v, b0], [u, b0], [u, b1], [v, b1]]);
    }
  };
  for (const [o0, o1] of [[-inner + 0.42, 0], [0, inner - 0.42]]) paveShelf(paveSs, o0, o1, SETTS);
  paveShelf(paveSs, -(inner + 0.05), -(inner - 0.42), GUTTER);
  paveShelf(b.paving?.cross ? paveSs.filter((s) => s < L - 0.05) : paveSs, inner + 0.05, inner - 0.42, GUTTER);
  // na mostě kryjí pás k parapetu kameny; nájezd má parapet, dlažba proto končí u vnitřního líce
  if (b.paving?.cross) {
    const south = b.paving.south;
    if (south) for (let i = 0; i + 1 < paveSs.length; i++) {
      const u = paveSs[i], v = paveSs[i + 1];
      const su = southAt(south, pcum, u), sv = southAt(south, pcum, v);
      const approach = u >= L - 0.05 || v >= L - 0.05;
      const clipped = Math.abs(su - hw) > 0.02 || Math.abs(sv - hw) > 0.02;
      if (!approach && !clipped) continue;
      if (su <= inner - 0.4 && sv <= inner - 0.4) continue;
      m.quad(paveAt(u, su, paveY(u, su)), paveAt(v, sv, paveY(v, sv)), paveAt(v, inner - 0.42, paveY(v, inner - 0.42)), paveAt(u, inner - 0.42, paveY(u, inner - 0.42)), SETTS, [[u, su], [v, sv], [v, inner - 0.42], [u, inner - 0.42]]);
    }
    // Pod parapetem dlažba končí ve žlábku. Ve výstupu k Juditě
    // ji dotáhneme ke kraji desky, kde na ni dosedá poslední stupeň.
    if (b.terraceGap) {
      const { s, half } = b.terraceGap;
      const a = s - half, c = Math.min(L, s + half);
      if (c > a) paveShelf([a, ...paveSs.filter(u => u > a && u < c), c], -hw, -(inner + 0.05), SETTS);
    }
    const approachSs = paveSs.filter((s) => s >= L - 0.05);
    if (approachSs.length > 1) {
      if (!south) paveShelf(approachSs, hw, inner + 0.05, SETTS);
      paveShelf(approachSs, -hw, -(inner + 0.05), SETTS);
      const north = b.paving.north;
      if (north) for (let i = 0; i + 1 < approachSs.length; i++) {
        const u = approachSs[i], v = approachSs[i + 1];
        const nu = northAt(north, pcum, u), nv = northAt(north, pcum, v);
        if (nu <= hw + 0.02 && nv <= hw + 0.02) continue;
        m.quad(paveAt(u, -hw, paveY(u, -hw)), paveAt(v, -hw, paveY(v, -hw)), paveAt(v, -nv, paveY(v, -hw)), paveAt(u, -nu, paveY(u, -hw)), SETTS, [[u, -hw], [v, -hw], [v, -nv], [u, -nu]]);
      }
    }
  }
  // čela na koncích dlažby; staroměstský nájezd končí pod náměstím, proto bez přesahu
  for (const [s, k] of [[-0.3, -1], [endS, 1]] as const) {
    if (!b.paving?.cross || k < 0) {
      const y = paveDeck(s), a = paveAt(s, -hw, y - 1.4), c = paveAt(s, hw, y - 1.4), d = paveAt(s, hw, y), e = paveAt(s, -hw, y);
      if (k > 0) m.quad(a, e, d, c, WALL); else m.quad(c, d, e, a, WALL);
    } else {
      const southEnd = b.paving?.south ? southAt(b.paving.south, pcum, s) : hw;
      for (let o = -hw; o < southEnd - 1e-6; o += 0.5) {
        const o1 = Math.min(southEnd, o + 0.5), y0 = paveY(s, o), y1 = paveY(s, o1);
        m.quad(paveAt(s, o, y0 - 1.4), paveAt(s, o, y0), paveAt(s, o1, y1), paveAt(s, o1, y1 - 1.4), WALL);
      }
      const extra = b.paving?.north ? northAt(b.paving.north, pcum, s) : hw;
      if (extra > hw + 0.02) m.quad(paveAt(s, -hw, paveY(s, -hw) - 1.4), paveAt(s, -hw, paveY(s, -hw)), paveAt(s, -extra, paveY(s, -hw)), paveAt(s, -extra, paveY(s, -hw) - 1.4), WALL);
    }
  }

  // ---- parapety ----
  for (const side of [1, -1]) {
    const runs: [number, number][] = [];
    let start = -0.3;
    // Od Kampy ke Staroměstské věži, ve směru staničení mostu.
    for (const gap of [b.gap, b.terraceGap]) {
      if (!gap || gap.side !== side) continue;
      runs.push([start, gap.s - gap.half]);
      start = gap.s + gap.half;
    }
    runs.push([start, L + 0.3]);
    for (const [a, c] of runs) {
      const ss = range(a, c, 2), top = (s: number) => deck(s) + RAIL, i0 = side * inner, o0 = side * hw, over = 0.055;
      band(ss, i0, deck, top, -side, INNER, [0.62, 1]);
      band(ss, o0, (s) => deck(s) - 0.02, top, side, PARAPET);
      // krycí deska se skoseným vrchem
      const lip = (s: number) => top(s) + 0.11, crest = (s: number) => top(s) + 0.15;
      band(ss, i0 - side * over, top, lip, -side, COPING); band(ss, o0 + side * over, top, lip, side, COPING);
      shelf(ss, i0 - side * over, top, i0, top, false, COPING); shelf(ss, o0 + side * over, top, o0, top, false, COPING);
      const mid = side * (hw - THICK / 2);
      shelf(ss, i0 - side * over, lip, mid, crest, true, COPING); shelf(ss, mid, crest, o0 + side * over, lip, true, COPING);
      for (const [s, k] of [[a, -1], [c, 1]] as const) {
        // Čelo kopíruje průřez zdi i přesahy a hřeben krycí desky.
        const [left, right] = k * side > 0 ? [i0, o0] : [o0, i0];
        const l = left - k * over, r = right + k * over;
        m.quad(at(s, left, deck(s)), at(s, left, top(s)), at(s, right, top(s)), at(s, right, deck(s)), INNER);
        m.quad(at(s, l, top(s)), at(s, l, lip(s)), at(s, r, lip(s)), at(s, r, top(s)), COPING);
        m.tri(at(s, l, lip(s)), at(s, mid, crest(s)), at(s, r, lip(s)), COPING);
      }
    }
    // kordonová římsa v úrovni desky
    const ss = range(-0.3, L + 0.3, 2), o = side * hw;
    band(ss, o + side * 0.13, (s) => deck(s) - 0.24, (s) => deck(s) - 0.06, side, COPING);
    shelf(ss, o, (s) => deck(s) - 0.36, o + side * 0.13, (s) => deck(s) - 0.24, false, WALL); shelf(ss, o + side * 0.13, (s) => deck(s) - 0.06, o, (s) => deck(s) - 0.02, true, COPING);
  }
  if (b.approach) approachRails(m, b.approach);
  const under = (s: number) => deck(s) - 0.3;

  // ---- oblouky ----
  b.arches.forEach((arch, k) => {
    const S = arch.s, Y = arch.y, last = S.length - 1, len = [0];
    for (let i = 1; i <= last; i++) len.push(len[i - 1] + Math.hypot(S[i] - S[i - 1], Y[i] - Y[i - 1]));
    /** bod líce klenby v délce t oblouku a jeho směr ven z klenby (po ose, svisle) */
    const on = (t: number) => { let i = 0; while (i < last - 1 && len[i + 1] < t) i++; const f = (t - len[i]) / (len[i + 1] - len[i] || 1), ds = S[i + 1] - S[i], dy = Y[i + 1] - Y[i], l = Math.hypot(ds, dy) || 1; return { s: S[i] + ds * f, y: Y[i] + dy * f, us: -dy / l, uy: ds / l }; };
    const total = len[last], count = Math.max(9, Math.round(total / 0.52)) | 1;
    for (const side of [1, -1]) {
      const o = side * hw;
      // čelní zeď, pod chrliči tmavé stékance (o kus užší dílky zdi s tmavším kamenem uprostřed)
      const soak = SPOUTS.map((t) => S[0] + (S[last] - S[0]) * t), cuts = [...S, ...soak.flatMap((s) => [s - 0.55, s - 0.16, s + 0.16, s + 0.55])].filter((s) => s >= S[0] && s <= S[last]).sort((x, y) => x - y).filter((s, i, l) => !i || s - l[i - 1] > 0.01);
      const low = (s: number) => { let i = 0; while (i < last - 1 && S[i + 1] < s) i++; return Y[i] + (Y[i + 1] - Y[i]) * (s - S[i]) / (S[i + 1] - S[i]); };
      const damp = (s: number) => (soak.some((v) => Math.abs(v - s) < 0.3) ? 1 : 0);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const u = cuts[i], v = cuts[i + 1], a = low(u), c = low(v), d = under(v), e = under(u), k0 = damp(u), k1 = damp(v);
        if (!k0 && !k1) { face(side, at(u, o, a), at(v, o, c), at(v, o, d), at(u, o, e), WALL, [[u, a], [v, c], [v, d], [u, e]]); continue; }
        face(side, at(u, o, a), at(v, o, c), at(v, o, d), at(u, o, e), k0 && k1 ? SOAKED : SOAKED_EDGE, [[u, a], [v, c], [v, d], [u, e]]);
      }
      // klenáky vystupují před líc, každý má vlastní odstín a spáru
      for (let j = 0; j < count; j++) {
        const g = 0.012, a = on(total * j / count + g), c = on(total * (j + 1) / count - g), h = Math.sin((j + 1) * 12.99 + k * 7.1 + side) * 43758.5453, r = h - Math.floor(h), t = RING * (j % 2 ? 0.93 : 1) + (j === (count - 1) / 2 ? 0.12 : 0), f = o + side * (0.045 + 0.03 * r);
        const cap = (q: { s: number; y: number; us: number; uy: number }): [number, number] => { const e = Math.min(t, (under(q.s) - 0.12 - q.y) / Math.max(0.25, q.uy)); return [q.s + q.us * e, q.y + q.uy * e]; };
        const [as, ay] = cap(a), [cs, cy] = cap(c), st = VOUSSOIR[Math.floor(r * VOUSSOIR.length)], A = at(a.s, f, a.y), C = at(c.s, f, c.y), E = at(cs, f, cy), F = at(as, f, ay), back = o - side * 0.02;
        face(side, A, C, E, F, st, [[0, j], [0.5, j], [0.5, j + t], [0, j + t]]);
        // boky a záda
        const A2 = at(a.s, back, a.y), C2 = at(c.s, back, c.y), E2 = at(cs, back, cy), F2 = at(as, back, ay), side4 = (p0: THREE.Vector3, p1: THREE.Vector3, q1: THREE.Vector3, q0: THREE.Vector3) => (side > 0 ? m.quad(p0, p1, q1, q0, st, null, [0.6, 0.6, 0.4, 0.4]) : m.quad(p1, p0, q0, q1, st, null, [0.6, 0.6, 0.4, 0.4]));
        side4(A, F, F2, A2); side4(E, C, C2, E2); side4(F, E, E2, F2); side4(C, A, A2, C2);
      }
    }
    // podhled: řady kvádrů napříč klenbou, u hran světlejší
    const cols = [-hw, -hw * 0.6, 0, hw * 0.6, hw], light = [1, 0.8, 0.68, 0.8, 1];
    const wet = b.piers.some((q) => q.water && (Math.abs(q.to - S[0]) < 0.6 || Math.abs(q.from - S[last]) < 0.6)), dry = (st: Stone, y: number) => (wet ? tide(st, y - b.water) : st);
    for (let i = 0; i < last; i++) {
      // u hladiny po řadách kvádrů, aby mokrý pás přecházel plynule
      const low = wet && Math.min(Y[i], Y[i + 1]) < b.water + 2, parts = low ? Math.max(1, Math.ceil(Math.abs(Y[i + 1] - Y[i]) / 0.34)) : 1;
      for (let j = 0; j < parts; j++) {
        const f = j / parts, g = (j + 1) / parts, mix = (v: number[], t: number) => v[i] + (v[i + 1] - v[i]) * t, s0 = mix(S, f), s1 = mix(S, g), y0 = mix(Y, f), y1 = mix(Y, g), l0 = mix(len, f), l1 = mix(len, g), st = dry(SOFFIT, (y0 + y1) / 2);
        for (let c = 0; c + 1 < cols.length; c++) m.quad(at(s0, cols[c], y0), at(s1, cols[c], y1), at(s1, cols[c + 1], y1), at(s0, cols[c + 1], y0), st, [[cols[c], l0], [cols[c], l1], [cols[c + 1], l1], [cols[c + 1], l0]], [light[c], light[c], light[c + 1], light[c + 1]]);
      }
    }
    // líc pilíře pod patou klenby, po celé šířce mostu
    for (const [i, k] of [[0, 1], [last, -1]] as const) {
      const pier = b.piers.find((q) => Math.abs((k > 0 ? q.to : q.from) - S[i]) < 0.6);
      if (!pier || Y[i] - pier.bot < 0.05) continue;
      const rows = pier.water ? [pier.bot, ...[0.35, 0.69, 1.03, 1.37, 1.71].map((v) => b.water + v).filter((v) => v > pier.bot && v < Y[i] - 0.05), Y[i]] : [pier.bot, Y[i]];
      for (let j = 0; j + 1 < rows.length; j++) for (let c = 0; c + 1 < cols.length; c++) {
        const y0 = rows[j], y1 = rows[j + 1], st = pier.water ? tide(WALL, (y0 + y1) / 2 - b.water) : WALL, a = at(S[i], cols[c], y0), e = at(S[i], cols[c], y1), d = at(S[i], cols[c + 1], y1), h = at(S[i], cols[c + 1], y0), uv: P2[] = [[cols[c], y0], [cols[c], y1], [cols[c + 1], y1], [cols[c + 1], y0]], ao = [light[c], light[c], light[c + 1], light[c + 1]];
        if (k > 0) m.quad(a, e, d, h, st, [uv[0], uv[1], uv[2], uv[3]], [ao[0], ao[1], ao[2], ao[3]]); else m.quad(h, d, e, a, st, [uv[3], uv[2], uv[1], uv[0]], [ao[3], ao[2], ao[1], ao[0]]);
      }
    }
    // kamenné chrliče pod římsou
    m.fine(() => { for (const t of SPOUTS) for (const side of [1, -1]) { const s = S[0] + (S[last] - S[0]) * t, y = deck(s) - 0.55; m.rod(at(s, side * hw, y), at(s, side * (hw + 0.62), y - 0.1), 0.115, WALL, 8, 0.09); m.rod(at(s, side * (hw + 0.6), y - 0.1), at(s, side * (hw + 0.64), y - 0.105), 0.06, IRON, 8); } });
  });

  // ---- opěry a plné zdivo ----
  for (const w of b.solids) for (const side of [1, -1]) { const lo = w.lo[side > 0 ? 0 : 1], at0 = (s: number) => lo[Math.max(0, Math.min(lo.length - 1, Math.round(s - w.s0)))]; band(range(w.s0, w.s1, 2), side * hw, at0, under, side, WALL); }

  // ---- pilíře ----
  for (const q of b.piers) {
    const c = line(q.s), Q = (a: number, o: number, y: number) => V(c.x + c.ax * a - c.az * o, y, c.z + c.az * a + c.ax * o);
    const top = c.y + RAIL - 0.02, water = b.water;
    // na souši jen líce po stranách mostu, boky do kleneb staví oblouky; pata sahá pod terén i pod hladinu Čertovky
    // a ve vodě zavřou škvíru, která v ohybu osy vzniká mezi koncem oblouku a rovným opěrákem
    for (const side of [1, -1]) for (const [lo, hi, st] of (q.water ? [[q.bot, water + 1.2, DAMP], [water + 1.2, 0, WALL]] : [[q.bot - 0.6, 0, WALL]]) as [number, number, Stone][]) band(range(q.from, q.to, 2), side * hw, () => lo, hi ? () => hi : under, side, st);
    for (const side of [1, -1]) {
      const w = (a: number, o: number): P2 => [a, side * o], B = 1.95, D = hw + 2;
      const shaft: P2[] = [w(-HALF, hw), w(-B, D), w(B, D), w(HALF, hw)], order = side > 0 ? [...shaft].reverse() : shaft;
      const cap = q.water ? water + (c.y - water) * 0.5 : 0, foot = q.water ? cap - 0.2 : Math.max(q.bot + 3.6, c.y - 4.6);
      // opěrák se zkosenými nárožími až k parapetu
      const wallOf = (y0: number, y1: number, st: Stone, plan = order, low = plan) => { let run = 0; for (let i = 0; i < 3; i++) { const [a, o] = plan[i], [e, f] = plan[i + 1], [a2, o2] = low[i], [e2, f2] = low[i + 1], l = Math.hypot(e - a, f - o); m.quad(Q(a2, o2, y0), Q(a, o, y1), Q(e, f, y1), Q(e2, f2, y0), st, [[run, y0], [run, y1], [run + l, y1], [run + l, y0]]); run += l; } };
      const wide = order.map(([a, o]) => [a * 1.03, o + Math.sign(o) * 0.07] as P2);
      wallOf(foot, top, WALL);
      if (!q.water) wallOf(foot - 1.7, foot, WALL, order, order.map(([a]) => [a * 0.55, side * (hw - 0.02)] as P2)); // na souši vykonzolovaný, pod ním se chodí
      wallOf(top, top + 0.15, COPING, wide); wallOf(top - 0.06, top, COPING, wide, order);
      const t = top + 0.15, [a, d, e, f] = wide, i0 = side * (hw - 0.02), P = (u: P2) => Q(u[0], u[1], t);
      m.quad(P(a), Q(a[0], i0, t), Q(f[0], i0, t), P(f), COPING); m.quad(P(a), P(f), P(e), P(d), COPING);
      if (!q.water) continue;
      // zhlaví: břit z tvrdších kvádrů, římsa a jehlancová stříška
      const v = hw + 1.2, nose = hw + 4.5, low: P2[] = [w(-HALF, hw - 0.3), w(-HALF, v), w(0, nose), w(HALF, v), w(HALF, hw - 0.3)], plan = side > 0 ? [...low].reverse() : low;
      const bands: [number, number, Stone, number][] = [[q.bot, water + 0.79, DAMP, 0.35], ...[0.79, 1.13, 1.47, 1.81].filter((v) => water + v < cap - 0.05).map((v, i, l): [number, number, Stone, number] => [water + v, i + 1 < l.length ? water + l[i + 1] : cap, tide(WALL, v + 0.17), 0])];
      // rozšířená pata u dna vychází z líce pilíře bez mezery
      const skirt = (i: number, g: number): P2 => { const [a, o] = plan[i]; return i % 4 ? [a * (1 + g / 4), o + side * g] : [a, o]; };
      for (const [y0, y1, st, g] of bands) {
        let run = 0;
        for (let i = 0; i < 4; i++) { const [a1, o1] = plan[i], [a2, o2] = plan[i + 1], [b1, p1] = skirt(i, g), [b2, p2] = skirt(i + 1, g), l = Math.hypot(a2 - a1, o2 - o1); m.quad(Q(b1, p1, y0), Q(b1, p1, y1), Q(b2, p2, y1), Q(b2, p2, y0), st, [[run, y0], [run, y1], [run + l, y1], [run + l, y0]]); run += l; }
        if (g) for (let i = 0; i < 4; i++) { const [a1, o1] = plan[i], [a2, o2] = plan[i + 1], [b1, p1] = skirt(i, g), [b2, p2] = skirt(i + 1, g); m.quad(Q(b1, p1, y1), Q(a1, o1, y1 + 0.3), Q(a2, o2, y1 + 0.3), Q(b2, p2, y1), DAMP); }
      }
      const eave = plan.map(([a1, o1]) => [a1 * 1.03, o1 + side * 0.12] as P2);
      for (let i = 0; i < 4; i++) { const [a1, o1] = plan[i], [a2, o2] = plan[i + 1], [b1, p1] = eave[i], [b2, p2] = eave[i + 1]; m.quad(Q(a1, o1, cap - 0.16), Q(b1, p1, cap), Q(b2, p2, cap), Q(a2, o2, cap - 0.16), COPING); m.quad(Q(b1, p1, cap), Q(b1, p1, cap + 0.14), Q(b2, p2, cap + 0.14), Q(b2, p2, cap), COPING); }
      const apex = Q(0, side * D, cap + 2.35), E = eave.map(([a1, o1]) => Q(a1, o1, cap + 0.14));
      for (let i = 0; i < 4; i++) m.tri(E[i], apex, E[i + 1], ROOF);
      m.fine(() => {
        m.rod(E[2], apex, 0.075, ROOF, 6);
        // nárožní kvádry břitu
        for (let y = water + 0.8, j = 0; y < cap - 0.7; y += 0.46, j++) for (const g of [-1, 1]) { const l = j % 2 ? 0.95 : 0.6, dx = g * HALF / Math.hypot(HALF, 3.3), dz = -3.3 / Math.hypot(HALF, 3.3), z = 0.035, u = [Q(0, side * (nose + z), y), Q(dx * l, side * (nose + dz * l + z), y), Q(dx * l, side * (nose + dz * l + z), y + 0.43), Q(0, side * (nose + z), y + 0.43)]; if (g * side > 0) m.quad(u[0], u[3], u[2], u[1], VOUSSOIR[(j * 3 + (g > 0 ? 1 : 0)) % 5]); else m.quad(u[0], u[1], u[2], u[3], VOUSSOIR[(j * 3 + 2) % 5]); }
      });
      // dřevěné ledolamy jen proti proudu (na jih): stojí samostatně před břitem a klesají k hladině
      if ((c.ax * side) < 0) continue;
      const { high, low: tip, up, down } = ICE, from = nose + high, to = nose + tip, piles = [-2, -1, 0, 1, 2];
      piles.forEach((k, j) => {
        const A = Q(k * 0.92, side * from, water + up), Z = Q(k * 0.36, side * (to - Math.abs(k) * 0.25), water - down), st = j % 2 ? FRESH : WOOD, d = A.clone().sub(Z).normalize();
        m.rod(Z, A, 0.2, st, 12, 0.23); m.rod(A, A.clone().addScaledVector(d, 0.04), 0.23, st, 12, 0.02);
        m.fine(() => { for (const t of [1.4, 3.4]) { const e0 = Z.clone().addScaledVector(d, t); m.rod(e0, e0.clone().addScaledVector(d, 0.07), 0.24, IRON, 12); } });
        // piloty pod vysokým koncem
        m.rod(Q(k * 0.92, side * (from + 0.25), water - 2.2), Q(k * 0.92, side * (from + 0.25), water + up - 0.2), 0.16, WOOD, 8);
      });
      // vodorovná prkna boků a příčné trámy
      for (const g of [-1, 1]) for (let j = 0; j < 4; j++) { const y = 0.05 + j * 0.42, t = 1 - y / (up + down) - 0.12; if (t > 0.05) m.rod(Q(g * 1.95, side * from, water + y), Q(g * (1.95 - 1.15 * t), side * (from + (to - from) * t), water + y), 0.1, j % 2 ? WOOD : FRESH, 4); }
      for (const y of [0.4, up - 0.35]) m.rod(Q(-2, side * (from + 0.1), water + y), Q(2, side * (from + 0.1), water + y), 0.12, WOOD, 4);
    }
  }
}
