// Opěrný systém katedrály sv. Víta: polohy pilířů podle částí OSM (docs/ultra-hrad.md, #1411). V OSM má každý opěrák
// čtyři části: vnější pilíř, klín k vnitřnímu, vnitřní pilíř a klín ke zdi. Rámec viz castlePlan.ts.
import type { TowerSite } from '../landmarkRules';
import type { P2 } from './castlePlan';

/** opěrák: pata oblouku na zdi hlavní lodi, střed vnitřního a vnějšího pilíře */
export interface Pier { wall: P2; inner: P2; outer: P2; choir: boolean }

const row = (list: readonly (readonly [u: number, inner: number, outer: number])[], wall: number): Pier[] =>
  list.map(([u, i, o]) => ({ wall: [u, wall], inner: [u, i], outer: [u, o], choir: u > 27 }));
export const PIERS: readonly Pier[] = [
  ...row([[-18.55, -28.3, -32.9], [-11.35, -28.1, -32.8], [-4.5, -28.1, -32.7], [3.15, -28.5, -33.2], [36.65, -30, -34.6], [44.25, -29.8, -34.4], [51.4, -29.6, -34.3], [58.3, -29.1, -33.4], [65.5, -27.4, -30.9]], -19.3),
  ...row([[-18.55, 3.2, 7.6], [-11.55, 3.2, 7.6], [36, 3.6, 8.9], [43.3, 4.2, 10], [50.4, 3.6, 8.6], [58.2, 2.1, 6.7], [65.7, 1.3, 5.1]], -7.8),
  { wall: [69.1, -9], inner: [73.7, -0.5], outer: [76.1, 3.9], choir: true },
  { wall: [71.1, -11.6], inner: [79.7, -7.9], outer: [83.2, -6.5], choir: true },
  { wall: [71.5, -14.7], inner: [80, -17.6], outer: [83.6, -18.8], choir: true },
  { wall: [69.3, -17.7], inner: [74.3, -25.7], outer: [76.4, -29.2], choir: true },
];

/** Vlastní model místo částí OSM, výšky od 66 m nad hladinou. */
export const BUTTRESS_SITE: TowerSite = {
  key: 'vitusButtress', name: 'Katedrála svatého Víta, Václava a Vojtěcha', c: [-1483.285, -373.045], a: -0.36, w: 115, d: 48, datum: 66, noProxy: true,
  ids: [
    901093470, 901093471, 901093472, 901093473, 901093474, 901093475, 901093476, 901093477, 901093478, 901093479, 901093480, 901093481,
    895259329, 895259330, 895259331, 895259332, 901190401, 901190402, 901190403, 901190404, 901190405, 901190406, 901190407, 901190408,
    ...Array.from({ length: 56 }, (_, i) => 901132774 + i),
  ],
};
/** střed rámce BUTTRESS_SITE v u, v */
export const BUTTRESS_CENTER: P2 = [22, -11];
