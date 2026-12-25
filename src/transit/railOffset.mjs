// Posun vlaku z osy GTFS na kolej z OSM po úsecích (čistá logika, sdílená pipeline `tools/build-transit.mjs`,
// testy a měřicí skript `tests/dev/rail-offset.ts`).
// GTFS shape vlakových linek vede na dvoukolejce zhruba osou mezi kolejemi (koleje ±2 m), na jednokolejce přímo
// po koleji a jinde i kousek vedle. Proto se v pravidelných krocích podél trasy změří příčná vzdálenost
// rovnoběžných kolejí z OSM (railway=rail), podél trasy se sleduje jedna kolej s preferencí pravé koleje
// dvoukolejky (+2 m, pravostranný provoz), průběh se vyhladí, omezí se jeho sklon (plynulý přechod bez skoků)
// a uloží se jako lomená čára posunu v závislosti na staničení s: [s0, off0, s1, off1, …]. Hra posouvá osu
// o interpolovaný posun (`railTrack` v trackGeom.ts).
// Souřadnice: x = východ, z = jih; vpravo ve směru jízdy je (−dz, dx)/|d|.

/** výchozí posun vpravo od osy GTFS, kde OSM kolej chybí (dvoukolejná trať, #101) */
export const RAIL_OFFSET_DEFAULT = 2.0;
/** jaký posun se dává přednost při volbě koleje: větší než 2 m, aby i na ose nakreslené přímo po koleji vyhrála pravá kolej */
const RAIL_PREFER = 3;
/** krok vzorkování podél trasy (m) */
export const RAIL_STEP = 10;
/** nejdál hledaná kolej od osy GTFS (m) */
export const RAIL_SEARCH = 6;
/** kolej musí být s osou rovnoběžná: |cos úhlu| ≥ cos 25° */
const PARALLEL_COS = Math.cos((25 * Math.PI) / 180);
/** okno mediánu (počet vzorků, liché) */
const MEDIAN_WIN = 5;
/** největší změna posunu na metr trasy (1 m na 20 m: přechod dvoukolejka → jednokolejka na 40 m) */
export const RAIL_MAX_SLOPE = 0.05;
/** tolerance zjednodušení lomené čáry posunu (m) */
const KNOT_TOL = 0.15;

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Příčné posuny rovnoběžných kolejí v bodě (x, z) se směrem (tx, tz) (jednotkový): kladné vpravo.
 * `segs` = úseky kolejí [ax, az, bx, bz, …] v okolí bodu.
 */
export function railCandidates(x, z, tx, tz, segs, maxDist = RAIL_SEARCH) {
  const out = [];
  for (const s of segs) {
    const ax = s[0], az = s[1], ex = s[2] - ax, ez = s[3] - az;
    const L = Math.hypot(ex, ez);
    if (L < 1e-6 || Math.abs((ex * tx + ez * tz) / L) < PARALLEL_COS) continue;
    let u = ((x - ax) * ex + (z - az) * ez) / (L * L);
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const qx = ax + u * ex - x, qz = az + u * ez - z;
    if (Math.hypot(qx, qz) > maxDist) continue;
    // podélná složka velká = bod je za koncem úseku (tu kolej změří sousední úsek)
    if (Math.abs(qx * tx + qz * tz) > 1.5) continue;
    out.push(qx * -tz + qz * tx);
  }
  return out;
}

/** cena odchylky od pravé koleje dvoukolejky za metr a vzorek (proti ceně přejezdu na jinou kolej 1 za metr) */
const PREFER_W = 0.15, TAKEN_W = 0.6;

/**
 * Sledování koleje podél trasy (Viterbi): z kandidátů po vzorcích vybere posloupnost kolejí s nejmenší cenou
 * = součet příčných přeskoků |Δoff| + PREFER_W · |off − (+2)|. Vlak tak v kolejišti nádraží zůstane na jedné
 * koleji a nepřeskakuje mezi kolejemi podle šumu osy GTFS; na dvoukolejce se ustálí na pravé koleji.
 * `per` = na kolik dílů metru se posun zaokrouhlí. Vzorek bez kandidátů dá null (mezera). `taken(i, off)` = kolej, po které už jede protisměr: stojí TAKEN_W navíc.
 */
