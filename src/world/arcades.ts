// Podloubí (Staroměstské náměstí: jižní strana a Týnská škola, fotografie z Wikimedia Commons, docs/VISUALS.md):
// v OSM je jen pěší cesta pod domy (`covered=arcade` nebo `tunnel=building_passage`, v datech `bp`), budova má plný
// obrys. Hrana obrysu, podél které uvnitř budovy vede taková cesta, dostane v přízemí podloubí: oblouky na pilířích
// v rovině fasády, za nimi chodba hloubky `depth` s klenbou a zadní stěnou. Sdílí worker (geometrie) i kolize.
import { pointInRing, ringArea } from '../core/util';

/** výška podloubí nad terénem (m) = přízemí ve shaderu fasády (okna pater nad ním zůstanou) */
export const ARCADE_H = 3.6;
/** nejmenší světlá výška podloubí (m); ARCADE_H je vyšší, proto stačí hlídat vejde-li se celé patro */
export const ARCADE_CLEAR = 2.6;
/** pokles paty proti chodníku, od kterého se podloubí zvedá na ulici (m) */
export const ARCADE_SINK = 0.5;
type HeightAt = (x: number, z: number) => number;
/** šířka pilíře mezi oblouky (m) */
export const ARCADE_PIER = 0.9;
/** cesta nejvýš tolik metrů za fasádou (osa); průchody skrz dům vedou dál nebo napříč */
const MAX_OFFSET = 3.5;
const MIN_OFFSET = 0.4;
/** nejvýš ~20° od směru hrany; strmější křížení už není podloubí, ale průchod napříč domem */
export const ARCADE_CROSS_SIN = 0.35;
const MAX_SIN = ARCADE_CROSS_SIN;
/** nejkratší podloubí (m) */
const MIN_LEN = 4;
/** kratší kus fasády, který na jiné podloubí téhož domu navazuje za opěrným pilířem (m) */
const MIN_JOINED = 2;
/** konce úseku blíž než tolik k rohu se přitáhnou k rohu (podloubí pokračuje v sousedním domě) */
const SNAP = 1.5;
/** mezera u rohu, přes kterou podloubí pokračuje na sousední hranu se svým podloubím (m) */
const CORNER_JOIN = 4;

/** nejdál tolik metrů za koncem podloubí smí být roh domu nebo další podloubí, aby k němu chodba pokračovala */
const LINK_MAX = 2.5;

export interface ArcadeSpan {
  /** index hrany vnějšího obrysu (od bodu edge k bodu edge + 1) */
  edge: number;
  /** úsek hrany v metrech od bodu edge */
  t0: number;
  t1: number;
  /** hloubka chodby od fasády k zadní stěně (m) */
  depth: number;
  /** úzké křídlo s podloubím z obou stran: chodba je společná, zadní stěna není a `depth` je polovina šířky */
  through?: boolean;
  /** chodba podél cesty, která za začátkem (t0) nebo koncem (t1) podloubí vede dál domem; místo příčné stěny */
  halls?: { start?: ArcadeHall; end?: ArcadeHall };
}

/** přízemní chodba za koncem podloubí (světové x, z); prázdná = konec otevřený do chodby sousedního podloubí */
export interface ArcadeHall {
  /** stěny [ax, az, bx, bz] a směr líce do chodby */
  walls: { s: [number, number, number, number]; nx: number; nz: number }[];
  /** čtyřúhelníky stropu = půdorys chodby */
  tops: number[][];
  /** otvory v obrysu domu: hrana a úsek [u0, u1] v metrech */
  opens: [number, number, number][];
}

export interface PassageLike { p: ArrayLike<number>; w: number }

/**
 * Úseky hran obrysu `ring` s podloubím. `blocked(x, z)` = bod leží v jiné budově: před podloubím musí být volno
 * (ulice, náměstí); průchod souběžný s boční stěnou řadového domu má před stěnou souseda.
 */
