// Plynulé osy tramvajových kolejí: OSM má oblouk jako lomenou čáru, kolej je ale křivka procházející jejími body.
// Osy se uhladí jednou po načtení dlaždice, takže z nich vychází trať, trolej i tramvaj, která se podle troleje srovnává.
import { simplifyLine } from '../core/util';
import type { RailRec } from '../data/types';

/** nejvýš o tolik se křivka odchýlí od úsečky mezi sousedními body OSM (m) */
export const TRACK_SAGITTA = 0.45;
/** ostřejší zlom není oblouk (chyba v datech, úvrať): zůstane rohem */
const CORNER = Math.PI / 3;
/** odbočka navazuje na kolej, která se od ní v uzlu odchyluje nejvýš o tolik */
const JOIN = Math.cos(Math.PI / 5);
/** nejvyšší zlom mezi úseky křivky a menší zlom, který se nedělí */
const STEP = Math.PI / 36, FLAT = Math.PI / 120;
/** odchylka lomené osy od křivky (m): dělí se jemně (`fine`) a přebytečné body ubere zjednodušení (`eps`). Dohromady nejvýš 1 cm,
 * větší odchylka je na kolejnici zblízka vidět jako hrana. */
export const TRACK_CHORD = { fine: 0.0015, eps: 0.0085 };

/** uhlazené osy: dlaždice čtená podruhé se neuhlazuje znovu */
const curved = new WeakSet<RailRec>();
export const isCurved = (r: RailRec): boolean => curved.has(r);
/** okolí Štefánikova mostu (m): vozovka, desky i závěsy se tam ověřují proti přesným osám z OSM */
const keep = (r: RailRec): boolean => {
  for (let i = 0; i < r.p.length; i += 2) if (r.p[i] > 150 && r.p[i] < 610 && r.p[i + 1] > -1000 && r.p[i + 1] < -300) return true;
  return false;
};

/** mostní koleje, které se přesto uhlazují: na severním předmostí Palackého a Čechova mostu mají v OSM viditelné zlomy */
const CURVED_BRIDGE: ReadonlySet<number> = new Set([476017594, 476073795, 938201416, 996102484, 996102485,
  475364605, 475364616, 475364617, 476507514]);

/** Uhlazená mostní kolej ze seznamu, ostatní beze změny. Konce drží směr krajního úseku, takže navazující koleje sedí. */
export function curveBridgeRail(r: RailRec): RailRec {
  if (!CURVED_BRIDGE.has(r.id) || r.t !== 'tram' || curved.has(r)) return r;
  const c: RailRec = { ...r, p: Float32Array.from(curveTrack(r.p)) };
  curved.add(c);
  return c;
}

/** osy, které se neuhlazují: mosty a tunely mají vlastní geometrii */
const unchanged = (r: RailRec): boolean => !!r.bridge || !!r.tunnel || keep(r);

type V = [number, number];
const unit = (x: number, z: number): V => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
const turn = (a: V, b: V): number => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
const nodeKey = (x: number, z: number): string => `${Math.round(x * 20)},${Math.round(z * 20)}`;

/** směr kružnice třemi body v prostředním z nich: blíž kratšímu ze sousedních úseků */
function circleDir(ax: number, az: number, x: number, z: number, bx: number, bz: number): V {
  const l0 = Math.hypot(x - ax, z - az), l1 = Math.hypot(bx - x, bz - z);
  return unit((x - ax) / l0 * l1 + (bx - x) / l1 * l0, (z - az) / l0 * l1 + (bz - z) / l1 * l0);
}

