// Existing-wall shopfronts: local windows around one POI or a continuous street frontage when footfall permits it.
import { shopOpening, residentialDoorOpening, type WallRect, bayCount, DOOR_GROUP, doorAxisInGroup, MIN_PORTAL_WALL, snapFacade, WINDOW, type wallRuns } from './facade';
import type { ArcadeSpan } from './arcades';

export const SHOP_WALL = 0, SHOP_WINDOW = 1, SHOP_ENTRANCE = 2, SHOP_PIER = 3;
export const SHOP_HOME = SHOP_WALL; // Kód 0 označuje domovní portál pouze u souvislého parteru.
export const SHOP_BLOCKED = SHOP_PIER; // Hodnota 3 nově označuje vyhrazený průchod nebo podloubí.
export const SHOP_MAX_BAYS = 8;
/** provozovna patří k průčelí, od jehož roviny leží nejvýš tak daleko (m); bod v mapě bývá uprostřed domu */
export const SHOP_OWNER_REACH = 14;
/** o kolik smí bod ležet za koncem průčelí, na které nedosáhne žádná bližší provozovna (m) */
export const SHOP_END_REACH = 8;
/** Provozovna každého pole průčelí: pořadí nejbližší v `shops`, −1 = žádná. Určuje vnitřek i ceduli, aby okno, dveře a nápis patřily k sobě. */
export function bayOwners(len: number, shops: readonly { u: number; off: number }[]): number[] {
  const count = Math.min(SHOP_MAX_BAYS, bayCount(len)), bay = len / count;
  const pick = (beyond: number): number[] => Array.from({ length: count }, (_, i) => {
    let best = -1, cost = Infinity;
    shops.forEach((s, k) => {
      if (s.off >= SHOP_OWNER_REACH || s.u <= -beyond || s.u >= len + beyond) return;
      const c = Math.abs(s.u - (i + 0.5) * bay) + 0.5 * s.off;
      if (c < cost) { cost = c; best = k; }
    });
    return best;
  });
  const own = pick(1);
  // u zalomeného domu leží bod provozovny i kus za koncem její zdi; bez náhrady by výloha neměla ceduli ani svůj vnitřek
  return own[0] < 0 ? pick(SHOP_END_REACH) : own;
}
export interface ShopSpan { from: number; to: number }
export interface ShopSection extends ShopSpan { kind: 0 | 1 | 2 | 3 }

export function planShopFront(
  length: number, pois: readonly number[],
  { covered = [], fullFrontage = false }: {
    cornerStart?: boolean; cornerEnd?: boolean; covered?: readonly ShopSpan[]; fullFrontage?: boolean;
  } = {},
): ShopSection[] {
  const len = snapFacade(length);
  if (len < MIN_PORTAL_WALL) return [{ from: 0, to: length, kind: SHOP_WALL }];
  const count = Math.min(SHOP_MAX_BAYS, bayCount(len)), bay = len / count;
  const cells: ShopSection[] = Array.from({ length: count }, (_, i) => ({
    from: i * bay, to: i + 1 === count ? length : (i + 1) * bay, kind: fullFrontage ? SHOP_WINDOW : SHOP_WALL,
  }));
  // Zaokrouhlení os pro shader nemění fyzický konec hrany.
  const blocked = cells.map((s) => covered.some((c) => s.from < c.to && s.to > c.from));
  blocked.forEach((value, i) => { if (value) cells[i].kind = SHOP_BLOCKED; });
  if (fullFrontage) {
    // Obchodní vstupy mají přednost v poli svého POI.
    for (const u of pois) {
      if (u < 0 || u > length) continue;
      const index = Math.min(count - 1, Math.floor(u / bay));
      if (!blocked[index]) cells[index].kind = SHOP_ENTRANCE;
    }
    for (let first = 0; first < count; first += DOOR_GROUP) {
      const door = first + doorAxisInGroup(Math.min(DOOR_GROUP, count - first));
      if (blocked[door]) continue;
      if (cells[door].kind === SHOP_ENTRANCE) {
        if (count < 3) continue;
        const free = cells.map((cell, index) => ({ cell, index }))
          .filter(({ cell }) => cell.kind === SHOP_WINDOW)
          .sort((a, b) => Math.abs(a.index - door) - Math.abs(b.index - door) || a.index - b.index)[0];
        if (free) free.cell.kind = SHOP_HOME;
      } else cells[door].kind = SHOP_HOME;
    }
    return cells;
  }
  let previous = -Infinity;
  for (const u of [...pois].sort((a, b) => a - b)) {
    if (u < 0 || u > length || u - previous < 0.5) continue;
    previous = u;
    const i = Math.min(count - 1, Math.floor(u / bay));
    if (blocked[i]) continue; // osa v ústí průchodu se nepřesouvá na jinou stranu
    const left = i - 1, right = i + 1;
    const candidates = u < (i + 0.5) * bay ? [i, left, right] : [i, right, left];
    const door = candidates.find((j) => cells[j]?.kind === SHOP_WALL && !blocked[j]);
    if (door !== undefined) cells[door].kind = SHOP_ENTRANCE;
  }
  // Aktivní parter nemá slepá pole; rezervované průchody zůstávají nedotčené.
  if (pois.length) cells.forEach((section, i) => {
    if (!blocked[i] && section.kind === SHOP_WALL) section.kind = SHOP_WINDOW;
  });
  return cells;
}

