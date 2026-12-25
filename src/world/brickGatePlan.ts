// Cihelná (Chotkova) brána na Vyšehradě a sousední hradba: rozměry společné běžnému modelu, Ultra, kolizím i terénu.
// Rámec: +x ven z pevnosti po ose průjezdu, z podél hradby k východu, y = 0 vozovka u vnějšího portálu. Osa, půdorys a líc
// hradby jsou z OSM, svislé členění z fotografií. Výšky koruny jsou odhad z DMR 5G, který svislé zdi rozmazává do svahu.
import type { TerrainData } from '../data/types';

export const GATE_AT: { c: [number, number]; a: number; datum: number } = { c: [-152.85, 2471.9], a: -1.314, datum: 30.8 };
export const GATE = {
  /** vnitřní a vnější líc tělesa, poloviční šířka zvýšeného tělesa a celku s křídly */
  xi: -10.05, xo: 9.6, hz: 7.95, wing: 14.3,
  /** výšky: podlaha u vnitřního líce, horní plocha, vršek křídel */
  floorIn: 2, deck: 10.6, wingTop: 7.35,
  /** průjezd: šířka, výška nad podlahou uvnitř a venku */
  arch: { w: 3, crownIn: 3.9, crownOut: 6.2 },
  /** průchody pro pěší: osa, šířka, výška */
  door: { z: 3.65, w: 1.3, hIn: 2.15, hOut: 2.75 },
  /** okna vnitřního líce nad podlahou */
  upper: { z: [-4.8, 0, 4.8], w: 2.2, sill: 5.15, crown: 7.35 },
  lower: { z: [-6.15, 6.15], w: 1.05, sill: 0.65, top: 2.3 }, wingWindow: -10.2,
  spouts: [-7, -2.4, 2.4, 7],
  /** vnější portál: poloviční šířka, výklenek v hradbě, pilastry [od, do], hlavice, římsa, nástavec */
  portal: { half: 6, notch: 6.9, pilasters: [[1.75, 2.85], [4.75, 5.95]] as [number, number][], plinth: 1.5, cap: 7.3, cornice: 8.9, corniceTop: 9.5, attic: 11.3 },
} as const;

/** líc hradby v patě kordonu [z, x] od západního nároží k východnímu */
export const WALL_LINE: readonly (readonly [number, number])[] = [[-95.4, 12.2], [-45.5, 12.1], [-9.5, 11.45], [8, 11.2], [101.6, 8.6]];
export const WALL = { batter: 1.5, band: [4.2, 4.95] as [number, number], cordon: 10.35, parapet: 11.6, crest: 10.3, foot: -3.5, flat: 8, slope: 14, slopeY: 8.2 } as const;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function wallX(z: number): number {
  const L = WALL_LINE;
  let i = 0;
  while (i < L.length - 2 && L[i + 1][0] < z) i++;
  return lerp(L[i][1], L[i + 1][1], (z - L[i][0]) / (L[i + 1][0] - L[i][0]));
}
/** podlaha průjezdu a průchodů */
export const gateFloor = (x: number): number => lerp(GATE.floorIn, 0, Math.max(0, Math.min(1, (x - GATE.xi) / (GATE.xo - GATE.xi))));
/** osa cesty na koruně hradby */
export const crestPath = (z: number): number => 5.9 - 0.033 * z;
export const CREST_WALK = 255297799;