/** bez opakovaných bodů; dlouhá rovinka před obloukem dostane bod, aby se neprohnula celá */
function prepare(p: ArrayLike<number>): number[] {
  const q: number[] = [];
  for (let i = 0; i < p.length; i += 2) if (!i || Math.hypot(p[i] - q[q.length - 2], p[i + 1] - q[q.length - 1]) > 0.05) q.push(p[i], p[i + 1]);
  const n = q.length / 2, out: number[] = [], len = (i: number): number => i < 0 || i + 1 >= n ? Infinity : Math.hypot(q[i * 2 + 2] - q[i * 2], q[i * 2 + 3] - q[i * 2 + 1]);
  const bend = (i: number): boolean => i > 0 && i + 1 < n && Math.abs(turn([q[i * 2] - q[i * 2 - 2], q[i * 2 + 1] - q[i * 2 - 1]], [q[i * 2 + 2] - q[i * 2], q[i * 2 + 3] - q[i * 2 + 1]])) > FLAT;
  for (let i = 0; i < n; i++) {
    out.push(q[i * 2], q[i * 2 + 1]);
    const l = len(i);
    if (l === Infinity) continue;
    const at = (s: number): void => { out.push(q[i * 2] + (q[i * 2 + 2] - q[i * 2]) * s / l, q[i * 2 + 1] + (q[i * 2 + 3] - q[i * 2 + 1]) * s / l); };
    const a = bend(i) ? Math.max(3, 1.5 * len(i - 1)) : 0, b = bend(i + 1) ? Math.max(3, 1.5 * len(i + 1)) : 0;
    if (a && a < l * 0.45) at(a);
    if (b && b < l * 0.45) at(l - b);
  }
  return out;
}

/** osa po křivce, která prochází všemi body `p`; `ends` = směr na začátku a na konci (jinak podle krajního úseku) */
export function curveTrack(p: ArrayLike<number>, ends: readonly [V?, V?] = []): number[] {
  const q = prepare(p), n = q.length / 2;
  if (n < 2) return Array.from(p);
  const chord = (i: number): V => unit(q[i * 2 + 2] - q[i * 2], q[i * 2 + 3] - q[i * 2 + 1]);
  // směr křivky v bodě na konci úseku i−1 a na začátku úseku i (v rohu se liší)
  const dir = (i: number, side: 0 | 1): V => {
    if (i === 0) return ends[0] ?? chord(0);
    if (i === n - 1) return ends[1] ?? chord(n - 2);
    if (Math.abs(turn(chord(i - 1), chord(i))) > CORNER) return chord(i - 1 + side);
    return circleDir(q[i * 2 - 2], q[i * 2 - 1], q[i * 2], q[i * 2 + 1], q[i * 2 + 2], q[i * 2 + 3]);
  };
  const out = [q[0], q[1]];
  for (let i = 0; i + 1 < n; i++) {
    const x = q[i * 2], z = q[i * 2 + 1], bx = q[i * 2 + 2], bz = q[i * 2 + 3], l = Math.hypot(bx - x, bz - z), c = chord(i);
    const a = turn(c, dir(i, 1)), b = turn(c, dir(i + 1, 0)), bend = Math.abs(a) + Math.abs(b);
    // kubika se na koncích ohýbá různě: dělí se podle své největší křivosti
    const peak = Math.max(Math.abs(4 * a + 2 * b), Math.abs(2 * a + 4 * b));
    const parts = bend < FLAT ? 1 : Math.min(32, Math.max(2, Math.ceil(bend / STEP), Math.ceil(Math.sqrt(l * peak / (8 * TRACK_CHORD.fine)))));
    // příčná odchylka od úsečky (kubika se sklony a, b na koncích), zmenšená na nejvyšší povolenou
    const ta = Math.tan(a), tb = Math.tan(b), off = (t: number): number => l * (ta * t * (1 - t) ** 2 - tb * t * t * (1 - t));
    let top = 0;
    for (let k = 1; k < parts; k++) top = Math.max(top, Math.abs(off(k / parts)));
    const m = top > TRACK_SAGITTA ? TRACK_SAGITTA / top : 1;
    for (let k = 1; k < parts; k++) { const t = k / parts, d = off(t) * m; out.push(x + (bx - x) * t - c[1] * d, z + (bz - z) * t + c[0] * d); }
    out.push(bx, bz);
  }
  return out;
}

/**
 * Osy tramvají dlaždice po křivkách. Konec, na který navazuje jiná kolej téže dlaždice, převezme její směr, takže odbočka
 * vychází z hlavní koleje bez zlomu. Konec na hranici dlaždice drží směr úsečky, aby seděl se sousední dlaždicí.
 * Mosty a tunely zůstávají beze změny a křivka na ně navazuje v jejich směru. S `only` se uhladí právě tyto osy, i na mostě.
 */
