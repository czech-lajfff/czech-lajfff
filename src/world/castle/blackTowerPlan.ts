// Černá věž s předhradbou a východní brána Hradu (OSM 422194037, 422194036 a 1568419068, #1411).
//
// Půdorysy, okapy a hřebeny jsou z 3D modelu budov IPR (objekty 69235 a 69672, © IPR Praha, CC BY 4.0), líce se od obrysů OSM,
// podle kterých zůstávají kolize, liší nejvýš o 0,8 m. Okna a členění brány jsou odečtené z fotografií (docs/ultra-hrad.md).
import type { Block, CastlePart, P2, P3, Plate, Slab, Slope, Wall } from './castlePlan';
import type { Passage } from './castlePassages';

export const BLACK_TOWER = 422194037, FOREWALL = 422194036, EAST_GATE = 1568419068;
/** čísla členění ve FRONT (castlePlan.ts), tady jen kvůli kruhové závislosti modulů */
const PLAIN = 0, RUBBLE = 16;
const OPUKA = '#a59c86', TILE = '#a2492f', WOOD = '#4a3a2c', DARK = '#24211e', COPPER = '#6f9484', LIME = '#d8d0bd', JAMB = '#9d9079';
export const GATE_STONE = '#8d8270', GATE_PLASTER = '#d9d0b6';
const JOINT = '#655c4e';

/** okap a špice věže, makovice nad ní */
export const TOWER = { eave: 84.2, apex: 94, top: 97.2 } as const;
/** líc věže od jihozápadního nároží proti směru hodin: jih, východ, sever, západ */
export const TOWER_RING: readonly P2[] = [[354.2, 1.7], [365.9, 3.5], [367.9, -7.8], [356.3, -9.9]];
const SPIRE: P2 = [361.05, -3.2];
/** okna po stranách věže: metry od středu líce, výška středu, poloviční šířka a výška */
export const TOWER_WINDOWS: readonly (readonly (readonly [number, number, number, number])[])[] = [
  [[0.3, 82.1, 0.28, 0.5]], [[0.2, 82, 0.45, 0.85], [0.35, 74.2, 0.27, 0.7], [0.7, 66.9, 0.12, 0.45], [0.3, 61.6, 0.25, 0.25]], [[0, 82, 0.42, 0.8]], [[-0.3, 82, 0.45, 0.85]],
];
/** Předhradba: okap a hřeben, ochoz pod převislou střechou na západě a okna na východ (metry od věže). */
export const FORE = { eave: 68.3, ridge: 74.7, deck: 64.3, windows: [2.2, 5.6, 8.7, 11.6] } as const;
/** východní líc od věže k severu, severní líc a západní líc zpět k věži */
export const FORE_WALL: readonly P2[] = [[367.9, -7.8], [367.8, -21.6], [358.4, -23.2], [356.3, -9.9]];
/** okap nad ochozem a líc za ním: předhradba a západní strana věže */
export const FORE_EAVE: readonly P2[] = [[356.9, -23.5], [352.3, -0.8]];

/** Brána: vršek kamene, korunní deska, průjezd a vedle něj branka pro pěší. */
export const EAST = { stone: 58.6, top: 60.7, crown: 57.9, wicket: { s: 6.45, half: 0.6, floor: 53.6, top: 56.5 } } as const;
export const EAST_PASSAGES: readonly Passage[] = [{ way: 26937135, a: [377.7, 12.6], b: [371.7, 9.4], floor: [53.27, 54.36], crown: EAST.crown, row: EAST.stone }];
/** líc brány: východní průčelí od paláce k severu, dále ohradní zeď k věži a zpět po její vnitřní straně, západní průčelí a bok u paláce */
export const EAST_RING: readonly P2[] = [[376.2, 14.9], [379.8, 7.9], [373.3, 4.9], [366, 2.9], [365, 4.7], [372.8, 7], [370.6, 11.5]];