// aFac.z: finite positive Float32 above 2^31; 5 cm length steps (12 bits), 2 bits × 8 cells, plus a full-frontage flag.
// The vertex shader unpacks the length and forwards the mask without interpolation; roofs use lower values.
export const SHOP_PACK_MIN = 2 ** 31, SHOP_PACK_TAG = 0x4f000000;
/** Flag bit reserved outside the length and eight 2-bit section values. */
export const SHOP_PACK_FULL_FLAG = 0x10000000;
export const SHOP_PACK_RESIDENTIAL_FLAG = 0x20000000;
const float = new Float32Array(1), bits = new Uint32Array(float.buffer);

export function packShopFront(length: number, cells: readonly Pick<ShopSection, 'kind'>[], fullFrontage = false, residential = false): number {
  const q = Math.round(length * 20);
  if (q < MIN_PORTAL_WALL * 20 || q > 0xfff) return snapFacade(length);
  let mask = 0;
  cells.forEach(({ kind }, i) => { mask |= kind << (2 * i); });
  const flag = residential ? SHOP_PACK_RESIDENTIAL_FLAG : fullFrontage ? SHOP_PACK_FULL_FLAG : 0;
  bits[0] = SHOP_PACK_TAG + flag + (mask << 12) + q;
  return float[0];
}

/** U Saských schodů zakrývá horní část ramene druhé pole obytného průčelí. */
export function saskaStairFront(id: number, edge: number, length: number): number | undefined {
  if (id !== 27799468 || edge !== 1 || bayCount(snapFacade(length)) !== 2) return;
  return packShopFront(length, [{ kind: SHOP_WINDOW }, { kind: SHOP_BLOCKED }], false, true);
}

/** Inspect the rendered-plan marker; the shader keeps this flag outside the section bits. */
export function isFullShopPlan(packed: number): boolean {
  float[0] = packed;
  return ((bits[0] - SHOP_PACK_TAG) & SHOP_PACK_FULL_FLAG) !== 0;
}

/** Pro tabulky čísel čteme přesně pole předaná shaderu, včetně prázdných polí a pilířů. */
export function shopFrontOpenings(packed: number, windowsOnly = false): WallRect[] {
  if (packed < SHOP_PACK_MIN) return [];
  const kinds = shopPlanKinds(packed);
  float[0] = packed;
  const data = bits[0] - SHOP_PACK_TAG, len = (data & 0xfff) * 0.05, bay = len / kinds.length;
  if ((data & SHOP_PACK_RESIDENTIAL_FLAG) !== 0) {
    return kinds.flatMap((kind, i) => {
      const u = (i + 0.5) * bay;
      if (kind === SHOP_WINDOW) return [{ u0: u - WINDOW.trimHalf, u1: u + WINDOW.trimHalf, y0: WINDOW.trimSill, y1: WINDOW.trimTop }];
      return !windowsOnly && kind === SHOP_HOME ? [residentialDoorOpening(u)] : [];
    });
  }
  const full = (data & SHOP_PACK_FULL_FLAG) !== 0;
  return kinds.flatMap((kind, i) => kind === SHOP_WINDOW || (!windowsOnly && (kind === SHOP_ENTRANCE || (full && kind === SHOP_HOME)))
    ? [full && kind === SHOP_HOME ? residentialDoorOpening((i + 0.5) * bay) : shopOpening((i + 0.5) * bay, bay, kind === SHOP_ENTRANCE, full, i === 0 || i === kinds.length - 1)] : []);
}

