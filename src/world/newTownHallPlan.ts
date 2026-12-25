// Novoměstská radnice: společné rozměry běžného i podrobného modelu. Půdorys z OSM, střechy podle 3D modelu IPR Praha
// (list Praha 7-2), svislé členění z fotografií (docs/ultra-pamatky-2.md). Rámec v ose věže: +z k jihu na Karlovo náměstí,
// +x k východu do Vodičkovy; křídlo má vlastní rámec stočený o WING.yaw, x od věže záporné, z ven z průčelí.
export type XZ = [number, number];

/** věž: poloviční rozměry líce zdi */
export const TOWER = { x: 5.55, z: 5.4 };
/** výšky věže nad patou (m) */
export const Y = {
  plinth: 2.3, bands: [5.2, 11, 18.1, 28.2], walk: 38.1, rail: 39.2, arch: 41.2, eaves: 41.8, kink: 44.2, ridge: 53.5, crest: 56,
  lantern: 54.1, lanternTop: 57.5, onion: 60.5, neck: 61.2, ball: 65.2, top: 67.8,
  console: 36.9, turretTop: 42.1, turretOnion: 44.6, turretBall: 46.7, turretVane: 48.2,
};
/** ochoz vyložený před líc a nárožní věžičky */
export const GALLERY = { x: 6.05, z: 5.9, arches: 8 };
export const TURRETS: XZ[] = [[6, 5.85], [-6, 5.85], [-6, -5.85], [6, -5.85]];
export const TURRET_R = 0.92;
/** zlom střechy (osmiúhelník) a hřeben podél x */
export const KINK: XZ[] = [[4.1, -2], [4.1, 2], [2, 4.2], [-2, 4.2], [-4.1, 2], [-4.1, -2], [-2, -4.2], [2, -4.2]];
export const RIDGE = { x: 2.3, z: 0.2 };
export const LANTERN_R = 1.3;

/** stěny věže: rámec s +z ven, místní x doprava */
export const FACES = [
  { x: 0, z: TOWER.z, yaw: 0, w: 2 * TOWER.x, side: 'S' },
  { x: TOWER.x, z: 0, yaw: Math.PI / 2, w: 2 * TOWER.z, side: 'E' },
  { x: 0, z: -TOWER.z, yaw: Math.PI, w: 2 * TOWER.x, side: 'N' },
  { x: -TOWER.x, z: 0, yaw: -Math.PI / 2, w: 2 * TOWER.z, side: 'W' },
] as const;
/** zvonové okno, na všech stranách */
export const BELFRY = { y: 30.4, spring: 34, apex: 35.6, w: 1.9 };
/** ostatní okna věže: [osa, parapet, výška, šířka]; `grille` bílá mříž */
export interface TowerWindow { u: number; y: number; h: number; w: number; grille?: boolean; hood?: boolean }
export const TOWER_WINDOWS: Record<'S' | 'E' | 'N' | 'W', TowerWindow[]> = {
  S: [
    { u: 0, y: 20.2, h: 2, w: 1.15, hood: true }, { u: -1.75, y: 13.7, h: 2, w: 1.1, hood: true }, { u: 1.75, y: 13.7, h: 2, w: 1.1, hood: true },
    { u: -1.75, y: 6.7, h: 2.35, w: 1.1, grille: true, hood: true }, { u: 1.75, y: 6.7, h: 2.35, w: 1.1, grille: true, hood: true },
    { u: -1.75, y: 2.8, h: 1.2, w: 0.85 }, { u: 1.75, y: 2.8, h: 1.2, w: 0.85 },
  ],
  E: [
    { u: 0, y: 20.2, h: 2, w: 1.05 }, { u: 0, y: 13.7, h: 2, w: 1.05, hood: true },
    { u: -1.3, y: 6.7, h: 2.35, w: 1.1, grille: true, hood: true }, { u: 1.5, y: 6.7, h: 2.35, w: 1.1, grille: true, hood: true },
  ],
  N: [],
  W: [{ u: 0.95, y: 20.2, h: 2, w: 1.15, hood: true }, { u: 1.1, y: 13.4, h: 2, w: 1.1 }],
};
/** lomený vstup do věže z Vodičkovy u severního nároží */
export const PORTAL = { u: 3.45, w: 2.3, hs: 2.5, apex: 4.3 };

