// Lobkowiczký palác na východním konci Hradu (OSM 3367881, #1411): hmoty, střechy a průjezd k východní bráně.
//
// Půdorys drží OSM, podle kterého zůstávají kolize; rizalit, terasa nad lodžiemi, okapy a hřebeny jsou z 3D modelu budov IPR
// (objekt 69662, © IPR Praha, CC BY 4.0). Řady oken a osy jsou odečtené z fotografií (docs/ultra-hrad.md).
import type { CastlePart, P2, P3, Plate, Slab, Slope, Wall } from './castlePlan';
import type { Passage } from './castlePassages';

export const LOBKOWICZ = 3367881;
/** okap, hřeben, podlaha terasy nad lodžiemi a lodžie samé */
export const LOB = { eave: 73.2, ridge: 79.5, terrace: 62.3, loggia: 56.2 } as const;
/** Čelo dvou lodžií pod terasou: poloviční šířka oblouku, pata a hloubka. */
export const LOGGIA = { hw: 3.05, spring: 58.4, depth: 2.6 } as const;
const PLASTER = '#e8dfc9', SHADE = '#8b7f69', TILE = '#a14c31', RAIL = '#8d8170', CHIMNEY = '#cfc7b4', DOOR = '#2b2a2c';
/** čísla členění ve FRONT (castlePlan.ts), tady jen kvůli kruhové závislosti modulů */
const SOUTH = 14, NORTH = 15;

/** Jiřská pod východním křídlem u Černé věže */
export const LOBKOWICZ_PASSAGES: readonly Passage[] = [{ way: 180135588, a: [352.3, 3], b: [363.9, 6], floor: [57.43, 55.74], crown: 61.1, row: 62.6 }];

/** Portály do Jiřské: vzdálenost osy od začátku severního líce, dlažba podle DMR, poloviční šířka a vrchol oblouku. */
export const LOB_PORTALS = [{ s: 32.3, floor: 59.5, half: 1.3, crown: 62.9 }, { s: 6.6, floor: 57.9, half: 0.75, crown: 60.7 }] as const;
const at = (y: number, ...p: P2[]): P3[] => p.map(([u, v]) => [u, v, y]);
/** jižní líc od Ústavu šlechtičen k východnímu nároží; `axes` jsou osy oken po úsecích */
export const LOB_SOUTH = {
  west: [[302.9, 34.4], [311.9, 33.4]], risalit: [[311.9, 33.4], [312.3, 36.4], [317.6, 36]], loggia: [[317.6, 36], [324, 35.4], [330.4, 34.8]],
  terrace: [[317.6, 36], [317.4, 32], [330, 31.2], [330.4, 34.8]], east: [[330.4, 34.8], [340.3, 33.6], [352.7, 26.2], [359.4, 33.1], [376.9, 15.8], [363.7, 7.7], [364.8, 3.2]],
} as const satisfies Record<string, readonly P2[]>;
export const LOB_AXES = { west: [2], risalit: [1, 1], terrace: [1, 4, 1], east: [3, 4, 2, 6, 3, 2], gate: [1, 2], north: [12, 4] } as const;
/** severní líc od Černé věže do Jiřské a k Ústavu */
export const LOB_NORTH = { gate: [[354.7, -0.2], [352.6, -0.5], [351.6, 5.6]], street: [[351.6, 5.6], [316.3, 1.5], [301.6, 2]] } as const satisfies Record<string, readonly P2[]>;
/** dvory po směru od severozápadního rohu */
const COURTS: readonly (readonly [P2, P2, P2, P2])[] = [[[310.5, 9.1], [330.2, 11], [330.6, 22.4], [310.6, 23.6]], [[339.8, 10.8], [349.8, 10.6], [350.1, 14.9], [341.1, 21.3]]];