/** Section values encoded in geometry; also used by browser tests of built frontages. */
export function shopPlanKinds(packed: number): number[] {
  float[0] = packed;
  const data = bits[0] - SHOP_PACK_TAG, len = (data & 0xfff) * 0.05;
  const count = Math.min(SHOP_MAX_BAYS, bayCount(len));
  return Array.from({ length: count }, (_, i) => (data >>> (12 + 2 * i)) & 3);
}

/** Poloha POI promítnutá na úsečku (v metrech). */
export function projectShopPoint(u: number, v: number, dx: number, dz: number): number {
  const len = Math.hypot(dx, dz);
  return len ? Math.max(0, Math.min(len, (u * dx + v * dz) / len)) : 0;
}

/** Přiřazení POI k navazujícím hranám jednoho wallRun; podloubí patří zadní, ne uliční stěně. */
export function shopFrontsForRing(
  ring: ArrayLike<number>, runs: ReturnType<typeof wallRuns>,
  points: ReadonlyMap<number, readonly number[]>, arcades: readonly ArcadeSpan[],
  passages: readonly { edge: number; t0: number; t1: number }[],
  fullRuns: ReadonlySet<number> = new Set(),
  passageOpenings: Readonly<Record<number, readonly (readonly [number, number])[]>> = {},
): { walls: Map<number, number>; backs: Map<ArcadeSpan, number> } {
  const walls = new Map<number, number>(), backs = new Map<ArcadeSpan, number>();
  // Skutečný otvor může být širší nebo šikmý oproti odhadu kolem osy cesty.
  const allPassages = [...passages, ...Object.entries(passageOpenings).flatMap(([edge, spans]) =>
    spans.map(([t0, t1]) => ({ edge: Number(edge), t0, t1 })))];
  const runAt = (edge: number) => {
    const n = ring.length / 2;
    while (runs.start[edge] > 0) edge = (edge + n - 1) % n;
    return edge;
  };
  const pointsByRun = new Map<number, number[]>();
  for (const [edge, local] of points) {
    const root = runAt(edge);
    const all = pointsByRun.get(root) ?? [];
    for (const u of local) {
      if (!arcades.some(a => a.edge === edge && u >= a.t0 && u <= a.t1)) all.push(runs.start[edge] + u);
    }
    if (all.length) pointsByRun.set(root, all);
  }
  for (const a of arcades) {
    const local = points.get(a.edge)?.filter(u => u >= a.t0 && u <= a.t1).map(u => u - a.t0);
    if (!local?.length) continue;
    const len = a.t1 - a.t0;
    const covered = allPassages.filter(p => p.edge === a.edge)
      .map(p => ({ from: p.t0 - a.t0, to: p.t1 - a.t0 }));
    backs.set(a, packShopFront(len, planShopFront(len, local, { cornerStart: false, cornerEnd: false, covered })));
  }
  const roots = new Set([...pointsByRun.keys(), ...fullRuns]);
  for (const root of roots) {
    const positions = pointsByRun.get(root) ?? [];
    const len = runs.len[root], covered = [...arcades, ...allPassages].filter(a => runAt(a.edge) === root)
      .map(a => ({ from: runs.start[a.edge] + a.t0, to: runs.start[a.edge] + a.t1 }));
    const full = fullRuns.has(root);
    const packed = packShopFront(len, planShopFront(len, positions, { covered, fullFrontage: full }), full);
    const n = ring.length / 2;
    for (let e = root; ; ) {
      walls.set(e, packed);
      e = (e + 1) % n;
      if (runs.start[e] === 0 || e === root) break;
    }
  }
  return { walls, backs };
}
