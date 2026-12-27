// Katedrála sv. Víta: lodě, transept, sanktusník a stany kaplí (docs/ultra-hrad.md, #1411).
//
// Výšky a hřebeny jsou odečtené z 3D modelu budov IPR Praha (list Praha 7-1, datový podklad © IPR Praha, CC BY 4.0),
// líce a pole mezi pilíři podle částí OSM. Věže kreslí dál towerModels.ts, opěráky a oblouky části OSM. Rámec viz castlePlan.ts.
import { FRONT, type Block, type CastlePart, type P2, type P3, type Slope, type Wall } from './castlePlan';

const STONE = '#8f8370', PALE = '#8d8679', ROOF = '#66716d', COPPER = '#8fb0a1', COPPER_DARK = '#6c9a86';
/** okap a hřeben hlavní lodi i transeptu */
const EAVE = 110.6, RIDGE = 123.3, LOW = 56;
const at = (y: number, ...p: P2[]): P3[] => p.map(([u, v]) => [u, v, y]);
const roof = (eave: P3[], ridge: P3[], color = ROOF): Slope => ({ eave, ridge, color, tile: false });
const gable = (eave: P3[], top: P3): Slope => ({ eave, ridge: [top], color: STONE, tile: false, gable: true });
const wall = (p: P2[], axes: number[]): Wall => ({ p, top: EAVE, low: LOW, front: FRONT.cathedral, color: STONE, axes });
/** jehlan nad n-úhelníkem: `solid` = kámen bez krytiny */
const spire = ([u, v]: P2, r: number, y0: number, y1: number, n: number, color: string, solid = false): Slope => ({
  eave: Array.from({ length: n + 1 }, (_, i) => {
    const a = Math.PI / n - i * 2 * Math.PI / n;
    return [u + r * Math.cos(a), v + r * Math.sin(a), y0] as P3;
  }),
  ridge: [[u, v, y1]], color, tile: false, ...(solid ? { gable: true as const } : { copper: true as const }),
});

/** kamenné fiály na římse nad opěrnými oblouky; opěrné pilíře mají jehlany už v částech OSM */
const PIERS_N = [-18.6, -11.4, -4.6, 3.2, 36.7, 44.3, 51.4, 58.3, 65.6], PIERS_S = [-18.6, -11.5, 36, 43.3, 50.4, 58.3, 65.6];

/** sanktusník nad křížením: osmiboká lucerna a jehla */
const FLECHE: P2 = [21.5, -13];
/** obálky v rámci castlePlan.ts (výšky světové): lodě, transept, věnec kaplí s opěráky a fiály i v Ultra, zvlášť sanktusník; kolize z OSM fiály nemá */
export const CATHEDRAL_BOXES = [
  { x0: -38.6, x1: 86.4, z0: -38.5, z1: 19.2, top: 126.6 },
  { x0: FLECHE[0] - 2.75, x1: FLECHE[0] + 2.75, z0: FLECHE[1] - 2.75, z1: FLECHE[1] + 2.75, top: 148.9 },
];
const drum = (n: number): Wall => ({
  p: Array.from({ length: n + 1 }, (_, i) => {
    const a = Math.PI / n - i * 2 * Math.PI / n;
    return [FLECHE[0] + 2.5 * Math.cos(a), FLECHE[1] + 2.5 * Math.sin(a)] as P2;
  }),
  top: 130.4, low: 118, front: FRONT.lantern, color: COPPER_DARK, axes: Array.from({ length: n }, () => 1),
});

function nave(): CastlePart {
  const north: P2[] = [[16, -19.4], [-25.6, -19.4], [-38.6, -19.3]], south: P2[] = [[-38.5, -7.5], [-25.6, -7.5], [16, -7.9]];
  const walls = [wall(north, [6, 2]), wall(south, [2, 6]), wall([[-38.6, -19.3], [-38.5, -7.5]], [1])];
  const slopes = [
    roof(at(EAVE, [21.4, -19.4], [-38.6, -19.3]), at(RIDGE, [21.4, -13.4], [-38.5, -13.4])),
    roof(at(EAVE, [-38.5, -7.5], [21.4, -7.9]), at(RIDGE, [-38.5, -13.4], [21.4, -13.4])),
    { ...gable(at(EAVE, [-38.6, -19.3], [-38.5, -7.5]), [-38.5, -13.4, RIDGE]), front: FRONT.gable },
  ];
  return { walls, slopes, blocks: [], far: { walls, slopes } };
}

