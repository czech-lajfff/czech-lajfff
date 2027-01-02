// Půdorysy mobiliáře (bez three.js: sdílí je kolize, modely a umístění mimo koleje).
import { FURN_KINDS } from '../data/worldCodec.mjs';
import type { FurnKind } from './furnitureModels';
import type { RoadRec, TileData } from '../data/types';
import { onRoad, type TramClearance } from '../transit/tramClearance';
import { near, roadsNear, walkLift } from './walkLift';
import { isLevel, LEVEL_REACH, levelSpot, MAX_MAPPED_TILT, tiltAt } from '../world/levelSpot';

/** půdorys pro kolizi: poloviny šířky (x) a hloubky (z) v m a výška; 0 = bez kolize */
export const FURN_FOOT: Record<FurnKind, [number, number, number]> = {
  bench: [0.85, 0.25, 0.9],
  waste_basket: [0.3, 0.3, 1.1],
  bollard: [0.1, 0.1, 0.9],
  bicycle_parking: [0, 0, 0],
  drinking_water: [0.2, 0.2, 1.05],
  advertising_column: [0.6, 0.6, 3],
  picnic_table: [0.9, 0.75, 0.78],
  recycling: [2.05, 0.5, 1.35],
  // přístřešek: zadní a boční stěny (otevřená přední strana bez kolize, StreetFurniture)
  shelter: [2.05, 0.75, 2.5],
  cafe_table: [0.9, 0.36, 0.9],
  parasol: [0.06, 0.06, 2.3],
  planter: [0.5, 0.23, 0.8],
  table_tennis: [0.765, 1.37, 0.91],
};

/** leží bod v půdorysu některého domu? */
function inHouse(houses: TileData['buildings'], x: number, z: number): boolean {
  for (const { p } of houses) {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

/** přístřešek smí ustoupit napříč kolejí a podél ní nejvýš tolik m, `slack` = přesah rohu přes okraj vozovky; rohy půdorysu, které nesmějí na vozovku */
const SHELTER_SHIFT = { across: 14, along: 24, slack: 0.9 }, LOOSE_SHIFT = { across: 4, along: 0, slack: 0 };
const SHELTER_ENDS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/** nejmenší vzdálenost středů dvou přístřešků (m) */
const SHELTER_GAP = 4.2;
/** půdorys bez kolize, který přesto stojí na zemi (stojan na kola) */
const LOOSE: [number, number] = [0.4, 0.4];

/** lavička od područky k područce a do hloubky (poloviny, m); přesah latí přes područky sousedům nevadí */
const BENCH_HALF = [0.78, 0.25] as const;

/** překrývají se půdorysy dvou laviček? (oddělující osa) */
function benchesOverlap(ax: number, az: number, ah: number, bx: number, bz: number, bh: number): boolean {
  const dx = bx - ax, dz = bz - az, [w, d] = BENCH_HALF, c = Math.abs(Math.cos(ah - bh)), s = Math.abs(Math.sin(ah - bh));
  if (dx * dx + dz * dz > 4 * (w * w + d * d)) return false;
  return [ah, bh].every((h) => Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < w + w * c + d * s && Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) < d + d * c + w * s);
}

/**
 * Mobiliář bez laviček, které by stály v jiné: dlouhá lavice bývá v OSM zapsaná jako několik bodů po metru.
 * Zůstane první z překrývajících se. Bez zásahu vrací původní pole.
 */
export function separateBenches(f: Float32Array | undefined): Float32Array | undefined {
  if (!f) return f;
  const bench = FURN_KINDS.indexOf('bench'), kept: number[] = [], drop = new Set<number>();
  for (let i = 0; i < f.length; i += 4) {
    if (f[i + 2] !== bench) continue;
    if (kept.some((k) => benchesOverlap(f[k], f[k + 1], f[k + 3], f[i], f[i + 1], f[i + 3]))) drop.add(i); else kept.push(i);
  }
  return drop.size ? f.filter((_, j) => !drop.has(j - (j % 4))) : f;
}

/** poloměr koše a rezerva od okraje cyklostezky (m) */
const BIN_CLEAR = 0.35;
/**
 * Koše z OSM zapsané v pásu cyklostezky posune za její okraj: kolo by o ně zastavilo. Sloupky tam stát mají.
 * Nové místo musí být mimo všechny pásy v okolí (u vlásenky i druhé rameno), z volných se bere nejbližší;
 * když žádné není, koš zůstane. Bez zásahu vrací původní pole.
 */
export function clearCycleways(f: Float32Array | undefined, roads: TileData['roads']): Float32Array | undefined {
  const ways = roads.filter((r) => r.t === 'cycleway' && !r.bridge && !r.tunnel);
  if (!f || !ways.length) return f;
  const bin = FURN_KINDS.indexOf('waste_basket');
  const segments = ways.flatMap(({ p, w }) => Array.from({ length: p.length / 2 - 1 }, (_, i) => {
    const k = i * 2, dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1];
    return { ax: p[k], az: p[k + 1], dx, dz, half: (w ?? 2) / 2, l2: dx * dx + dz * dz || 1 };
  }));
  const project = (s: (typeof segments)[number], x: number, z: number) => {
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2));
    const px = s.ax + s.dx * t, pz = s.az + s.dz * t;
    return { x: px, z: pz, d: Math.hypot(x - px, z - pz) };
  };
  let out = f;
  for (let i = 0; i < f.length; i += 4) {
    if (f[i + 2] !== bin) continue;
    const x = f[i], z = f[i + 1];
    const near = segments.filter((s) => project(s, x, z).d < s.half + 4);
    if (!near.some((s) => project(s, x, z).d < s.half)) continue;
    let best: { x: number; z: number; d: number } | undefined;
    for (const s of near) {
      const at = project(s, x, z), length = Math.sqrt(s.l2), away = s.half + BIN_CLEAR;
      for (const side of [1, -1]) {
        const cx = at.x - side * s.dz / length * away, cz = at.z + side * s.dx / length * away;
        const d = Math.hypot(cx - x, cz - z);
        if ((!best || d < best.d) && segments.every((o) => project(o, cx, cz).d >= o.half + BIN_CLEAR - .01)) best = { x: cx, z: cz, d };
      }
    }
    if (!best) continue;
    if (out === f) out = f.slice();
    out[i] = best.x;
    out[i + 1] = best.z;
  }
  return out;
}

