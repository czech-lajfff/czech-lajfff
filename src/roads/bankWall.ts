// Opěrná zídka u ulice, nad kterou se zvedá svah (nábřeží pod Letnou): od chodníku nahoru k zemi. Pod ulicí se terén
// nekreslí (world/streetCut.ts), koruna zídky zakryje jeho okraj. Čistá logika bez three.js.
import type { RailRec, RoadRec } from '../data/types';
import type { WayAttr } from './roadGeometry';
import { inStreetCut, type StreetCut } from '../world/streetCut';
import { pointInRing } from '../core/util';
import { carriageLift, SIDEWALK_LIFT } from './surfaceLevels';
import { SIDEWALK_MIN_W, SIDEWALK_W } from './walkGauge';

type Height = (x: number, z: number) => number;
/** pás ulice: osa, šířka vlevo a vpravo od ní i s chodníkem (m), výška */
export interface StreetStrip { id: number; p: ArrayLike<number>; left: number; right: number; h: Height; /** poloviční šířka nakresleného pásu, je-li užší */ drawn?: number; /** má ulice chodník vlevo a vpravo? */ sidewalk?: readonly [boolean, boolean]; /** pěšina se změřenou výškou ulice */ footway?: boolean; /** zářez cesty ve svahu */ dig?: boolean }
export interface BankPiece { /** cesta, jejíž okraj zídka sleduje */ way: number; /** staničení obou konců podél ulice, spáry zdiva přes díly navazují (m) */ s: number; sB: number; /** líc zídky u chodníku */ ax: number; az: number; bx: number; bz: number; /** směr od ulice */ nx: number; nz: number; /** pata a koruna v obou koncích */ foot: number; footB: number; top: number; topB: number; /** koruna uprostřed šířky a u svahu; kde svah převyšuje ulici jen málo, stoupá k němu od `top` */ mid: number; midB: number; back: number; backB: number; /** bez zídky, jen dlážděný okraj ke svahu */ low?: boolean; /** kraj nakresleného pásu, od kterého se k zídce doplní plocha */ from?: { ax: number; az: number; bx: number; bz: number }; /** místo nízkého okraje: dlažba od kraje ulice k souběžné pěšině, v její výšce */ walk?: { ax: number; az: number; bx: number; bz: number; y: number; yB: number } }
interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }

/** poloviční šířka tělesa koleje a volného pásu pro průjezd tramvaje (m) */
const BED = 1.4, GAUGE = 1.9;
/** šířka koruny zídky a o kolik koruna převyšuje zem (m) */
export const BANK_CAP = 1.1, BANK_RISE = 0.1;
/** od jaké výšky svahu nad ulicí se okraj terénu zakrývá a délka dílu (m) */
const LEAST = 0.12, STEP = 3;
/** pod první výškou svahu zídka není, jen dlážděný okraj; do druhé z něj plynule vyroste (m) */
const EDGE_TO = 0.3, WALL_FROM = 0.4, EDGE_RISE = 0.06, EDGE_OVER = 0.05, EDGE_UP = 0.12;
export const BANK_FOOT = 0.3;
/** kratší kus zídky před ústím se nekreslí (m) */
const STUB = 1.2;
/** cesta, která z ulice vychází ve stejné výšce, zídku přeruší (m) */
const LEVEL = 0.6;
/** souběžná pěšina: nejvyšší mezera od kraje ulice, rozdíl výšek (m) a kosinus odklonu */
const WALK_GAP = 3.5, WALK_STEP = 0.25, PARALLEL = 0.97;
/** kratší kus mezi ulicí a pěšinou zůstane, jak byl (m) */
const WALK_RUN = 5;
/** o kolik dlažba zajede pod vozovku a pod pěšinu (m) */
const WALK_UNDER = 0.05, WALK_OVER = 0.1;

