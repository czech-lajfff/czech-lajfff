// Zahrady a dvorky rodinných domů podle katastru (#1404, docs/ZAHRADY.md): načtení k dlaždici, vzhled povrchu a odhad
// plotů. Data jsou z RÚIAN (CC BY 4.0) ve vlastních souborech, s OpenStreetMap se spojují až tady za běhu.
import { decodeFences, fenceFile } from '../data/fenceCodec.mjs';
import { decodeGardenTrees, gardenTreeFile } from '../data/gardenTreeCodec.mjs';
import { decodeGardenOverview, decodeGardens, EDGE, GARDEN_GREEN, GARDEN_LAWNS, GARDEN_OVERVIEW, GARDEN_PAVED, gardenChance, gardenFile, gardenTint, type GardenRec, type GardenShape } from '../data/gardenCodec.mjs';
import { networkDeadline } from '../data/networkDeadline';
import { retryDelay } from './tileRetry';

/** Nejdelší čekání dlaždice na zahrady nebo ploty; pak se nakreslí bez nich a dostane je dodatečně. */
export const GARDENS_WAIT_MS = 2000;
/** Jak dlouho smí opožděné stahování stát bez dat, než se zkusí znovu nebo se vzdá. */
export const GARDENS_LATE_MS = 30_000;

/** Doplňkové soubory dlaždic s vlastním rejstříkem. Chybějící nebo poškozený soubor dlaždici nezdrží ani neshodí. */
export class SideFiles<T> {
  private tiles: Promise<Set<string> | null> | null = null;
  private retryAt = 0;
  private fails = 0;

  constructor(private readonly dir: string, private readonly file: (tx: number, tz: number) => string,
    private readonly decode: (buf: ArrayBuffer, tx: number, tz: number) => Promise<T>, private readonly wait = GARDENS_WAIT_MS, private readonly lateWait = GARDENS_LATE_MS) {
    void this.index();
  }

  private index(): Promise<Set<string> | null> {
    if (this.tiles) return this.tiles;
    if (Date.now() < this.retryAt) return Promise.resolve(null);
    const abort = new AbortController();
    const watch = networkDeadline(this.lateWait, () => new Error(`vypršela lhůta ${this.lateWait} ms`));
    const pending = Promise.race([
      this.fetch('index.json', abort.signal).then((r) => r.json()).then((d: { tiles: [number, number][] }) => {
        if (!d || !Array.isArray(d.tiles)) throw new Error('neplatný rejstřík');
        this.fails = 0;
        this.retryAt = 0;
        return new Set(d.tiles.map((t) => t.join()));
      }),
      watch.timeout,
    ]).catch((e: Error) => {
      abort.abort();
      this.tiles = null;
      this.retryAt = Date.now() + retryDelay(++this.fails);
      console.warn('Rejstřík', this.dir, 'se nenačetl:', e.message);
      return null;
    }).finally(() => watch.stop());
    this.tiles = pending;
    return pending;
  }