export function followRail(cands, prefer = RAIL_OFFSET_DEFAULT, taken = null, per = 10) {
  const n = cands.length;
  const out = new Array(n).fill(null);
  /** stavy předchozího vzorku s kandidáty: hodnoty, ceny a zpětné odkazy */
  const layers = [];
  for (let i = 0; i < n; i++) {
    const c = [...new Set(cands[i].map((o) => Math.round(o * per) / per))].sort((a, b) => a - b);
    if (!c.length) continue;
    const prev = layers[layers.length - 1];
    const cost = [], back = [];
    for (const o of c) {
      let best = 0, bc = prev ? Infinity : 0;
      if (prev) for (let j = 0; j < prev.c.length; j++) {
        const v = prev.cost[j] + Math.abs(o - prev.c[j]);
        if (v < bc - 1e-9) { bc = v; best = j; }
      }
      cost.push(bc + PREFER_W * Math.abs(o - prefer) + (taken?.(i, o) ? TAKEN_W : 0));
      back.push(best);
    }
    layers.push({ i, c, cost, back });
  }
  if (!layers.length) return out;
  const last = layers[layers.length - 1];
  let k = 0;
  for (let j = 1; j < last.c.length; j++) if (last.cost[j] < last.cost[k] - 1e-9 || (Math.abs(last.cost[j] - last.cost[k]) <= 1e-9 && last.c[j] > last.c[k])) k = j;
  for (let l = layers.length - 1; l >= 0; l--) {
    out[layers[l].i] = layers[l].c[k];
    k = layers[l].back[k];
  }
  return out;
}

/**
 * Posun po vzorcích (krok RAIL_STEP) → vyhlazená lomená čára [s, off, …] staničení a posunu.
 * `raw[i]` = posun ve staničení i·step nebo null (kolej nenalezena). Mezery se doplní lineárně z okolí (na
 * koncích nejbližší hodnotou), celá trasa bez koleje dostane výchozí posun. Pak medián, omezení sklonu
 * a zjednodušení (Douglas–Peucker v 1D).
 */
export function smoothRailOffsets(raw, length, step = RAIL_STEP, def = RAIL_OFFSET_DEFAULT, per = 10) {
  const n = raw.length;
  const known = [];
  for (let i = 0; i < n; i++) if (raw[i] != null) known.push(i);
  if (!known.length) return [0, def, r1(length), def];
  const v = new Array(n);
  for (let k = 0, i = 0; i < n; i++) {
    while (k + 1 < known.length && known[k + 1] <= i) k++;
    const a = known[k], b = known[k + 1];
    if (i <= known[0]) v[i] = raw[known[0]];
    else if (b == null) v[i] = raw[a];
    else v[i] = raw[a] + ((raw[b] - raw[a]) * (i - a)) / (b - a);
  }
  // medián: odstraní jednotlivé vzorky na výhybkách a v kolejištích nádraží
  const h = MEDIAN_WIN >> 1;
  const m = v.map((_, i) => {
    const w = v.slice(Math.max(0, i - h), Math.min(n, i + h + 1)).sort((p, q) => p - q);
    return w[w.length >> 1];
  });
  // omezení sklonu dopředu a dozadu: plynulý přechod, nikdy rychlejší než RAIL_MAX_SLOPE
  const d = RAIL_MAX_SLOPE * step;
  for (let i = 1; i < n; i++) m[i] = Math.max(m[i - 1] - d, Math.min(m[i - 1] + d, m[i]));
  for (let i = n - 2; i >= 0; i--) m[i] = Math.max(m[i + 1] - d, Math.min(m[i + 1] + d, m[i]));
  const s = m.map((_, i) => Math.min(i * step, length));
  // zjednodušení: ponechané body tvoří lomenou čáru s odchylkou ≤ KNOT_TOL
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1, wd = KNOT_TOL * 10 / per;
    for (let i = a + 1; i < b; i++) {
      const lin = m[a] + ((m[b] - m[a]) * (s[i] - s[a])) / (s[b] - s[a] || 1);
      const e = Math.abs(m[i] - lin);
      if (e > wd) { wd = e; worst = i; }
    }
    if (worst >= 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(r1(s[i]), Math.round(m[i] * per) / per);
  if (n === 1) out.push(r1(length), Math.round(m[0] * per) / per);
  return out;
}

/**
 * Lomená čára posunu pro trasu `shape` [x0, z0, …]: vzorkuje po RAIL_STEP, `near(x, z)` vrací úseky kolejí
 * v okolí bodu (aspoň do RAIL_SEARCH). Výsledek pro `railOffsetAt` / pole `railOff` ve variantě linky.
 */
export function railOffsetKnots(shape, near, step = RAIL_STEP, prefer = RAIL_OFFSET_DEFAULT, taken = null, def = prefer, per = 10) {
  const n = shape.length / 2;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(shape[i * 2] - shape[i * 2 - 2], shape[i * 2 + 1] - shape[i * 2 - 1]));
  const length = cum[n - 1];
  const raw = [], at = [];
  let seg = 0;
  for (let s = 0; s <= length + 1e-6; s += step) {
    while (seg + 2 < n && cum[seg + 1] < s) seg++;
    const ax = shape[seg * 2], az = shape[seg * 2 + 1], bx = shape[seg * 2 + 2], bz = shape[seg * 2 + 3];
    const L = cum[seg + 1] - cum[seg] || 1;
    const u = Math.min(1, Math.max(0, (s - cum[seg]) / L));
    const x = ax + (bx - ax) * u, z = az + (bz - az) * u;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    raw.push(railCandidates(x, z, tx, tz, near(x, z)));
    at.push([x, z, tx, tz]);
  }
  return smoothRailOffsets(followRail(raw, prefer, taken && ((i, off) => { const [x, z, tx, tz] = at[i]; return taken(x - tz * off, z + tx * off, tx, tz); }), per), length, step, def, per);
}