export function findArcades(ring: ArrayLike<number>, passages: PassageLike[], blocked: (x: number, z: number) => boolean = () => false): ArcadeSpan[] {
  const n = ring.length / 2;
  if (n < 3 || !passages.length) return [];
  const sign = ringArea(ring) > 0 ? 1 : -1;
  const out: ArcadeSpan[] = [], short: ArcadeSpan[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < MIN_JOINED) continue;
    const ex = (bx - ax) / len, ez = (bz - az) / len;
    // vnější normála: pro CCW obrys v (x, z) vpravo, viz buildingGeometry
    const ox = ez * sign, oz = -ex * sign;
    const iv: [number, number][] = [];
    let dSum = 0, dW = 0;
    for (const ps of passages) {
      const p = ps.p;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const cx = p[k], cz = p[k + 1], dx = p[k + 2], dz = p[k + 3];
        const sl = Math.hypot(dx - cx, dz - cz);
        if (sl < 0.5) continue;
        if (Math.abs(ex * (dz - cz) - ez * (dx - cx)) / sl > MAX_SIN) continue;
        // jen část úseku podél hrany: dlouhá cesta se u sousedních hran může odchýlit víc
        const tc = (cx - ax) * ex + (cz - az) * ez, td = (dx - ax) * ex + (dz - az) * ez;
        let lo = Math.max(0, Math.min(tc, td)), hi = Math.min(len, Math.max(tc, td));
        if (hi - lo < 0.5) continue;
        const off = (t: number) => { const f = (t - tc) / (td - tc); return -((cx + (dx - cx) * f - ax) * ox + (cz + (dz - cz) * f - az) * oz); };
        let sc = off(lo), sd = off(hi);
        // cesta, která se od dlouhé fasády jen na konci odchýlí nad mez, má podloubí ve zbytku
        if ((sc > MAX_OFFSET) !== (sd > MAX_OFFSET) && Math.min(sc, sd) >= MIN_OFFSET) {
          const t = lo + (hi - lo) * (MAX_OFFSET - sc) / (sd - sc), keep = sc > MAX_OFFSET ? hi - t : t - lo;
          if (keep < MIN_LEN * 1.5 || keep < (hi - lo) * 0.6) continue;
          if (sc > MAX_OFFSET) { lo = t; sc = MAX_OFFSET; } else { hi = t; sd = MAX_OFFSET; }
        }
        if (sc < MIN_OFFSET || sd < MIN_OFFSET || sc > MAX_OFFSET || sd > MAX_OFFSET) continue;
        const fm = ((lo + hi) / 2 - tc) / (td - tc);
        if (!pointInRing(cx + (dx - cx) * fm, cz + (dz - cz) * fm, ring)) continue;
        iv.push([lo, hi]);
        dSum += ((sc + sd) / 2 + ps.w / 2) * (hi - lo); dW += hi - lo;
      }
    }
    if (!iv.length) continue;
    iv.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [lo, hi] of iv) {
      const last = merged[merged.length - 1];
      if (last && lo <= last[1] + SNAP) last[1] = Math.max(last[1], hi); else merged.push([lo, hi]);
    }
    const depth = Math.max(2.5, Math.min(4.5, dSum / dW));
    for (let [t0, t1] of merged) {
      if (t0 < SNAP) t0 = 0;
      if (t1 > len - SNAP) t1 = len;
      const whole = t0 === 0 && t1 === len;
      if (t1 - t0 < MIN_LEN && !whole) continue;
      const tm = (t0 + t1) / 2, mx = ax + ex * tm, mz = az + ez * tm;
      if (blocked(mx + ox * 2, mz + oz * 2)) continue;
      (t1 - t0 < MIN_LEN ? short : out).push({ edge: i, t0, t1, depth });
    }
  }
  // krátké kusy jen vedle podloubí, na které navazují; řetěz se prodlužuje, dokud se něco přidává
  const pt = (s: ArcadeSpan, t: number): [number, number] => {
    const j = (s.edge + 1) % n, x = ring[s.edge * 2], z = ring[s.edge * 2 + 1], l = Math.hypot(ring[j * 2] - x, ring[j * 2 + 1] - z);
    return [x + (ring[j * 2] - x) * t / l, z + (ring[j * 2 + 1] - z) * t / l];
  };
  const near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < LINK_MAX;
  for (let more = true; more;) {
    const k = short.findIndex((s) => out.some((o) => near(pt(s, s.t0), pt(o, o.t1)) || near(pt(s, s.t1), pt(o, o.t0))));
    if ((more = k >= 0)) out.push(...short.splice(k, 1));
  }
  out.sort((a, b) => a.edge - b.edge || a.t0 - b.t0);
  // lom fasády uvnitř podloubí (U Čápů): úsek začínající kousek za rohem navazuje na podloubí sousední hrany
  const lenOf = (e: number) => { const j = (e + 1) % n; return Math.hypot(ring[j * 2] - ring[e * 2], ring[j * 2 + 1] - ring[e * 2 + 1]); };
  const ends = new Set(out.filter((s) => s.t1 === lenOf(s.edge)).map((s) => s.edge));
  const starts = new Set(out.filter((s) => s.t0 === 0).map((s) => s.edge));
  // cesta zahýbá za roh dál od fasád: k rohu nedosáhne ani jedno podloubí, přitom na sebe navazují
  for (const s of out) for (const o of out) {
    const len = lenOf(s.edge);
    if (o.edge === (s.edge + 1) % n && o !== s && o.t0 > 0 && o.t0 <= CORNER_JOIN && s.t1 < len && len - s.t1 <= CORNER_JOIN) { s.t1 = len; o.t0 = 0; }
  }
  for (const s of out) {
    if (s.t0 > 0 && s.t0 <= CORNER_JOIN && ends.has((s.edge + n - 1) % n)) s.t0 = 0;
    const len = lenOf(s.edge);
    if (s.t1 < len && len - s.t1 <= CORNER_JOIN && starts.has((s.edge + 1) % n)) s.t1 = len;
  }
  // podloubí proti sobě v úzkém křídle: chodby by se překryly a zadní stěny stály uprostřed
  for (const a of out) for (const b of out) {
    if (b.edge <= a.edge || a.through || b.through) continue;
    const p0 = pt(a, a.t0), p1 = pt(a, a.t1), q0 = pt(b, b.t0), q1 = pt(b, b.t1), l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), m = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
    const ex = (p1[0] - p0[0]) / l, ez = (p1[1] - p0[1]) / l;
    if ((ex * (q1[0] - q0[0]) + ez * (q1[1] - q0[1])) / m > -0.97) continue;
    const u = (q: [number, number]) => (q[0] - p0[0]) * ex + (q[1] - p0[1]) * ez, w = ((q0[0] + q1[0]) / 2 - p0[0]) * -ez * sign + ((q0[1] + q1[1]) / 2 - p0[1]) * ex * sign;
    if (w < 2 || w > a.depth + b.depth || Math.min(l, u(q0)) - Math.max(0, u(q1)) < Math.max(l, m) * 0.7) continue;
    a.depth = b.depth = w / 2; a.through = b.through = true;
    // cesta středem křídla zabočí kus před rohem, chodba ale vede až k němu
    for (const c of [a, b]) { const len = lenOf(c.edge); if (c.t0 <= w) c.t0 = 0; if (len - c.t1 <= w) c.t1 = len; }
  }
  return out;
}


/** dostavba chodby od konce podloubí k rohu domu nebo k dalšímu podloubí: dva body u konce a dva na druhé straně */
export interface ArcadeLink {
  /** vnitřní líc čelní zdi (u fasády) */
  front: [number, number, number, number];
  /** zadní stěna chodby */
  back: [number, number, number, number];
  /** roh zadní stěny na nároží dvou podloubí (průsečík obou zadních stěn) */
  mid?: [number, number];
  /** bez zadní stěny u prvního / druhého podloubí (společná chodba úzkého křídla) */
  open?: [boolean, boolean];
}