/** Čtyři rohy nakreslené dlažby [x, z] v pořadí ulice–ulice–pěšina–pěšina; stejné pro kresbu i kontrolu průjezdu. */
export function walkQuad({ ax, az, bx, bz, nx, nz }: Pick<BankPiece, 'ax' | 'az' | 'bx' | 'bz' | 'nx' | 'nz'>, walk: { ax: number; az: number; bx: number; bz: number }) {
  return [
    [ax - nx * WALK_UNDER, az - nz * WALK_UNDER], [bx - nx * WALK_UNDER, bz - nz * WALK_UNDER],
    [walk.ax + nx * WALK_OVER, walk.az + nz * WALK_OVER], [walk.bx + nx * WALK_OVER, walk.bz + nz * WALK_OVER],
  ] as const;
}

/**
 * Vede kolem bodu `e` kraje ulice (normála `nx, nz` od osy) samostatná pěšina souběžně s ulicí? Vrátí bod na jejím
 * bližším okraji a její výšku tam.
 */
function walkAlong(walks: readonly { p: ArrayLike<number>; w: number; h: Height }[], e: { x: number; z: number; y: number }, nx: number, nz: number): { x: number; z: number; y: number } | undefined {
  let best: { x: number; z: number; y: number } | undefined, near = WALK_GAP;
  for (const { p, w, h } of walks) for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l = Math.hypot(dx, dz);
    if (!l || Math.abs(dx * nz - dz * nx) / l < PARALLEL) continue;
    // průsečík kolmice z kraje ulice s osou pěšiny
    const det = dx * nz - dz * nx, ox = p[k] - e.x, oz = p[k + 1] - e.z;
    const d = (dx * oz - dz * ox) / det, u = (nx * oz - nz * ox) / det;
    if (u < 0 || u > 1) continue;
    const gap = d - w / 2;
    if (gap < 0 || gap > near) continue;
    const x = e.x + nx * gap, z = e.z + nz * gap, y = h(x, z);
    if (Math.abs(y - e.y) > WALK_STEP) continue;
    near = gap; best = { x, z, y };
  }
  return best;
}

/** vzdálenost bodu od úsečky */
function pointGap(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * u, z - az - dz * u);
}

/** Zasahuje plocha `ring` [x, z, …] do volného pásu pro průjezd tramvaje? Ověřuje se celá, ne jen kraje nebo rohy. */
function inGauge(ring: readonly number[], tracks: readonly { p: ArrayLike<number> }[]): boolean {
  const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
  return tracks.some(({ p }) => {
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      // osa celá uvnitř plochy hranu neprotne: stačí zkusit její konec
      if (pointInRing(ax, az, ring)) return true;
      for (let i = 0; i < ring.length; i += 2) {
        const cx = ring[i], cz = ring[i + 1], dx = ring[(i + 2) % ring.length], dz = ring[(i + 3) % ring.length];
        if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) return true;
        if (Math.min(pointGap(ax, az, cx, cz, dx, dz), pointGap(bx, bz, cx, cz, dx, dz), pointGap(cx, cz, ax, az, bx, bz), pointGap(dx, dz, ax, az, bx, bz)) < GAUGE) return true;
      }
    }
    return false;
  });
}

export function streetStrips({ roads, rails, way, street }: { roads: readonly RoadRec[]; rails: readonly RailRec[]; way: (id: number) => WayAttr | undefined; street: (id: number) => Height | undefined }, own: (id: number) => boolean, dig: (id: number) => boolean = () => false): StreetStrip[] {
  const out: StreetStrip[] = [];
  for (const r of roads) {
    const h = r.bridge || r.tunnel || r.plate || r.p.length < 4 || !dig(r.id) && (r.t === 'steps' || own(r.id)) ? undefined : street(r.id);
    if (!h) continue;
    const a = way(r.id), sides = a?.flags ?? 0, base = (a?.cls ?? r.t).replace('_link', ''), walk = sides & 6 ? SIDEWALK_W[base] ?? SIDEWALK_MIN_W : 0;
    out.push({ id: r.id, p: r.p, left: r.w / 2 + (sides & 2 ? walk : 0), right: r.w / 2 + (sides & 4 ? walk : 0), h, dig: dig(r.id), sidewalk: [!!(sides & 2), !!(sides & 4)], footway: r.t === 'footway' });
  }
  for (const r of rails) { const h = r.t === 'tram' && !r.bridge && !r.tunnel && r.p.length >= 4 ? street(r.id) : undefined; if (h) out.push({ id: r.id, p: r.p, left: GAUGE, right: GAUGE, h, drawn: BED }); }
  return out;
}

