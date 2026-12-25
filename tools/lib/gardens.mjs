// Zahrady a dvorky z parcel RÚIAN: co je za kterou hranou a oříznutí na dlaždice. Bez dat OSM (jiná licence).
import { createHash } from 'node:crypto';
import { EDGE, GARDEN_KINDS, gardenTint } from '../../src/data/gardenCodec.mjs';
import { ringArea } from './ruianParcels.mjs';

const GARDEN = 5, BUILT = 13, OTHER = 14;
/** nejmenší nezastavěná část parcely domu, kterou má smysl malovat */
export const MIN_YARD = 8;
/** způsoby využití ostatních ploch, za kterými je veřejný prostor ulice: dálnice, silnice, komunikace, dopravní plocha */
const STREET = new Set([15, 16, 17, 18]);
/** ostatní plocha se způsobem využití zeleň */
const GREEN = 19;
/** Obrys zeleně smí uhnout nejvýš o tolik metrů, menší kousky (m²) se vynechají: v textuře země by je nebylo vidět. */
export const GREEN_TOLERANCE = 1.6, MIN_GREEN = 30;
/** Obrys dlážděného dvora vede většinou po zdech domů, stačí hrubší. */
export const COURT_TOLERANCE = 2.5;
/** Zeleň a dvory bez plotu se ukládají po půl metru (v dm), jejich obrys stejně není přesnější. */
export const FLAT_STEP = 5;
/** V přehledové textuře (3 m na bod) menší zeleň vidět není, dlažba dvorů má skoro barvu podkladu. */
export const MIN_OVERVIEW_GREEN = 400;
const flat = (kind, rings) => ({ kind, seed: 0, rings, edges: rings.map((r) => new Array(r.length / 2).fill(EDGE.other)) });

/** Klíč hrany podle součtu souřadnic v cm (střed): sousední parcely mají v katastru společné lomové body. */
const key = (p, i) => {
  const j = (i + 2) % p.length;
  return Math.round(-(p[i] + p[j]) * 100) * 2 ** 28 + Math.round(-(p[i + 1] + p[j + 1]) * 100);
};
const eachEdge = (rings, fn) => rings.forEach((p, r) => { for (let i = 0; i < p.length; i += 2) fn(key(p, i), Math.hypot(p[(i + 2) % p.length] - p[i], p[(i + 3) % p.length] - p[i + 1]), r, i / 2); });

/**
 * Spojí sousední parcely do větších ploch: hrana, kterou mají dvě parcely společnou, zmizí. Lomové body jsou v katastru
 * totožné, proto stačí párovat hrany přesně. Vrací seznam ploch, každá má první obrys vnější a další jsou díry.
 */