/** zadní stěny dostavby */
export function linkBacks({ back: b, mid, open }: ArcadeLink): [number, number, number, number][] {
  if (!mid) return open?.[0] && open[1] ? [] : [b];
  return ([[b[0], b[1], ...mid], [...mid, b[2], b[3]]] as [number, number, number, number][]).filter((w, k) => !open?.[k] && Math.hypot(w[2] - w[0], w[3] - w[1]) > 0.02);
}
/** půdorys (strop) dostavby */
export const linkTop = ({ front: f, back: b, mid }: ArcadeLink): number[] => [...f, b[2], b[3], ...mid ?? [], b[0], b[1]];

/** konce podloubí: příčná stěna na začátku (t0) / na konci (t1), případně dostavba chodby */
export interface ArcadeEnds {
  start: boolean; end: boolean; links?: ArcadeLink[];
  /** začátek a konec zadní stěny v metrech od začátku podloubí tam, kde ji na nároží ukončí zadní stěna sousedního podloubí */
  back?: [number | undefined, number | undefined];
  /** o kolik metrů otevřený konec přesahuje (+) nebo nedosahuje (−) kolmý řez v hloubce ARCADE_T a u zadní stěny: boční stěna domu bývá šikmá */
  skew?: { start?: [number, number]; end?: [number, number] };
  /** lom boční stěny mezi čelem a zadní stěnou: [přesah v metrech jako u `skew`, hloubka] */
  knee?: { start?: [number, number]; end?: [number, number] };
}

export interface ArcadeOpenings {
  /** pro každou hranu úseky [u0, u1] v metrech od jejího začátku, které v přízemí chybí */
  spans: Map<number, [number, number][]>;
  walls: ArcadeEnds[];
}

/**
 * Úseky stěn obrysu, které v přízemí chybí: podloubí a konce bočních stěn v hloubce chodby. Boční stěna u rohu,
 * kde podloubí končí na kraji domu, je otevřená (podloubí pokračuje v sousedním domě, jehož boční stěna ho případně
 * uzavře, nebo je to nároží). Obrys u rohu ale často uskočí: vystouplý opěrný pilíř má boky plné a chodba za ním
 * pokračuje k rohu nebo k dalšímu podloubí. Kde fasáda pokračuje rovně dál, je příčná stěna.
 */
export function arcadeOpenings(ring: ArrayLike<number>, arcades: ArcadeSpan[]): ArcadeOpenings {
  const n = ring.length / 2, sign = ringArea(ring) > 0 ? 1 : -1;
  const spans = new Map<number, [number, number][]>();
  const add = (e: number, u0: number, u1: number) => { if (u1 - u0 > 0.01) { let a = spans.get(e); if (!a) spans.set(e, a = []); a.push([u0, u1]); } };
  const edge = (e: number) => {
    const j = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], dx = ring[j * 2] - ax, dz = ring[j * 2 + 1] - az, len = Math.hypot(dx, dz);
    return { ax, az, len, x: dx / (len || 1), z: dz / (len || 1) };
  };
  const byEdge = new Map(arcades.map((a) => [a.edge, a]));
  const walls: ArcadeEnds[] = arcades.map(() => ({ start: true, end: true }));
  arcades.forEach((a, k) => {
    const m = edge(a.edge), ix = -m.z * sign, iz = m.x * sign; // dovnitř domu
    add(a.edge, a.t0, a.t1);
    for (const o of [-1, 1]) {
      if (o < 0 ? a.t0 > 1e-3 : a.t1 < m.len - 1e-3) continue;
      const close = o < 0 ? 'start' : 'end';
      const cx = m.ax + (o < 0 ? 0 : m.x * m.len), cz = m.az + (o < 0 ? 0 : m.z * m.len);
      const at = (u: number, d: number): [number, number] => [cx + m.x * o * u + ix * d, cz + m.z * o * u + iz * d];
      // obrys od rohu dál: hloubka d dovnitř domu a vzdálenost u za koncem podloubí
      const cuts: [number, number, number][] = [];
      let d = 0, u = 0, stub = 0, front: number | undefined;
      for (let q = 1; q <= 6 && q < n; q++) {
        const e = (a.edge + o * q + n * q) % n, w = edge(e), next = byEdge.get(e);
        if (next && (o < 0 ? next.t1 > w.len - 1e-3 : next.t0 < 1e-3)) {
          for (const c of cuts) add(...c);
          walls[k][close] = false;
          // stačí dostavět jednou, od konce prvního podloubí k začátku druhého
          const nx = -w.z * sign, nz = w.x * sign, f = Math.max(ARCADE_T, stub);
          const to = (t: number): [number, number] => [w.ax + nx * t, w.az + nz * t];
          const [b0, b1] = [at(0, a.depth), to(next.depth)];
          // mírný lom fasády: chodby sousedních hran mají různou hloubku, zadní stěny se nepotkají
          const step = q === 1 && w.x * m.x + w.z * m.z > 0.8 && Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) > 0.05;
          if (o > 0) {
            // průsečík zadních stěn: na nároží se stěny zkrátí, ve vnitřním rohu ulice se k němu prodlouží
            const det = m.x * w.z - m.z * w.x, dx = b1[0] - b0[0], dz = b1[1] - b0[1];
            const ua = (dx * w.z - dz * w.x) / det, ub = (dx * m.z - dz * m.x) / det;
            const far = Math.abs(det) < 0.3 || Math.max(Math.abs(ua), Math.abs(ub)) > 2 * Math.max(a.depth, next.depth) + 1;
            const mid: [number, number] = [b0[0] + m.x * ua, b0[1] + m.z * ua], L = a.t1 - a.t0, k2 = arcades.indexOf(next);
            const inner = !far && ua < -0.05 && ub > 0.05 && L + ua > 0.5 && next.t1 - next.t0 - ub > 0.5, outer = !far && ua > 0.05 && ub < -0.05;
            if (inner) {
              walls[k].back = [walls[k].back?.[0], L + ua];
              walls[k2].back = [ub, walls[k2].back?.[1]];
            }
            const open: [boolean, boolean] = [!!a.through, !!next.through];
            if (u > 0.05 || step || outer) (walls[k].links ??= []).push({ front: [...at(0, f), ...to(ARCADE_T)], back: [...b0, ...b1],
              ...(outer ? { mid } : {}), ...(inner ? { open: [true, true] as [boolean, boolean] } : a.through || next.through ? { open } : {}) });
          }
          break;
        }
        const down = o * (w.x * ix + w.z * iz), away = w.x * m.x + w.z * m.z, d1 = d + down * w.len, u1 = u + away * w.len;
        // úsek hrany v hloubkách from–to (měřeno od začátku hrany e)
        const cut = (from: number, to: number) => {
          const p = Math.max(0, (from - d) / down), r = Math.min(w.len, (to - d) / down);
          return (o > 0 ? [e, p, r] : [e, w.len - r, w.len - p]) as [number, number, number];
        };
        if (down > 0.7) {
          // boční stěna o kousek kratší než chodba (U Zlatého lva) ji také uzavírá, opěrný pilíř je mělčí
          const far = u > 0.05, deep = d1 > a.depth - (far ? 0.6 : 0.05);
          if (deep) {
            const f = Math.max(ARCADE_T, stub), uAt = (h: number) => u + away * (h - d) / down;
            for (const c of cuts) add(...c);
            add(...cut(far ? f : 0, a.depth));
            walls[k][close] = false;
            // čelo podle toho dílu boční stěny, který u něj opravdu stojí; lom za ním dostane strop zvlášť
            const u0 = front ?? uAt(ARCADE_T), u2 = uAt(a.depth), bent = d > ARCADE_T && d < a.depth && Math.abs(u0 + (u2 - u0) * (d - ARCADE_T) / (a.depth - ARCADE_T) - u) > 0.02;
            if (!far && (Math.abs(u2) > 0.02 || bent)) walls[k].skew = { ...walls[k].skew, [close]: [u0, u2] };
            if (!far && bent) walls[k].knee = { ...walls[k].knee, [close]: [u, d] };
            if (far) (walls[k].links ??= []).push({ front: [...at(0, f), ...at(uAt(f), f)], back: [...at(0, a.depth), ...at(uAt(a.depth), a.depth)] });
            break;
          }
          if (d1 > 0.05) { if (!far) cuts.push(cut(0, d1)); stub = Math.max(stub, d1); }
        }
        if (d <= ARCADE_T && d1 > ARCADE_T) front = u + away * (ARCADE_T - d) / down;
        d = d1; u = u1;
        if (u > LINK_MAX || u < -LINK_MAX) break;
      }
    }
  });
  arcades.forEach(({ halls }, k) => {
    for (const close of ['start', 'end'] as const) if (halls?.[close]) {
      walls[k][close] = false;
      for (const o of halls[close].opens) add(...o);
    }
  });
  for (const a of spans.values()) a.sort((p, q) => p[0] - q[0]);
  return { spans, walls };
}