/** o kolik se smí posunout kontejnery, které přesahují přes okraj chodníku (m) */
const WALK_SHIFT = 1;

/** půlka vlaku s rezervou (m): blíž ke koleji nic na zemi nestojí */
const TRAIN_HALF = 1.7;
/**
 * Mobiliář bez kusů v průjezdu vlaku: bod z OSM bývá zapsaný o kus vedle nebo patří do jiného patra a do kolejiště se
 * nehodí ani posunutý. Trať na mostě a v tunelu nevadí. Bez zásahu vrací původní pole.
 */
export function clearRailway(f: Float32Array | undefined, rails: TileData['rails']): Float32Array | undefined {
  const lines = rails.filter((r) => r.t === 'rail' && !r.bridge && !r.tunnel);
  if (!f || !lines.length) return f;
  const blocked = (i: number): boolean => {
    const x = f[i], z = f[i + 1], c = Math.cos(f[i + 3]), s = Math.sin(f[i + 3]), foot = FURN_FOOT[FURN_KINDS[f[i + 2]] as FurnKind], [hx, hz] = foot && foot[2] > 0 ? foot : LOOSE;
    return lines.some(({ p }) => near(p, x, z, 5) && Array.from({ length: p.length / 2 - 1 }, (_, k) => k * 2).some((k) => {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, along = ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l;
      return along > -2 && along < l + 2 && Math.abs((x - p[k]) * nx + (z - p[k + 1]) * nz) < TRAIN_HALF + Math.abs(nx * c - nz * s) * hx + Math.abs(nx * s + nz * c) * hz;
    }));
  };
  return f.some((_, i) => i % 4 === 0 && blocked(i)) ? f.filter((_, j) => !blocked(j - (j % 4))) : f;
}

