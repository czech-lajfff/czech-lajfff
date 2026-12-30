// Lem hladiny až ke břehu. Obrys řeky v mapě je zjednodušený a místy leží i několik metrů před břehem, terén tam přitom
// klesá pod hladinu: mezi trávou a vodou zůstával suchý pás dna. Lem doplní hladinu ven z obrysu až tam, kde ji protne
// terén; přesnou vodní čáru určí terén sám, ve všech kvalitách stejně. Plavání a lodě se dál řídí maskou řeky, v lemu se brodí. Bez three.js.
import type { AreaRec } from '../data/types';
import { pointInRing } from '../core/util';
import type { RiverMask } from './river';

/** nejširší lem (m); kde terén nevystoupá do této vzdálenosti, nejde o břeh (nížina, vrata, okraj mapy) a lem nevznikne */
export const SHORE_REACH = 12;
/** přesah za průsečík s terénem, aby hrana lemu zůstala skrytá v břehu (m) */
const HIDDEN = 0.75;
/** nejdelší díl lemu podél břehu a krok, po kterém se měří (m) */
const PIECE = 10, STEP = 2;

type Mask = Pick<RiverMask, 'pool' | 'levels' | 'cell'>;

/** šířka lemu v bodě obrysu ve směru ven; 0 = hladina už k terénu sahá nebo za obrysem břeh není */
export function shoreGap(mask: Mask, floorAt: (x: number, z: number) => number, x: number, z: number, nx: number, nz: number, level: number): number {
  for (let d = 0; d <= SHORE_REACH; d += 0.5) {
    const px = x + nx * d, pz = z + nz * d;
    if (floorAt(px, pz) >= level) return d;
    // další voda za obrysem: společná hrana dvou ploch nebo úzké rameno
    if (d >= mask.cell && mask.pool(px, pz)) return 0;
  }
  return 0;
}

/** jak daleko od obrysu se dovnitř vody hledá maska (m) */
const RIM = [0.5, 1.5, 3, 4.5];

/**
 * Čtyřúhelníky lemu (x, z po rozích, první dva na obrysu) s úsekem řeky; `emit` je připojí k síti hladiny.
 * `rim` dostane pruhy uvnitř obrysu, kde se hladina kreslí, ale maska o ní nemusí vědět.
 */
