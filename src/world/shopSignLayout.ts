// Jediným zdrojem textu je kategorie POI (nikoli jeho jméno). Dlaždice nerozlišují druh zboží u shop=*.
import type { PlacedBuilding } from './buildingGeometry';
import { arcadeOpenings } from './arcades';
import { snapFacade, wallRuns } from './facade';
import { bayOwners } from './shopFrontPlan';
import { ringArea } from '../core/util';
import { isHiddenBuilding } from './landmarkRules';
import { shopDrowned } from './floodWalls';
import { LETNA_CHATEAU } from './letnaSteps';
import { atRichterPortico } from './richterPortico';

export const signKeys = ['interior.shop', 'interior.cafe', 'interior.restaurant', 'interior.pub', 'interior.fast_food',
  'interior.bank', 'interior.pharmacy', 'interior.mall', 'sign.bar', 'sign.foodCourt'] as const;
const kinds: readonly string[] = ['shop', 'cafe', 'restaurant', 'pub', 'fast_food', 'bank', 'pharmacy', 'mall', 'bar', 'food_court'];
export interface ShopSign { x: number; y: number; z: number; nx: number; nz: number; width: number; slot: number; awning: boolean }

// [dolní y, vyložení dole, horní y, vyložení nahoře], vše v metrech od kotvy.
export const SIGN_FACE = [0, 0.12, 0.54, 0.12] as const;
export const AWNING_TOP = [-0.45, 1.15, -0.02, 0.07] as const;
export const AWNING_VALANCE = [-0.62, 1.15, -0.45, 1.15] as const;

/** Plný úsek stěny nejblíž místu `at` (m), kam se vejde tabule; bez takového úseku ten nejdelší. */
function solidPart(len: number, open: readonly [number, number][], at: number): [number, number] {
  const parts: [number, number][] = [];
  let end = 0;
  for (const [a, b] of [...open].sort((p, q) => p[0] - q[0])) { if (a > end) parts.push([end, a]); end = Math.max(end, b); }
  if (end < len) parts.push([end, len]);
  const off = ([a, b]: [number, number]): number => (b - a < 2.4 ? 1e3 - (b - a) : 0) + Math.max(a - at, at - b, 0);
  return parts.sort((p, q) => off(p) - off(q))[0] ?? [0, 0];
}

interface Point { x: number; y: number; z: number }

/** výšky hlavy a trupu nad nohama (m) a šířka ramen, podle nichž se pozná, že štít zakrývá postavu */
const BODY = [1.7, 1.35, 1], SHOULDER = 0.25;

/** Protíná tabule nebo markýza spojnici kamery s hlavou či trupem postavy? `pad` = rezerva kolem obrysu (m). */
export function signCovers(s: ShopSign, eye: Point, feet: Point, pad = 0): boolean {
  // souřadnice štítu: a podél zdi, o ven ze zdi
  const along = (p: Point) => (p.x - s.x) * s.nz - (p.z - s.z) * s.nx, out = (p: Point) => (p.x - s.x) * s.nx + (p.z - s.z) * s.nz;
  const ea = along(eye), eo = out(eye), ey = eye.y - s.y, fa = along(feet), fo = out(feet), fy = feet.y - s.y;
  const flat = Math.hypot(fa - ea, fo - eo) || 1, wa = -(fo - eo) / flat * SHOULDER, wo = (fa - ea) / flat * SHOULDER;
  for (const [y0, d0, y1, d1] of s.awning ? [SIGN_FACE, AWNING_TOP, AWNING_VALANCE] : [SIGN_FACE]) {
    const h = y1 - y0, k = d1 - d0, size = Math.hypot(h, k);
    for (const up of BODY) for (const side of [-1, 1]) {
      const da = fa + wa * side - ea, dO = fo + wo * side - eo, dy = fy + up - ey;
      const den = dO * h - dy * k;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((d0 - eo) * h - (y0 - ey) * k) / den;
      if (t <= 0 || t >= 1 || Math.abs(ea + da * t) > s.width / 2 + pad) continue;
      const v = ((ey + dy * t - y0) * h + (eo + dO * t - d0) * k) / size;
      if (v >= -pad && v <= size + pad) return true;
    }
  }
  return false;
}

/** nejmenší šířka tabule a mezera k sousední ceduli nebo rohu (m) */
const MIN_SIGN = 1.8, GAP = 0.25;