/** nejdál od kusu, kde o jeho novém místě ještě rozhodují koleje: posun, půdorys a dosah profilu (m) */
const RAIL_REACH = { shelter: Math.hypot(SHELTER_SHIFT.across, SHELTER_SHIFT.along) + 7, loose: LOOSE_SHIFT.across + WALK_SHIFT + LEVEL_REACH + 7 };

/** sousední dlaždice, jejichž koleje mohou posunout mobiliář u kraje dlaždice (tx, tz) */
export function furnitureRailKeys(furn: Float32Array | undefined, tx: number, tz: number, size: number): string[] {
  const keys = new Set<string>();
  for (let i = 0; furn && i < furn.length; i += 4) {
    const r = FURN_KINDS[furn[i + 2]] === 'shelter' ? RAIL_REACH.shelter : RAIL_REACH.loose;
    for (let ix = Math.floor((furn[i] - r) / size); ix <= Math.floor((furn[i] + r) / size); ix++) {
      for (let iz = Math.floor((furn[i + 1] - r) / size); iz <= Math.floor((furn[i + 1] + r) / size); iz++) if (ix !== tx || iz !== tz) keys.add(`${ix},${iz}`);
    }
  }
  return [...keys];
}

/**
 * Mobiliář dlaždice mimo průjezdný profil tramvají: kus, který do něj zasahuje, ustoupí na nejbližší volné místo mimo
 * vozovku, a když žádné není, vynechá se. Bez zásahu vrací původní pole.
 */
export function clearFurniture(t: Pick<TileData, 'furn' | 'roads'> & { buildings?: TileData['buildings'] }, tram: TramClearance): Float32Array | undefined {
  const f = t.furn;
  if (!f) return f;
  let out: number[] | null = null;
  /** posunuté přístřešky: další vedle nich, ne do nich */
  const moved: number[] = [];
  for (let i = 0; i < f.length; i += 4) {
    const kind = FURN_KINDS[f[i + 2]] as FurnKind, foot = FURN_FOOT[kind];
    const [hx, hz] = foot && foot[2] > 0 ? foot : LOOSE;
    const x0 = f[i], z0 = f[i + 1], h0 = f[i + 3], shelter = kind === 'shelter';
    // mobiliář se kreslí na terénu, kolej na mostě nad ním mu nevadí
    if (!tram.boxBlocked(x0, z0, hx, hz, h0, false)) { out?.push(x0, z0, f[i + 2], h0); continue; }
    out ??= [...f.subarray(0, i)];
    // celý půdorys mimo vozovku a domy; přístřešek hledá i podél nástupiště a na chodníku za druhou kolejí
    const { across, along, slack } = shelter ? SHELTER_SHIFT : LOOSE_SHIFT, reach = across + along + 6;
    const roads = t.roads.filter((r) => near(r.p, x0, z0, reach + r.w)), houses = (t.buildings ?? []).filter((q) => near(q.p, x0, z0, reach));
    const free = (over: number) => (x: number, z: number, h: number) => {
      if (onRoad(roads, x, z) || inHouse(houses, x, z)) return false;
      if (!shelter) return true;
      for (let k = 0; k < moved.length; k += 2) if (Math.hypot(moved[k] - x, moved[k + 1] - z) < SHELTER_GAP) return false;
      for (let k = 0; k < f.length; k += 4) if (k !== i && f[k + 2] === f[i + 2] && Math.hypot(f[k] - x, f[k + 1] - z) < SHELTER_GAP) return false;
      const c = Math.cos(h), s = Math.sin(h);
      return SHELTER_ENDS.every(([u, v]) => {
        const px = x + u * hx * c + v * hz * s, pz = z - u * hx * s + v * hz * c;
        return !onRoad(roads, px, pz, -over) && !inHouse(houses, px, pz);
      });
    };
    // nejdřív na nástupišti u své koleje, a je-li úzké, rohem o kousek přes okraj vozovky (její šířka z OSM je odhad),
    // až potom na protějším chodníku
    const seek = (max: number, over: number) => tram.fitBox(x0, z0, hx, hz, h0, free(over), max, along, false);
    const p = seek(LOOSE_SHIFT.across, 0) ?? (slack ? seek(LOOSE_SHIFT.across, slack) ?? seek(across, 0) ?? seek(across, slack) : null);
    if (p && shelter) moved.push(p.x, p.z);
    if (p) out.push(p.x, p.z, f[i + 2], p.turn ? h0 + Math.PI : h0);
  }
  return out ? Float32Array.from(out) : f;
}

