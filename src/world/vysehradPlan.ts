// Kostel sv. Petra a Pavla na Vyšehradě: společné rozměry běžného modelu (vysehradChurch.ts) a Ultra (ultra/landmarks/vysehrad.ts).
//
// Rámec landmarkRules.vysehradChurch: +x k závěru (východ), +z k jihu, y od paty. Obrysy hmot, okapy a hřebeny jsou z 3D modelu
// IPR (hrany střech, zdi jsou o přesah okapu uvnitř), členění a výšky otvorů z fotografií průčelí a jižní strany
// (docs/ultra-pamatky-2.md). Průčelí s věžemi přestavěl Josef Mocker († 1899), dokončil František Mikš (1903).
export type XZ = [number, number];

/** osa lodi */
export const AXIS = 0.42;
/** středy věží (z) a jejich společné x, poloviční rozměry těla */
export const TOWERS_Z = [-7.45, 8.3] as const, TOWER_X = -22.95, HX = 3.7, HZ = 3.4;
/** líc průčelí lodi mezi věžemi a líc věží */
export const FRONT = -26.4, TOWER_FRONT = TOWER_X - HX;

/** výšky průčelí */
export const Y = { plinth: 1, string1: 10.9, naveString: 8.5, string2: 17.95, string3: 28.7, cornice: 36.3, top: 37.3, drum: 40.3, lower: 46.9, upper: 51.4, tip: 55.4, cross: 58 } as const;
/** stupně opěráků: horní hrana, vyložení před líc a šířka */
export const STEPS: [number, number, number][] = [[6.1, 1.5, 1.3], [11.6, 1.2, 1.22], [19, 0.85, 1.12], [25.9, 0.5, 1]];
/** štít průčelí: výška paty šikmé hrany, vrchol a poloviční šířka */
export const GABLE = { foot: 20.9, top: 28.4, half: 4.48, finial: 30.9 } as const;

/** otvor: šířka, výška po vrchol, práh */
export interface Lancet { w: number; h: number; y: number }
export const OPEN = {
  main: { w: 2.1, h: 6.1, y: 0.3 }, side: { w: 1.65, h: 5.1, y: 0.3 }, window: { w: 2.85, h: 6.9, y: 9.5 },
  slitLow: { w: 0.72, h: 2.4, y: 7.75 }, slitHigh: { w: 0.72, h: 3.1, y: 13.1 }, blind: { w: 1.15, h: 8.2, y: 18.9 }, slit: { w: 0.5, h: 4.4, y: 20.3 },
  bell: { w: 1.15, h: 5.5, y: 29.4 }, aisle: { w: 2.05, h: 6.4, y: 2.7 }, choir: { w: 1.75, h: 11.6, y: 3 }, end: { w: 0.8, h: 4.6, y: 4.2 },
} as const satisfies Record<string, Lancet>;
/** rozevření ostění portálů do stran */
export const SPLAY = { main: 1.5, side: 1.1 } as const;
/** osy oken jižní lodi; severní nejsou na fotografiích vidět, drží stejný rozestup */
export const AISLE_WINDOWS = [-11.6, -5.7, 0.2, 6.1, 11.9];
export const NORTH_WINDOWS = [-11.6, -5.7, 0.2, 6.1, 17];

/** okapy lodi a závěru (proti směru hodin při pohledu shora: jih, závěr, sever) */
export const EAVES: XZ[] = [[FRONT + 0.5, 5.64], [23.33, 5.64], [26.57, 2.5], [26.48, -2.13], [23.29, -5.33], [FRONT + 0.5, -5.33]];
/** zdi lodi a závěru, půl metru pod okapem */
export const WALLS: XZ[] = [[FRONT + 0.5, 5.2], [23.15, 5.2], [26.13, 2.32], [26.05, -1.95], [23.11, -4.89], [FRONT + 0.5, -4.89]];
export const NAVE = { eave: 18.6, ridge: 28.1, end: 22, z: 0.16 } as const;
/** boční lodě: strana, hrana okapu, u zdi lodi, začátek a konec, výšky; za východní zdí vystupuje šikmá atika */
export const AISLES = [
  { side: 1, z: 14.38, in: 5.4, x0: -19.35, x1: 16.42, eave: 11.1, top: 18.3 },
  { side: -1, z: -13.8, in: -5.1, x0: -19.5, x1: 19.9, eave: 11.4, top: 18.3 },
] as const;
/** přístavky po stranách věží (kámen průčelí): vnější hrana, x, okap a horní hrana u věže */
export const ANNEX = [{ side: 1, z: 14.6, in: 11.7, x0: -25.6, x1: -19.35 }, { side: -1, z: -13.85, in: -10.85, x0: -25.6, x1: -19.5 }] as const;
export const ANNEX_Y = { eave: 14.3, top: 16.3 } as const;
/** schodišťová přístavba severní lodi */
export const STAIR: XZ[] = [[10.6, -13.4], [10.6, -15.28], [11.6, -16.28], [13.28, -16.28], [14.27, -15.28], [14.27, -13.4]];
/** sanktusník na hřebeni závěru */
export const FLECHE = { x: 23.05, z: 0.25, r: 1, foot: 25.6, lantern: 30.4, roof: 32.6, tip: 38.7, cross: 41.8 } as const;
/** vikýřky střechy lodi: osy na obou stranách, výška na střeše */
export const DORMERS = [-12, -1, 10], DORMER_Y = 20.6;
/** výklenky štítu se sochami: osa, pata a výška */
export const NICHES: [number, number, number][] = [[-3.2, 18.6, 2.7], [-1.62, 19.9, 4.2], [0, 20.4, 5.3], [1.62, 19.9, 4.2], [3.2, 18.6, 2.7]];

/** výška střechy lodi nad bodem z */
export const roofY = (z: number): number => { const e = z > NAVE.z ? EAVES[0][1] : EAVES[5][1]; return NAVE.eave + (NAVE.ridge - NAVE.eave) * (e - z) / (e - NAVE.z); };