/** dva průchody stačí: další už kolej žádné trase nezmění */
const ROUNDS = 2;

/**
 * Posuny všech vlakových tras najednou: každá dostane pravou kolej, a kde po ní už jede protisměr, sousední volnou
 * (stanice s více kolejemi, osa GTFS nakreslená přímo po jedné koleji). Na jednokolejce mají oba směry kolej společnou.
 */
export function fitRailOffsets(shapes, near) {
  const cells = new Map(), key = (cx, cz) => cx * 100003 + cz, SIDE = 2.4;
  // body posunuté trasy po 2 m se směrem jízdy
  const put = (n, p, knots) => {
    for (let i = 2, s = 0, next = 0; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], l = Math.hypot(dx, dz);
      if (l < 1e-6) continue;
      const tx = dx / l, tz = dz / l;
      for (; next < s + l; next += 2) {
        const off = railOffsetAt(knots, next), x = p[i - 2] + tx * (next - s) - tz * off, z = p[i - 1] + tz * (next - s) + tx * off;
        const k = key(Math.floor(x / 4), Math.floor(z / 4)), cell = cells.get(k) ?? cells.set(k, new Map()).get(k);
        (cell.get(n) ?? cell.set(n, []).get(n)).push([x, z, tx, tz]);
      }
      s += l;
    }
  };
  const fit = (shape, busy) => railOffsetKnots(shape, near, RAIL_STEP, RAIL_PREFER, busy, RAIL_OFFSET_DEFAULT);
  const taken = (x, z, tx, tz) => {
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const list of cells.get(key(cx + a, cz + b))?.values() ?? [])
      for (const q of list) if (q[2] * tx + q[3] * tz < -0.8 && Math.hypot(q[0] - x, q[1] - z) < SIDE) return true;
    return false;
  };
  const out = shapes.map((shape) => fit(shape, null));
  out.forEach((knots, i) => put(i, shapes[i], knots));
  for (let k = 0; k < ROUNDS; k++) shapes.forEach((shape, i) => {
    for (const cell of cells.values()) cell.delete(i);
    out[i] = fit(shape, taken);
    put(i, shape, out[i]);
  });
  return out;
}

/** posun v staničení s z lomené čáry [s0, off0, s1, off1, …] (mimo rozsah krajní hodnota) */
export function railOffsetAt(knots, s) {
  const n = knots.length / 2;
  if (s <= knots[0]) return knots[1];
  for (let i = 1; i < n; i++) {
    const s1 = knots[i * 2];
    if (s <= s1) {
      const s0 = knots[i * 2 - 2];
      return knots[i * 2 - 1] + ((knots[i * 2 + 1] - knots[i * 2 - 1]) * (s - s0)) / (s1 - s0 || 1);
    }
  }
  return knots[n * 2 - 1];
}