/**
 * Přístřešek, jehož půdorys zasahuje do vody, se nekreslí a nemá kolizi; označník zastávky stojí nezávisle. Jinam se
 * nestěhuje: jediný takový (Výzkumný ústav vodohospodářský) by skončil na druhé straně silnice, než zastavuje autobus.
 * Bez zásahu vrací pole.
 */
export function dropWetShelters(f: Float32Array | undefined, water: Ground['water']): Float32Array | undefined {
  if (!f) return f;
  const [hx, hz] = FURN_FOOT.shelter, out: number[] = [];
  for (let i = 0; i < f.length; i += 4) {
    if (FURN_KINDS[f[i + 2]] === 'shelter' && footprint(f[i], f[i + 1], hx, hz, f[i + 3]).some(([x, z]) => water(x, z))) continue;
    out.push(f[i], f[i + 1], f[i + 2], f[i + 3]);
  }
  return out.length === f.length ? f : Float32Array.from(out);
}

/** výška země a voda pro umístění kusů, které musí stát rovně */
export interface Ground { height: (x: number, z: number) => number; water: (x: number, z: number) => boolean }
/** podesta kontejnerů: přesah přes půdorys a nejvyšší viditelná hrana; o co je svah větší, o to je zapuštěná (m) */
export const PLINTH_OVER = 0.12, PLINTH_MAX = 0.5;
/** zapuštění, od kterého se kontejnery raději natočí k vrstevnici, a kroky natočení */
const SUNK_MAX = 0.2, TURNS = [15, 30, 45, 60, 75, 90].flatMap((d) => [(d * Math.PI) / 180, (-d * Math.PI) / 180]);

/** nejnižší a nejvyšší zem pod podestou kusu `kind` (kontejnery, přístřešek) natočeného o h */
export function plinthGround(x: number, z: number, h: number, height: Ground['height'], over = PLINTH_OVER, kind: FurnKind = 'recycling'): { low: number; top: number } {
  const hx = FURN_FOOT[kind][0] + over, hz = FURN_FOOT[kind][1] + over, c = Math.cos(h), s = Math.sin(h);
  let low = Infinity, top = -Infinity;
  for (const a of [-hx, -hx / 2, 0, hx / 2, hx]) for (const b of [-hz, 0, hz]) {
    const y = height(x + a * c + b * s, z - a * s + b * c);
    low = Math.min(low, y); top = Math.max(top, y);
  }
  return { low, top };
}

/** natočení kontejnerů na (x, z): původní, a když by byly zapuštěné hluboko, nejmenší volné pootočení, které stačí */
function turned(x: number, z: number, h: number, height: Ground['height'], free: (h: number) => boolean): number {
  const sunk = (a: number) => { const { low, top } = plinthGround(x, z, a, height); return top - low - PLINTH_MAX; };
  let best = h, min = sunk(h);
  for (const d of TURNS) {
    if (min <= SUNK_MAX) break;
    const v = sunk(h + d);
    if (v < min && free(h + d)) { best = h + d; min = v; }
  }
  return best;
}

const LEVEL_KINDS: ReadonlySet<FurnKind> = new Set<FurnKind>(['waste_basket', 'recycling']);

/** kontejnery blíž než tolik tvoří řadu a jak široký průchod vedle nich musí zůstat (m) */
const ROW_GAP = 6, WALK_PASS = 1.5;

/** silnice s chodníkem nejblíž bodu: jednotková normála od ní k bodu a vzdálenost bodu od okraje vozovky */
function kerb(roads: readonly RoadRec[], x: number, z: number): { nx: number; nz: number; d: number } | null {
  let best: { nx: number; nz: number; d: number } | null = null;
  for (const r of roads) for (let i = 2, p = r.p; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const ex = x - ax - dx * u, ez = z - az - dz * u, l = Math.hypot(ex, ez), d = l - r.w / 2;
    if (l > 0.01 && (!best || d < best.d)) best = { nx: ex / l, nz: ez / l, d };
  }
  return best;
}