function choir(): CastlePart {
  const apse: P2[] = [[66.3, -8.1], [69.6, -9.3], [71.7, -13.4], [69.8, -17.4], [66.2, -19]], top: P3 = [65.6, -13.4, RIDGE];
  const walls = [wall([[27.3, -7.9], [29.2, -7.9], [66.3, -8.1]], [1, 5]), wall(apse, [1, 1, 1, 1]), wall([[66.2, -19], [29.2, -19.3], [27.3, -19.3]], [5, 1])];
  const slopes = [
    roof(at(EAVE, [21.4, -7.9], [66.3, -8.1]), [[21.4, -13.4, RIDGE], top]),
    roof(at(EAVE, ...apse), [top]),
    roof(at(EAVE, [66.2, -19], [21.4, -19.4]), [top, [21.4, -13.4, RIDGE]]),
  ];
  const pinnacles = [
    ...PIERS_N.map((u) => spire([u, -19.9], 0.9, 108.5, 116, 4, PALE, true)),
    ...PIERS_S.map((u) => spire([u, -7.3], 0.9, 108.5, 116, 4, PALE, true)),
  ];
  // věžičku 243800050 vzdálené bloky vynechávají (malý půdorys), její obrys proto nese chór
  return { walls, slopes: [...slopes, ...pinnacles], blocks: [], far: { walls: [...walls, drum(4)], slopes: [...slopes, ...pinnacles, spire(FLECHE, 2, 130.4, 148.9, 4, COPPER_DARK)] } };
}

function transept(): CastlePart {
  const W = 16, E = 27.3, N = -35.4, S = 12.5, mid = 21.6;
  const walls: Wall[] = [
    wall([[W, N], [W, -19.4]], [2]), wall([[W, -7.9], [W, S]], [2]), wall([[W, S], [E, S]], [1]),
    wall([[E, S], [E, -7.9]], [2]), wall([[E, -19.3], [E, N]], [2]), wall([[E, N], [W, N]], [1]),
  ];
  // hřeben končí před okapem, obě ramena uzavírá valba (IPR)
  const south: P3 = [mid, 9.4, RIDGE], north: P3 = [mid, -31.2, RIDGE];
  // Zlatá brána: předsíň se třemi oblouky, nad nimi zlatá plocha mozaiky (jen barva)
  const gate: Wall = { p: [[W, S], [W, 18.1], [E, 18.2], [E, S]], top: 87.6, low: LOW, front: FRONT.gate, color: STONE, axes: [1, 3, 1] };
  const slopes = [
    roof(at(EAVE, [W, N], [W, S]), [north, south]),
    roof(at(EAVE, [E, S], [E, N]), [south, north]),
    roof(at(EAVE, [W, S], [E, S]), [south]),
    roof(at(EAVE, [E, N], [W, N]), [north]),
    { ...roof(at(87.6, [W, 18.1], [E, 18.2]), at(89.6, [W, S], [E, S])), copper: true as const, color: COPPER },
  ];
  // jádro prolamované schodišťové věže vedle Zlaté brány a fiály na nárožích
  const blocks: Block[] = [{ c: [28.8, 16], w: 2.2, d: 3, a: 0, y0: 62, y1: 109.3, color: STONE }];
  const pinnacles = ([[W, S], [E, S], [W, N], [E, N]] as P2[]).map((c) => spire(c, 1.1, 108.5, 119, 4, PALE, true));
  return { walls: [...walls, gate], slopes: [...slopes, ...pinnacles, spire([28.8, 16], 1.5, 109.3, 114, 4, PALE, true)], blocks, far: { walls: [...walls, gate], slopes } };
}

function fleche(): CastlePart {
  return {
    walls: [drum(8)], slopes: [spire(FLECHE, 2.75, 130.2, 134, 8, COPPER), spire(FLECHE, 1.3, 131.5, 148.9, 8, COPPER_DARK)], blocks: [],
    far: { walls: [], slopes: [] },
  };
}

