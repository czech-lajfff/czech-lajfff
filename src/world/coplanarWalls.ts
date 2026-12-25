// Dva domy se stěnami v téže rovině: obě by se kreslily přes sebe a v dálce by blikaly. Tady se z obrysů a výšek určí, který kus
// stěny je zakrytý druhým domem; stavba sítě ho vynechá nebo začne až nad krycí stěnou (všechny úrovně, blízká i vzdálené).
import { pointInRing, ringArea } from '../core/util';

export interface WallItem {
  id: number;
  p: ArrayLike<number>;
  holes?: ArrayLike<number>[];
  /** pata stěn (výška nad nulou); `ground` = začínají pod terénem */
  bottom: number;
  ground: boolean;
  /** nejvyšší bod domu včetně střechy */
  top: number;
  /** horní hrana stěny; undefined = stěna se neřeže ani nic nekryje (průchod, podloubí, zvláštní členění) */
  eave(ring: number, edge: number): number | undefined;
  /** výloha nebo vchod provozovny na hraně vnějšího obrysu */
  shop?(edge: number): boolean;
  /** přednost před sousedem v téže rovině (vzdálená úroveň: co se zblízka rozhodlo podle provozovny nebo paty) */
  front?: number;
  /** dům bez průchodu, podloubí a dvora: menší dům celý uvnitř něj není vidět */
  solid: boolean;
}
/** zakrytý kus hrany v metrech od jejího začátku; stěna tu začíná až ve výšce `from` (nad okapem = chybí celá) */
export interface WallCut { s0: number; s1: number; from: number }
/** `left` = dvojice, které zůstaly beze změny; `shops` = [dům s provozovnou na společné stěně, dům, který kvůli ní ustoupil]; `owners` = [krycí dům, vynechaný nebo řezaný dům]; `lost` = provozovna je na obou stěnách téhož místa, zůstala jen ta druhá */
export interface WallPlan { hidden: Set<number>; cuts: Map<number, Map<string, WallCut[]>>; left: { a: number; b: number; why: string }[]; shops: [number, number][]; owners: [number, number][]; lost: number[] }

/** největší odstup rovin, při kterém stěny ještě splývají, a odstup, který už se nepozná (m) */
const REACH = 0.1, SAME = 0.002, CLOSE = 0.03;
/** kratší společný kus nestojí za řez (m) */
const MIN_SPAN = 0.5, MIN_RISE = 0.3;
/** přesah stěny vpředu pod okap stěny vzadu, násobek jejich odstupu */
const LAP = 4;
const CELL = 24, INSIDE = 0.15;

interface Edge { item: number; ring: number; i: number; ax: number; az: number; ux: number; uz: number; nx: number; nz: number; len: number; eave: number; bottom: number; cuts: WallCut[] }

export const cutKey = (ring: number, edge: number): string => `${ring}:${edge}`;

function edgesOf(it: WallItem, item: number): Edge[] {
  const out: Edge[] = [];
  [it.p, ...(it.holes ?? [])].forEach((r, ring) => {
    const n = r.length / 2, side = (ringArea(r) > 0 ? 1 : -1) * (ring ? -1 : 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = r[i * 2], az = r[i * 2 + 1], dx = r[j * 2] - ax, dz = r[j * 2 + 1] - az, len = Math.hypot(dx, dz);
      if (len < MIN_SPAN) continue;
      const eave = it.eave(ring, i);
      if (eave === undefined || eave <= it.bottom) continue;
      out.push({ item, ring, i, ax, az, ux: dx / len, uz: dz / len, nx: side * dz / len, nz: -side * dx / len, len, eave, bottom: it.bottom, cuts: [] });
    }
  });
  return out;
}