export function shoreWater(areas: readonly AreaRec[], mask: Mask, floorAt: (x: number, z: number) => number, emit: (quad: number[], pool: number) => void,
  walledAt: (x: number, z: number, island: boolean) => boolean = () => false,
  rim?: (quad: number[], pool: number) => void, drawnHeightAt?: (x: number, z: number) => number): void {
  for (const a of areas) {
    if (a.k !== 'water') continue;
    [a.p, ...(a.holes ?? [])].forEach((ring, hole) => {
      const n = ring.length / 2, at = (i: number): [number, number] => [ring[((i + n) % n) * 2], ring[((i + n) % n) * 2 + 1]];
      let area = 0;
      for (let i = 0; i < n; i++) { const [ax, az] = at(i), [bx, bz] = at(i + 1); area += ax * bz - bx * az; }
      // ven z vody: u ostrova (díry) dovnitř díry
      const side = (area > 0 ? 1 : -1) * (hole ? -1 : 1);
      const normal = (i: number): [number, number] => {
        const [ax, az] = at(i), [bx, bz] = at(i + 1), l = Math.hypot(bx - ax, bz - az) || 1;
        return [side * (bz - az) / l, -side * (bx - ax) / l];
      };
      const corner = (i: number): [number, number] => {
        const p = normal(i - 1), q = normal(i), x = p[0] + q[0], z = p[1] + q[1], k = Math.max(0.35, (x * x + z * z) / 2);
        return [x / k, z / k];
      };
      for (let i = 0; i < n; i++) {
        const [ax, az] = at(i), [bx, bz] = at(i + 1), len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const [nx, nz] = normal(i), from = corner(i), to = corner(i + 1);
        // úsek řeky po krocích; u jezu se lem dělí, aby horní hladina nepřesáhla pod jez
        const steps = Math.max(1, Math.ceil(len / STEP)), on = (s: number): [number, number] => [ax + (bx - ax) * s / steps, az + (bz - az) * s / steps];
        const pools = Array.from({ length: steps }, (_, k) => {
          const [x, z] = on(k + 0.5);
          if (walledAt(x, z, hole > 0)) return 0; // za zdí ani za obrubou voda nestojí
          for (const back of [1, 3, 5]) { const pool = mask.pool(x - nx * back, z - nz * back); if (pool) return pool; }
          return 0;
        });
        // buňky masky obrys nesledují: úzký pruh hladiny u břehu jim chybí
        if (rim) for (let k = 0; k < steps; k++) {
          const [x, z] = on(k + 0.5), deep = RIM.find((d) => mask.pool(x - nx * d, z - nz * d));
          const [px, pz] = on(k), [qx, qz] = on(k + 1), covered = ([u, v]: [number, number]) => RIM.every((d) => mask.pool(u - nx * d, v - nz * d));
          if (!deep || (covered([px, pz]) && covered([x, z]) && covered([qx, qz]))) continue;
          const w = deep + mask.cell;
          rim([px, pz, qx, qz, qx - nx * w, qz - nz * w, px - nx * w, pz - nz * w], mask.pool(x - nx * deep, z - nz * deep));
        }
        const pieces: { a: number; b: number; pool: number; wa: number; wb: number }[] = [];
        for (let a = 0; a < steps;) {
          let b = a + 1;
          while (b < steps && b - a < PIECE / STEP && pools[b] === pools[a]) b++;
          let wide = 0;
          if (pools[a]) for (let k = a; k <= b; k++) wide = Math.max(wide, shoreGap(mask, floorAt, ...on(k), nx, nz, mask.levels[pools[a]]));
          const last = pieces[pieces.length - 1];
          pieces.push({ a, b, pool: pools[a], wa: wide, wb: wide });
          if (last && last.pool === pools[a]) last.wb = pieces[pieces.length - 1].wa = Math.max(last.wb, wide);
          a = b;
        }
        for (const { a, b, pool, wa, wb } of pieces) {
          if (!pool || wa + wb === 0) continue;
          const point = (k: number, wide: number): number[] => {
            const [x, z] = on(k), [ox, oz] = k === 0 ? from : k === steps ? to : [nx, nz];
            // V západním lomu Střeleckého ostrova je trojúhelník terénu níž
            // než bilineární výška pro chůzi. Protáhneme jen společný roh
            // obou dílů, aby se celý desetimetrový lem neposunul pod schody.
            if (drawnHeightAt && hole && x >= -840 && x < -830 && z >= 530 && z < 540)
              wide = Math.max(wide, shoreGap(mask, drawnHeightAt, x, z, ox, oz, mask.levels[pool]));
            const w = wide && wide + HIDDEN;
            return [x, z, x + ox * w, z + oz * w];
          };
          const p = point(a, wa), q = point(b, wb);
          emit([p[0], p[1], q[0], q[1], q[2], q[3], p[2], p[3]], pool);
        }
      }
    });
  }
}

/** nejhlubší místo lemu pro chodce (m); hlouběji dno neklesne, plave se až v řece podle masky */
export const WADE_DEPTH = 0.6;

/** cesta ponořená víc než takto (m) je chyba hrubého terénu pod zdí, ne chodník u vody */
const SUNK = 0.4;
/** volný okraj mezi hladinou a cestou (m) */
const KERB = 0.4;
/** přesah hladiny pod líc domu (m), aby mezi vodou a zdí nezůstala spára */
const UNDER_WALL = 0.2;

export type ShoreWay = {
  p: ArrayLike<number>; w: number;
  id?: number; t?: string;
};

/** Obvody domů na břehu jako „cesty“ pro `trim`: hladina končí u zdi. Mlýny a jiné stavby stojící ve vodě zůstanou, jak jsou. */
export const houseEdges = (houses: Iterable<{ p: ArrayLike<number> }>, inRiver: (x: number, z: number) => boolean): { p: number[]; w: number }[] =>
  [...houses].flatMap(({ p }) => {
    for (let i = 0; i < p.length; i += 2) if (inRiver(p[i], p[i + 1])) return [];
    return [{ p: [...Array.from(p), p[0], p[1]], w: -2 * (KERB + UNDER_WALL) }];
  });