/** chodba podél cesty je nejvýš tak dlouhá (m); delší cesta uvnitř domu nechá příčnou stěnu */
const HALL_MAX = 18;
/** poloviční šířka chodby podél cesty (m) */
const HALL_HALF = 1.25;

type Pt = [number, number];

/** průsečík úseček ab a cd: poloha na ab a na cd (0–1), jinak null */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): [number, number] | null {
  const ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - c[0], vz = d[1] - c[1], det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-9) return null;
  const f = ((c[0] - a[0]) * vz - (c[1] - a[1]) * vx) / det, g = ((c[0] - a[0]) * uz - (c[1] - a[1]) * ux) / det;
  return f >= 0 && f <= 1 && g >= 0 && g <= 1 ? [f, g] : null;
}

/**
 * Kde cesta podloubím vede za koncem chodby dál domem, nesmí stát příčná stěna: chodba pokračuje podél cesty
 * k dalšímu podloubí téhož domu, nebo ven z domu. Za zdí souseda (`blocked`) končí slepě. `doors` jsou ostatní
 * průchody domem; ten, který z chodby odbočuje na ulici, má v její stěně dveře. Vrací podloubí doplněná o `halls`.
 */
export function addHalls(ring: ArrayLike<number>, arcades: ArcadeSpan[], paths: PassageLike[], doors: PassageLike[] = [],
  blocked: (x: number, z: number) => boolean = () => false, holes: ArrayLike<number>[] = []): ArcadeSpan[] {
  const n = ring.length / 2, sign = ringArea(ring) > 0 ? 1 : -1;
  const vert = (i: number): Pt => [ring[(i % n) * 2], ring[(i % n) * 2 + 1]];
  const mix = (a: Pt, b: Pt, f: number): Pt => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const { walls: closed } = arcadeOpenings(ring, arcades);
  // průřez chodby na koncích podloubí, které dnes uzavírá příčná stěna: bod u čela a u zadní stěny
  const ends: { k: number; close: 'start' | 'end'; corner: Pt; front: Pt; back: Pt; ax: number; az: number }[] = [];
  arcades.forEach((s, k) => {
    const a = vert(s.edge), b = vert(s.edge + 1), len = dist(a, b), ex = (b[0] - a[0]) / len, ez = (b[1] - a[1]) / len;
    const at = (t: number, d: number): Pt => [a[0] + ex * t - ez * sign * d, a[1] + ez * t + ex * sign * d];
    for (const close of ['start', 'end'] as const) if (closed[k][close]) {
      const t = close === 'start' ? s.t0 : s.t1, o = close === 'start' ? -1 : 1;
      ends.push({ k, close, corner: at(t, 0), front: at(t, ARCADE_T), back: at(t, s.depth), ax: ex * o, az: ez * o });
    }
  });
  const out = arcades.map((s) => ({ ...s }));
  const put = (e: typeof ends[number], hall: ArcadeHall) => { out[e.k].halls = { ...out[e.k].halls, [e.close]: hall }; };
  const open = new Set<typeof ends[number]>();
  /** otvor v obrysu podél cesty a→b: hrana, úsek a poloha; nejbližší od začátku */
  const exit = (a: Pt, b: Pt, corner?: Pt) => {
    let best: { f: number; e: number; u0: number; u1: number } | null = null;
    for (let e = 0; e < n; e++) {
      const c = vert(e), d = vert(e + 1), len = dist(c, d), x = cross(a, b, c, d);
      if (!x || (best && x[0] >= best.f)) continue;
      const sin = Math.abs((b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])) / (dist(a, b) * len);
      const half = HALL_HALF / Math.max(sin, 0.5), t = x[1] * len;
      // krajní pilíř podloubí zůstane i v boční stěně
      const lo = corner && dist(c, corner) < 0.01 ? ARCADE_T : 0, hi = corner && dist(d, corner) < 0.01 ? len - ARCADE_T : len;
      best = { f: x[0], e, u0: Math.max(lo, t - half), u1: Math.min(hi, t + half) };
    }
    return best && best.u1 - best.u0 > 0.6 ? best : null;
  };
  const inside = ([x, z]: Pt) => !holes.some((h) => pointInRing(x, z, h));
  for (const end of ends) {
    if (open.has(end)) continue;
    let done = false;
    for (const { p } of paths) {
      if (done) break;
      for (let k = 0; k + 3 < p.length && !done; k += 2) {
        const a: Pt = [p[k], p[k + 1]], b: Pt = [p[k + 2], p[k + 3]], hit = cross(a, b, end.front, end.back) ?? cross(a, b, end.corner, end.front);
        if (!hit) continue;
        const fwd = (b[0] - a[0]) * end.ax + (b[1] - a[1]) * end.az > 0;
        // zbytek cesty od příčné stěny ven z podloubí
        const line: Pt[] = [mix(a, b, hit[0])];
        for (let q = fwd ? k + 2 : k; q >= 0 && q + 1 < p.length; q += fwd ? 2 : -2) if (dist(line[line.length - 1], [p[q], p[q + 1]]) > 0.05) line.push([p[q], p[q + 1]]);
        // čelo je vlevo, nebo vpravo od směru cesty (po celé chodbě na téže straně)
        const side = Math.sign(end.ax * (end.front[1] - end.back[1]) - end.az * (end.front[0] - end.back[0])) || 1;
        const sections: [Pt, Pt][] = [[end.front, end.back]], opens: ArcadeHall['opens'] = [];
        let gone = 0, cap = false, mate: typeof ends[number] | undefined;
        for (let q = 0; q + 1 < line.length && !done && gone < HALL_MAX; q++) {
          // začátek o kousek zpět: obrys může ležet přímo v příčné stěně
          const c = q ? line[q] : mix(line[0], line[1], -0.02 / dist(line[0], line[1])), d = line[q + 1];
          const x = exit(c, d, end.corner);
          mate = ends.find((o) => { const m = o !== end && !open.has(o) && cross(c, d, o.front, o.back); return m && (!x || m[0] <= x.f); });
          if (mate) { if (!cross(end.front, end.back, mate.front, mate.back)) { sections.push([mate.front, mate.back]); done = true; } break; }
          if (x) {
            const g0 = vert(x.e), g1 = vert(x.e + 1), len = dist(g0, g1), y = mix(c, d, x.f), far = 1 / dist(c, d);
            // cesta, která se vrací fasádou vedle téhož podloubí, chodbu nemá
            if (gone + dist(c, y) > HALL_MAX || x.e === arcades[end.k].edge) break;
            const p0 = mix(g0, g1, x.u0 / len), p1 = mix(g0, g1, x.u1 / len);
            const left = ((d[0] - c[0]) * (p0[1] - y[1]) - (d[1] - c[1]) * (p0[0] - y[0])) * side > 0;
            sections.push(left ? [p0, p1] : [p1, p0]);
            cap = blocked(...mix(c, d, x.f + far));
            if (!cap) opens.push([x.e, x.u0, x.u1]);
            done = true;
            break;
          }
          gone += dist(c, d);
          const next = line[q + 2];
          if (!next || dist(line[0], d) < 0.5) continue;
          // lom cesty: osa úhlu, nejvýš dvojnásobek šířky
          const l0 = dist(c, d), l1 = dist(d, next);
          let nx = -(d[1] - c[1]) / l0 - (next[1] - d[1]) / l1, nz = (d[0] - c[0]) / l0 + (next[0] - d[0]) / l1;
          const m2 = nx * nx + nz * nz;
          if (m2 < 0.3) break;
          const h = 2 * HALL_HALF / m2 * side; nx *= h; nz *= h;
          sections.push([[d[0] + nx, d[1] + nz], [d[0] - nx, d[1] - nz]]);
        }
        if (!done || !sections.every(([f, r]) => inside(f) && inside(r))) { done = false; continue; }
        const hall: ArcadeHall = { walls: [], tops: [], opens };
        const wall = (f: Pt, t: Pt, to: Pt) => {
          const len = dist(f, t);
          if (len < 0.02) return;
          let nx = -(t[1] - f[1]) / len, nz = (t[0] - f[0]) / len;
          if ((to[0] - f[0]) * nx + (to[1] - f[1]) * nz < 0) { nx = -nx; nz = -nz; }
          hall.walls.push({ s: [...f, ...t], nx, nz });
        };
        for (let q = 0; q + 1 < sections.length; q++) {
          const [f0, r0] = sections[q], [f1, r1] = sections[q + 1], mid = mix(mix(f0, r1, 0.5), mix(f1, r0, 0.5), 0.5);
          hall.tops.push([...f0, ...f1, ...r1, ...r0]);
          for (const [f, t] of [[f0, f1], [r0, r1]]) {
            const len = dist(f, t), door = len > 0.5 && doors.map((w) => doorway(f, t, w.p)).find((v) => v);
            if (!door) { wall(f, t, mid); continue; }
            const w0 = mix(f, t, door.t0), w1 = mix(f, t, door.t1);
            wall(f, w0, mid); wall(w1, t, mid);
            const dm = mix(w0, door.far1, 0.5);
            wall(w0, door.far0, dm); wall(w1, door.far1, dm);
            hall.tops.push([...w0, ...door.far0, ...door.far1, ...w1]);
            hall.opens.push(door.open);
          }
        }
        if (cap) { const [f, r] = sections[sections.length - 1]; wall(f, r, line[0]); }
        put(end, hall); open.add(end);
        if (mate) { put(mate, { walls: [], tops: [], opens: [] }); open.add(mate); }
      }
    }
  }
  return out;

  /** dveře do průchodu, který protíná stěnu chodby f→t a do 5 m za ní vychází z domu */
  function doorway(f: Pt, t: Pt, p: ArrayLike<number>) {
    for (let k = 0; k + 3 < p.length; k += 2) for (const flip of [false, true]) {
      const i = flip ? k + 2 : k, j = flip ? k : k + 2;
      const a: Pt = [p[i], p[i + 1]], b0: Pt = [p[j], p[j + 1]], l = dist(a, b0);
      if (l < 0.5) continue;
      const b = mix(a, b0, 1 + 0.6 / l), x = cross(a, b, f, t); // konec průchodu bývá přesně ve fasádě
      if (!x) continue;
      const w = mix(a, b, x[0]), e = exit(w, b);
      if (!e || e.f * dist(w, b) > 5) continue;
      const len = dist(f, t), sin = Math.abs((b[0] - a[0]) * (t[1] - f[1]) - (b[1] - a[1]) * (t[0] - f[0])) / (dist(a, b) * len);
      const half = HALL_HALF / Math.max(sin, 0.5) / len, t0 = Math.max(0, x[1] - half), t1 = Math.min(1, x[1] + half);
      const g0 = vert(e.e), g1 = vert(e.e + 1), gl = dist(g0, g1), o0 = mix(g0, g1, e.u0 / gl), o1 = mix(g0, g1, e.u1 / gl);
      const same = (o1[0] - o0[0]) * (t[0] - f[0]) + (o1[1] - o0[1]) * (t[1] - f[1]) > 0;
      return { t0, t1, far0: same ? o0 : o1, far1: same ? o1 : o0, open: [e.e, e.u0, e.u1] as [number, number, number] };
    }
    return null;
  }
}