/** Úseky, které nejsou schované za výstupkem sousedního domu; `free` říká, zda je místo před zdí volné. */
function freeParts(from: number, to: number, free: (u: number) => boolean): [number, number][] {
  const out: [number, number][] = [], n = Math.max(1, Math.ceil((to - from) / 0.2));
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const u = from + (to - from) * i / n, ok = free(u);
    if (ok && start < 0) start = u;
    if (start >= 0 && (!ok || i === n)) { const end = ok ? u : from + (to - from) * (i - 1) / n; if (end > start) out.push([start, end]); start = -1; }
  }
  return out;
}

/** Každý podnik má jednu tabuli nad svými poli výlohy (bayOwners), žádné visící tabule před slepou zdí, podloubím nebo nahrazenou památkou. */
export function shopSigns(placed: PlacedBuilding[], occupied: (x: number, z: number, self: number) => boolean, pois?: readonly { x: number; z: number; k: string }[]): ShopSign[] {
  const signs: ShopSign[] = [], known = pois?.filter((q) => kinds.includes(q.k));
  placed.forEach((b, bi) => {
    // Nad původní výlohou zámečku je v modelu otevřená lodžie se schodištěm.
    if (!b.signPois || b.rec.id === LETNA_CHATEAU || isHiddenBuilding(b.rec)) return;
    const p = b.rec.p, side = ringArea(p) > 0 ? 1 : -1, runs = wallRuns(p);
    // podloubí sousední hrany otevírá i kus boční stěny
    const open = b.arcades?.length ? arcadeOpenings(p, b.arcades).spans : undefined;
    for (const [edge, own] of b.signPois) {
      if (b.passage?.opens[0][edge] || b.arcades?.some(a => a.edge === edge)) continue;
      const i = edge * 2, j = (i + 2) % p.length;
      const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
      if (len < 3) continue;
      const nx = side * dz / len, nz = -side * dx / len, start = runs.start[edge], run = snapFacade(runs.len[edge]);
      const at = (q: { x: number; z: number }): number => ((q.x - p[i]) * dx + (q.z - p[i + 1]) * dz) / len;
      const all = known ?? own;
      const owners = bayOwners(run, all.map((q) => ({ u: start + at(q), off: Math.abs((q.x - p[i]) * nx + (q.z - p[i + 1]) * nz) })));
      const bay = run / owners.length, clear = (u: number, d: number): boolean => { const x = p[i] + dx * u / len + nx * d, z = p[i + 1] + dz * u / len + nz * d; return !occupied(x, z, bi) && !atRichterPortico(x, z); };
      for (let first = 0; first < owners.length;) {
        let last = first + 1;
        while (last < owners.length && owners[last] === owners[first]) last++;
        const poi = all[owners[first]], u0 = Math.max(0, first * bay - start), u1 = Math.min(len, last === owners.length ? Infinity : last * bay - start);
        first = last;
        // na jiné hraně téhož průčelí má podnik svou ceduli
        if (!poi || !own.includes(poi) || u1 - u0 < MIN_SIGN + 2 * GAP) continue;
        const u = at(poi), blocked = (open?.get(edge) ?? []).map(([a, c]): [number, number] => [a - u0, c - u0]);
        const [a, c] = solidPart(u1 - u0, blocked, u - u0);
        const [from, to] = solidRange(freeParts(u0 + a, u0 + c, (q) => clear(q, 0.15) && clear(q, 0.6)), u);
        if (to - from < MIN_SIGN + 2 * GAP) continue;
        const width = Math.min(3.35, to - from - 2 * GAP), margin = width / 2 + GAP, mid = Math.max(from + margin, Math.min(to - margin, u));
        const x = p[i] + dx * mid / len, z = p[i + 1] + dz * mid / len, y = (b.streetHeight?.(x, z) ?? b.base) + 3.04;
        // výlohu pod hladinou nahradila zeď, vývěska by visela nad vodou bez obchodu
        if (b.waterAt && b.streetHeight && shopDrowned(x, z, nx, nz, b.streetHeight, b.waterAt, b.bedAt)) continue;
        if (y + 0.6 >= b.top) continue;
        const awning = (poi.k === 'cafe' || poi.k === 'shop') && (b.rec.id + edge) % 3 !== 0 && [-0.5, 0, 0.5].every((k) => clear(mid + k * width, 1.15));
        signs.push({ x, z, y, nx, nz, width, slot: kinds.indexOf(poi.k), awning });
      }
    }
  });
  return signs;
}

/** Úsek nejblíž místu `at`, do kterého se tabule vejde; bez něj prázdný. */
function solidRange(parts: readonly [number, number][], at: number): [number, number] {
  const off = ([a, b]: readonly [number, number]): number => Math.max(a - at, at - b, 0);
  return parts.filter(([a, b]) => b - a >= MIN_SIGN + 2 * GAP).sort((p, q) => off(p) - off(q))[0] ?? [0, 0];
}