/**
 * Kontejnery, které přesahují přes okraj chodníku, se posunou nejvýš o WALK_SHIFT celé na chodník, nebo celé za něj; řada
 * se posouvá společně. Průchod kolem nich nesmí být užší než WALK_PASS (ani než dosud). Bez zásahu vrací původní pole.
 */
export function alignContainers(t: Pick<TileData, 'furn' | 'roads'> & { buildings?: TileData['buildings'] }, tram: TramClearance, water: Ground['water']): Float32Array | undefined {
  const f = t.furn, kind = FURN_KINDS.indexOf('recycling'), [hx, hz] = FURN_FOOT.recycling;
  if (!f) return f;
  const left = new Set<number>();
  for (let i = 0; i < f.length; i += 4) if (f[i + 2] === kind) left.add(i);
  let out: Float32Array | null = null;
  for (const first of left) {
    const row = [first];
    left.delete(first);
    for (const a of row) for (const b of left) if (Math.hypot(f[a] - f[b], f[a + 1] - f[b + 1]) < ROW_GAP) { row.push(b); left.delete(b); }
    const x0 = f[first], z0 = f[first + 1], span = row.length * ROW_GAP + WALK_SHIFT;
    const walks = roadsNear(t.roads, x0, z0, span), k = kerb(walks, x0, z0);
    if (!k) continue;
    const across = (i: number, s: number) => {
      const seen = plinthGround(f[i] + k.nx * s, f[i + 1] + k.nz * s, f[i + 3], (x, z) => walkLift(walks, x, z), 0);
      return seen.top - seen.low > 0.05;
    };
    const wrong = (s: number) => row.filter((i) => across(i, s)).length;
    let min = wrong(0), best = 0;
    if (!min) continue;
    const roads = t.roads.filter((r) => near(r.p, x0, z0, span + r.w)), houses = (t.buildings ?? []).filter((q) => near(q.p, x0, z0, span + 4));
    /** širší z průchodů před kontejnerem (k vozovce) a za ním (k domu), nejvýš WALK_PASS */
    const pass = (i: number, s: number) => {
      const x = f[i] + k.nx * s, z = f[i + 1] + k.nz * s, h = f[i + 3], c = Math.cos(h), n = Math.sin(h);
      const half = hx * Math.abs(k.nx * c - k.nz * n) + hz * Math.abs(k.nx * n + k.nz * c), front = (kerb(walks, x, z)?.d ?? 0) - half;
      let back = 0;
      while (back < WALK_PASS && ![-hx, 0, hx].some((u) => inHouse(houses, x + k.nx * (half + back + 0.1) + u * c, z + k.nz * (half + back + 0.1) - u * n))) back += 0.1;
      return Math.min(WALK_PASS, Math.max(front, back));
    };
    const free = (i: number, s: number) => {
      const x = f[i] + k.nx * s, z = f[i + 1] + k.nz * s, h = f[i + 3];
      if (tram.boxBlocked(x, z, hx, hz, h, false) || footprint(x, z, hx, hz, h).some(([px, pz]) => onRoad(roads, px, pz, 0) || inHouse(houses, px, pz) || water(px, pz))) return false;
      for (let j = 0; j < f.length; j += 4) {
        if (row.includes(j)) continue;
        const [ox, oz] = FURN_FOOT[FURN_KINDS[f[j + 2]] as FurnKind] ?? LOOSE, u = f[j] - x, v = f[j + 1] - z, r = Math.max(ox, oz, LOOSE[0]);
        const gap = Math.hypot(Math.max(0, Math.abs(u * Math.cos(h) - v * Math.sin(h)) - hx), Math.max(0, Math.abs(u * Math.sin(h) + v * Math.cos(h)) - hz));
        if (gap < r) return false;
      }
      return pass(i, s) >= Math.min(WALK_PASS, pass(i, 0)) - 0.01;
    };
    for (let d = 1; d <= WALK_SHIFT * 10 && min; d++) for (const s of [d / 10, -d / 10]) {
      const n = wrong(s);
      if (n < min && row.every((i) => free(i, s))) { min = n; best = s; }
    }
    if (!best) continue;
    out ??= f.slice();
    for (const i of row) { out[i] += k.nx * best; out[i + 1] += k.nz * best; }
  }
  return out ?? f;
}