/**
 * Pilíře podloubí délky L (m): pole 3–4,5 m (fotografie Týnské školy a jižní strany náměstí), pilíř na obou koncích
 * a mezi poli. Vrací středy otvorů a jejich poloviční šířku.
 */
export function arcadeBays(L: number): { centers: number[]; half: number } {
  let count = Math.max(1, Math.round(L / 3.8));
  while (count > 1 && (L - (count + 1) * ARCADE_PIER) / count < 1.6) count--;
  const open = Math.max(0.6, (L - (count + 1) * ARCADE_PIER) / count);
  const centers: number[] = [];
  for (let k = 0; k < count; k++) centers.push(ARCADE_PIER + open / 2 + k * (open + ARCADE_PIER));
  // krátké podloubí: otvor uprostřed i se zúženými pilíři
  if (count === 1) centers[0] = L / 2;
  return { centers, half: Math.min(open, L - 2 * 0.4) / 2 };
}

/** budovy, které mohou mít podloubí: nízké a střední domy bez kostelů a částí nad zemí */
export function arcadeCandidate(rec: { h: number; minH?: number }): boolean {
  return (rec.minH ?? 0) <= 0 && rec.h >= 6;
}

function arcadePoint(p: ArrayLike<number>, edge: number, t: number): [number, number] {
  const n = p.length / 2, j = (edge + 1) % n;
  const ax = p[edge * 2], az = p[edge * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
  const len = Math.hypot(bx - ax, bz - az) || 1, f = t / len;
  return [ax + (bx - ax) * f, az + (bz - az) * f];
}

/** Největší převýšení chodníku nad patou domu podél úseku podloubí. */
export function arcadeSink(p: ArrayLike<number>, s: ArcadeSpan, base: number, heightAt: HeightAt): number {
  let sink = 0;
  for (let t = s.t0; t <= s.t1 + 1e-6; t += 0.5) {
    const [x, z] = arcadePoint(p, s.edge, Math.min(t, s.t1));
    sink = Math.max(sink, heightAt(x, z) - base);
  }
  return sink;
}

/**
 * Pata podloubí v metrech od začátku úseku. Pokles do 0,5 m nechá původní `base`.
 * Na delší hraně ve sklonu drží výšku po polích mezi pilíři.
 */
export function arcadeFloorAt(p: ArrayLike<number>, s: ArcadeSpan, u: number, base: number, heightAt?: HeightAt): number {
  if (!heightAt || arcadeSink(p, s, base, heightAt) <= ARCADE_SINK) return base;
  const L = s.t1 - s.t0, { centers } = arcadeBays(L);
  let bay = centers[0] ?? L / 2, best = Infinity;
  for (const c of centers) { const d = Math.abs(c - u); if (d < best) { best = d; bay = c; } }
  const [x, z] = arcadePoint(p, s.edge, s.t0 + bay);
  return Math.max(base, heightAt(x, z));
}

/** Výškový krok zadní stěny jen v plném zdivu mezi otvory. Otvor zůstane celý v jednom úseku. */
export function arcadeRearCuts(L: number, openings: readonly { u0: number; u1: number }[]): number[] {
  const cuts = [0];
  for (const bound of arcadeBayBounds(L).slice(1, -1)) {
    const hit = openings.find((o) => bound > o.u0 + 0.02 && bound < o.u1 - 0.02);
    let at = bound;
    if (hit) {
      const left = hit.u0 - 0.06, right = hit.u1 + 0.06;
      at = Math.abs(bound - left) <= Math.abs(right - bound) ? left : right;
      if (openings.some((o) => at > o.u0 + 0.02 && at < o.u1 - 0.02)) continue;
    }
    if (at > cuts[cuts.length - 1] + 0.08 && at < L - 0.08) cuts.push(at);
  }
  cuts.push(L);
  return cuts;
}

/** Zbývající výška skla prvního okna nad zdí, která začíná ve výšce `v0` nad patou. `eave` je okap nad patou. */
export function arcadeWindowLeft(v0: number, eave: number): { left: number; full: number; rowTop: number } {
  const floors = Math.max(1, Math.floor((eave - 3.3) / 3.3 + 0.503));
  const fh = eave > 1.5 ? (eave - 3.3) / floors : 3.3;
  const scale = 3.3 / Math.min(fh, 3.9);
  const fl = v0 < 3.3 ? 0 : 1 + Math.floor((v0 - 3.3) / Math.max(fh, 1.4));
  if (fl < 1) return { left: 1.9, full: 1.9, rowTop: v0 };
  const base = 3.3 + (fl - 1) * fh;
  const cy0 = (Math.max(v0, base) - base) * scale;
  const glass0 = 0.85, glass1 = 2.75;
  const left = Math.max(0, glass1 - Math.max(cy0, glass0)) / scale;
  const full = (glass1 - glass0) / scale;
  const rowTop = Math.max(v0 + 0.45, base + 3.45 / scale);
  return { left, full, rowTop };
}

/** Poloviční šířka okna i s rámem a parapetem v shaderu fasády. */
export const ARCADE_WINDOW_HALF = 0.88;

/** Nejvyšší koruna podloubí pod oknem. `u0` a `u1` jsou metry od začátku hrany. */
export function arcadeWindowCut(p: ArrayLike<number>, s: ArcadeSpan, base: number, heightAt: HeightAt | undefined, u0: number, u1: number): number {
  const a = Math.max(s.t0, u0), b = Math.min(s.t1, u1);
  if (b <= a) return arcadeFloorAt(p, s, (s.t0 + s.t1) / 2 - s.t0, base, heightAt) + ARCADE_H;
  let top = base;
  const steps = Math.max(1, Math.ceil((b - a) / 0.05));
  for (let k = 0; k <= steps; k++) {
    const u = a + (b - a) * k / steps;
    top = Math.max(top, arcadeFloorAt(p, s, u - s.t0, base, heightAt) + ARCADE_H);
  }
  return top;
}

/** Hranice polí podloubí v metrech od začátku úseku, včetně 0 a délky. */
export function arcadeBayBounds(L: number): number[] {
  const { centers } = arcadeBays(L);
  return [0, ...centers.slice(0, -1).map((c, k) => (c + centers[k + 1]) / 2), L];
}

/** Nejvyšší pata polí podloubí. Podle ní se hlídá, že se zvednuté podloubí vejde pod okap. */
export function arcadeMaxFloor(p: ArrayLike<number>, s: ArcadeSpan, base: number, heightAt?: HeightAt): number {
  if (!heightAt || arcadeSink(p, s, base, heightAt) <= ARCADE_SINK) return base;
  let floor = base;
  for (const c of arcadeBays(s.t1 - s.t0).centers) floor = Math.max(floor, arcadeFloorAt(p, s, c, base, heightAt));
  return floor;
}

/** Podloubí se vejde pod okap a nechá světlost aspoň ARCADE_CLEAR. */
export function arcadeFits(p: ArrayLike<number>, s: ArcadeSpan, base: number, eave: number, heightAt?: HeightAt): boolean {
  if (!heightAt || arcadeSink(p, s, base, heightAt) <= ARCADE_SINK) return true;
  const floor = arcadeMaxFloor(p, s, base, heightAt);
  return floor + ARCADE_CLEAR <= eave - 0.05 && floor + ARCADE_H <= eave + 0.05;
}

/** Na hraně, kam se zvednuté podloubí nevejde, zůstane běžné průčelí. */
export function fitBuildingArcades(info: { rec: { p: ArrayLike<number> }; base: number; top: number; streetHeight?: HeightAt; arcades?: ArcadeSpan[]; iprRoof?: { eave: number } }): void {
  if (!info.arcades?.length || !info.streetHeight) return;
  const eave = info.iprRoof?.eave ?? info.top;
  info.arcades = info.arcades.filter((s) => arcadeFits(info.rec.p, s, info.base, eave, info.streetHeight));
}

/** Cesta podloubí kříží obrys domu napříč a otvor podloubí to místo nepokrývá. */
export function arcadeCrossesBuilding(rec: { p: ArrayLike<number>; holes?: ArrayLike<number>[] }, road: PassageLike, spans: ArcadeSpan[] = []): boolean {
  const rings = [rec.p, ...(rec.holes ?? [])];
  const open = spans.length ? arcadeOpenings(rec.p, spans).spans : null;
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri], n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      for (let k = 0; k + 3 < road.p.length; k += 2) {
        const cx = road.p[k], cz = road.p[k + 1], dx = road.p[k + 2] - cx, dz = road.p[k + 3] - cz;
        const sl = Math.hypot(dx, dz);
        if (sl < 0.5) continue;
        const den = (bx - ax) * dz - (bz - az) * dx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
        if (t < -0.05 || t > 1.05 || u < 0 || u > 1) continue;
        if (Math.abs(den) / (len * sl) < ARCADE_CROSS_SIN) continue;
        const along = Math.max(0, Math.min(1, t)) * len;
        if (ri === 0 && open?.get(i)?.some(([a, b]) => along >= a - 0.05 && along <= b + 0.05)) continue;
        return true;
      }
    }
  }
  return false;
}

