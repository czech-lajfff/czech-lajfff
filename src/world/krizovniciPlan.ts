// Kostel sv. Františka z Assisi u křižovníků: rozměry společné všem úrovním. +z k portálu, y = 0 dlažba u průčelí.
// Půdorys, výšky říms, tamburu a lucerny z IPR 3D (list Praha 7-1), členění průčelí z kolmé fotografie. Kupole je oválná.
export type XZ = [number, number];
export type P3 = [number, number, number];

/** světová výška dlažby před průčelím (DMR 5G) */
export const STREET = 6.5;
/** líc průčelí a poloviční šířka jeho rovné části, líc boků, konec zkosení */
export const FRONT = 17.15, HALF = 8.4, SIDE = 12.25, BEND = 13.75;
export const Y = { door: 0.87, base: 1.4, plinth: 4, socle: 4.7, neck: 12.8, capital: 13.5, frieze: 14, bed: 14.85, cornice: 16.45, attic: 19.7, apex: 20.35 };

/** prohnuté nároží mezi průčelím a bokem: úseky zleva doprava při pohledu zvenku na pravou stranu */
export const CORNER: XZ[] = (() => {
  const dx = SIDE - HALF, dz = BEND - FRONT, l = Math.hypot(dx, dz), u: XZ = [dx / l, dz / l], n: XZ = [-u[1], u[0]];
  return ([[0, 0], [0.95, 0.27], [1.75, 0.42], [l - 1.75, 0.42], [l - 0.95, 0.27], [l, 0]] as const).map(([t, s]): XZ => [HALF + u[0] * t - n[0] * s, FRONT + u[1] * t - n[1] * s]);
})();
const mirrored = CORNER.map(([x, z]): XZ => [-x, z]).reverse();
/** obvod stěn; stěna i vede z bodu i do i + 1, zvenku zleva doprava: levé nároží (0–4), průčelí (5), pravé nároží (6–10), boky a závěr */
export const BODY: XZ[] = [...mirrored, ...CORNER, [SIDE, -7.4], [8.6, -7.4], [8.6, -11.3], [10, -11.3], [10, -17.6], [-5.6, -17.6], [-5.6, -15.2], [-9.6, -15.2], [-9.6, -7.4], [-SIDE, -7.4]];
/** poslední stěna z kamene; dál jsou omítané boky (na jejich začátku a konci kamenný pilíř) */
export const STONE_WALLS = 11;
/** kam až po bocích běží hlavní římsa */
export const CORNICE_END = { right: -4.9, left: -7.3 };
export const CORNICE_OUT = 1.05;
/** šířka přerušení římsy kolem velkého okna */
export const BREAK = 2.2;

/** pilastry průčelí: od, do, vyložení (zrcadlí se) */
export const PILASTERS: [number, number, number][] = [[7.15, HALF, 0.17], [3.7, 4.92, 0.24], [3.05, 3.7, 0.13], [2.66, 3.05, 0.06]];
/** osy výklenků v průčelí a jejich rozměr */
export const SIDE_BAY = 5.98;
export const NICHE = { y: 7.95, w: 0.95, h: 2.65 };
export const GRILLE = { y: 4.1, w: 1, h: 2 }, PANEL = { y: 6.55, w: 1, h: 0.8 }, SMALL = { y: 11.1, w: 0.52, h: 1.05 }, RELIEF = { y: 11.05, w: 0.96, h: 1.15 };
export const GREAT = { y: 13.9, w: 2, h: 3.15, rise: 0.32 }, DOOR = { w: 2, h: 3.7, rise: 0.5 };
/** okna omítaných boků: hranaté dole, stlačený segment v pásu atiky (odhad, bok je zastavěný) */
export const SIDE_WINDOWS: { z: number; y: number; w: number; h: number; rise: number }[] = [{ z: 8.6, y: 7.2, w: 1.9, h: 4.6, rise: 0.38 }, { z: 1.4, y: 7.2, w: 1.9, h: 4.6, rise: 0.38 }, { z: 8.6, y: 17.1, w: 1.5, h: 1.1, rise: 0.28 }, { z: 1.4, y: 17.1, w: 1.5, h: 1.1, rise: 0.28 }];