  private async fetch(file: string, signal?: AbortSignal): Promise<Response> {
    const res = await fetch(this.dir + file, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${file}`);
    return res;
  }

  /** Jedno stahování; `touch` hlásí postup hlídači lhůty. */
  private async load(tx: number, tz: number, touch: () => void, signal: AbortSignal): Promise<T | undefined> {
    const tiles = await this.index();
    if (!tiles?.has(`${tx},${tz}`)) return undefined;
    const res = await this.fetch(this.file(tx, tz), signal);
    touch();
    const bytes = await res.arrayBuffer();
    touch();
    return this.decode(bytes, tx, tz);
  }

  /**
   * Data dlaždice, nebo `undefined`, když chybějí či nedorazí do lhůty. Pomalý soubor se na pozadí dočte, po
   * zaseknutí nebo chybě se jednou stáhne znovu, a předá se do `onLate`; varování patří jen skutečnému selhání.
   */
  async read(tx: number, tz: number, onLate?: (value: T) => void): Promise<T | undefined> {
    // Lhůta měří jen čas, kdy vlákno běželo: worker zaneprázdněný stavbou domů by jinak zahodil i dávno stažený soubor.
    const deadline = (ms: number) => networkDeadline(ms, () => new Error(`vypršela lhůta ${ms} ms`));
    const warn = (e: Error) => { console.warn(`Soubor ${this.file(tx, tz)}:`, e.message); return undefined; };
    let watch = deadline(this.wait);
    const start = () => {
      const abort = new AbortController();
      return { abort, data: this.load(tx, tz, () => watch.touch(), abort.signal) };
    };
    const first = start();
    const result = await Promise.race([first.data.then((value) => ({ value }), (e: Error) => ({ value: warn(e) })), watch.timeout.catch(() => null)]);
    watch.stop();
    if (result) return result.value;
    const finish = async ({ abort, data }: typeof first) => {
      watch = deadline(this.lateWait);
      try { return await Promise.race([data, watch.timeout]); } finally { watch.stop(); abort.abort(); }
    };
    void finish(first).catch(() => finish(start())).then((value) => { if (value !== undefined) onLate?.(value); }).catch(warn);
    return undefined;
  }
}

/** Zahrady celé mapy pro přehledovou texturu; po chybě to volající zkusí znovu (overviewGardens.ts). */
export async function gardenOverview(dataUrl: string): Promise<GardenShape[]> {
  const res = await fetch(`${dataUrl}gardens/${GARDEN_OVERVIEW}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return decodeGardenOverview(await res.arrayBuffer());
}

export const gardenFiles = (dataUrl: string, wait?: number) => new SideFiles(`${dataUrl}gardens/`, gardenFile, decodeGardens, wait);
/** skutečné ploty a zdi z OSM (ODbL) */
export const fenceFiles = (dataUrl: string, wait?: number) => new SideFiles(`${dataUrl}fences/`, fenceFile, decodeFences, wait);

/** stromy v zahradách z modelu povrchu IPR */
export const gardenTreeFiles = (dataUrl: string, wait?: number) => new SideFiles(`${dataUrl}garden-trees/`, gardenTreeFile, decodeGardenTrees, wait);

/** Hrany daného druhu jako úseky [ax, az, bx, bz]. */
export function gardenEdges(g: GardenRec, ...kinds: number[]): number[][] {
  const out: number[][] = [];
  [g.p, ...g.holes].forEach((p, r) => {
    for (let i = 0; i < p.length; i += 2) if (kinds.includes(g.edges[r][i / 2])) out.push([p[i], p[i + 1], p[(i + 2) % p.length], p[(i + 3) % p.length]]);
  });
  return out;
}

const chance = (g: GardenRec, salt: number) => gardenChance(g.seed, salt);
const length = ([ax, az, bx, bz]: number[]) => Math.hypot(bx - ax, bz - az);

/**
 * Barvy trávníků musí shader země poznat jako zeleň (Terrain.ts, `seasonGreen`): podle data je přebarví a v Ultra na ně
 * posadí stébla. Tmavší zelená by se brala jako les.
 */
export const GARDEN_SURFACES = {
  lawns: ['#78a352', '#80a757', '#729d4e', '#8aa85a', '#7ba04c', '#86a454'], /** jako trávník z OSM (`AREA_COLORS.grass`) */ green: '#78a352', gravel: '#aaa08e', paving: '#b3aca0', bed: '#87785a',
};

export interface GardenLook { base: string; paved: false | 'unpaved' | 'paving'; /** záhony podél plotů */ beds: number[][]; /** dlažba u domu */ terraces: number[][] }

/** barva podle `gardenTint` */
export const tintColor = (tint: number) => tint === GARDEN_GREEN ? GARDEN_SURFACES.green : tint === GARDEN_PAVED ? GARDEN_SURFACES.paving : GARDEN_SURFACES.lawns[tint] ?? GARDEN_SURFACES.gravel;

/** plocha bez vlastního plotu, záhonů a cestičky */
const open = (g: GardenRec) => g.k === 'green' || g.k === 'court';

export function gardenSurface(g: GardenRec): GardenLook {
  const tint = gardenTint(g.k, g.seed), paved = tint === GARDEN_LAWNS ? 'unpaved' : tint === GARDEN_PAVED && 'paving';
  if (open(g)) return { base: tintColor(tint), paved, beds: [], terraces: [] };
  return {
    base: tintColor(tint), paved,
    beds: paved ? [] : gardenEdges(g, EDGE.street, EDGE.neighbour, EDGE.neighbour_shared, EDGE.other)
      .filter((e, i) => length(e) > 4 && (g.seed * 31 + i * 97) % 256 < 90),
    terraces: chance(g, 3) < 0.7 ? gardenEdges(g, EDGE.house) : [],
  };
}

/** Cestička od vrátek uprostřed nejdelší hrany do ulice k nejbližší hraně u domu, nejvýš 25 m. */
export function gardenPath(g: GardenRec): number[] | null {
  const street = frontEdge(g);
  if (!street || length(street) < 3) return null;
  const x = (street[0] + street[2]) / 2, z = (street[1] + street[3]) / 2;
  let best = 25, to: number[] | null = null;
  for (const [ax, az, bx, bz] of gardenEdges(g, EDGE.house)) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, d = Math.hypot(mx - x, mz - z);
    if (d < best) { best = d; to = [x, z, mx, mz]; }
  }
  return to;
}

const GATE = 1.2, STEP = 8, CELL = 8;

/** Úseky [ax, az, bx, bz] v mřížce: rychlý dotaz, jestli je nějaký blíž než `dist` (nejvýš 4 m). */
class Nearby {
  private readonly cells = new Map<number, number[][]>();