/**
 * Podloubí budov z jedné sady (dlaždice): cesty s příznakem `arc`, sonda volného místa jen proti budovám téže sady.
 * `doors` = ostatní průchody domy (dveře z chodby na ulici). Pořadí výsledku odpovídá `recs`; budova bez podloubí má prázdné pole.
 */
export function arcadesForBuildings<T extends { id: number; h: number; minH?: number; p: ArrayLike<number>; holes?: ArrayLike<number>[] }>(recs: T[], passages: PassageLike[], skip: (r: T) => boolean = () => false, doors: PassageLike[] = []): ArcadeSpan[][] {
  const out: ArcadeSpan[][] = recs.map(() => []);
  if (!passages.length) return out;
  // úseky cest s obálkou: budova bez úseku v dosahu se přeskočí bez procházení hran (hlavní vlákno, kolize dlaždice)
  const segs: { ps: PassageLike; x0: number; x1: number; z0: number; z1: number; k: number }[] = [];
  for (const ps of passages) for (let k = 0; k + 3 < ps.p.length; k += 2) {
    const ax = ps.p[k], az = ps.p[k + 1], bx = ps.p[k + 2], bz = ps.p[k + 3];
    segs.push({ ps, k, x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
  }
  const boxes = recs.map((r) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < r.p.length; k += 2) { x0 = Math.min(x0, r.p[k]); x1 = Math.max(x1, r.p[k]); z0 = Math.min(z0, r.p[k + 1]); z1 = Math.max(z1, r.p[k + 1]); }
    return [x0, x1, z0, z1];
  });
  // sonda volného místa: jen domy, v jejichž obálce bod leží
  const blockedFor = (r: T) => (x: number, z: number) => recs.some((o, j) => {
    if (o === r || (o.minH ?? 0) > 0) return false;
    const bb = boxes[j];
    return x >= bb[0] && x <= bb[1] && z >= bb[2] && z <= bb[3] && pointInRing(x, z, o.p);
  });
  recs.forEach((r, i) => {
    const [x0, x1, z0, z1] = boxes[i];
    const mine = segs.filter((s) => s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1);
    if (!mine.length || !arcadeCandidate(r) || skip(r)) return;
    // jen úseky v obálce domu, každý jako samostatná cesta (šířka z původní cesty)
    const local = mine.map((s) => ({ p: [s.ps.p[s.k], s.ps.p[s.k + 1], s.ps.p[s.k + 2], s.ps.p[s.k + 3]], w: s.ps.w }));
    const spans = findArcades(r.p, local, blockedFor(r));
    if (!spans.length) return;
    const near = (ps: PassageLike) => { for (let k = 0; k + 1 < ps.p.length; k += 2) if (ps.p[k] >= x0 - 1 && ps.p[k] <= x1 + 1 && ps.p[k + 1] >= z0 - 1 && ps.p[k + 1] <= z1 + 1) return true; return false; };
    out[i] = addHalls(r.p, spans, [...new Set(mine.map((s) => s.ps))], doors.filter(near), blockedFor(r), r.holes);
  });
  return out;
}