export function joinParcels(list) {
  const id = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`, signed = (p) => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += (p[j] - p[0]) * (p[i + 1] - p[1]) - (p[i] - p[0]) * (p[j + 1] - p[1]); return s / 2; };
  const edges = new Map();
  for (const rings of list) rings.forEach((r, k) => {
    // vnější obrys vždy kladně, díry záporně: společná hrana pak vede v každé parcele opačně
    const p = (signed(r) > 0) === (k === 0) ? r : reversed(r);
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, a = id(p[i], p[i + 1]), b = id(p[j], p[j + 1]);
      if (a === b) continue;
      if (!edges.delete(`${b}|${a}`)) edges.set(`${a}|${b}`, { a, b, x: p[i], y: p[i + 1], dx: p[j] - p[i], dy: p[j + 1] - p[i + 1] });
    }
  });
  const from = new Map();
  for (const e of edges.values()) { const l = from.get(e.a); if (l) l.push(e); else from.set(e.a, [e]); }
  const outer = [], holes = [];
  for (const start of edges.values()) {
    if (start.used) continue;
    const p = [];
    let e = start;
    for (;;) {
      e.used = true;
      p.push(e.x, e.y);
      if (e.b === start.a) break;
      const next = (from.get(e.b) ?? []).filter((n) => !n.used);
      if (!next.length) break; // překryv parcel v katastru: zbytek obrysu uzavře přímka
      // v bodě, kde se dotýkají dvě plochy, zahni co nejvíc doleva a zůstaň u své
      const turn = (n) => Math.atan2(e.dx * n.dy - e.dy * n.dx, e.dx * n.dx + e.dy * n.dy);
      e = next.reduce((m, n) => (turn(n) > turn(m) ? n : m));
    }
    if (p.length < 6) continue;
    (signed(p) > 0 ? outer : holes).push(p);
  }
  const areas = outer.map((p) => ({ rings: [p], size: signed(p), box: bounds(p) }));
  for (const h of holes) {
    const own = areas.filter((a) => h[0] >= a.box[0] && h[0] <= a.box[2] && h[1] >= a.box[1] && h[1] <= a.box[3] && holds(a.rings[0], h));
    if (own.length) own.reduce((m, a) => (a.size < m.size ? a : m)).rings.push(h);
  }
  return areas.map((a) => a.rings);
}
const reversed = (p) => { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
function bounds(p) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[2] = Math.max(b[2], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[3] = Math.max(b[3], p[i + 1]); }
  return b;
}
/** díra leží v obrysu: rozhoduje střed její první hrany posunutý o kousek dovnitř díry */
function holds(p, h) {
  const dx = h[2] - h[0], dy = h[3] - h[1], l = Math.hypot(dx, dy) || 1, x = (h[0] + h[2]) / 2 + dy / l * 0.02, y = (h[1] + h[3]) / 2 - dx / l * 0.02;
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < p[i] + (y - p[i + 1]) / (p[j + 1] - p[i + 1]) * (p[j] - p[i])) inside = !inside;
  return inside;
}

/**
 * Vybere zahrady a dvorky a každé hraně určí druh. Zahrada a dům, které mají nejdelší společnou hranici, patří k sobě:
 * mezi nimi plot nestojí. `court` u parcely (courtyards.mjs) a `pieces` jsou odečet zeleně z ortofota. Mezi ostatními sousedy ho nese jen parcela, která je v souboru dřív.
 */
export function classify(parcels, pieces = []) {
  const list = parcels.filter((p) => p.d === GARDEN || (p.d === BUILT && p.yard >= MIN_YARD));
  const index = new Map(list.map((p, i) => [p, i])), around = new Map();
  for (const p of list) eachEdge(p.rings, (k) => { if (!around.has(k)) around.set(k, []); });
  for (const p of parcels) eachEdge(p.rings, (k, len) => { const a = around.get(k); if (a && !a.includes(p)) a.push(p); });
  /** druhá parcela domu nebo zahrady s nejdelší společnou hranicí */
  const own = new Map();
  for (const p of list) {
    const shared = new Map();
    eachEdge(p.rings, (k, len) => { for (const q of around.get(k)) if (q !== p && q.d === (p.d === GARDEN ? BUILT : GARDEN)) shared.set(q, (shared.get(q) ?? 0) + len); });
    let best = 0;
    for (const [q, len] of shared) if (len > best) { best = len; own.set(p, q); }
  }
  const joined = (kind, tolerance, use) => joinParcels(parcels.filter((p) => !index.has(p) && use(p)).map((p) => p.rings))
    .map((rings) => rings.map((r) => simplify(r, tolerance)).filter((r) => r.length >= 6 && ringArea(r) >= MIN_GREEN / 2))
    .filter((rings) => rings.length && ringArea(rings[0]) >= MIN_GREEN).map((rings) => flat(kind, rings));
  // Dlažba je pod zelení: kusy zeleně z ortofota leží uvnitř dvorů, proto až na konci.
  const courts = joined(3, COURT_TOLERANCE, (p) => p.d === BUILT && (p.court === 'paved' || p.court === 'mixed'));
  const greens = joined(2, GREEN_TOLERANCE, (p) => p.d === OTHER && p.use === GREEN || p.court === 'lawn').concat(pieces.map((rings) => flat(2, rings)));
  return list.map((p, me) => {
    const edges = p.rings.map((r) => new Array(r.length / 2).fill(EDGE.other));
    eachEdge(p.rings, (k, _, r, i) => {
      const q = around.get(k).find((o) => o !== p);
      if (!q) return;
      const other = index.get(q);
      if (own.get(p) === q || own.get(q) === p) edges[r][i] = EDGE.house;
      // Dům bez vlastního dvorku nemá v datech žádnou hranu, plot k němu nese zahrada.
      else if (q.d === GARDEN || q.d === BUILT) edges[r][i] = other !== undefined && other < me ? EDGE.neighbour_shared : EDGE.neighbour;
      else if (q.d === OTHER && STREET.has(q.use)) edges[r][i] = EDGE.street;
    });
    return { kind: p.d === GARDEN ? 0 : p.court ? p.court === 'lawn' ? 4 : 5 : 1, seed: createHash('sha256').update(JSON.stringify(p.rings)).digest()[0], rings: p.rings, edges };
  }).concat(courts, greens);
}

/** Ořízne prstenec polorovinou s·(souřadnice k) ≤ s·v; nové hrany podél řezu dostanou druh `cut`. */
function half(p, e, k, s, v) {
  const q = [], f = [], n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, a = s * (p[i + k] - v), b = s * (p[j + k] - v);
    const cross = () => { const t = a / (a - b), c = [p[i] + (p[j] - p[i]) * t, p[i + 1] + (p[j + 1] - p[i + 1]) * t]; c[k] = v; return c; };
    if (a <= 0) {
      q.push(p[i], p[i + 1]); f.push(e[i / 2]);
      if (b > 0) { q.push(...cross()); f.push(EDGE.cut); }
    } else if (b <= 0) { q.push(...cross()); f.push(e[i / 2]); }
  }
  return [q, f];
}

/** Zaokrouhlí na dm, vynechá opakované body a body na rovné hraně stejného druhu. */
function tidy(p, e, step) {
  let q = [], f = [];
  for (let i = 0; i < p.length; i += 2) {
    const x = Math.round(p[i] * 10 / step) * step, z = Math.round(p[i + 1] * 10 / step) * step;
    if (q.length && x === q[q.length - 2] && z === q[q.length - 1]) f[f.length - 1] = e[i / 2];
    else { q.push(x, z); f.push(e[i / 2]); }
  }
  while (q.length >= 4 && q[0] === q[q.length - 2] && q[1] === q[q.length - 1]) { q.length -= 2; f.length--; }
  for (let i = 0; i < q.length && q.length > 6;) {
    const n = q.length, a = (i + n - 2) % n, b = (i + 2) % n, dx = q[b] - q[a], dz = q[b + 1] - q[a + 1], l = Math.hypot(dx, dz);
    const off = l && Math.abs((q[i] - q[a]) * dz - (q[i + 1] - q[a + 1]) * dx) / l, along = (q[i] - q[a]) * dx + (q[i + 1] - q[a + 1]) * dz;
    if (l && f[a / 2] === f[i / 2] && off < 0.7 && along > 0 && along < l * l) { q.splice(i, 2); f.splice(i / 2, 1); } else i += 2;
  }
  return q.length >= 6 && ringArea(q) >= 100 ? [q, f] : null;
}

/** Zahrady (v herních metrech) rozdělené na dlaždice: klíč "tx,tz" → vstup pro encodeGardens. */
export function toTiles(gardens, size = 500) {
  const tiles = new Map();
  for (const g of gardens) {
    const outer = g.rings[0];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < outer.length; i += 2) { x0 = Math.min(x0, outer[i]); x1 = Math.max(x1, outer[i]); z0 = Math.min(z0, outer[i + 1]); z1 = Math.max(z1, outer[i + 1]); }
    for (let tx = Math.floor(x0 / size); tx * size < x1; tx++) for (let tz = Math.floor(z0 / size); tz * size < z1; tz++) {
      const rings = [], edges = [];
      g.rings.forEach((ring, r) => {
        if (r && !rings.length) return;
        let p = ring.map((v, i) => v - (i % 2 ? tz : tx) * size), e = g.edges[r];
        for (const [k, s, v] of [[0, -1, 0], [0, 1, size], [1, -1, 0], [1, 1, size]]) [p, e] = half(p, e, k, s, v);
        const t = p.length >= 6 && tidy(p, e, g.kind === 2 || g.kind === 3 ? FLAT_STEP : 1);
        if (t) { rings.push(t[0]); edges.push(t[1]); }
      });
      if (!rings.length || rings.length > 255) continue;
      const id = `${tx},${tz}`;
      if (!tiles.has(id)) tiles.set(id, []);
      tiles.get(id).push({ kind: g.kind, seed: g.seed, rings, edges });
    }
  }
  return tiles;
}

/** Vynechá body, které od spojnice sousedů leží do `tol` (Douglas–Peucker po uzavřeném obrysu od dvou nejvzdálenějších bodů). */
export function simplify(p, tol) {
  const n = p.length / 2, keep = new Set([0]);
  let far = 0, best = 0;
  for (let i = 1; i < n; i++) { const d = Math.hypot(p[2 * i] - p[0], p[2 * i + 1] - p[1]); if (d > best) { best = d; far = i; } }
  keep.add(far);
  const walk = (a, b) => {
    const ax = p[2 * (a % n)], az = p[2 * (a % n) + 1], dx = p[2 * (b % n)] - ax, dz = p[2 * (b % n) + 1] - az, l2 = dx * dx + dz * dz || 1;
    let at = -1, worst = tol;
    for (let i = a + 1; i < b; i++) {
      const x = p[2 * i] - ax, z = p[2 * i + 1] - az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), d = Math.hypot(x - dx * t, z - dz * t);
      if (d > worst) { worst = d; at = i; }
    }
    if (at > 0) { keep.add(at); walk(a, at); walk(at, b); }
  };
  walk(0, far); walk(far, n);
  return [...keep].sort((a, b) => a - b).flatMap((i) => [p[2 * i], p[2 * i + 1]]);
}

/** Obrysy pro přehledovou texturu (asi 3 m na bod): celé metry, odchylka do půl bodu, bez děr a bez kousků pod 10 m². */
export function toOverview(tiles, size = 500) {
  const out = [];
  // Obrysy tu nemají díry, proto zeleň dřív než zahrady uvnitř ní a zpevněné dvorky dřív než zeleň uvnitř nich.
  for (const [[tx, tz], list] of tiles) for (const g of [5, 2, -1].flatMap((k) => list.filter((v) => k < 0 ? v.kind !== 5 && v.kind !== 2 : v.kind === k))) {
    if (g.kind === 3 || g.kind === 2 && ringArea(g.rings[0]) < MIN_OVERVIEW_GREEN * 100) continue;
    const p = [];
    for (let i = 0; i < g.rings[0].length; i += 2) {
      const x = Math.round(tx * size + g.rings[0][i] / 10), z = Math.round(tz * size + g.rings[0][i + 1] / 10);
      if (x !== p[p.length - 2] || z !== p[p.length - 1]) p.push(x, z);
    }
    while (p.length >= 4 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1]) p.length -= 2;
    const q = p.length >= 6 ? simplify(p, g.kind === 2 ? 2.2 : 1.5) : p;
    if (q.length >= 6 && ringArea(q) >= 10) out.push({ tint: gardenTint(GARDEN_KINDS[g.kind], g.seed), p: q });
  }
  return out;
}
