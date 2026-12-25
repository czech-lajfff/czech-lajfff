// Rozmístění a dělení diváků (C2b #65): čistá logika pro `attractions/crowd.ts` (testy v tests/unit/crowd.test.ts).
//
// Dav se dělí do buněk mřížky (`CROWD_CELL` m). Buňka má obalovou kouli (frustum culling po skupinách) a úroveň
// podle 3D vzdálenosti kamery s hysterezí (`LOD_DIST.crowd`): 0 = všichni, 1 = řídnutí (z dálky má divák pár
// pixelů, stačí část), 2 = skrytá. Členové buňky jsou zamíchaní, takže řídnutí bere náhodný vzorek, ne jeden okraj.
// Nejbližší diváci se předávají animovanému vykreslovači postav, další v okolí mají posed geometrii LOD1 (`selectLive`).
import { STATE } from './rig';

/** místo diváka: [x, y, z, natočení, stav?]; u sezení je y výška sedáku, jinak země */
export type CrowdSpot = readonly number[];

/**
 * Pózy místa nad rámec stavů z `STATE`: pravá ruka drží skleničku nebo prskavku, obě ruce telefon zvednutý k fotce, dvojice
 * se drží za ruce (`HAND_L` svou levou, `HAND_R` pravou). Co znamenají, je v `attractions/crowd.ts`.
 */
export const CROWD_POSE = { GLASS: 40, SPARKLER: 41, PHONE: 42, HAND_L: 43, HAND_R: 44 } as const;

/** hrana buňky mřížky (m) */
export const CROWD_CELL = 32;
/** podíl zobrazených diváků buňky podle úrovně (0 blízko, 1 řídnutí, 2 skrytá) */
export const CROWD_KEEP: readonly number[] = [1, 0.45, 0];
/** výška obalu postavy nad počátkem (m, nejvyšší dospělý ~1,95 m) */
const FIGURE_TOP = 2;
/**
 * obalová koule jedné postavy pro culling po postavách: střed `y` m nad počátkem, poloměr `r` (hlava ~1,95 m,
 * ramena a ruce ±0,5 m, sedící nohy vpřed ~0,6 m u počátku)
 */
export const FIGURE_SPHERE = { y: 1, r: 1.2 } as const;

/** rovina frustumu: n · p + constant ≥ 0 uvnitř (THREE.Plane) */
export interface FrustumPlane { normal: { x: number; y: number; z: number }; constant: number }

/** poloha koule vůči frustumu: −1 celá mimo, 0 protíná okraj, 1 celá uvnitř */
export function sphereInFrustum(planes: readonly FrustumPlane[], x: number, y: number, z: number, r: number): -1 | 0 | 1 {
  let inside: -1 | 0 | 1 = 1;
  for (let k = 0; k < planes.length; k++) {
    const pl = planes[k], n = pl.normal;
    const d = n.x * x + n.y * y + n.z * z + pl.constant;
    if (d < -r) return -1;
    if (d < r) inside = 0;
  }
  return inside;
}

export interface CrowdCell {
  /** střed obalové koule */
  x: number; y: number; z: number;
  /** poloměr obalové koule (všechny postavy buňky celé uvnitř) */
  r: number;
  /** indexy míst v zamíchaném pořadí (řídnutí bere prvních `shownCount`) */
  members: number[];
}

/** rozdělí místa do buněk mřížky; pořadí buněk i členů je deterministické pro daný `rnd` */
export function crowdCells(spots: readonly CrowdSpot[], rnd: () => number, cell = CROWD_CELL): CrowdCell[] {
  // číselný klíč buňky (mřížka ±32 768 buněk); pořadí buněk podle prvního místa
  const byKey = new Map<number, number[]>();
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const key = (Math.floor(s[0] / cell) + 32768) * 65536 + Math.floor(s[2] / cell) + 32768;
    const a = byKey.get(key);
    if (a) a.push(i); else byKey.set(key, [i]);
  }
  const out: CrowdCell[] = [];
  for (const members of byKey.values()) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < members.length; k++) {
      const s = spots[members[k]], x = s[0], y = s[1], z = s[2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y + FIGURE_TOP > y1) y1 = y + FIGURE_TOP;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    // Fisher–Yates
    for (let k = members.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1)), t = members[k];
      members[k] = members[j]; members[j] = t;
    }
    // ramena a ruce přesahují místo o ~0,5 m, sedící o délku stehen
    const pad = 0.8;
    out.push({
      x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2,
      r: Math.hypot((x1 - x0) / 2 + pad, (y1 - y0) / 2, (z1 - z0) / 2 + pad),
      members,
    });
  }
  return out;
}