/** podloubí budov dlaždice ve zprávě z workeru: index budovy a celé úseky včetně chodeb (`halls`) */
export type ArcadeMessage = [number, ArcadeSpan[]][];

export function packArcades(placed: { arcades?: ArcadeSpan[] }[]): ArcadeMessage | undefined {
  const out: ArcadeMessage = [];
  placed.forEach((b, i) => { if (b.arcades?.length) out.push([i, b.arcades]); });
  return out.length ? out : undefined;
}

/** hlavní vlákno: kolize dostanou stejná podloubí jako geometrie ve workeru */
export function unpackArcades(infos: { arcades?: ArcadeSpan[] }[], message: ArcadeMessage | undefined): void {
  for (const [i, spans] of message ?? []) infos[i].arcades = spans;
}

/** tloušťka čelní stěny s oblouky (m), sdílí geometrie i kolize */
export const ARCADE_T = 0.5;

/** úsek zadní stěny podloubí délky L (m od jeho začátku): každý konec zvlášť k rohu se sousedním podloubím, nebo k šikmé boční stěně */
export const backRange = (L: number, { back, skew }: ArcadeEnds): [number, number] => [back?.[0] ?? -(skew?.start?.[1] ?? 0), back?.[1] ?? L + (skew?.end?.[1] ?? 0)];