/** Leží bod v pásu? `more` = rozšíření (m). */
export function inStrip({ p, left, right }: Pick<StreetStrip, 'p' | 'left' | 'right'>, x: number, z: number, more = 0): boolean {
  for (let k = 0; k + 3 < p.length; k += 2) {
    // úsek dál než nejširší dosah: nejbližší bod leží v jeho obdélníku, vzdálenost se nemusí počítat
    const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3], w = (left > right ? left : right) + more + 1e-6;
    if ((ax < bx ? x < ax - w || x > bx + w : x < bx - w || x > ax + w) || (az < bz ? z < az - w || z > bz + w : z < bz - w || z > az + w)) continue;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; if (!l2) continue;
    const u = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l2)), ex = x - p[k] - dx * u, ez = z - p[k + 1] - dz * u;
    if (Math.hypot(ex, ez) <= (ez * dx - ex * dz > 0 ? right : left) + more) return true;
  }
  return false;
}

/**
 * @param paths ostatní cesty s výškou: kde z ulice vychází ve stejné úrovni, zídka tam není
 * @param around koleje sousedních dlaždic, zídka do jejich průjezdu nesmí
 * @param cut kde se terén nekreslí; jinde ulice leží na svahu jako dřív a zídku nemá
 * @param land výška země i tam, kde se pod ulicí nekreslí: koruna zídky drží výšku svahu, neklesne k ulici
 */
