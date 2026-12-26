// Portikus Ústavu šlechtičen na náměstí U Svatého Jiří. Obrys a výška střechy podle OSM,
// členění podle fotografie Diega Delsa, Wikimedia Commons, CC BY-SA 4.0 (docs/ultra-hrad.md, č. 12).
// Průměry sloupů, výšky hlavic a barvy jsou odhad. Rámec Hradu, osa x podél šikmé zdi.
import { porticoCrest } from './porticoCrest';
import type { CastlePart, P2, Slab, Slope } from './castlePlan';

export const PORTICO = 629914929, PORTICO_BACK = 507340296;
const angle = Math.atan2(9, -6), c = Math.cos(angle), s = Math.sin(angle);
const at = (x: number, d: number): P2 => [144.5 + x * c - d * s, 27 + x * s + d * c];
const edge = (r: number, n = 16) => Array.from({ length: n + 1 }, (_, i) => at(r * Math.cos(i * Math.PI / n), r * Math.sin(i * Math.PI / n)));
const back = 1.22; // líc úzké zdi 507340296 před diagonálou paláce
const under = 76.4, eave = 77.8, ground = 67;
const cream = '#eee3cc', stone = '#bfb39f', copper = '#729787';
const square = (x: number, d: number, r: number) => [at(x - r, d - r), at(x + r, d - r), at(x + r, d + r), at(x - r, d + r)];
const axes = [-1, 1].flatMap(k => [[k * 0.62, 4.8], [k * 4.51, 1.78], [k * 4.22, 2.66]]);
const fields = [-3.1, 0, 3.1];
const jamb = 0.09, panelDepth = 0.12;
export const porticoBack = () => [
  at(-5.4, -0.1), at(-5.4, back),
  ...fields.flatMap(x => [
    at(x - 1.12, back), at(x - 1.12, back + jamb), at(x - 0.92, back + jamb), at(x - 0.92, back + panelDepth),
    at(x + 0.92, back + panelDepth), at(x + 0.92, back + jamb), at(x + 1.12, back + jamb), at(x + 1.12, back),
  ]),
  at(5.4, back), at(5.4, -0.1),
];
export const porticoSolids = () => ({
  ground, under, eave, deck: edge(5.48), posts: axes.map(([x, d]) => square(x, d, 0.44)),
});

export function portico(): CastlePart {
  const { deck, posts } = porticoSolids();
  const slabs: Slab[] = [
    { pts: [at(-5.4, -0.1), at(5.4, -0.1), at(5.4, back), at(-5.4, back)], y0: ground, y1: under, color: '#ac9c84' },
    { pts: deck, y0: under + 0.17, y1: eave - 0.24, color: cream, shape: 'rim' },
    { pts: edge(5.61), y0: eave - 0.24, y1: eave, color: stone },
    { pts: edge(5.55), y0: under, y1: under + 0.17, color: stone },
  ];
  const plates = porticoCrest(at(0, 0), angle);
  axes.forEach(([x, d], i) => {
    const shaft = Array.from({ length: 16 }, (_, j) => at(x + 0.32 * Math.cos(j * Math.PI / 8), d + 0.32 * Math.sin(j * Math.PI / 8)));
    slabs.push({ pts: posts[i], y0: ground, y1: 70, color: stone },
      { pts: shaft, y0: 70, y1: under - 0.47, color: cream, shape: 'rim' },
      { pts: square(x, d, 0.42), y0: under - 0.47, y1: under, color: cream });
    // Obě voluty mírně vytočené k nárožím hlavice. Oko je jen o odstín tmavší než kámen.
    for (const sign of [-1, 1]) {
      const turn = angle - sign * 0.26;
      for (const [r, z1, color] of [[0.185, 0.06, '#ebdfc9'], [0.105, 0.087, '#d3c6b0']] as const) {
        const pts = Array.from({ length: 12 }, (_, j): P2 => [r * Math.cos(j * Math.PI / 6), under - 0.24 + r * Math.sin(j * Math.PI / 6)]);
        plates.push({ c: at(x + sign * 0.34, d + 0.42), a: turn, pts, z1, color });
      }
    }
  });
  slabs.push({ pts: edge(5.69), y0: eave - 0.16, y1: eave + 0.04, color: copper, shape: 'rim' });
  const slopes: Slope[] = [{ eave: edge(5.64).map(([u, v]) => [u, v, eave]), ridge: [[144.5, 27, 79.6]], color: copper, tile: false, copper: true }];
  // Boční pole a tmavé dveře před šikmou stěnou paláce.

  for (const x of fields) {
    const panel = (pts: P2[], z1: number, color: string) => plates.push({ c: at(x, 0), a: angle, pts, z1: back + z1, color });
    panel([[-1.12, ground], [1.12, ground], [1.12, 73.7], [0, 74.4], [-1.12, 73.7]], jamb, stone);
    panel([[-0.92, ground], [0.92, ground], [0.92, 73.42], [-0.92, 73.42]], panelDepth, x ? '#cabeaa' : '#513c2b');
  }
  return { walls: [], slopes, blocks: [], slabs, plates, far: { walls: [], slopes: [] } };
}

// Malý obrys portiku se do vzdálených bloků nedostane. Dálkový díl proto nese Ústav.
export function farPortico(): CastlePart['far'] {
  const rim = edge(5.61, 6).reverse();
  return {
    walls: [
      { p: rim, low: under, top: eave, front: 0, color: cream },
      { p: [at(-5.4, back), at(5.4, back)], low: ground, top: under, front: 0, color: stone },
      ...axes.map(([x, d]) => ({ p: [at(x - 0.36, d), at(x + 0.36, d)], low: ground, top: under, front: 0 as const, color: cream })),
    ],
    slopes: [{ ridge: [[144.5, 27, 79.6]], color: copper, tile: false, copper: true, eave: rim.map(([u, v]) => [u, v, eave]) }],
  };
}