/** společný kus hran se stejným směrem ven: rozsah podél obou hran a odstup `b` od `a` směrem ven */
function shared(a: Edge, b: Edge): { a: [number, number]; b: [number, number]; off: number } | null {
  if (a.nx * b.nx + a.nz * b.nz < 0.9995) return null;
  const along = (x: number, z: number): number => (x - a.ax) * a.ux + (z - a.az) * a.uz;
  const u = along(b.ax, b.az), v = along(b.ax + b.ux * b.len, b.az + b.uz * b.len);
  const s0 = Math.max(0, Math.min(u, v)), s1 = Math.min(a.len, Math.max(u, v));
  if (s1 - s0 < MIN_SPAN) return null;
  const at = (s: number): { off: number; t: number } => {
    const k = (s - u) / (v - u), x = b.ax + b.ux * b.len * k - a.ax, z = b.az + b.uz * b.len * k - a.az;
    return { off: x * a.nx + z * a.nz, t: Math.max(0, Math.min(b.len, k * b.len)) };
  };
  const p = at(s0), q = at(s1);
  if (Math.max(Math.abs(p.off), Math.abs(q.off)) > REACH) return null;
  return { a: [s0, s1], b: [Math.min(p.t, q.t), Math.max(p.t, q.t)], off: Math.abs(p.off) > Math.abs(q.off) ? p.off : q.off };
}