export function bankPieces(strips: readonly StreetStrip[], paths: readonly { p: ArrayLike<number>; w: number; h: Height; /** pěšina: výška, ve které je nakreslená */ walk?: Height }[], rect: Rect, land: Height, around: readonly RailRec[] = [], cut?: StreetCut): BankPiece[] {
  const out: BankPiece[] = [], tracks: Pick<StreetStrip, 'p' | 'left' | 'right'>[] = around.filter((r) => r.t === 'tram' && !r.bridge && !r.tunnel).map((r) => ({ p: r.p, left: GAUGE, right: GAUGE }));
  // i koleje vlastní dlaždice: roh zídky vozovky nesmí do jejich průjezdu
  for (const q of strips) if (q.drawn) tracks.push({ p: q.p, left: GAUGE, right: GAUGE });
  const aside = [...paths.map((q) => ({ p: q.p, left: q.w / 2, right: q.w / 2, h: q.h as Height | undefined })), ...strips.filter((q) => q.dig).map((q) => ({ ...q, h: undefined }))];
  // úsek porovnává jen pásy ve svém okolí, u křižovatek by jinak každý díl procházel celou dlaždici
  const boxes = new Map<object, Rect>(), boxOf = (q: Pick<StreetStrip, 'p' | 'left' | 'right'>): Rect => {
    let b = boxes.get(q);
    if (!b) { const w = Math.max(q.left, q.right); b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity }; for (let k = 0; k + 1 < q.p.length; k += 2) { b.minX = Math.min(b.minX, q.p[k] - w); b.maxX = Math.max(b.maxX, q.p[k] + w); b.minZ = Math.min(b.minZ, q.p[k + 1] - w); b.maxZ = Math.max(b.maxZ, q.p[k + 1] + w); } boxes.set(q, b); }
    return b;
  };
  const allStrips = strips, allAside = aside, allTracks = tracks, walks = [...paths.flatMap((q) => q.walk ? [{ p: q.p, w: q.w, h: q.walk }] : []), ...strips.flatMap((q) => q.footway ? [{ p: q.p, w: q.left + q.right, h: q.h }] : [])];
  for (const s of strips) for (const sg of [-1, 1]) {
    const hw = sg < 0 ? s.left : s.right, n = s.p.length / 2;
    // Klárov u odbočky na Kosárkovo nábřeží: svah u západního chodníku měříme
    // od jeho povrchu. Od osy vozovky tu vycházel krátký kus koruny přímo v dlažbě.
    const walk = s.id === 503588782 && sg > 0 ? carriageLift('secondary') + SIDEWALK_LIFT : 0;
    // osa posunutá na kraj pásu; v lomu po ose úhlu
    const normal = (i: number): [number, number] => {
      let nx = 0, nz = 0;
      for (const [a, b] of [[i - 1, i], [i, i + 1]]) if (a >= 0 && b < n) { const dx = s.p[2 * b] - s.p[2 * a], dz = s.p[2 * b + 1] - s.p[2 * a + 1], l = Math.hypot(dx, dz) || 1; nx -= dz / l; nz += dx / l; }
      const l = Math.hypot(nx, nz) || 1, both = i > 0 && i < n - 1, m = both ? Math.min(1.5, 2 / l) : 1;
      return [nx / l * m * sg, nz / l * m * sg];
    };
    let run = 0;
    for (let i = 0; i + 1 < n; i++) {
      const [ax, az, bx, bz] = [s.p[2 * i], s.p[2 * i + 1], s.p[2 * i + 2], s.p[2 * i + 3]], na = normal(i), nb = normal(i + 1), len = Math.hypot(bx - ax, bz - az), parts = Math.ceil(len / STEP), past = run;
      run += len;
      // nejdál leží roh koruny v lomu osy, k němu dosah hledání cest
      const reach = (hw + BANK_CAP) * 1.5 + STEP / 2 + 0.5, area = { minX: Math.min(ax, bx) - reach, minZ: Math.min(az, bz) - reach, maxX: Math.max(ax, bx) + reach, maxZ: Math.max(az, bz) + reach };
      const meets = (b: Rect) => b.minX <= area.maxX && b.maxX >= area.minX && b.minZ <= area.maxZ && b.maxZ >= area.minZ;
      if (!meets(rect)) continue;
      const close = <T extends Pick<StreetStrip, 'p' | 'left' | 'right'>>(list: readonly T[]) => list.filter((q) => meets(boxOf(q)));
      const strips = close(allStrips), aside = close(allAside), tracks = close(allTracks), digs = strips.filter((q) => q.dig);
      const at = (t: number, d: number) => { const nx = na[0] + (nb[0] - na[0]) * t, nz = na[1] + (nb[1] - na[1]) * t; return { x: ax + (bx - ax) * t + nx * d, z: az + (bz - az) * t + nz * d, nx, nz }; };
      const end = (t: number) => { const e = at(t, hw), o = at(t, hw + BANK_CAP), y = s.h(e.x, e.z); return { ...e, y, g: land(o.x, o.z), o, t }; };
      // u cesty, která z ulice odbočuje, jsou díly kratší: otvor v zídce je pak široký jen jako ona
      const marks = [0];
      for (let k = 1; k <= parts; k++) {
        const m = at((k - 0.5) / parts, hw + BANK_CAP / 2);
        if (s.dig || aside.some((q) => inStrip(q, m.x, m.z, STEP / 2 + 0.5))) marks.push((k - 2 / 3) / parts, (k - 1 / 3) / parts);
        marks.push(k / parts);
      }
      // u zářezu schodů končí zídka ulice přesně na jeho kraji a jeho zídka zase na kraji ulice; podél zářezu ulici drží bok schodů
      const open = (t: number) => {
        const e = at(t, hw + BANK_CAP / 2), o = at(t, hw + BANK_CAP), f = at(t, hw + 0.05);
        return digs.some((q) => q !== s && [e, o].some((v) => inStrip(q, v.x, v.z) && q.h(v.x, v.z) < land(v.x, v.z) - LEVEL)) || !!s.dig && strips.some((q) => q !== s && !q.dig && inStrip(q, f.x, f.z));
      };
      // v ústí jiné ulice nebo pěšiny končí zídka přesně na jejím kraji: delší díl by ležel napříč přes ni; zářez schodů má vlastní pravidlo výš
      const inOther = (t: number) => { const e = at(t, hw + BANK_CAP / 2), o = at(t, hw + BANK_CAP); return !s.dig && strips.some((q) => q !== s && !q.dig && (inStrip(q, e.x, e.z) || inStrip(q, o.x, o.z) && Math.abs(q.h(o.x, o.z) - s.h(e.x, e.z)) < EDGE_TO)); };
      for (const shut of digs.length ? [open, inOther] : [inOther]) for (let k = marks.length - 1; k > 0; k--) {
        let [u, v] = [marks[k - 1], marks[k]]; const was = shut(u);
        if (shut(v) === was) continue;
        for (let n = 0; n < 8; n++) { const w = (u + v) / 2; if (shut(w) === was) u = w; else v = w; }
        // krátký zbytek zídky by v rohu ústí jen trčel z líce sousední
        if (shut === inOther && (was ? marks[k] - u : u - marks[k - 1]) * len < STUB) continue;
        marks.splice(k, 0, (u + v) / 2);
      }
      for (let k = 0; k + 1 < marks.length; k++) {
        const [ta, tb] = [marks[k], marks[k + 1]], a = end(ta), b = end(tb), m = at((ta + tb) / 2, hw + BANK_CAP / 2), y = (a.y + b.y) / 2;
        if (Math.max(a.g - a.y, b.g - b.y) < LEAST || m.x < rect.minX || m.z < rect.minZ || m.x >= rect.maxX || m.z >= rect.maxZ) continue;
        if (digs.length && open((ta + tb) / 2) || inOther((ta + tb) / 2) || strips.some((q) => q !== s && inStrip(q, m.x, m.z)) || tracks.some((q) => [a, b, a.o, b.o, m].some((e) => inStrip(q, e.x, e.z, e === m ? 0 : -0.4))) || aside.some((q) => q.h && inStrip(q, m.x, m.z) && Math.abs(q.h(m.x, m.z) - y) < LEVEL)) continue;
        if (cut && ![a, m, b].some((e) => [-1, 0, 1, 2].some((d) => inStreetCut(cut, e.x + m.nx * d, e.z + m.nz * d)))) continue;
        const wall = (e: typeof a) => Math.max(0, Math.min(1, (e.g - e.y - walk - EDGE_TO) / (WALL_FROM - EDGE_TO)));
        // výška koruny u ulice, uprostřed a u svahu; bez zídky vede od chodníku k zemi
        const cap = (e: typeof a) => {
          const k = wall(e), c = at(e.t, hw + BANK_CAP / 2), full = Math.max(e.g, e.y) + BANK_RISE, back = Math.max(e.g, e.y) + EDGE_RISE + (BANK_RISE - EDGE_RISE) * k, front = e.y + (walk || BANK_RISE);
          return [front + (full - front) * k, Math.max((front + back) / 2, Math.min(back, land(c.x, c.z) + EDGE_RISE)) * (1 - k) + full * k, back];
        };
        const [top, mid, back] = cap(a), [topB, midB, backB] = cap(b), low = !wall(a) && !wall(b);
        // kde terén vedle ulice není vynechaný, vyčníval by z dlážděného okraje: ten se o těch pár centimetrů zvedne (rezerva kvůli zlomu v úhlopříčce dílu)
        let up = 0;
        if (low && cut) for (let i = 0; i <= 10; i++) for (let j = 1; j < 9; j++) {
          const t = i / 10, u = j / 10, e = at(ta + (tb - ta) * t, hw + BANK_CAP * u); if (inStreetCut(cut, e.x, e.z)) continue;
          const f = top + (topB - top) * t, c = mid + (midB - mid) * t, g = back + (backB - back) * t;
          up = Math.max(up, land(e.x, e.z) + EDGE_OVER - (u < 0.5 ? f + (c - f) * 2 * u : c + (g - c) * (2 * u - 1)));
        }
        up = Math.min(up, EDGE_UP);
        const l = Math.hypot(m.nx, m.nz) || 1, p = s.drawn && at(ta, s.drawn), q = s.drawn && at(tb, s.drawn);
        // kraj bez chodníku, podél kterého vede samostatná pěšina: ta chodníkem je, okraj ke svahu se nezvedá
        const bare = low && !s.drawn && !s.sidewalk?.[sg < 0 ? 0 : 1];
        let wa = bare ? walkAlong(walks, a, m.nx / l, m.nz / l) : undefined, wb = wa && walkAlong(walks, b, m.nx / l, m.nz / l);
        // dlažba sahá dál než zídka, průjezd tramvaje se proto ověřuje znovu pod celou nakreslenou plochou
        if (wa && wb) {
          const [p, q, r, t] = walkQuad({ ax: a.x, az: a.z, bx: b.x, bz: b.z, nx: m.nx / l, nz: m.nz / l }, { ax: wa.x, az: wa.z, bx: wb.x, bz: wb.z });
          if (inGauge([...p, ...q, ...t, ...r], tracks)) wa = wb = undefined;
        }
        out.push({ way: s.id, s: past + len * ta, sB: past + len * tb, ...p && q ? { from: { ax: p.x, az: p.z, bx: q.x, bz: q.z } } : {}, ax: a.x, az: a.z, bx: b.x, bz: b.z, nx: m.nx / l, nz: m.nz / l, foot: a.y - BANK_FOOT, footB: b.y - BANK_FOOT, top: top + up, topB: topB + up, mid: mid + up, midB: midB + up, back, backB, ...low ? { low: true } : {}, ...wa && wb ? { walk: { ax: wa.x, az: wa.z, bx: wb.x, bz: wb.z, y: wa.y, yB: wb.y } } : {} });
      }
    }
  }
  dropShort(out);
  // okraj i zídka pěšiny ke stejné ulici stojí v dlažbě mezi nimi, kde se terén nekreslí: jinak by z ní vyčnívaly
  const aprons = out.filter((q) => q.walk), foot = new Set(strips.filter((q) => q.footway).map((q) => q.id));
  return aprons.length ? out.filter((q) => !(!q.walk && foot.has(q.way) && aprons.some((a) => onApron(a, (q.ax + q.bx) / 2 + q.nx * BANK_CAP / 2, (q.az + q.bz) / 2 + q.nz * BANK_CAP / 2)))) : out;
}

