// Zjednodušení obrysů (ringů) budov a ploch v pipeline (#100). Ring je plochý seznam [x0, z0, x1, z1, …] bez
// opakovaného posledního bodu.
//
// Dřív se každý bod posuzoval jen proti svým původním sousedům a body se mazaly nezávisle na sobě: v rohu se
// shlukem drobných bodů (každý leží skoro na spojnici sousedů, protože jsou blízko) zmizel celý roh. Dům U Kamenného
// zvonu tak přišel o severní pruh (688 → 441 m²) a relation 86353 z 1 163 m² na 2 m².
//
// Teď se body odebírají po jednom (Visvalingam–Whyatt podle odchylky) a vždy proti aktuálním sousedům. Bod jde pryč,
// jen když všechny původní body mezi novými sousedy leží do `eps` od nové hrany (Hausdorffova odchylka je tak
// omezená celkově, ne jen krok po kroku), a dokud se plocha ringu celkem nezmění o víc než `maxAreaChange`.
// Na rozdíl od Douglas–Peucker nepotřebuje pevné kotevní body a výsledek nezávisí na tom, kde ring začíná víc, než
// rozhodne pořadí stejných odchylek (deterministicky podle indexu).

import { toLocal } from './proj.mjs';

export function ringArea(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return a / 2;
}

export function pointInRing(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** vzdálenost bodu (x, z) od úsečky a–b */
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L2 = dx * dx + dz * dz;
  let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

/** výchozí odchylka bodu od hrany (m) a nejvyšší celková relativní změna plochy */
export const SIMPLIFY_EPS = 0.15;
export const SIMPLIFY_MAX_AREA = 0.01;

/**
 * Odstraní duplicitní a téměř kolineární body ringu, aniž by se změnil tvar: každý původní bod zůstane do `eps`
 * od výsledného obrysu a plocha se změní nejvýš o `maxAreaChange` (podíl). Vrací nové pole (nebo kopii vstupu,
 * když by zbyly méně než 3 body).
 */
export function simplifyRing(p, eps = SIMPLIFY_EPS, maxAreaChange = SIMPLIFY_MAX_AREA) {
  const n = p.length / 2;
  if (n <= 3) return p.slice();
  const prev = new Int32Array(n), next = new Int32Array(n);
  for (let i = 0; i < n; i++) { prev[i] = (i - 1 + n) % n; next[i] = (i + 1) % n; }
  const alive = new Uint8Array(n).fill(1);
  const area0 = ringArea(p);
  const areaBudget = Math.abs(area0) * maxAreaChange;
  let area = area0, count = n;

  /** odchylka po odebrání bodu i: největší vzdálenost původních bodů mezi prev[i] a next[i] od hrany prev–next */
  const cost = (i) => {
    const a = prev[i], b = next[i];
    const ax = p[a * 2], az = p[a * 2 + 1], bx = p[b * 2], bz = p[b * 2 + 1];
    let d = 0;
    for (let k = (a + 1) % n; k !== b; k = (k + 1) % n) {
      d = Math.max(d, segDist(p[k * 2], p[k * 2 + 1], ax, az, bx, bz));
      if (d > eps) break;
    }
    return d;
  };
  /** změna plochy po odebrání bodu i (trojúhelník prev–i–next) */
  const dArea = (i) => {
    const a = prev[i], b = next[i];
    const ax = p[a * 2], az = p[a * 2 + 1], ix = p[i * 2], iz = p[i * 2 + 1], bx = p[b * 2], bz = p[b * 2 + 1];
    return -((ax * iz - ix * az) + (ix * bz - bx * iz) - (ax * bz - bx * az)) / 2;
  };
  const costs = new Float64Array(n);
  for (let i = 0; i < n; i++) costs[i] = cost(i);
  const blocked = new Uint8Array(n); // bod, jehož odebrání by překročilo rozpočet plochy (do změny sousedů)
  while (count > 3) {
    let best = -1;
    for (let i = 0; i < n; i++) if (alive[i] && !blocked[i] && costs[i] <= eps && (best < 0 || costs[i] < costs[best])) best = i;
    if (best < 0) break;
    const da = dArea(best);
    if (Math.abs(area + da - area0) > areaBudget) { blocked[best] = 1; continue; }
    area += da;
    alive[best] = 0;
    count--;
    const a = prev[best], b = next[best];
    next[a] = b; prev[b] = a;
    costs[a] = cost(a); costs[b] = cost(b);
    blocked[a] = blocked[b] = 0;
  }
  const out = [];
  for (let i = 0; i < n; i++) if (alive[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out.length >= 6 ? out : p.slice();
}

// ---------- ringy z OSM (way nebo multipolygon) ----------
export const geomToPts = (geom) => {
  const out = [];
  for (const g of geom) {
    if (!g) continue;
    const [x, z] = toLocal(g.lat, g.lon);
    out.push(x, z);
  }
  return out;
};

/** Uzavřený ring bez duplicitního posledního bodu. */
function closeRing(p) {
  if (p.length >= 4 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1]) p = p.slice(0, -2);
  return p;
}
/** Sestaví ringy z fragmentů cest (members multipolygonu). */
function assembleRings(ways) {
  const segs = ways.filter((w) => w.length >= 4).map((w) => w.slice());
  const rings = [];
  const key = (x, z) => `${x.toFixed(2)},${z.toFixed(2)}`;
  while (segs.length) {
    let cur = segs.pop();
    let guard = 0;
    while (key(cur[0], cur[1]) !== key(cur[cur.length - 2], cur[cur.length - 1]) && guard++ < 10000) {
      const ex = cur[cur.length - 2], ez = cur[cur.length - 1];
      let found = -1, rev = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (key(s[0], s[1]) === key(ex, ez)) { found = i; break; }
        if (key(s[s.length - 2], s[s.length - 1]) === key(ex, ez)) { found = i; rev = true; break; }
      }
      if (found < 0) break;
      let s = segs.splice(found, 1)[0];
      if (rev) { const r = []; for (let i = s.length - 2; i >= 0; i -= 2) r.push(s[i], s[i + 1]); s = r; }
      cur = cur.concat(s.slice(2));
    }
    if (cur.length >= 8) rings.push(closeRing(cur));
  }
  return rings;
}

/** Vrátí [{outer, holes}] pro way nebo relation. */
export function polygonsOf(el) {
  if (el.type === 'way') {
    if (!el.geometry) return [];
    const p = closeRing(geomToPts(el.geometry));
    return p.length >= 6 ? [{ outer: p, holes: [] }] : [];
  }
  if (el.type === 'relation' && el.members) {
    const outers = assembleRings(el.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => geomToPts(m.geometry)));
    const inners = assembleRings(el.members.filter((m) => m.type === 'way' && m.role === 'inner' && m.geometry).map((m) => geomToPts(m.geometry)));
    return outers.map((outer) => ({
      outer,
      holes: inners.filter((h) => pointInRing(h[0], h[1], outer)),
    }));
  }
  return [];
}