const at = (y: number, ...p: P2[]): P3[] => p.map(([u, v]) => [u, v, y]);
const closed = (p: readonly P2[]): P2[] => [...p, p[0]];
const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** plochy na líci od a k b: `s` metrů od a */
const onto = (a: P2, b: P2) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), du = (b[0] - a[0]) / l, dv = (b[1] - a[1]) / l, yaw = Math.atan2(dv, du);
  return { l, plate: (s: number, pts: P2[], z1: number, color: string): Plate => ({ c: [a[0] + du * s, a[1] + dv * s], a: yaw, pts, z1, color }) };
};
/** okno: světlejší ostění a tmavý otvor */
const opening = (f: ReturnType<typeof onto>, s: number, y: number, hw: number, hh: number): Plate[] => [
  f.plate(s, rect(-hw - 0.16, hw + 0.16, y - hh - 0.16, y + hh + 0.16), 0.03, JAMB), f.plate(s, rect(-hw, hw, y - hh, y + hh), 0.05, DARK),
];
/** čtverec střechy kolem špice: `k` = díl vzdálenosti nároží od osy, `out` = vyložení */
const around = (k: number, out = 0): P2[] => TOWER_RING.map(([u, v]) => { const du = u - SPIRE[0], dv = v - SPIRE[1], l = Math.hypot(du, dv); return [SPIRE[0] + du * k + (du / l) * out, SPIRE[1] + dv * k + (dv / l) * out]; });
/** hrany jehlanu: vyložený okap, mírné zalomení a špice */
export const SPIRE_RINGS: readonly { p: P2[]; y: number }[] = [{ p: around(1, 0.5), y: TOWER.eave - 0.1 }, { p: around(0.8), y: 86.1 }];

export function blackTower(): CastlePart {
  const { eave: E, apex, top } = TOWER, ring = closed(TOWER_RING), walls: Wall[] = [{ p: ring, top: E, low: 53, front: RUBBLE, color: OPUKA }];
  const red = (eave: P3[], ridge: P3[]): Slope => ({ eave, ridge, color: TILE, tile: true }), [low, bend] = SPIRE_RINGS, peak: P3 = [...SPIRE, apex];
  const slopes = low.p.flatMap((_, i): Slope[] => { const j = (i + 1) % 4; return [red(at(low.y, low.p[i], low.p[j]), at(bend.y, bend.p[i], bend.p[j])), red(at(bend.y, bend.p[i], bend.p[j]), [peak])]; });
  const plates = TOWER_WINDOWS.flatMap((list, i) => { const f = onto(ring[i], ring[i + 1]); return list.flatMap(([s, y, hw, hh]) => opening(f, f.l / 2 + s, y, hw, hh)); });
  // vikýřky uprostřed rovin
  const blocks = TOWER_RING.map((a, i): Block => { const b = ring[i + 1], k = 0.58; return { c: [SPIRE[0] + ((a[0] + b[0]) / 2 - SPIRE[0]) * k, SPIRE[1] + ((a[1] + b[1]) / 2 - SPIRE[1]) * k], w: 0.8, d: 0.9, a: Math.atan2(b[1] - a[1], b[0] - a[0]), y0: 87.2, y1: 88, color: WOOD, cap: TILE }; });
  const post = (r: number): P2[] => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([u, v]): P2 => [SPIRE[0] + u, SPIRE[1] + v]);
  const slabs: Slab[] = [
    { pts: low.p, y0: E - 0.2, y1: E - 0.1, color: WOOD },
    { pts: post(0.06), y0: apex - 0.4, y1: top, color: COPPER, shape: 'rim' }, { pts: post(0.27), y0: apex + 0.65, y1: apex + 1.2, color: COPPER },
  ];
  // Od řeky se uplatní jižní a východní otvor pod okapem, tmavší opuka a makovice.
  const openings = [0, 1].map((i): Wall => {
    const [s, y, hw, hh] = TOWER_WINDOWS[i][0], f = onto(ring[i], ring[i + 1]);
    const { c, a } = f.plate(f.l / 2 + s, [], 0, DARK);
    const point = (r: number): P2 => [c[0] + r * Math.cos(a) - 0.06 * Math.sin(a), c[1] + r * Math.sin(a) + 0.06 * Math.cos(a)];
    return { p: [point(-hw), point(hw)], low: y - hh, top: y + hh, color: DARK, front: PLAIN };
  });
  const finial: Slope = { eave: at(apex - 0.2, [SPIRE[0] - 0.3, SPIRE[1]], [SPIRE[0] + 0.3, SPIRE[1]]),
    ridge: [[...SPIRE, top]], tile: false, gable: true, color: COPPER };
  return { walls, slopes, plates, blocks, slabs, far: { walls: [{ ...walls[0], front: PLAIN, color: '#968975' }, ...openings],
    slopes: [...low.p.map((p, i) => red(at(low.y, p, low.p[(i + 1) % 4]), [peak])), finial] } };
}