/**
 * Koše a kontejnery na prudkém svahu ustoupí na nejbližší rovné místo mimo vozovku, koleje, domy a ostatní mobiliář;
 * když žádné není, zůstanou stát svisle na zapuštěné patě (`furnitureBase`) a vynechají se jen nad 25°. Bez zásahu vrací
 * původní pole. Kontejnery, které by musely být hluboko ve svahu, se pootočí k vrstevnici.
 */
export function levelFurniture(t: Pick<TileData, 'furn' | 'roads'> & { buildings?: TileData['buildings'] }, tram: TramClearance, ground: Ground): Float32Array | undefined {
  const f = t.furn;
  if (!f) return f;
  const out: number[] = [];
  let changed = false;
  for (let i = 0; i < f.length; i += 4) {
    const kind = FURN_KINDS[f[i + 2]] as FurnKind, x0 = f[i], z0 = f[i + 1], h = f[i + 3];
    if (!LEVEL_KINDS.has(kind)) { out.push(x0, z0, f[i + 2], h); continue; }
    const [hx, hz] = FURN_FOOT[kind], size = Math.hypot(hx, hz);
    const r = Math.max(0.6, hx);
    const p = levelSpot((x, z) => isLevel(ground.height, x, z, r), x0, z0, (x, z) => {
      if (ground.water(x, z) || onRoad(t.roads.filter((r) => near(r.p, x0, z0, LEVEL_REACH + r.w)), x, z, size) || tram.boxBlocked(x, z, hx, hz, h, false)) return false;
      if (footprint(x, z, hx, hz, h).some(([px, pz]) => inHouse(t.buildings ?? [], px, pz))) return false;
      for (let k = 0; k < f.length; k += 4) {
        const [ox, oz] = FURN_FOOT[FURN_KINDS[f[k + 2]] as FurnKind] ?? LOOSE;
        if (k !== i && Math.hypot(f[k] - x, f[k + 1] - z) < size + Math.hypot(ox || LOOSE[0], oz || LOOSE[1])) return false;
      }
      // místo, kam už ustoupil jiný kus
      for (let k = 0; k < out.length; k += 4) if (Math.hypot(out[k] - x, out[k + 1] - z) < size * 2) return false;
      return true;
    }) ?? (tiltAt(ground.height, x0, z0, r) <= MAX_MAPPED_TILT ? { x: x0, z: z0 } : null);
    const turn = p && kind === 'recycling' ? turned(p.x, p.z, h, ground.height, (a) => {
      if (tram.boxBlocked(p.x, p.z, hx, hz, a, false)) return false;
      const roads = t.roads.filter((q) => near(q.p, p.x, p.z, size + q.w));
      if (footprint(p.x, p.z, hx, hz, a).some(([px, pz]) => onRoad(roads, px, pz) || inHouse(t.buildings ?? [], px, pz) || ground.water(px, pz))) return false;
      for (const [q, from] of [[f, i], [out, -1]] as const) for (let k = 0; k < q.length; k += 4) if (k !== from && Math.hypot(q[k] - p.x, q[k + 1] - p.z) < size + 0.5) return false;
      return true;
    }) : h;
    if (!p || p.x !== x0 || p.z !== z0 || turn !== h) changed = true;
    if (p) out.push(p.x, p.z, f[i + 2], turn);
  }
  return changed ? Float32Array.from(out) : f;
}

/** střed a rohy půdorysu natočeného o h */
function footprint(x: number, z: number, hx: number, hz: number, h: number): [number, number][] {
  const c = Math.cos(h), s = Math.sin(h);
  return [[x, z], ...SHELTER_ENDS.map(([u, v]): [number, number] => [x + u * hx * c + v * hz * s, z - u * hx * s + v * hz * c])];
}