/**
 * Úsečky podloubí pro kolize (světové x, z): pilíře v čelní stěně, zadní stěna a příčné stěny na koncích.
 * Každá úsečka [ax, az, bx, bz].
 */
export function arcadeSegments(ring: ArrayLike<number>, s: ArcadeSpan, walls: ArcadeEnds): { piers: number[][]; walls: number[][] } {
  const n = ring.length / 2, i = s.edge, j = (i + 1) % n;
  const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
  const len = Math.hypot(bx - ax, bz - az);
  const ex = (bx - ax) / len, ez = (bz - az) / len;
  const sign = ringArea(ring) > 0 ? 1 : -1;
  const ox = ez * sign, oz = -ex * sign;
  const P = (u: number, d: number) => [ax + ex * (s.t0 + u) - ox * d, az + ez * (s.t0 + u) - oz * d];
  const L = s.t1 - s.t0, D = s.depth, { centers, half } = arcadeBays(L);
  const piers: number[][] = [];
  let u0 = 0;
  for (const c of [...centers, L + half]) {
    const u1 = Math.min(L, c - half);
    if (u1 - u0 > 0.05) piers.push([...P(u0, ARCADE_T / 2), ...P(u1, ARCADE_T / 2)]);
    u0 = c + half;
  }
  const [b0, b1] = backRange(L, walls);
  const out: number[][] = s.through ? [] : [[...P(b0, D), ...P(b1, D)]];
  if (walls.start) out.push([...P(0, 0), ...P(0, D)]);
  if (walls.end) out.push([...P(L, 0), ...P(L, D)]);
  for (const l of walls.links ?? []) out.push(...linkBacks(l));
  for (const h of [s.halls?.start, s.halls?.end]) for (const w of h?.walls ?? []) out.push(w.s);
  return { piers, walls: out };
}
