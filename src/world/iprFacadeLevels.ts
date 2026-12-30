import { FLOOR_H, floorCount, PARTER_H, snapFacade, streetRise, wallRuns } from './facade';
import { ringArea } from '../core/util';
import type { IprRoof } from './iprRoof';

// Shader řadí i bod na prahu do přízemí. Centimetr nad ním je ještě
// pod nejnižší přípustnou šambránou. Výšku zdi ani střechy neposouváme.
export const UPPER_START = PARTER_H + 0.01;

export const CORNICE_D = 0.4, CORNICE_H = 0.42, CORNICE_CAP = 0.06;

// D172. Krátký svislý sokl pod společným rohem.
const skirt = new Map<number, readonly number[]>([[30325707, [2, 4, 5, 6, 7, 8]]]);
export const LIP = 0.02;
export const soffitInset = (eave: number) => eave - .16 - (CORNICE_D - LIP) * (CORNICE_H + CORNICE_D - .16) / CORNICE_D;

// D133. Samostatné pásy se dvěma volnými čely. Na nároží by bylo
// třeba společně vyřešit i průsečnici obou podhledů.
const isolated = new Map<number, readonly number[]>([
  [34686709, [1, 3]],
  [30872480, [0, 2]],
  [36975860, [1, 3, 5, 7]],
]);

// D138. Dva navazující pásy ve vnitřním rohu a samostatný pás nad ulicí.
const cornerBands = new Map<number, readonly number[]>([[30790254, [3, 5, 6]]]);

export const hasCorniceReturn = (id: number) => cornerBands.has(id);

// Průsečnice stejně vysunutých čel. Souřadnice úchopu dál používají
// celé původní pásy. Krátíme jen jejich vzájemně zakryté části.
export function cornerInset(a: readonly number[], b: readonly number[], turn: number) {
  const dot = a[0] * b[0] + a[1] * b[1];
  if (!(turn < 0 && dot >= 0)) return;
  const inset = -turn * CORNICE_D / (1 + dot);
  if (inset > 0 && inset < Math.min(a[2], b[2])) return inset;
}

// D128. Indexy původních volných hran v ověřeném obrysu. Sada musí
// odpovídat markFreeEdges, skutečnou délku a vyložení dál určuje addCornices.
export const profiledEdges = new Map<number, readonly number[]>([
  ...skirt,
  ...isolated,
  ...cornerBands,
  [77397, [3]],
  [31516049, [1, 5, 6, 7, 8, 9]],
]);

type Join = IprRoof['joins'][number];