/** počet zobrazených členů buňky s `n` členy na úrovni `level` */
export function shownCount(n: number, level: number): number {
  const keep = level < CROWD_KEEP.length ? CROWD_KEEP[level] : 0;
  return keep >= 1 ? n : Math.ceil(n * keep);
}

/** vzdálenost kamery od obalové koule buňky (0 uvnitř) */
export function cellDistance(c: CrowdCell, x: number, y: number, z: number): number {
  return Math.max(0, Math.hypot(c.x - x, c.y - y, c.z - z) - c.r);
}

/** póza místa: explicitní stav z místa, jinak stání nebo s podílem `clap` statické tleskání */
export function spotState(s: CrowdSpot, clap: number, rnd: () => number): number {
  const st = s[4];
  if (st !== undefined) return st;
  return rnd() < clap ? STATE.CLAP : STATE.STAND;
}

/**
 * Výběr nejbližších diváků pro vyšší úroveň (živí animovaní, posed LOD1): vstup pod `rIn`, odchod nad `rOut`,
 * nejvýš `max` nejbližších.
 */
export interface LiveConfig { rIn: number; rOut: number; max: number }
/**
 * Živí (animovaní v `game.people`, LOD0–2 se stínem): nejbližších 20 do 18 m. Strop LOD0 postav (24 nejbližších,
 * `PEOPLE_LOD.maxLod0`) sdílí s chodci C2a; za ním kreslí `game.people` LOD1, takže víc živých nemá smysl.
 */
export const CROWD_LIVE: LiveConfig = { rIn: 18, rOut: 22, max: 20 };
/** V Ultra má podrobnou podobu do 10 m každý (`ULTRA_CROWD.closeMax`), v hustém davu jich je víc než 20. */
export const CROWD_LIVE_ULTRA: LiveConfig = { rIn: 18, rOut: 22, max: 48 };
/**
 * Pořadí živých v Ultra: místa dostanou nejdřív všichni do `near` m (i za zády), pak lidé v záběru
 * s rezervou `margin` na každou stranu a teprve co zbude, lidé mimo záběr. Kdo už živý je, platí za viděného o
 * `keep` dál, aby se při otáčení nestřídali. `fade` = překryv při výměně (s).
 */
export const CROWD_ULTRA = { near: 4, margin: 20 * Math.PI / 180, keep: 6 * Math.PI / 180, fade: 0.4 } as const;
/**
 * Bližší statická úroveň v Ultra (LOD0, do 800 trojúhelníků): mezi živými a 45 m, jen v zorném poli. Strop počtu
 * je pro plné náměstí, na Karlově mostě je do 45 m v záběru asi 70 lidí.
 */
export const CROWD_NEAR: LiveConfig = { rIn: 45, rOut: 48, max: 140 };
/**
 * Mezistupeň: statická póza z geometrie LOD1 (C1a, ~200 trojúhelníků, stejná jako animovaný LOD1) místo statické
 * úrovně 48 trojúhelníků, jen v zorném poli. Strop počtu drží Silvestr pod stropem trojúhelníků
 * (`tests/e2e/budget.mjs`, ≤ 380k): navíc ~145 trojúhelníků na postavu, 150 postav ≈ +22k.
 */