  constructor(lists: Iterable<ArrayLike<number>>, stride: number, closed = false) {
    for (const p of lists) for (let i = 0; closed ? i < p.length : i + 3 < p.length; i += stride) {
      const s = closed ? [p[i], p[i + 1], p[(i + 2) % p.length], p[(i + 3) % p.length]] : [p[i], p[i + 1], p[i + 2], p[i + 3]];
      const at = (v: number) => Math.floor(v / CELL);
      for (let x = at(Math.min(s[0], s[2]) - 4); x <= at(Math.max(s[0], s[2]) + 4); x++) for (let z = at(Math.min(s[1], s[3]) - 4); z <= at(Math.max(s[1], s[3]) + 4); z++) {
        const k = x * 65536 + z, c = this.cells.get(k);
        if (c) c.push(s); else this.cells.set(k, [s]);
      }
    }
  }

  near(x: number, z: number, dist: number): boolean {
    return !!this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL))?.some(([ax, az, bx, bz]) => {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(ax + dx * t - x, az + dz * t - z) < dist;
    });
  }
}

/** Místa, kde cesty kříží úsek, jako rozsahy délky [od, do]. Chodník vedený těsně podél plotu ho nepřeruší. */
function crossings([ax, az, bx, bz]: number[], roads: FenceSources['roads']): number[][] {
  const out: number[][] = [], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
  const x0 = Math.min(ax, bx) - 0.5, x1 = Math.max(ax, bx) + 0.5, z0 = Math.min(az, bz) - 0.5, z1 = Math.max(az, bz) + 0.5;
  for (const { p, w } of roads) for (let i = 0; i + 3 < p.length; i += 2) {
    if ((p[i] < x0 && p[i + 2] < x0) || (p[i] > x1 && p[i + 2] > x1) || (p[i + 1] < z0 && p[i + 3] < z0) || (p[i + 1] > z1 && p[i + 3] > z1)) continue;
    const ex = p[i + 2] - p[i], ez = p[i + 3] - p[i + 1], det = dx * ez - dz * ex, sin = Math.abs(det) / (l * Math.hypot(ex, ez) || 1);
    if (sin < 0.3) continue;
    const t = ((p[i] - ax) * ez - (p[i + 1] - az) * ex) / det, u = ((p[i] - ax) * dz - (p[i + 1] - az) * dx) / det;
    if (t > -0.01 && t < 1.01 && u > -0.01 && u < 1.01) out.push([t * l - w / 2 / sin, t * l + w / 2 / sin]);
  }
  return out;
}

export interface FenceSources {
  /** obrysy domů: plot nevede po zdi */
  buildings: { p: ArrayLike<number> }[];
  /** cesty: kde plot kříží cestu, je mezera */
  roads: { p: ArrayLike<number>; w: number }[];
  /** živé ploty a skutečné ploty z OSM po [x0, z0, x1, z1, výška, druh]; mají přednost před odhadem */
  mapped: ArrayLike<number>[];
}

const frontEdge = (g: GardenRec) => open(g) ? undefined : gardenEdges(g, EDGE.street).sort((a, b) => length(b) - length(a))[0];

/** Vrátka: střed nejdelší hrany do ulice, stejně jako začátek cestičky. */
export function gardenGates(gardens: GardenRec[]): number[][] {
  return gardens.flatMap((g) => { const e = frontEdge(g); return e && length(e) >= 3 ? [[(e[0] + e[2]) / 2, (e[1] + e[3]) / 2]] : []; });
}

