// Trávníky, které v mapových podkladech chybí a areál by bez nich stál na holé zemi. Worker je doplní před malbou země;
// data dlaždic zůstávají beze změny. Hřiště, cesty a voda se malují až přes trávu (`AREA_ORDER` v groundPaint.ts).
import { beachPoint } from '../attractions/riverBeachSite';
import type { AreaRec, TileData } from '../data/types';
import { BROAD } from './treeKinds';

const outline = (corners: [number, number][]) => Float32Array.from(corners.flatMap(([u, v]) => { const { x, z } = beachPoint(u, v); return [x, z]; }));

/** Louka Žlutých lázní mezi řekou a nábřežím; obrys je odhad podle břehu a plochy hřiště. */
const LAWNS: readonly AreaRec[] = [
  { id: -1123, k: 'grass', p: outline([[-24, -26], [240, -26], [240, 24], [198, 30], [160, 30], [96, 36], [2, 36], [-18, 28]]) },
];

/**
 * Svahy zářezů u ústí Strahovského tunelu, na Smíchově i s holou strání nad ústím: v OSM tam není žádná plocha a holá zem vypadala
 * jako dlažba nebo písek. Obrysy jsou odhad podle sklonu terénu, silnice, cesty a domy se kreslí přes ně.
 */
export const CUT_SLOPES: readonly AreaRec[] = [
  // Malovanka: zářez před ústím, svah pod Parléřovou a pás vedle vozovek dál na sever
  { id: -4701, k: 'grass', p: Float32Array.of(-2914, 28, -2896, 16, -2838, 16, -2836, 108, -2914, 108) },
  { id: -4702, k: 'grass', p: Float32Array.of(-2845, -12, -2815, -40, -2796, -40, -2796, -14, -2818, 0, -2840, 0) },
  { id: -4703, k: 'grass', p: Float32Array.of(-2908, -112, -2886, -112, -2886, -60, -2894, -40, -2894, -22, -2912, -22, -2906, -60) },
  // Smíchov: jižní ústí
  { id: -8111, k: 'grass', p: Float32Array.of(-1764, 1598, -1700, 1605, -1650, 1588, -1638, 1572, -1628, 1580, -1600, 1610, -1600, 1674, -1666, 1676, -1764, 1672) },
];

/** Doplní trávníky zasahující do obdélníku; opakované volání nad stejným polem nic nepřidá. */
export function addLawns(areas: AreaRec[], x0 = -Infinity, z0 = -Infinity, size = Infinity): void {
  for (const lawn of [...LAWNS, ...CUT_SLOPES]) {
    if (areas.some(a => a.id === lawn.id)) continue;
    const xs = lawn.p.filter((_, i) => i % 2 === 0), zs = lawn.p.filter((_, i) => i % 2 === 1);
    if (Math.max(...xs) < x0 || Math.max(...zs) < z0 || Math.min(...xs) > x0 + size || Math.min(...zs) > z0 + size) continue;
    areas.push(lawn);
  }
}

/** Stromy areálu, které v mapě chybí: stromořadí u cesty a jednotlivé stromy na břehu podle plánu areálu; druh a výška jsou odhad. */
const TREES: readonly [u: number, v: number, height: number][] = [
  ...[10, 22, 36].map((u): [number, number, number] => [u, 29, 8]),
  ...[67, 76, 85, 112, 121, 130, 139, 148].map((u, i): [number, number, number] => [u, 38, 10 + i % 3 * 1.5]),
  [80, 25.5, 9], [116, 24, 8], [150, 4, 12], [159, 12, 10], [168, 3, 13], [177, 14, 11], [185, 5, 12], [193, 17, 10], [237, 8, 12], [236, 20, 11],
];

/** Doplní stromy ležící v dlaždici před jejím osázením; data dlaždice na disku se nemění. */
export function addLawnTrees(t: Pick<TileData, 'trees' | 'treeInfo'>, x0: number, z0: number, size: number): void {
  const at = TREES.map(([u, v, h]) => ({ ...beachPoint(u, v), h })).filter(({ x, z }) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size);
  if (!at.length) return;
  t.trees = Float32Array.from([...t.trees, ...at.flatMap(p => [p.x, p.z])]);
  t.treeInfo = Float32Array.from([...t.treeInfo, ...at.flatMap(p => [BROAD, p.h])]);
}