// Libeňské cesty rovnoběžné s břehem, u kterých šikmý roh lemu
// ustupoval i před terénem mimo chodník. Ostatní břehy mají původní ořez.
const LIBEN_BANK_PATHS = new Set([814008600, 767683129, 713301802]);
type ShoreLimits = [number, number];
const SHORE_SIDES = [[0, 6], [2, 4]] as const;

/** U šikmého rohu protni oba paprsky návodní hranou přilehlého chodníku.
 * Polorovina platí jen uvnitř jedné úsečky, na koncích a u křížení
 * použije trim původní ořez. */
function libenCornerLimits(q: number[], ax: number, az: number, dx: number, dz: number, edge: number): ShoreLimits | undefined {
  const ex = q[2] - q[0], ez = q[3] - q[1], length = Math.hypot(ex, ez);
  const u = (x: number, z: number) => (x * ex + z * ez) / length;
  if (Math.max(Math.abs(u(q[6] - q[0], q[7] - q[1])), Math.abs(u(q[4] - q[2], q[5] - q[3]))) < 0.75) return;
  const span = Math.hypot(dx, dz);
  if (!span) return;
  const offset = (j: number) => (dx * (q[j + 1] - az) - dz * (q[j] - ax)) / span;
  const side = Math.sign(offset(0));
  for (const j of [0, 2, 4, 6]) {
    const s = ((q[j] - ax) * dx + (q[j + 1] - az) * dz) / span;
    if (s < 0 || s > span || (j < 4 && side * offset(j) < edge)) return;
  }
  const limits: ShoreLimits = [Infinity, Infinity];
  for (const [i, [a, b]] of SHORE_SIDES.entries()) {
    const inner = side * offset(a), outer = side * offset(b);
    if (outer < edge) limits[i] = Math.hypot(q[b] - q[a], q[b + 1] - q[a + 1]) * (inner - edge) / (inner - outer);
  }
  return limits;
}

/** strana buňky a okraj, o který díl zasahuje do sousedních (nejširší cesta), stačí tak jediný dotaz na bod (m) */
const CELL = 16, MARGIN = 8;

/**
 * Hotové díly lemu: kde se brodí a kde lem ustoupí cestám. Hrubý terén klesá pod hladinu místy i pod chodníkem u vody;
 * cesty zná hra až s dlaždicí, teprve pak se tam lem zkrátí (`trim`).
 */
export class ShoreWater {
  private readonly parts: { q: number[]; pool: number; source?: number[]; limits?: ShoreLimits }[] = [];
  private readonly cells = new Map<number, number[]>();
  private key(x: number, z: number): number { return (Math.floor(x / CELL) + 32768) * 65536 + Math.floor(z / CELL) + 32768; }

  /** přidá díl a vrátí jeho číslo */
  add(q: number[], pool: number): number {
    const id = this.parts.push({ q, pool }) - 1, xs = [q[0], q[2], q[4], q[6]], zs = [q[1], q[3], q[5], q[7]], cell = (v: number) => Math.floor(v / CELL);
    for (let i = cell(Math.min(...xs) - MARGIN); i <= cell(Math.max(...xs) + MARGIN); i++) for (let j = cell(Math.min(...zs) - MARGIN); j <= cell(Math.max(...zs) + MARGIN); j++) {
      const key = this.key(i * CELL, j * CELL), list = this.cells.get(key);
      if (list) list.push(id); else this.cells.set(key, [id]);
    }
    return id;
  }

  /** zasahuje lem do obdélníku dlaždice? */
  near({ minX, minZ, maxX, maxZ }: { minX: number; minZ: number; maxX: number; maxZ: number }): boolean {
    for (let x = minX; x <= maxX; x += CELL) for (let z = minZ; z <= maxZ; z += CELL) if (this.cells.has(this.key(x, z))) return true;
    return false;
  }

  quad(id: number): readonly number[] { return this.parts[id].q; }

  /** úsek řeky, jehož hladina v bodě leží mimo masku, jinak 0 */
  readonly pool = (x: number, z: number): number => {
    for (const id of this.cells.get(this.key(x, z)) ?? []) if (pointInRing(x, z, this.parts[id].q)) return this.parts[id].pool;
    return 0;
  };