/** kamenný obklad s lomeným štítem a tmavá vrata, podrobně až v Ultra */
function portals(): Plate[] {
  const [a, b] = LOB_NORTH.street, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return LOB_PORTALS.flatMap(({ s, floor, half: h, crown: y }): Plate[] => {
    const c: P2 = [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l], low = floor - 0.5, w = h * 1.65, g = { c, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    const arch = Array.from({ length: 7 }, (_, i): P2 => [h * Math.cos(Math.PI * i / 6), y - h + h * Math.sin(Math.PI * i / 6)]);
    return [
      { ...g, pts: [[-w, low], [w, low], [w, y - 0.1], [h * 0.9, y + 0.7], [-h * 0.9, y + 0.7], [-w, y - 0.1]], z1: 0.03, color: RAIL },
      { ...g, pts: [[-h, low], [h, low], ...arch], z1: 0.06, color: DOOR },
    ];
  });
}

export function lobkowicz(): CastlePart {
  const { eave: E, ridge: R, terrace: T, loggia: F } = LOB, S = LOB_SOUTH, A = LOB_AXES;
  const wall = (p: readonly P2[], axes: readonly number[] | undefined, front: 14 | 15, low: number, top: number = E): Wall => ({ p, top, low, front, color: PLASTER, axes });
  const red = (eave: P3[], ridge: P3[]): Slope => ({ eave, ridge, color: TILE, tile: true });
  const [l0, l1, l2] = S.loggia, recess = { hw: LOGGIA.hw, y0: F, spring: LOGGIA.spring, depth: LOGGIA.depth, color: SHADE };
  const walls: Wall[] = [
    wall(S.west, A.west, SOUTH, 46), wall(S.risalit, A.risalit, SOUTH, 46),
    { ...wall([l0, l1], undefined, SOUTH, 46, T), recess }, { ...wall([l1, l2], undefined, SOUTH, 46, T), recess },
    wall(S.terrace, A.terrace, SOUTH, T), wall(S.east, A.east, SOUTH, 45),
    wall(LOB_NORTH.gate, A.gate, NORTH, 55), wall(LOB_NORTH.street, A.north, NORTH, 55),
    ...COURTS.map((c) => wall([...c, c[0]], undefined, SOUTH, 52)),
  ];
  // uzly hřebenů: severní křídlo, západní, střední, jižní a východní
  const n0: P2 = [307, 5.6], n1: P2 = [313.8, 5.6], n2: P2 = [335, 7.3], n3: P2 = [359.6, 9.3], s0: P2 = [307, 27.9], s1: P2 = [335.4, 25.9], s2: P2 = [335.4, 28.6], s3: P2 = [340, 27.2], s4: P2 = [353.2, 20.2], e0: P2 = [361.7, 15.7], e1: P2 = [364.4, 14.2], t0: P2 = [356.3, 4.3], t1: P2 = [360.3, 5];
  /** střecha dosedá na zeď Černé věže nad okapem */
  const tower: P3[] = [[364.8, 3.2, 74.2], [354.5, 1.5, 76.2]];
  const [a, b, c, d, e, f, g] = S.east, [p, q, r] = LOB_NORTH.gate, [, j, k] = LOB_NORTH.street, [w0, w1] = S.west, [, t2, t3] = S.terrace;
  const outer: Slope[] = [
    red(at(E, w0, w1, t2, t3), at(R, s0, s1)), red(at(E, t3, a), at(R, s1, s2)), red(at(E, a, b), at(R, s2, s3)), red(at(E, b, c), at(R, s3, s4)),
    red(at(E, c, d), at(R, s4)), red(at(E, d, e), at(R, s4, e0, e1)), red(at(E, e, f), at(R, e1)), red(at(E, f), at(R, e1, t1)), red(at(E, f, g), at(R, t1)),
    red(tower, at(R, t1, t0)), red(at(E, p, q), [tower[1]]), red(at(E, q, r), [tower[1], ...at(R, t0, n3)]),
    red(at(E, r, j, k), at(R, n3, n2, n1, n0)), red(at(E, k, w0), at(R, n0, s0)),
    // rovný vršek mezi hřebeny východního křídla
    red(at(R, t0, t1, e1, e0, n3), []),
  ];
  const [[nw, ne, se, sw], [NW, NE, SE, SW]] = COURTS;
  const courts: Slope[] = [
    red(at(E, ne, nw), at(R, n2, n1, n0)), red(at(E, nw, sw), at(R, n0, s0)), red(at(E, sw, se), at(R, s0, s1)), red(at(E, se, ne), at(R, s1, n2)),
    red(at(E, NE, NW), at(R, n3, n2)), red(at(E, NW, SW), at(R, n2, s1, s2, s3)), red(at(E, SW, SE), at(R, s3, s4)), red(at(E, SE, NE), at(R, s4, e0, n3)),
  ];
  const [, r1, r2] = S.risalit, hip: P3[] = [[314.3, 29.9, 75.9], [314.6, 33.3, 75.9]];
  const risalit: Slope[] = [red(at(E, w1, r1), hip), red(at(E, r1, r2), [hip[1]]), red(at(E, r2, t2), [hip[1], hip[0]])];
  return {
    walls, plates: portals(), slopes: [...outer, ...courts, ...risalit],
    blocks: [{ c: [312, 31.2], w: 1.3, d: 1, a: -0.05, y0: 73.5, y1: 78.3, color: CHIMNEY, cap: SHADE }],
    slabs: [
      { pts: [l0, l2, t3, t2], y0: T - 0.3, y1: T, color: RAIL },
      // zábradlí jen jako sokl a madlo, kuželky přidá Ultra
      ...[[T, l0, l2], [F, [318, 35.8], [330.1, 34.7]]].flatMap(([y, a, b]) => [[0.02, 0.24], [0.84, 1.04]].map(([y0, y1]): Slab => ({ pts: [a, b] as P2[], y0: (y as number) + y0, y1: (y as number) + y1, color: RAIL, shape: 'rail' }))),
    ],
    far: {
      walls: [wall([w0, r1, ...S.east], [3, 5, 3, 4, 2, 6, 3, 2], SOUTH, 45), wall([p, q, r, j, k], undefined, SOUTH, 55)],
      slopes: [red(at(E, w0, r1, a), at(R, s0, s1, s2)), ...outer.slice(2), ...courts],
    },
  };
}