const TENT_EAVE = 88.6;
/** obrys v pořadí stěn (jih k východu), ať strany míří ven */
function outward(ring: readonly P2[]): P2[] {
  let area = 0;
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; });
  return area < 0 ? [...ring] : [...ring].reverse();
}
/** měděný stan nad kaplí podle obrysu části OSM; v závěru jehlan */
function tent(ring: readonly P2[]): CastlePart {
  const p = outward(ring);
  const n = p.length, c = [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / n);
  const tip = (x: number, y: number): P3 => [x, y, 93.8];
  let slopes: Slope[] = [{ eave: at(TENT_EAVE, ...p, p[0]), ridge: [tip(c[0], c[1])], color: COPPER, tile: false, copper: true }];
  if (n === 4) {
    // obdélné pole: valba s krátkým hřebenem kolmo k lodi, čela jsou kratší strany
    const side = (i: number) => Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][1] - p[i][1]);
    const s = side(0) < side(1) ? 0 : 1, q = [0, 1, 2, 3].map((i) => p[(i + s) % 4]);
    const mid = (i: number): P2 => [(q[i][0] + q[(i + 1) % 4][0]) / 2, (q[i][1] + q[(i + 1) % 4][1]) / 2];
    const m = mid(0), e = mid(2), k = Math.min(0.4, 2.8 / Math.hypot(e[0] - m[0], e[1] - m[1]));
    const near = tip(m[0] + (e[0] - m[0]) * k, m[1] + (e[1] - m[1]) * k), far = tip(e[0] + (m[0] - e[0]) * k, e[1] + (m[1] - e[1]) * k);
    const face = (a: number, b: number, ridge: P3[]): Slope => ({ eave: at(TENT_EAVE, q[a], q[b]), ridge, color: COPPER, tile: false, copper: true });
    slopes = [face(0, 1, [near]), face(1, 2, [near, far]), face(2, 3, [far]), face(3, 0, [far, near])];
  }
  return { walls: [], slopes, blocks: [], far: { walls: [], slopes } };
}

/** stěna, kterou zakrývá hlavní loď, transept nebo věž */
const covered = (a: P2, b: P2) => [a, b].every(([u, v]) => u < 72 && Math.abs(v + 13.4) < 6.3) || [15.95, 27.3, -28.85].some((x) => [a, b].every(([u]) => Math.abs(u - x) < 0.3));
/**
 * Obrys věnce bez drobných zubů u opěráků: ubírá jen vypouklé rohy do 0,7 m, takže hmota nevyčnívá před plášť Ultra ani kolize,
 * a vrcholy schované uvnitř chóru.
 */
function aisleOutline(ring: readonly P2[]): P2[] {
  const p = outward(ring);
  for (let i = 0; i < p.length && p.length > 4;) {
    const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], du = c[0] - a[0], dv = c[1] - a[1];
    // vzdálenost vrcholu od spojnice sousedů, kladná u vypouklého rohu (obrys běží v mapě proti směru hodin)
    const out = ((b[1] - a[1]) * du - (b[0] - a[0]) * dv) / (Math.hypot(du, dv) || 1);
    if (out < 0 ? covered(a, b) && covered(b, c) : out < 0.7) { p.splice(i, 1); i = Math.max(0, i - 1); } else i++;
  }
  return p;
}
/** věnec kaplí a boční lodě pod stany: zdi po obrysu OSM kromě zakrytých */
function aisles(ring: readonly P2[]): CastlePart {
  const p = aisleOutline(ring), walls: Wall[] = [];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    if (!covered(a, b)) walls.push({ p: [a, b], top: TENT_EAVE, low: LOW, front: FRONT.aisle, color: STONE, axes: [Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7))] });
  });
  const slopes: Slope[] = [{ eave: at(TENT_EAVE, ...p), ridge: [], color: COPPER_DARK, tile: false, copper: true }];
  return { walls, slopes, blocks: [], far: { walls, slopes } };
}

/** části OSM (15–22 m) nad kaplemi a bočními loděmi */
const TENTS = [
  532171881, 532171883, 532171884, 532171885, 532171886, 532171887, 532171888, 532171889, 532171890, 532171891, 532171892, 532171893,
  532171894, 532171895, 532171896, 532171899, 532171901, 532171902, 532171903, 532171904, 532171906, 532171907, 532171909,
] as const;

export const CATHEDRAL_PARTS: readonly (readonly [number, (ring: readonly P2[]) => CastlePart])[] = [
  [565398669, nave], [565398673, choir], [279536188, transept], [243800050, fleche],
  ...[901132773, 896479228, 901190409].map((id) => [id, aisles] as const),
  ...TENTS.map((id) => [id, tent] as const),
];