/** svah koruny vedle tělesa brány: v hloubce x klesá ke křídlům */
const bank = (x: number): number => (x >= -2 ? GATE.deck - 0.05 : lerp(GATE.deck - 0.05, GATE.wingTop - 0.05, Math.min(1, (-2 - x) / (-2 - GATE.xi))));
export const BANK_END = 18;
/** Pochozí koruna nad sníženým terénem (m nad patou), mimo ni nic. */
export function crestAt(x: number, z: number): number | undefined {
  if (z < WALL_LINE[0][0] || z > WALL_LINE[WALL_LINE.length - 1][0]) return undefined;
  const s = wallX(z) - x, az = Math.abs(z);
  if (s < 0.2) return undefined;
  const strip = s <= WALL.flat ? WALL.crest : lerp(WALL.crest, WALL.slopeY, (s - WALL.flat) / (WALL.slope - WALL.flat));
  if (az <= GATE.hz) return x >= GATE.xi ? GATE.deck : undefined;
  if (az < BANK_END) {
    if (x < GATE.xi) return undefined;
    // od boku tělesa ke koruně hradby plynule
    const t = Math.max(0, (az - GATE.wing) / (BANK_END - GATE.wing));
    return lerp(bank(x), s <= WALL.slope ? strip : lerp(WALL.slopeY, z < 0 ? 4.9 : 7, Math.min(1, (s - WALL.slope) / 7.5)), t);
  }
  return s <= WALL.slope ? strip : undefined;
}

/** Pás hradby a tělesa brány bez náhodné výsadby (souřadnice světa): stromy by prorůstaly zdí i průjezdem. */
export function onBrickRampart(wx: number, wz: number): boolean {
  if (wx < -250 || wx > -45 || wz < 2425 || wz > 2500) return false;
  const c = Math.cos(GATE_AT.a), s = Math.sin(GATE_AT.a), dx = wx - GATE_AT.c[0], dz = wz - GATE_AT.c[1], x = dx * c + dz * s, z = dz * c - dx * s;
  if (z < WALL_LINE[0][0] - 3 || z > WALL_LINE[WALL_LINE.length - 1][0] + 3) return false;
  const d = wallX(z) - x;
  return d > -5 && (d < WALL.slope || (Math.abs(z) < BANK_END && x > GATE.xi - 3));
}

/** Uzly výškové mřížky pod modelem a u paty hradby [x, z, nejvyšší výška nad počátkem]. Bez snížení by svah z DMR zasypal
 *  průjezd i zeď; horní plochy nad nimi kreslí model. */
export const TERRAIN_NODES: readonly (readonly [number, number, number])[] = [
  [-220, 2440, 31.2], [-210, 2440, 30.6], [-200, 2440, 30.4], [-190, 2440, 30.4], [-200, 2450, 30.9], [-190, 2450, 30.6],
  [-180, 2450, 30.9], [-170, 2450, 30.8], [-160, 2450, 30.6], [-170, 2460, 31.2],
  [-160, 2460, 30.6], [-150, 2460, 30.55], [-140, 2460, 30.2],
  [-160, 2470, 31.4], [-150, 2470, 31.4], [-140, 2470, 31.4], [-160, 2480, 32.5], [-150, 2480, 32.2], [-150, 2490, 33.4], [-170, 2480, 33.8],
  [-130, 2460, 29.6], [-120, 2460, 29], [-130, 2470, 29.9], [-120, 2470, 29.1], [-110, 2470, 28.9], [-100, 2470, 28.4],
  [-90, 2470, 28.2], [-100, 2480, 32], [-90, 2480, 29.6], [-80, 2480, 28.8], [-70, 2480, 28.8], [-60, 2480, 31], [-60, 2490, 33],
];
/** Před vytvořením workeru sníží uzly pod bránou a u paty hradby. */
export function fitBrickGateTerrain(d: TerrainData): void {
  for (const [x, z, y] of TERRAIN_NODES) {
    const ix = Math.round((x - d.x0) / d.cell), iz = Math.round((z - d.z0) / d.cell);
    if (ix < 0 || iz < 0 || ix >= d.nx || iz >= d.nz) continue;
    if (Math.abs(d.x0 + ix * d.cell - x) > 0.01 || Math.abs(d.z0 + iz * d.cell - z) > 0.01) continue;
    const k = iz * d.nx + ix;
    d.heights[k] = Math.min(d.heights[k], y);
  }
}
