// Zeleň z OSM pro build-world.mjs: stromořadí, sady a živé ploty rozložené na jednotlivé stromy a úseky.
// Čisté funkce (test tests/unit/green.test.ts), výsledek závisí jen na vstupu.
import { pointInRing } from './outline.mjs';
import { KIND, BROAD, UNKNOWN } from '../../src/data/treeKinds.mjs';

/** deterministické číslo 0–1 z celého čísla */
export const hash = (n) => { let x = n | 0; x = Math.imul((x >>> 16) ^ x, 0x45d9f3b); x = Math.imul((x >>> 16) ^ x, 0x45d9f3b); return (((x >>> 16) ^ x) >>> 0) / 4294967296; };

/** rozteč stromů ve stromořadí (m), OSM vede jen linii */
export const ROW_STEP = 8;
/** nejdelší úsek živého plotu (m) */
export const HEDGE_STEP = 4;

/** obsazená místa po buňkách: stromy se nesází blíž než `gap` k jinému */
export class PointGrid {
  constructor(cell = 8) { this.cell = cell; this.m = new Map(); }
  key(x, z) { return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`; }
  add(x, z) { const k = this.key(x, z), l = this.m.get(k); if (l) l.push(x, z); else this.m.set(k, [x, z]); }
  near(x, z, gap) {
    const r = Math.ceil(gap / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const l = this.m.get(`${i},${j}`);
      if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - z) < gap) return true;
    }
    return false;
  }
}

/** pásy cest a obrysy budov po buňkách 20 m: místo, kde strom stát nemůže */
export class Blocked {
  constructor(cell = 20) { this.cell = cell; this.m = new Map(); }
  put(x0, z0, x1, z1, item) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) {
      const k = `${i},${j}`, l = this.m.get(k);
      if (l) l.push(item); else this.m.set(k, [item]);
    }
  }
  addLine(p, half) {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const s = [p[i], p[i + 1], p[i + 2], p[i + 3], half];
      this.put(Math.min(s[0], s[2]) - half, Math.min(s[1], s[3]) - half, Math.max(s[0], s[2]) + half, Math.max(s[1], s[3]) + half, s);
    }
  }
  addPoly(ring) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i < ring.length; i += 2) { a = Math.min(a, ring[i]); c = Math.max(c, ring[i]); b = Math.min(b, ring[i + 1]); d = Math.max(d, ring[i + 1]); }
    this.put(a, b, c, d, { ring });
  }
  hit(x, z) {
    for (const s of this.m.get(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`) ?? []) {
      if (s.ring) { if (pointInRing(x, z, s.ring)) return true; continue; }
      const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) < s[4]) return true;
    }
    return false;
  }
}

/** body po `step` metrech podél lomené čáry (celá délka rozdělená rovnoměrně, včetně konců) */
export function alongLine(p, step) {
  const cum = [0];
  for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const len = cum[cum.length - 1], n = Math.max(1, Math.round(len / step)), out = [];
  if (!len) return out;
  for (let k = 0, s = 0; k <= n; k++) {
    const d = (len * k) / n;
    while (s < cum.length - 2 && cum[s + 1] < d) s++;
    const t = (d - cum[s]) / (cum[s + 1] - cum[s] || 1);
    out.push(p[s * 2] + (p[s * 2 + 2] - p[s * 2]) * t, p[s * 2 + 1] + (p[s * 2 + 3] - p[s * 2 + 1]) * t);
  }
  return out;
}

/** běžné druhy pražských alejí, když OSM druh neuvádí; celé stromořadí má jeden */
const ROW_MIX = [['lipa', 0.42], ['javor', 0.24], ['akat', 0.14], ['jirovec', 0.09], ['platan', 0.08], ['tresen', 0.03]];
export function rowKind(kind, id) {
  if (kind !== BROAD && kind !== UNKNOWN) return kind;
  let u = hash(id);
  for (const [k, w] of ROW_MIX) if ((u -= w) < 0) return KIND[k];
  return KIND.lipa;
}

/** druhy v sadu podle `trees`/`produce`, jinak směs (většina jabloně a hrušně, část třešně) */
export function orchardKind(tags, u) {
  const s = `${tags.trees ?? ''} ${tags.produce ?? ''}`;
  if (/cherry|plum|almond|apricot/.test(s)) return KIND.tresen;
  if (/apple|pear/.test(s)) return KIND.ovocny;
  return u < 0.68 ? KIND.ovocny : KIND.tresen;
}

/**
 * Sad: řady stromů po `step` m ve směru nejdelší strany obrysu, s drobnou nepravidelností a mezerami (část stromů
 * chybí). `free(x, z)` vynechá cesty, budovy a lesíky uvnitř. Vrací [x, z, druh, …].
 */
export function orchardTrees(ring, holes, tags, id, free, step = 7) {
  let best = 0, ang = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1], l = Math.hypot(dx, dz);
    if (l > best) { best = l; ang = Math.atan2(dz, dx); }
    x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2 / step), c = Math.cos(ang), s = Math.sin(ang), out = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const h = (k) => hash(id + (i + 500) * 1009 + (j + 500) * 3 * 7919 + k * 104729);
    if (h(0) < 0.12) continue;
    const u = i * step + (h(1) - 0.5) * 1.4, v = j * step + (h(2) - 0.5) * 1.4, x = cx + u * c - v * s, z = cz + u * s + v * c;
    if (!pointInRing(x, z, ring) || (holes ?? []).some((q) => pointInRing(x, z, q)) || !free(x, z)) continue;
    out.push(x, z, orchardKind(tags, h(3)));
  }
  return out;
}

/** živý plot: výška z OSM (0,3–4 m), jinak 1,2 m; stálezelený jen podle druhu nebo `leaf_cycle` */
export function hedgeProps(t, kind, height) {
  const evergreen = t.leaf_cycle === 'evergreen' || t.leaf_type === 'needleleaved' || kind === KIND.tis;
  return { h: Math.min(4, Math.max(0.3, height || 1.2)), kind: evergreen ? KIND.plot_zeleny : KIND.plot };
}