// joinsFor prochází v obou LOD stejné prstence ve stejném směru. Na každé
// hraně dělí lineární profil i v místech výplní a výškových stupňů.
// Ověříme celou cestu (včetně dvorů), nikdy nepřemostíme chybějící úsek.
export function facadeLevels(roof: IprRoof, rings: ArrayLike<number>[], base: number, original: number,
  street?: (x: number, z: number) => number, recalculate = false, cornices?: readonly number[], id?: number) {
  const paired = id !== undefined && !!cornices && cornerBands.get(id) === cornices;
  const stepped = id !== undefined && !!cornices && skirt.get(id) === cornices;
  const soffits = stepped || paired || (id !== undefined && cornices && isolated.get(id) === cornices) ? new Map<number, number>() : undefined;
  const backs = cornices && new Map<number, Join[]>();
  const near = roof.joins, far = roof.farJoins;
  const levels = new Map<Join, number>();
  const walls: { top: number; split: number }[][] = [];
  const datum = snapFacade(original - base), floors = floorCount(datum);
  const step = (datum - FLOOR_H) / floors;
  let a = 0, b = 0;
  for (const [ri, p] of rings.entries()) {
    const { start } = wallRuns(p);
    const n = start.length, first = start.indexOf(0);
    if (first < 0) return;
    const parts: Join[][] = [];
    const row: typeof walls[number] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x = p[2*i], z = p[2*i+1];
      const dx = p[2*j] - x, dz = p[2*j+1] - z;
      const length = Math.hypot(dx, dz);
      if (length < 0.05) return;
      const edge: Join[] = [];
      // 1 µm pouze pro zpětné přiřazení konců po výpočtu průsečíků
      // v double. Souřadnice ani kóty desek se nemění.
      const consume = (joins: Join[], pos: number) => {
        let u = 0;
        while (u < length - 1e-6) {
          const join = joins[pos++];
          if (!join || Math.hypot(join.a[0] - x - dx * u / length, join.a[2] - z - dz * u / length) > 1e-6) return -1;
          const vx = join.b[0] - x, vz = join.b[2] - z;
          const v = (vx * dx + vz * dz) / length;
          if (v <= u || v > length + 1e-6 || Math.abs(vx * dz - vz * dx) > length * 1e-6) return -1;
          edge.push(join);
          u = v;
        }
        return pos;
      };
      a = consume(near, a);
      const count = edge.length;
      b = consume(far, b);
      if (a < 0 || b < 0) return;
      if (!ri && backs && cornices?.includes(i)) {
        // U štítu a stupně mají i dva sousední intervaly vlastní kóty.
        // V obou LOD musí být po celé délce ve zdi aspoň část profilu.
        const back: Join[] = [];
        let lowest = Infinity;
        for (const [k, join] of edge.entries()) {
          const y = Math.min(join.a[1], join.b[1]);
          lowest = Math.min(lowest, y);
          if (k < count && y < original + CORNICE_CAP) back.push(join);
        }
        if (!Number.isFinite(lowest)) return;
        const bottom = original - CORNICE_H;
        if (Math.fround(lowest) <= Math.fround(bottom)) {
          if (!soffits || (!stepped && !paired && (cornices.includes(j) || cornices.includes((i + n - 1) % n)))) return;
          // Spustíme pouze zadní hranu podhledu. Přesah do zdi odpovídá
          // 2 cm lemu nad oporou. Přidaný spád nejvýš 1:1 přes vyložení
          // římsy, větší schod už nelze řešit tímto profilem.
          const foot = lowest - 0.02;
          if ((stepped ? soffitInset(original) - foot > CORNICE_H + CORNICE_CAP : bottom - foot > CORNICE_D) || Math.fround(foot) >= Math.fround(lowest)) return;
          soffits.set(i, foot);
        }
        backs.set(i, back);
      }
      parts.push(edge);
    }
    if (!ri && stepped && soffits) {
      // Jediný souvislý sokl pod dvěma větvemi. Na rubu ověřit
      // výšku styku s krytinou na obou koncích každého úseku.
      if (soffits.size !== 2 || !soffits.has(4) || !soffits.has(5)) return;
      const foot = Math.min(...soffits.values());
      if (foot >= soffitInset(original)) return;
      const points = new Map<string, number>();
      for (const k of [4, 5]) for (const { a, b } of parts[k]) for (const q of [a, b]) {
        const key = Math.fround(q[0]) + ',' + Math.fround(q[2]);
        const y = Math.fround(q[1]);
        if (points.has(key) && points.get(key) !== y) return;
        points.set(key, y);
      }
      for (const i of soffits.keys()) soffits.set(i, foot);
    }
    if (!ri && paired && soffits) {
      // Pod oběma větvemi je společný sklon. Ověříme i skutečný
      // konec obou profilů, bez přemostění mezery nebo stupně.
      if (soffits.size !== 2) return;
      const [one, two] = soffits.keys();
      const i = (one + 1) % n === two ? one : two, j = (i + 1) % n;
      if (!soffits.has(j)) return;
      const dir = (k: number) => {
        const dx = p[(2*k+2) % p.length] - p[2*k], dz = p[(2*k+3) % p.length] - p[2*k+1];
        const len = Math.hypot(dx, dz);
        return [dx / len, dz / len, len];
      };
      const u = dir(i), v = dir(j);
      if (!cornerInset(u, v, (u[0]*v[1] - u[1]*v[0]) * Math.sign(ringArea(p)))) return;
      const heights = new Set<number>();
      for (const [k, end] of [[i, 'b'], [j, 'a']] as const) {
        const tips = parts[k].map(t => t[end]).filter(q =>
          Math.fround(q[0]) === p[2*j] && Math.fround(q[2]) === p[2*j+1]);
        if (tips.length !== 2) return;
        for (const q of tips) heights.add(Math.fround(q[1]));
      }
      if (heights.size !== 1) return;
      const foot = Math.min(soffits.get(i)!, soffits.get(j)!);
      soffits.set(i, foot);
      soffits.set(j, foot);
    }
    // Jedna výška pro celé průčelí přes pomocné vrcholy. U nároží
    // se může změnit, výplně nad ním začínají na stejné kótě jako zeď.
    for (let k = 0; k < n;) {
      const indices: number[] = [];
      let top = original, rise = 0;
      do {
        const i = (first + k++) % n;
        indices.push(i);
        for (const join of parts[i]) top = Math.min(top, join.a[1], join.b[1]);
        if (!ri && street) for (const j of [i, (i+1)%n]) {
          rise = Math.max(rise, streetRise(street(p[2*j], p[2*j+1]) - base));
        }
      } while (k < n && start[(first + k) % n] > 0);
      if (recalculate) {
        // Všechna podlaží v jedné přímé řadě mají společnou základnu.
        // Stejný čtvrtmetrový krok jako packStreet, včetně konců ve svahu.
        const height = snapFacade(top - base - rise);
        const pitch = (height - FLOOR_H) / floorCount(height);
        // Zůstane aspoň jedno celé patro. První šambrána (cy = 0,7)
        // musí začít až nad hranicí parteru i po zaokrouhlení v shaderu.
        if (!street || !(pitch >= 1.4 && FLOOR_H + 0.70 * Math.min(pitch, 3.9) / FLOOR_H > UPPER_START)) return;
        for (const i of indices) {
          row[i] = { top, split: UPPER_START + rise };
          for (const join of parts[i]) levels.set(join, top);
        }
        continue;
      }
      // Začneme posledním patrem. Rozložíme změnu do více celých řad,
      // jen když by výška patra klesla pod 2 m. Nad šikmým chodníkem
      // ponecháme bez přemapování celý parter podle stejné mřížky jako shader.
      let count = 1;
      while (count < floors && step - (original - top) / count < 2) count++;
      const split = Math.max(PARTER_H + rise, datum - count * step);
      // Pod prahem 1,4 m shader horní okna vůbec nekreslí. Ani
      // po přepočtu nesmí řada os klesnout na menší rozteč.
      if (!(top > base + split) || (top < original &&
          (split >= datum || step * (top - base - split) < 1.4 * (datum - split)))) return;
      for (const i of indices) {
        row[i] = { top, split };
        for (const join of parts[i]) levels.set(join, top);
      }
    }
    walls.push(row);
  }
  if (a === near.length && b === far.length && backs?.size === cornices?.length) return { walls, levels, backs, soffits };
}