/** jižní křídlo: počátek u nároží věže, natočení průčelí a půdorys v jeho rámci */
export const WING = {
  x: -5.5, z: 0, yaw: 0.139, len: 22, plan: [[-22, 0], [0, 0], [1.9, -14.3], [-23.3, -14.35]] as XZ[],
  ledge: 10.9, eaves: 15.4, ridge: 27.7, ridgeZ: -6.27,
  /** dvorní strana: okap střechy, nižší stříška nad patrem a hloubka horní stěny */
  back: 15, yardEaves: 11.6, yardRoof: 12.5, yardZ: -13.3,
};
export const wingPoint = (x: number, z: number): XZ => {
  const c = Math.cos(WING.yaw), s = Math.sin(WING.yaw);
  return [WING.x + x * c + z * s, WING.z - x * s + z * c];
};
/** tři stupňovité štíty průčelí: osy, polovina šířky, žlab mezi nimi a vrchol */
export const GABLES = { at: [-3.67, -11, -18.33], half: 3.67, valley: 15.9, roof: 25, top: 26, finial: 27.1, steps: 6 };
/** obrys stupňovitého štítu od žlabu: pravá polovina od okraje k vrcholu a zpět vlevo */
export function steps(half: number, y0: number, y1: number, n: number, cap = 0.4): XZ[] {
  const right: XZ[] = [], w = (half - cap) / n, h = (y1 - y0) / (n + 0.6);
  for (let i = 0; i < n; i++) right.push([half - i * w, i ? y0 + i * h : y0], [half - i * w, y0 + (i + 1) * h]);
  right.push([cap, y0 + n * h], [cap, y1]);
  return [...right, ...right.map(([x, y]): XZ => [-x, y]).reverse()];
}
/** západní štít nad celou hloubkou křídla */
export const WEST = { top: 29.4, finial: 30.5, steps: 9 };
export const ATTIC = { u: [-2.25, 0, 2.25], y: 11.7, h: 2.1, w: 0.95 };
/** patro: trojdílná renesanční okna, přízemí mřížovaná okna a portál */
export const UPPER = { u: [-2.8, -8.2, -13.8, -19.2], y: 6.05, h: 3.35, w: 2.4 };
export const LOWER: { u: number; w: number }[] = [{ u: -2.7, w: 1.35 }, { u: -6.9, w: 1.35 }, { u: -18.1, w: 1.35 }, { u: -19.9, w: 1.35 }];
export const LOWER_Y = { y: 2, h: 2.45 };
export const DOOR = { u: -11.7, w: 2.1, hs: 2.75, columns: 1.95, order: 4.3, top: 5.3 };
/** nádvorní stěna, osy od východu (v rámci otočeném zády): okna patra, vstupy */
export const YARD = { windows: [-5.6, -10.5, -15, -19], y: 6.3, h: 2.65, w: 1.7, door: { u: -9.2, w: 2.1, hs: 2.4 }, gate: { u: -19.2, w: 3.2, hs: 2.2 }, small: { u: -15, y: 1.5, h: 1.55, w: 0.95 } };

/** lomený oblouk nad středem 0: od pravé paty přes vrchol k levé */
export function pointed(w: number, hs: number, apex: number, seg: number): XZ[] {
  const a = w / 2, k = apex - hs, c = (k * k - a * a) / (2 * a), R = a + c, top = Math.acos(c / R), out: XZ[] = [];
  for (let i = 0; i <= seg; i++) { const f = top * i / seg; out.push([R * Math.cos(f) - c, hs + R * Math.sin(f)]); }
  return [...out, ...out.slice(0, seg).reverse().map(([x, y]): XZ => [-x, y])];
}