export function curveTracks(rails: readonly RailRec[], only?: ReadonlySet<RailRec>): RailRec[] {
  const fixed = (r: RailRec): boolean => only ? !only.has(r) : unchanged(r);
  const trams = rails.filter((r) => r.t === 'tram' && r.p.length >= 4), at = new Map<string, [RailRec, number][]>();
  for (const r of trams) for (let i = 0; i < r.p.length; i += 2) {
    const k = nodeKey(r.p[i], r.p[i + 1]), l = at.get(k);
    if (l) l.push([r, i]); else at.set(k, [[r, i]]);
  }
  /** směr z uzlu do koleje od jejího konce */
  const out = (r: RailRec, i: number): V => { const j = i ? i - 2 : 2; return unit(r.p[j] - r.p[i], r.p[j + 1] - r.p[i + 1]); };
  /** kolej, na kterou konec `i` koleje `r` navazuje nejpříměji: bod uvnitř jiné koleje má přednost */
  const partner = (r: RailRec, i: number): { r: RailRec; i: number; dot: number; inner: boolean } | null => {
    const d = out(r, i);
    let best: { r: RailRec; i: number; dot: number; inner: boolean } | null = null;
    for (const [o, j] of at.get(nodeKey(r.p[i], r.p[i + 1])) ?? []) {
      if (o === r) continue;
      const inner = j > 0 && j < o.p.length - 2;
      let dot: number;
      if (inner) { const t = circleDir(o.p[j - 2], o.p[j - 1], o.p[j], o.p[j + 1], o.p[j + 2], o.p[j + 3]); dot = Math.abs(t[0] * d[0] + t[1] * d[1]); }
      else { const e = out(o, j); dot = -(e[0] * d[0] + e[1] * d[1]); }
      if (dot > JOIN && (!best || (inner && !best.inner) || (inner === best.inner && dot > best.dot))) best = { r: o, i: j, dot, inner };
    }
    return best;
  };
  const between = (a: RailRec, i: number, b: RailRec, j: number): V => {
    const u = i ? i - 2 : 2, v = j ? j - 2 : 2;
    return circleDir(a.p[u], a.p[u + 1], a.p[i], a.p[i + 1], b.p[v], b.p[v + 1]);
  };
  /** směr osy v konci koleje, otočený po směru jejích bodů */
  const endDir = (r: RailRec, i: number): V | undefined => {
    const q = partner(r, i);
    if (!q) return undefined;
    let t: V;
    if (q.inner) t = circleDir(q.r.p[q.i - 2], q.r.p[q.i - 1], q.r.p[q.i], q.r.p[q.i + 1], q.r.p[q.i + 2], q.r.p[q.i + 3]);
    else if (fixed(q.r)) t = out(q.r, q.i); // most zůstává rovnými úseky: navázat přesně na jeho krajní
    else {
      // výhybka ze tří konců: rozhoduje dvojice, která na sebe navazuje nejpříměji
      const back = partner(q.r, q.i);
      t = back && !back.inner && back.r !== r ? between(q.r, q.i, back.r, back.i) : between(r, i, q.r, q.i);
    }
    const d = out(r, i), s = (t[0] * d[0] + t[1] * d[1] < 0) === (i === 0) ? -1 : 1;
    return [t[0] * s, t[1] * s];
  };
  /** ubere body, které osu posunou nejvýš o `eps`; uzly s jinou kolejí zůstanou, aby v nich odbočka začínala přesně */
  const thin = (r: RailRec, p: number[]): number[] => {
    const nodes = new Set<string>();
    for (let i = 2; i < r.p.length - 2; i += 2) { const k = nodeKey(r.p[i], r.p[i + 1]); if (at.get(k)!.length > 1) nodes.add(k); }
    const q = [p[0], p[1]];
    for (let from = 0, i = 2; i < p.length; i += 2) if (i === p.length - 2 || nodes.has(nodeKey(p[i], p[i + 1]))) {
      q.push(...simplifyLine(p.slice(from, i + 2), TRACK_CHORD.eps).slice(2));
      from = i;
    }
    return q;
  };
  return rails.map((r) => {
    if (!only && r.bridge) return curveBridgeRail(r);
    if (r.t !== 'tram' || r.p.length < 4 || curved.has(r) || fixed(r)) return r;
    const c: RailRec = { ...r, p: Float32Array.from(thin(r, curveTrack(r.p, [endDir(r, 0), endDir(r, r.p.length - 2)]))) };
    curved.add(c);
    return c;
  });
}