export const CROWD_MID: LiveConfig = { rIn: 45, rOut: 50, max: 150 };
/** Mezistupeň v Ultra: za bližší úrovní ještě až 400 lidí do 120 m (`max` počítá i bližší úroveň, je v něm obsažená). */
export const CROWD_MID_ULTRA: LiveConfig = { rIn: 120, rOut: 126, max: CROWD_NEAR.max + 400 };
/**
 * Úsporný dav (`CrowdOpts.thrifty`, start a cíl maratonu): do 20 m je v záběru každý jako běžný chodec, nejbližší živí
 * a ostatní v mezistupni; dál a za zády jen statická úroveň. Pět živých drží nejhustší pohled pod 8 000
 * trojúhelníky (`marathonCrowd.test.ts`). Bez mezistupně (`fewerVariants`) je živých víc.
 */
export const CROWD_THRIFTY = { live: { rIn: 20.5, rOut: 22, max: 5 }, liveOnly: { rIn: 20.5, rOut: 22, max: 16 }, mid: { rIn: 20.5, rOut: 22, max: 40 } } as const;

/**
 * Výběr živých v Ultra (`CROWD_ULTRA`): nejbližší, pak v záběru, pak ostatní. `aside` = o kolik radiánů je divák mimo záběr.
 */
export function selectLiveInView(ids: ArrayLike<number>, dist: ArrayLike<number>, aside: ArrayLike<number>, current: ReadonlySet<number>, cfg: LiveConfig = CROWD_LIVE_ULTRA, margin: number = CROWD_ULTRA.margin): Set<number> {
  // pořadí skupin se zapíše do vzdálenosti, uvnitř skupiny má dosud vybraný náskok jako v `selectLive`
  const step = cfg.rOut * 4, near: number[] = [], nearDist: number[] = [];
  for (let k = 0; k < ids.length; k++) {
    const has = current.has(ids[k]), d = dist[k];
    if (d > (has ? cfg.rOut : cfg.rIn)) continue;
    const group = d < CROWD_ULTRA.near + (has ? 1 : 0) ? 0 : aside[k] <= margin + (has ? CROWD_ULTRA.keep : 0) ? 1 : 2;
    near.push(ids[k]); nearDist.push(d + group * step - (has ? cfg.rOut - cfg.rIn : 0));
  }
  const order = near.map((_, k) => k).sort((a, b) => nearDist[a] - nearDist[b] || (current.has(near[b]) ? 1 : 0) - (current.has(near[a]) ? 1 : 0));
  return new Set(order.slice(0, cfg.max).map((k) => near[k]));
}

/** o kolik radiánů je bod mimo záběr (0 = uvnitř); `x`, `y`, `z` v soustavě kamery, `tanX`, `tanY` = tangenty polovičních úhlů */
export function outsideView(x: number, y: number, z: number, tanX: number, tanY: number): number {
  return Math.max(0, Math.atan2(Math.abs(x), -z) - Math.atan(tanX), Math.atan2(Math.abs(y), -z) - Math.atan(tanY));
}

/**
 * Nová množina vybraných diváků (živí nebo mezistupeň). `ids`/`dist` = kandidáti (místa v okolí kamery a jejich 3D
 * vzdálenost), `current` = dosavadní výběr. Hystereze je ve vzdálenosti: vybraný zůstává do `rOut` a v pořadí se
 * počítá o `rOut − rIn` blíž, nový kandidát musí být pod `rIn`. Při zaplnění tak nový vytlačí vybraného jen tehdy,
 * když je blíž o víc než hysterezi (kamera vejde do davu: nejbližší jsou vždy vybraní, na hranici nic nebliká).
 */
export function selectLive(ids: ArrayLike<number>, dist: ArrayLike<number>, current: ReadonlySet<number>, cfg: LiveConfig = CROWD_LIVE): Set<number> {
  const hyst = cfg.rOut - cfg.rIn;
  // [id, pořadová vzdálenost, 1 = dosud vybraný (při shodě má přednost)]
  const cand: [number, number, number][] = [];
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k], d = dist[k];
    if (current.has(id)) { if (d <= cfg.rOut) cand.push([id, d - hyst, 1]); } else if (d <= cfg.rIn) cand.push([id, d, 0]);
  }
  if (cand.length > cfg.max) cand.sort((a, b) => a[1] - b[1] || b[2] - a[2]);
  const out = new Set<number>();
  for (let k = 0; k < cand.length && out.size < cfg.max; k++) out.add(cand[k][0]);
  return out;
}