/** Souvislé úseky kratší než `WALK_RUN` nedláždí. */
function dropShort(pieces: readonly BankPiece[]): void {
  const runs: BankPiece[][] = [];
  for (const q of pieces) if (q.walk) {
    const run = runs.find((r) => { const last = r[r.length - 1]; return last.way === q.way && Math.hypot(last.bx - q.ax, last.bz - q.az) < 0.5; });
    if (run) run.push(q); else runs.push([q]);
  }
  for (const run of runs) if (run.reduce((v, q) => v + Math.hypot(q.bx - q.ax, q.bz - q.az), 0) < WALK_RUN) for (const q of run) delete q.walk;
}

/** Leží bod v dlažbě mezi ulicí a pěšinou (s rezervou 0,6 m podél ulice)? */
function onApron({ ax, az, bx, bz, walk }: BankPiece, x: number, z: number): boolean {
  const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, along = ((x - ax) * dx + (z - az) * dz) / l;
  if (along < -0.6 || along > l + 0.6) return false;
  const t = Math.max(0, Math.min(1, along / l)), fx = walk!.ax + (walk!.bx - walk!.ax) * t - ax - dx * t, fz = walk!.az + (walk!.bz - walk!.az) * t - az - dz * t, g = Math.hypot(fx, fz);
  const out = ((x - ax - dx * t) * fx + (z - az - dz * t) * fz) / (g || 1);
  return out > -0.2 && out < g + 0.2;
}