  /** Zkrátí lem před cestami, které leží na terénu pod hladinou; vrátí čísla změněných dílů. */
  trim(ways: Iterable<ShoreWay>, floorAt: (x: number, z: number) => number, levels: ArrayLike<number>,
    keepAt?: (x: number, z: number) => boolean, stairDeckAt?: (x: number, z: number, id: number) => number | null): number[] {
    const limits = new Map<number, ShoreLimits>();
    for (const { p, w, id: wayId, t } of ways) {
      const r = w / 2 + KERB;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
        for (let k = 0; k <= steps; k++) {
          const x = p[i] + dx * k / steps, z = p[i + 1] + dz * k / steps, near = this.cells.get(this.key(x, z));
          let deck: number | null | undefined;
          if (near) for (const id of near) {
            // Kandidáty měříme na původním dílu. Poslední dlaždice tak
            // nečte hranu ani ochranné body posunuté předchozím ořezem.
            const part = this.parts[id], { pool } = part, q = part.source ?? part.q;
            const level = levels[pool];
            const ex = q[2] - q[0], ez = q[3] - q[1], len = Math.hypot(ex, ez);
            const s = ((x - q[0]) * ex + (z - q[1]) * ez) / len;
            if (s < -r || s > len + r) continue;
            // ven z vody je strana vnější hrany dílu
            const mx = (q[4] + q[6] - q[0] - q[2]) / 2, mz = (q[5] + q[7] - q[1] - q[3]) / 2, side = Math.sign(ex * mz - ez * mx) || 1;
            const d = side * (ex * (z - q[1]) - ez * (x - q[0])) / len, edge = Math.max(0, d - r);
            if (d < -r || edge >= Math.max(Math.hypot(q[4] - q[2], q[5] - q[3]), Math.hypot(q[6] - q[0], q[7] - q[1]))) continue;
            // u zdi, před níž terén chybí, lem zůstane až u paty
            if (keepAt?.(q[0], q[1]) || keepAt?.(q[2], q[3]) || keepAt?.(q[4], q[5]) || keepAt?.(q[6], q[7])) continue;
            // Samostatná deska nad hladinou chrání schody sama. Pro stupně
            // pod hladinou dál platí ochrana schodů osazených do břehu.
            if (t === 'steps' && wayId !== undefined) {
              if (deck === undefined) deck = stairDeckAt?.(x, z, wayId) ?? null;
              if (deck !== null && deck > level) continue;
            }
            const nx = -side * ez / len, nz = side * ex / len;
            // cesta nad hladinou lemu nevadí, kryje ho terén
            const floor = floorAt(x, z);
            if (floor >= level && floorAt(x - nx * (d - edge), z - nz * (d - edge)) >= level) continue;
            // hluboko pod hladinou by po cestě zbyla suchá jáma se stěnou vody; tam voda cestu zakryje (dům ne)
            if (w > 0 && floor < level - SUNK) continue;
            const legacy: ShoreLimits = [edge, edge];
            const next = wayId !== undefined && LIBEN_BANK_PATHS.has(wayId)
              ? libenCornerLimits(q, p[i], p[i + 1], dx, dz, r) ?? legacy : legacy;
            const prev = limits.get(id);
            limits.set(id, prev ? [Math.min(prev[0], next[0]), Math.min(prev[1], next[1])] : next);
          }
        }
      }
    }
    const changed: number[] = [];
    for (const [id, requested] of limits) {
      const part = this.parts[id], q = part.source ?? part.q;
      const prev = part.limits ?? [Infinity, Infinity];
      if (requested[0] >= prev[0] && requested[1] >= prev[1]) continue;
      // Široký lem před Křižovnickým náměstím přechází přes celou zeď. Všechny čtyři rohy leží mimo její pás.
      if (keepAt?.((q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4)) continue;
      let cut = false;
      for (const [i, [a, b]] of SHORE_SIDES.entries()) {
        const limit = requested[i];
        if (limit >= prev[i]) continue;
        const wide = Math.hypot(q[b] - q[a], q[b + 1] - q[a + 1]);
        if (wide <= limit + 1e-6) continue;
        part.source ??= q.slice();
        part.q[b] = part.source[a] + (part.source[b] - part.source[a]) * limit / wide;
        part.q[b + 1] = part.source[a + 1] + (part.source[b + 1] - part.source[a + 1]) * limit / wide;
        cut = true;
      }
      if (cut) {
        part.limits = [Math.min(prev[0], requested[0]), Math.min(prev[1], requested[1])];
        changed.push(id);
      }
    }
    return changed;
  }
}