/** Skutečné ploty s vrátky do zahrad: OSM je kreslí v celku, zahrada by jinak zůstala bez vchodu. */
export function withGates(fences: ArrayLike<number>, gates: number[][]): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < fences.length; i += 6) {
    const [ax, az, bx, bz, h, kind] = Array.from({ length: 6 }, (_, k) => fences[i + k]), dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    const gaps = gates.flatMap(([x, z]) => {
      const t = ((x - ax) * dx + (z - az) * dz) / l;
      return t > -GATE / 2 && t < l + GATE / 2 && Math.abs((x - ax) * dz - (z - az) * dx) / l < 1.5 ? [[t - GATE / 2, t + GATE / 2]] : [];
    });
    for (const [a, b] of rest(l, gaps)) out.push(ax + dx * a / l, az + dz * a / l, ax + dx * b / l, az + dz * b / l, h, kind);
  }
  return Float32Array.from(out);
}

/** Co z délky zbude po odečtení mezer; kousky pod 0,3 m vynechá. */
function rest(l: number, gaps: number[][]): number[][] {
  const out: number[][] = [];
  let from = 0;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (a - from >= 0.3) out.push([from, a]);
    from = Math.max(from, b);
  }
  if (l - from >= 0.3) out.push([from, l]);
  return out;
}

/**
 * Odhad plotů po [x0, z0, x1, z1, výška, druh (FENCE_KINDS)], úseky nejdéle 8 m. Stojí jen na hranici s ulicí, sousedem
 * nebo jinou plochou, společnou hranici nese jedna zahrada a u ulice zůstává mezera na vrátka v ose cestičky.
 */
export function gardenFences(gardens: GardenRec[], { buildings, roads, mapped }: FenceSources): Float32Array {
  const out: number[] = [], walls = new Nearby(buildings.map((b) => b.p), 2, true), real = new Nearby(mapped, 6);
  for (const g of gardens) {
    if (open(g)) continue; // veřejná zeleň a společné dvory ploty nemají
    const front = frontEdge(g), style = [3, 2, 1, 3, 0, 4][Math.floor(chance(g, 4) * 6)], h = 1.1 + chance(g, 5) * 0.6;
    for (const street of [true, false]) for (const e of street ? gardenEdges(g, EDGE.street) : gardenEdges(g, EDGE.neighbour, EDGE.other)) {
      const l = length(e), at = (t: number) => [e[0] + (e[2] - e[0]) * t / l, e[1] + (e[3] - e[1]) * t / l], gaps = crossings(e, roads);
      if (l >= 3 && front?.every((v, i) => v === e[i])) gaps.push([(l - GATE) / 2, (l + GATE) / 2]);
      // po půlmetrech: zeď domu nebo skutečný plot odhad přeruší
      const n = Math.max(1, Math.ceil(l / 0.5));
      for (let i = 0; i < n; i++) {
        const [x, z] = at(l * (i + 0.5) / n);
        if (walls.near(x, z, 0.6) || real.near(x, z, 1.5)) gaps.push([l * i / n, l * (i + 1) / n]);
      }
      for (const [a, b] of rest(l, gaps)) {
        if (b - a < 0.8) continue;
        const k = Math.ceil((b - a) / STEP);
        for (let j = 0; j < k; j++) out.push(...at(a + (b - a) * j / k), ...at(a + (b - a) * (j + 1) / k), street ? h : 1.5, street ? style : 0);
      }
    }
  }
  return Float32Array.from(out);
}

/**
 * Stromy zahrad po [x, z, výška, průměr koruny] bez těch, které už má OSM (do 3 m) nebo které stojí v domě či do
 * 1,5 m od něj. Nejvyšší jsou první; `max` omezí jejich počet.
 */
export function gardenTrees(found: ArrayLike<number>, trees: ArrayLike<number>, buildings: FenceSources['buildings'], max = Infinity): Float32Array {
  const points: number[] = [], out: number[] = [];
  for (let i = 0; i < trees.length; i += 2) points.push(trees[i], trees[i + 1], trees[i], trees[i + 1]);
  const known = new Nearby([points], 4), walls = new Nearby(buildings.map((b) => b.p), 2, true), boxes = buildings.map(({ p }) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    return { p, x0, z0, x1, z1 };
  });
  for (let i = 0; i < found.length && out.length < max * 4; i += 4) {
    const x = found[i], z = found[i + 1];
    if (known.near(x, z, 3) || walls.near(x, z, 1.5) || boxes.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inside(x, z, b.p))) continue;
    out.push(x, z, found[i + 2], found[i + 3]);
  }
  return Float32Array.from(out);
}

function inside(x: number, z: number, p: ArrayLike<number>): boolean {
  let odd = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
  return odd;
}