/** kupole: střed, poloměr napříč a protažení podél hlavní osy; okna v násobcích 45°, dvojice sloupů mezi nimi */
export const DOME = { z: 2.95, r: 8.25, k: 1.1, wall: 0.925, shell: 0.965, foot: 21.3, base: 23.75, column: 23.95, neck: 28.05, capital: 28.5, bed: 28.95, eave: 29.8, spring: 29.95, top: 37.9 };
export const DRUM_WINDOW = { y: 23.95, w: 2, h: 3.95, rise: 0.42 };
/** úhly sloupů a pilastrů od osy dvojice */
export const PAIR = 0.07, FLANK = 0.158, COLUMN_R = 0.33;
/** poloměr báně ve výšce y (v násobku r) */
export const shell = (y: number): number => DOME.shell * Math.sqrt(Math.max(0, 1 - ((y - DOME.spring) / 8.31) ** 2));
export const LANTERN = { r: 0.215, foot: 37.8, sill: 38.35, wall: 40.95, eave: 41.4, cap: 43.15, iron: 43.95, ball: 44.2, top: 45.65 };
export const CAP: XZ[] = [[0.262, 41.4], [0.255, 41.55], [0.232, 42], [0.182, 42.5], [0.105, 42.88], [0.03, 43.15]];

/** střecha: plášť od okapu k tamburu a valba nad závěrem (mnohoúhelníky zvenku proti směru hodin) */
const EAVE = 19.5, RIDGE: P3 = [0, 23.5, -5.8], END: P3 = [0, 22.6, -11.4];
export const BACK_ROOF: P3[][] = [
  [[-9.7, EAVE, -15.2], [-9.7, EAVE, -7.4], RIDGE, END], [[-5.6, EAVE, -15.2], [-9.7, EAVE, -15.2], END], [[-5.6, EAVE, -17.7], [-5.6, EAVE, -15.2], END], [[10.1, EAVE, -17.7], [-5.6, EAVE, -17.7], END],
  [[10.1, EAVE, -11.3], [10.1, EAVE, -17.7], END], [[8.7, EAVE, -11.3], [10.1, EAVE, -11.3], END], [[8.7, EAVE, -7.4], [8.7, EAVE, -11.3], END, RIDGE], [[-9.7, EAVE, -7.4], [8.7, EAVE, -7.4], RIDGE],
];
/** okapní bod v úhlu a od osy kupole a horní bod u tamburu; plášť mezi nimi má n dílů */
export function mainRoof(n: number): { low: P3; high: P3 }[] {
  const front = BODY.slice(0, 13).concat([[-SIDE, -7.4]]);
  return Array.from({ length: n }, (_, i) => {
    const a = i / n * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a), r = DOME.r * 0.97;
    let t = Infinity;
    for (let j = 0; j < front.length; j++) {
      const [ax, az] = front[j], [bx, bz] = front[(j + 1) % front.length], ex = bx - ax, ez = bz - az, d = dx * ez - dz * ex; if (Math.abs(d) < 1e-9) continue;
      const pz = az - DOME.z, s = (ax * ez - pz * ex) / d, u = (ax * dz - pz * dx) / d; if (s > 0 && u >= -1e-6 && u <= 1 + 1e-6) t = Math.min(t, s);
    }
    const q = r / Math.hypot(dx, dz / DOME.k);
    return { low: [dx * t, EAVE, DOME.z + dz * t] as P3, high: [dx * Math.min(q, t), DOME.foot, DOME.z + dz * Math.min(q, t)] as P3 };
  });
}
/** sochy andělů na atice: x, z, natočení */
export const ANGELS: [number, number, number][] = [[-11.5, 13.85, -0.62], [-7.75, 16.6, -0.12], [0, 16.35, 0], [7.75, 16.6, 0.12], [11.5, 13.85, 0.62]];
/** kamenné kašny po stranách schodiště */
export const FOUNTAINS = { x: 6.15, w: 1.45, h: 2.05, d: 0.62 };
export const STAIR = { half: 3.7, depth: 3.1, landing: 1.35, n: 5 };