function inside(p: ArrayLike<number>, ring: ArrayLike<number>): boolean {
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i], z = p[i + 1];
    let near = pointInRing(x, z, ring);
    for (let k = 0; k < ring.length && !near; k += 2) {
      const j = (k + 2) % ring.length, dx = ring[j] - ring[k], dz = ring[j + 1] - ring[k + 1];
      const t = Math.max(0, Math.min(1, ((x - ring[k]) * dx + (z - ring[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
      near = Math.hypot(x - ring[k] - t * dx, z - ring[k + 1] - t * dz) <= INSIDE;
    }
    if (!near) return false;
  }
  // všechny rohy na obrysu ještě neznamenají uvnitř: dům může vyplňovat zářez souseda. Rozhodne bod kousek dovnitř od každé hrany.
  const turn = ringArea(p) > 0 ? 1 : -1;
  for (let k = 0; k < p.length; k += 2) {
    const j = (k + 2) % p.length, dx = p[j] - p[k], dz = p[j + 1] - p[k + 1], len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const x = (p[k] + p[j]) / 2 - turn * dz / len * 0.3, z = (p[k + 1] + p[j + 1]) / 2 + turn * dx / len * 0.3;
    if (pointInRing(x, z, p) && !pointInRing(x, z, ring)) return false;
  }
  // zářez vnějšího obrysu mezi vrcholy menšího domu: jeho roh by ležel uvnitř menšího
  for (let k = 0; k < ring.length; k += 2) if (pointInRing(ring[k], ring[k + 1], p) && !nearRing(ring[k], ring[k + 1], p)) return false;
  return true;
}
function nearRing(x: number, z: number, ring: ArrayLike<number>): boolean {
  for (let k = 0; k < ring.length; k += 2) {
    const j = (k + 2) % ring.length, dx = ring[j] - ring[k], dz = ring[j + 1] - ring[k + 1];
    const t = Math.max(0, Math.min(1, ((x - ring[k]) * dx + (z - ring[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ring[k] - t * dx, z - ring[k + 1] - t * dz) <= INSIDE) return true;
  }
  return false;
}

/** úseky společné roviny: v každém seřadí stěny a určí, od jaké výšky je která vidět */
function sweep(items: readonly WallItem[], walls: Edge[], plan: WallPlan): void {
  const ref = walls.reduce((a, b) => b.len > a.len || b.len === a.len && items[b.item].id < items[a.item].id ? b : a);
  const spans = walls.map((e) => {
    const u = (e.ax - ref.ax) * ref.ux + (e.az - ref.az) * ref.uz, k = (e.ux * ref.ux + e.uz * ref.uz) * e.len;
    const off = (e.ax - ref.ax) * ref.nx + (e.az - ref.az) * ref.nz, slope = (e.ux * ref.nx + e.uz * ref.nz) * e.len;
    return { e, it: items[e.item], u, k, off, slope, lo: Math.min(u, u + k), hi: Math.max(u, u + k), shop: e.ring === 0 && !!items[e.item].shop?.(e.i) };
  });
  const stops = [...new Set(spans.flatMap((w) => [w.lo, w.hi]))].sort((a, b) => a - b);
  const raw = new Map<Edge, WallCut[]>();
  for (let i = 0; i + 1 < stops.length; i++) {
    const mid = (stops[i] + stops[i + 1]) / 2;
    const here = spans.filter((w) => w.lo < mid && w.hi > mid).map((w) => ({ ...w, d: w.off + w.slope * (mid - w.u) / w.k })).sort((a, b) => b.d - a.d);
    while (here.length > 1) {
      // stěny dál než REACH za přední už nesplývají
      const front = here[0].d, near = here.splice(0, here.findIndex((w) => front - w.d > REACH) >>> 0);
      const foot = (w: typeof near[number]): number => w.it.ground ? -Infinity : w.e.bottom;
      // přednost: stěna s nižší patou, provozovna, stěna vpředu, nižší dům (u podnože tak zůstane její přízemí)
      near.sort((a, b) => (foot(a) === foot(b) ? 0 : foot(a) - foot(b)) || Number(b.shop) - Number(a.shop) || (b.it.front ?? 0) - (a.it.front ?? 0) || Number(front - a.d > CLOSE) - Number(front - b.d > CLOSE) ||
        a.it.top - b.it.top || a.it.id - b.it.id || a.e.i - b.e.i);
      const shown: { from: number; w: typeof near[number] }[] = [];
      for (const w of near) {
        // kryje jen stěna nejvýš o CLOSE vzadu, jinak by na konci kusu zůstala štěrbina
        let from = w.e.bottom, low = from;
        const by: typeof near = [];
        for (const o of shown) {
          // od téže výšky nebo níž; stěny od země mají patu pod terénem každá jinde
          const starts = o.from <= from + 0.01 || (o.from === o.w.e.bottom && o.w.it.ground);
          if (!starts || o.w.e.eave <= from + 1e-6) continue;
          // o kolik stojí krycí stěna za rušeným kusem; na nároží mezeru zavře boční stěna, uprostřed stěny by zůstala štěrbina
          const behind = (at: number): number => w.off - o.w.off + w.slope * (at - w.u) / w.k - o.w.slope * (at - o.w.u) / o.w.k;
          const p = behind(stops[i]), q = behind(stops[i + 1]);
          if (Math.max(p, q) > REACH || (stops[i] - w.lo > 1e-6 && p > CLOSE) || (w.hi - stops[i + 1] > 1e-6 && q > CLOSE)) { plan.left.push({ a: o.w.it.id, b: w.it.id, why: 'odstup' }); break; }
          // stěna vpředu sahá kousek pod okap té vzadu, aby pod ní zdola nebyla mezera
          const lap = Math.max(p, q) > SAME ? Math.min(LAP * Math.max(p, q), o.w.e.eave - from) : 0;
          from = o.w.e.eave;
          low = from - lap;
          by.push(o.w);
        }
        if (from < w.e.eave - 1e-3) shown.push({ from, w });
        shown.sort((a, b) => a.from - b.from);
        if (from - w.e.bottom <= MIN_RISE) continue;
        for (const o of by) {
          plan.owners.push([o.it.id, w.it.id]);
          if (o.shop && !w.shop) plan.shops.push([o.it.id, w.it.id]);
        }
        if (w.shop) plan.lost.push(w.it.id);
        const p = (stops[i] - w.u) / w.k * w.e.len, q = (stops[i + 1] - w.u) / w.k * w.e.len;
        let list = raw.get(w.e);
        if (!list) raw.set(w.e, list = []);
        list.push({ s0: Math.max(0, Math.min(p, q)), s1: Math.min(w.e.len, Math.max(p, q)), from: low });
      }
    }
  }
  for (const [e, list] of raw) {
    list.sort((a, b) => a.s0 - b.s0);
    const out: WallCut[] = [];
    for (const c of list) {
      if (c.s1 - c.s0 < 1e-3) continue;
      const last = out[out.length - 1];
      if (last && c.s0 - last.s1 < 1e-6 && Math.abs(c.from - last.from) < 1e-3) last.s1 = c.s1; else out.push(c);
    }
    e.cuts = out;
  }
}

export function coplanarWalls(items: readonly WallItem[]): WallPlan {
  const plan: WallPlan = { hidden: new Set(), cuts: new Map(), left: [], shops: [], owners: [], lost: [] };
  const grid = new Map<number, Edge[]>(), edges: Edge[] = [];
  items.forEach((it, k) => edges.push(...edgesOf(it, k)));
  const pairs = new Map<Edge, Set<Edge>>();
  for (const e of edges) {
    // hrana leží v každé buňce, kterou prochází její obálka; splývající hrany se tak vždy potkají
    const bx = e.ax + e.ux * e.len, bz = e.az + e.uz * e.len, seen = new Set<Edge>();
    const c0 = Math.floor((Math.min(e.ax, bx) - REACH) / CELL), c1 = Math.floor((Math.max(e.ax, bx) + REACH) / CELL);
    const r0 = Math.floor((Math.min(e.az, bz) - REACH) / CELL), r1 = Math.floor((Math.max(e.az, bz) + REACH) / CELL);
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
      const key = c * 100003 + r;
      let g = grid.get(key);
      if (!g) grid.set(key, g = []);
      for (const o of g) if (o.item !== e.item && o.nx * e.nx + o.nz * e.nz >= 0.9995) seen.add(o);
      g.push(e);
    }
    if (seen.size) pairs.set(e, seen);
  }
  const found: { a: Edge; b: Edge; s: NonNullable<ReturnType<typeof shared>> }[] = [];
  for (const [a, set] of pairs) for (const b of set) {
    // nižší dům vždy jako první; při shodě rozhoduje číslo, aby stejná dvojice dopadla ve všech úrovních stejně
    const A = items[a.item], B = items[b.item], first = A.top !== B.top ? A.top < B.top : A.id < B.id;
    const [lo, hi] = first ? [a, b] : [b, a], s = shared(lo, hi);
    if (s && Math.min(lo.eave, hi.eave) - Math.max(lo.bottom, hi.bottom) > MIN_RISE) found.push({ a: lo, b: hi, s });
  }
  // a) dům celý uvnitř vyššího, který stojí na zemi
  const asked = new Set<string>();
  for (const { a, b } of found) for (const [low, high] of [[a.item, b.item], [b.item, a.item]]) {
    const key = `${low},${high}`;
    if (asked.has(key) || plan.hidden.has(low) || plan.hidden.has(high)) continue;
    asked.add(key);
    const L = items[low], H = items[high];
    if (!L.solid || !H.solid || !H.ground || H.top < L.top || !inside(L.p, H.p)) continue;
    let eave = Infinity;
    for (let i = 0; i < H.p.length / 2; i++) eave = Math.min(eave, H.eave(0, i) ?? -Infinity);
    if (eave < L.top - 0.01) continue;
    // vnitřní dům s provozovnou zůstane, její výloha by jinak zmizela
    const shops = (it: WallItem): boolean => !!it.shop && Array.from({ length: it.p.length / 2 }, (_, i) => i).some((i) => it.shop!(i));
    if (shops(L) || (L.front ?? 0) > (H.front ?? 0)) { plan.left.push({ a: L.id, b: H.id, why: 'provozovna uvnitř' }); continue; }
    plan.hidden.add(low);
    plan.owners.push([H.id, L.id]);
  }
  // b) zakryté kusy stěn: skupina stěn v téže rovině se rozdělí na úseky a v každém stojí stěny nad sebou bez překryvu
  const group = new Map<Edge, Edge[]>();
  for (const { a, b } of found) {
    if (plan.hidden.has(a.item) || plan.hidden.has(b.item)) continue;
    const p = group.get(a) ?? [a], q = group.get(b) ?? [b];
    if (p === q) continue;
    const all = [...p, ...q];
    for (const e of all) group.set(e, all);
  }
  for (const walls of new Set(group.values())) sweep(items, walls, plan);
  for (const e of edges) {
    if (!e.cuts.length) continue;
    let m = plan.cuts.get(e.item);
    if (!m) plan.cuts.set(e.item, m = new Map());
    m.set(cutKey(e.ring, e.i), e.cuts);
  }
  return plan;
}

/** hrana rozdělená na kusy: `from` undefined = celá stěna od paty */
export function splitWall(len: number, cuts: readonly WallCut[], eave: number): { s0: number; s1: number; from?: number }[] {
  const out: { s0: number; s1: number; from?: number }[] = [];
  let at = 0;
  for (const c of cuts) {
    if (c.s0 - at > 1e-3) out.push({ s0: at, s1: c.s0 });
    if (c.from < eave - 1e-3) out.push({ s0: c.s0, s1: c.s1, from: c.from });
    at = c.s1;
  }
  if (len - at > 1e-3) out.push({ s0: at, s1: len });
  return out;
}