/** O kolik musí být okap průčelí výš než nejnižší okap domu, aby se zeď zvedla. Nižší pás bez oken odpovídá půdnímu zdivu. */
export const FRONT_RAISE = 2.5;

/** Leží úsek střešního okraje na hraně obrysu? (1 cm, průsečíky vznikají v double.) Směr vyřadí milimetrové úseky sousední hrany v rohu. */
export function joinOnEdge({ a, b, nx, nz }: Join, ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  return Math.abs(dx * nx + dz * nz) <= 0.01 * len && [a, b].every(([x, , z]) => {
    const u = ((x - ax) * dx + (z - az) * dz) / len;
    return u > -0.01 && u < len + 0.01 && Math.abs((x - ax) * dz - (z - az) * dx) < 0.01 * len;
  });
}

/** Nejnižší kóta po celé hraně, ověřená v detailu i v přehledu. */
export function joinedEave(roof: IprRoof, ax: number, az: number, bx: number, bz: number): number {
  const len = Math.hypot(bx - ax, bz - az);
  const lowest = (joins: Join[]) => {
    let covered = 0, top = Infinity;
    for (const join of joins) {
      if (!joinOnEdge(join, ax, az, bx, bz)) continue;
      covered += Math.hypot(join.b[0] - join.a[0], join.b[2] - join.a[2]);
      top = Math.min(top, join.a[1], join.b[1]);
    }
    // Chybějící úsek střechy by nad vyšší zdí nechal díru.
    return covered > len - 0.02 ? top : roof.eave;
  };
  return Math.min(lowest(roof.joins), lowest(roof.farJoins));
}

/**
 * Okap jednotlivých průčelí. `IprRoof.eave` je nejnižší okraj střechy v celém obrysu: jedno nízké křídlo by připravilo
 * o okna všechny vyšší zdi. Rovné průčelí dostane nejnižší okap v obou LOD, hrana se střechou výš o patro svůj vlastní.
 * Vrací výšku zdi po hranách, `undefined` = zůstává společný okap.
 */
export function frontEaves(roof: IprRoof, rings: ArrayLike<number>[]): (number | undefined)[][] | undefined {
  const high = (joins: Join[]) => joins.some(({ a, b }) => Math.min(a[1], b[1]) - roof.eave >= FRONT_RAISE);
  if (!high(roof.joins) || !high(roof.farJoins)) return;
  let raised = false;
  const walls = rings.map((p) => {
    const { start } = wallRuns(p), n = start.length, first = Math.max(0, start.indexOf(0));
    const tops = Array.from({ length: n }, (_, i) => {
      const j = (i + 1) % n, ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * j], bz = p[2 * j + 1], len = Math.hypot(bx - ax, bz - az);
      return len < 0.05 ? Infinity : joinedEave(roof, ax, az, bx, bz);
    });
    const row = new Array<number | undefined>(n);
    for (let k = 0; k < n;) {
      const run: number[] = [];
      do run.push((first + k++) % n); while (k < n && start[(first + k) % n] > 0);
      const common = Math.min(...run.map((i) => tops[i]));
      for (const i of run) {
        const top = tops[i] - common >= FRONT_RAISE ? tops[i] : common;
        if (top < Infinity && top - roof.eave >= FRONT_RAISE) { row[i] = top; raised = true; }
      }
    }
    return row;
  });
  return raised ? walls : undefined;
}

/** pata výplní nad zdmi: okap své hrany, jinde společný okap domu */
export function frontLevels(joins: Join[], walls: readonly { a: ArrayLike<number>; b: ArrayLike<number>; top: number }[], eave: number): Map<Join, number> {
  const levels = new Map<Join, number>();
  for (const join of joins) {
    const wall = walls.find(({ a, b }) => joinOnEdge(join, a[0], a[1], b[0], b[1]));
    levels.set(join, wall?.top ?? eave);
  }
  return levels;
}