export function forewall(): CastlePart {
  const { eave: E, ridge: R, deck } = FORE, red = (...eave: P3[]): Slope => ({ eave, ridge: [], color: TILE, tile: true }), [a, b, c, d] = FORE_WALL, [nw, sw] = FORE_EAVE, [t0, t1] = [TOWER_RING[3], TOWER_RING[0]];
  const n: P2 = [362.5, -17.2], s: P2 = [361.2, -9];
  const walls: Wall[] = [{ p: [a, b, c, d], top: E, low: 55, front: PLAIN, color: LIME }];
  // převislá střecha nad ochozem běží podél věže až k paláci
  const heel: P2 = [354.6, -0.4], slopes = [red([...nw, E], [...sw, E], [...heel, 70.5], [...d, 70.3], [...s, R], [...n, R]), red([...b, E], [...n, R], [...nw, E]), red([...a, E], [...s, R], [...n, R], [...b, E])];
  const east = onto(a, b), west = onto(c, d), slabs: Slab[] = [
    { pts: [nw, sw, heel, d, c], y0: E - 0.2, y1: E - 0.02, color: WOOD }, { pts: [nw, sw, heel, d, c], y0: deck - 0.25, y1: deck, color: WOOD },
    ...[0.5, 0.98].map((h): Slab => ({ pts: [nw, sw], y0: deck + h, y1: deck + h + 0.1, color: WOOD, shape: 'rail' })),
    ...[0.04, 0.28, 0.52, 0.76].map((k): Slab => { const u = nw[0] + (sw[0] - nw[0]) * k + 0.12, v = nw[1] + (sw[1] - nw[1]) * k; return { pts: [[u - 0.08, v - 0.08], [u + 0.08, v - 0.08], [u + 0.08, v + 0.08], [u - 0.08, v + 0.08]], y0: deck, y1: E - 0.1, color: WOOD, shape: 'rim' }; }),
  ];
  const plates = [...FORE.windows.flatMap((x) => opening(east, x, 66.4, 0.42, 0.7)), west.plate(4, rect(-0.55, 0.55, deck, deck + 2.1), 0.04, WOOD), ...opening(west, 9.5, 66, 0.4, 0.6)];
  // omítnutý pilíř ochozu u paláce
  const blocks: Block[] = [{ c: [353.6, -1.7], w: 1.7, d: 1.7, a: 0.2, y0: deck - 0.25, y1: E - 0.1, color: LIME }];
  return { walls, slopes, plates, blocks, slabs, far: { walls, slopes } };
}

export function eastGate(): CastlePart {
  const { stone: S, top: T, wicket: w } = EAST, ring = closed(EAST_RING), [a, b] = EAST_RING, f = onto(a, b);
  const walls: Wall[] = [{ p: ring, top: S, low: 51.5, front: PLAIN, color: GATE_STONE }, { p: ring, top: T, low: S, front: PLAIN, color: GATE_PLASTER }];
  // spáry kvádrů vedle průjezdu a nad ním, branka a římsa nad kamenem
  const joints = Array.from({ length: 8 }, (_, i) => 53.9 + i * 0.57).flatMap((y): Plate[] => (y < EAST.crown + 0.2 ? [[0.1, 0.95], [4.55, w.s - w.half - 0.2], [w.s + w.half + 0.2, f.l - 0.1]] : [[0.1, f.l - 0.1]]).map(([x0, x1]) => f.plate(0, rect(x0, x1, y - 0.03, y + 0.03), 0.03, JOINT)));
  const plates = [...joints, f.plate(w.s, rect(-w.half, w.half, w.floor - 0.6, w.top), 0.05, DARK)];
  const slabs: Slab[] = [{ pts: grown(0.12), y0: T - 0.12, y1: T + 0.08, color: JOINT }];
  const lid: Slope = { eave: at(T, ...EAST_RING), ridge: [], color: JOINT, tile: true };
  return { walls, slopes: [], plates, blocks: [], slabs, far: { walls: [{ ...walls[0], top: T, color: GATE_PLASTER }], slopes: [lid] } };
}
/** obrys brány rozšířený o `d`; ohradní zeď k věži je tenká, každý vrchol se proto posouvá po ose svého rohu */
export function grown(d: number): P2[] {
  const p = EAST_RING, n = p.length, dir = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  return p.map((q, i) => { const e = dir(p[(i + n - 1) % n], q), g = dir(q, p[(i + 1) % n]), k = d / Math.max(0.4, 1 + e[0] * g[0] + e[1] * g[1]); return [q[0] - (e[1] + g[1]) * k, q[1] + (e[0] + g[0]) * k]; });
}
