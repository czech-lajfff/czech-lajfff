// Schwarzenberský palác: společné rozměry běžného i podrobného modelu. Půdorys z OSM, okapy a hřebeny podle 3D modelu
// IPR Praha (list Praha 7-1), osy, štíty a sgrafito z fotografií (docs/ultra-pamatky-2.md). Osy modelu: x podél jižního
// křídla k východu, z k jihu do svahu; výšky nad dlažbou Hradčanského náměstí před severním štítem.
export type XZ = [number, number];
export type P3 = [number, number, number];
/** střed obrysu OSM v osách plánu (rámec landmarkRules.TOWERS, posun v modelCenter.ts) */
export const CENTER: XZ = [-1, -5.09];

/** okap, pata štítů, hřeben; začátek a konec fabionu s lunetami; pás ornamentu; římsa arkády; římsa nad šikmou patou */
export const Y = { plinth: 1.1, arcade: 5.2, string: 6.1, frieze: 14.3, cove: 14.95, top: 17.25, eaves: 17.6, foot: 19.2, ridge: 25.8, batter: -1.2 };
/** fabion: vyložení a výška, okap */
export const COVE = { d: 1.75, h: Y.top - Y.cove, lip: 1.95 };
/** vyložení fabionu ve výšce y */
export const coveAt = (y: number): number => (y <= Y.cove ? 0 : COVE.d * (1 - Math.sqrt(Math.max(0, 1 - ((y - Y.cove) / COVE.h) ** 2))));
export const LUNETTE = { half: 1.62, rise: 2.02 };

/** řady oken: práh, výška, šířka křídla; `pair` sdružená s kamenným sloupkem, `hood` nadokenní římsa */
export interface Row { y: number; h: number; w: number; s: number[]; pair?: boolean; hood?: boolean; bars?: boolean }
export interface Wall { id: string; a: XZ; b: XZ; low: number; rows: Row[]; lunettes: number[]; ends: [number, number]; arches?: { s: number; w: number; top: number }[]; strip?: number; batter?: boolean }
const top = (s: number[], pair = true): Row => ({ y: 14.25, h: 1.4, w: pair ? 1.0 : 0.95, s, pair }), mezz = (s: number[], pair = true): Row => ({ y: 10.95, h: 1.25, w: 0.95, s, pair });
const first = (s: number[], pair = true): Row => ({ y: 7.05, h: 2.6, w: 1.02, s, pair, hood: true });

const NW: XZ = [2.1, -27.1], NE: XZ = [18.8, -26.9], EK: XZ = [15.1, -8], EI: XZ = [14.9, -0.1], WI: XZ = [2.1, 1.1];
const W1: XZ = [-13.1, 1.2], E1: XZ = [32.2, 0.8], E2: XZ = [32.3, 16.3], W2: XZ = [-13.4, 16.1];
const south = [5.7, 10.2, 14.9, 20.1, 27, 33.1, 39.4], court = [1.8, 6.5, 11.3, 16.3, 22.4], north = [2.1, 5.8, 9.5, 13.1];
/** obvod hlavní budovy: západ, sever do nádvoří, západní strana severního křídla, čelo do náměstí, východ, jih */
export const WALLS: Wall[] = [
  { id: 'west', a: W2, b: W1, low: 0, rows: [top([2.6, 7.4, 12.2], false), mezz([4.6, 10.2], false), first([4.6, 10.2], false)], lunettes: [2.6, 7.4, 12.2], ends: [1, 1] },
  { id: 'nw', a: W1, b: WI, low: 0, rows: [top(north, false), mezz(north, false), first(north, false)], lunettes: north, ends: [1, -1], arches: north.map((s) => ({ s, w: 2.7, top: 4.55 })), strip: 0.4 },
  { id: 'court', a: WI, b: NW, low: 0, rows: [top(court), mezz(court), first(court)], lunettes: court, ends: [-1, 1], arches: [...court.slice(0, 4).map((s) => ({ s, w: 3, top: 4.55 })), { s: 22.4, w: 5, top: 5.3 }], strip: 19.1 },
  { id: 'front', a: NW, b: NE, low: 0, rows: [top([3.6, 11.3]), mezz([3.6, 11.3]), first([3.6, 11.3]), { y: 1.75, h: 2.4, w: 0.98, s: [11.3], pair: true, hood: true, bars: true }], lunettes: [3.6, 11.3], ends: [1, 1] },
  { id: 'eastN', a: NE, b: EK, low: 0, rows: [top([2.6, 7, 11.4, 15.8], false), mezz([4.6, 13], false), first([4.6, 9.2, 13.8], false)], lunettes: [2.6, 7, 11.4, 15.8], ends: [1, 0] },
  { id: 'eastS', a: EK, b: EI, low: 0, rows: [top([2, 5.6], false), first([3.6], false)], lunettes: [2, 5.6], ends: [0, -1] },
  { id: 'ne', a: EI, b: E1, low: 0, rows: [{ y: 13.4, h: 1, w: 0.42, s: [2.4, 6.6, 10.8, 15] }, { y: 10.6, h: 0.75, w: 0.75, s: [8.7] }, { y: 7.4, h: 1.2, w: 0.95, s: [4.5, 9.6] }], lunettes: [2.3, 5.5, 8.7, 11.9, 15.1], ends: [-1, 1] },
  { id: 'east', a: E1, b: E2, low: Y.batter, rows: [top([2.6, 5.9, 11.6], false), first([5.9, 11.6], false)], lunettes: [2.2, 5.9, 9.6, 13.3], ends: [1, 1], batter: true },
  { id: 'south', a: E2, b: W2, low: Y.batter, rows: [top(south), { ...first(south), y: 6.8, h: 2.7 }, { ...first(south), y: 0.2, h: 2.7 }], lunettes: south, ends: [1, 1], batter: true },
];
// pokos fabionu a okapu podle skutečného úhlu nároží (severní křídlo se k jihu zužuje); kladný vně, záporný v koutě
const dir = (w: Wall): XZ => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); return [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l]; };
WALLS.forEach((w, i) => { const n = WALLS[(i + 1) % WALLS.length], [u, v] = dir(w), [p, q] = dir(n), t = (u * q - v * p) / (1 + u * p + v * q); w.ends[1] = t; n.ends[0] = t; });
/** roh okapu na konci stěny `i` */
const eave = (i: number): P3 => { const w = WALLS[i], [u, v] = dir(w), d = COVE.lip, e = w.ends[1] * d; return [w.b[0] + u * e + v * d, Y.eaves, w.b[1] + v * e - u * d]; };
/** okénka v šikmé patě jižní strany (druhé od západu je výš) */
export const CELLAR = south.map((s, i): [number, number] => [s, i === 5 ? -4 : -5.1]);
/** vchod z náměstí */
export const DOOR = { s: 3.6, w: 1.75, h: 3.1, y: 0.15 };
export const MASS: XZ[] = [W2, W1, WI, NW, NE, EK, EI, E1, E2];

/** střešní roviny; valbičky pod štíty, úžlabí a rovný žlab za atikou */
const V: P3 = [8.3, 25.8, 8.5], N: P3 = [10.35, 25.8, -26.9], RW: P3 = [-13.3, 25.8, 8.5], RE: P3 = [32.2, 25.8, 8.7];
const nw = eave(2), ne = eave(3), vw = eave(1), sw = eave(8), se = eave(7), wn = eave(0), en = eave(6);
const gnw: P3 = [2.1, Y.foot, -27.1], gne: P3 = [18.8, Y.foot, -26.9], gsw: P3 = [-13.4, Y.foot, 16.1], gwn: P3 = [-13.1, Y.foot, 1.2], gse: P3 = [32.3, Y.foot, 16.3], gen: P3 = [32.2, Y.foot, 0.8];
const k1 = eave(4), k2 = eave(5), a1: P3 = [13.8, 20.2, 0], a2: P3 = [13.6, 20.2, 3.4], b1: P3 = [32.2, 20.2, 0.8], b2: P3 = [32.2, 20.2, 4.2];
export const ROOF: P3[][] = ([
  [nw, vw, gnw], [gnw, vw, V], [gnw, V, N], [nw, gnw, gne, ne], [ne, gne, k1], [gne, N, k1], [N, V, k1], [k1, V, a1], [k1, a1, k2], [k2, a1, [14.9, Y.foot, -0.1]], [a1, V, a2],
  [a2, V, RE, b2], [a1, a2, b2, b1], [k2, [14.9, Y.foot, -0.1], gen, en], [sw, se, gse, gsw], [gsw, gse, RE, RW], [sw, gsw, gwn, wn], [en, gen, gse, se], [wn, gwn, vw], [gwn, RW, V, vw],
] as P3[][]).map((q) => { const [a, b, c] = q; return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0 ? [...q].reverse() : q; });
/** atika nad východním nádvořím, její spodek a koruna */
export const ATTIC = { a: [13.2, -0.2] as XZ, b: E1, y0: 19, y1: 21.1, merlons: 6 };

/** štít: pata, poloviční šířky pater, výšky říms (spodní a horní hrana), nástavec */
export interface Gable { a: XZ; b: XZ; y: number; tiers: { half: number; y0: number; y1: number }[]; crown: number; top: number; box: boolean; windows: number[]; vase: number }
const gable = (a: XZ, b: XZ, box: boolean, windows: number[]): Gable => {
  const h = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, k = h / 7.65;
  return { a, b, y: Y.foot - 0.1, tiers: [{ half: h, y0: 21.9, y1: 22.5 }, { half: 4.8 * k, y0: 24.8, y1: 25.4 }, { half: 2 * k, y0: 27.4, y1: 27.95 }], crown: 0.9, top: box ? 29.8 : 29, box, windows, vase: 1.35 };
};
export const GABLES: Gable[] = [
  gable(NW, NE, false, [-1.2]), gable(E1, E2, true, [-3.1, 3.1]), gable(W2, W1, true, []),
  // nižší křídlo do náměstí
  { a: [-33.2, -27.4], b: [-22.2, -27.4], y: 10.3, tiers: [{ half: 5.5, y0: 13.4, y1: 13.95 }, { half: 3.9, y0: 15.9, y1: 16.4 }, { half: 2, y0: 17.7, y1: 18.1 }], crown: 1.1, top: 18.9, box: false, windows: [0], vase: 0.95 },
];
/** pravá polovina obrysu štítu zdola nahoru; voluty mezi patry po `n` úsecích */
export function gableHalf(g: Gable, n: number): XZ[] {
  const out: XZ[] = [[g.tiers[0].half, g.y]];
  g.tiers.forEach((t, i) => {
    const next = g.tiers[i + 1]?.half ?? (g.box ? 0.75 : g.crown), x0 = t.half - 0.85, up = i < 2 ? Math.min(2.1, g.tiers[i + 1].y0 - t.y1) : 0.7;
    out.push([t.half, t.y1]);
    if (i < 2) for (let j = 0; j <= n; j++) { const v = j / n; out.push([x0 + (next - x0) * v, t.y1 + up * (0.32 + 0.68 * v ** 2.4)]); }
    else if (g.box) out.push([g.crown + 0.35, t.y1], [next, t.y1 + 0.7], [next, g.top - 0.55], [g.crown, g.top - 0.45], [g.crown, g.top]);
    else out.push([1.7, t.y1 + 0.12], [g.crown, t.y1 + 0.4], [g.crown * 0.8, g.top - 0.2], [g.crown * 0.35, g.top]);
  });
  return out;
}
/** svislé pilastry pater štítu: vzdálenosti od osy */
export const gablePilasters = (g: Gable, i: number): number[] => (i === 0 ? [0.22, 0.6, 0.95].map((k) => k * g.tiers[0].half) : [i === 1 ? 0.36 * g.tiers[1].half : 0, 0.92 * g.tiers[i].half]).filter((x) => x > 0);

/** vikýře [x, z, výška předku, natočení]: jižní strana, západní strana severního křídla, nádvoří */
export const DORMERS: [number, number, number, number][] = [[-5.5, 15.2, 20.5, 0], [4.2, 15.2, 20.5, 0], [14, 15.2, 20.5, 0], [23.8, 15.2, 20.5, 0], [3.3, -16.8, 20.5, -Math.PI / 2], [3.3, -8.6, 20.5, -Math.PI / 2], [-5.4, 2.2, 20.5, Math.PI]];
/** komíny [x, z, výška, šířka x, šířka z] */
export const CHIMNEYS: [number, number, number, number, number][] = [[7.4, -22.6, 26.4, 1.1, 2], [13.2, -21.5, 26.2, 1.1, 2], [2.2, 9.2, 27.3, 2.4, 1.1], [15.9, 2, 23.6, 1.6, 1.6], [-26.4, -4.3, 15.6, 1.1, 1.6]];

/** nižší západní křídlo a spojovací trakt s kašnou */
export const STABLE = { x0: -33.2, x1: -22.2, z0: -27.4, z1: 3.2, step: -20.2, eaves: [11, 9.3] as const, ridge: [17.1, 14.1] as const, rx: -27.7, y0: 0.8 };
/** krytina západního křídla: vyšší přední díl, nižší díl s valbou k traktu */
export const STABLE_ROOF: P3[][] = (() => { const s = STABLE, x = s.x1 + 0.3, zr = -3.5, z1 = 1.7, [a, b] = s.eaves, [r, q] = s.ridge, z0 = s.z0 + 0.6; return [
  [[x, a, s.step], [x, a, z0], [s.rx, r, z0], [s.rx, r, s.step]], [[s.x0, a, z0], [s.x0, a, s.step], [s.rx, r, s.step], [s.rx, r, z0]],
  [[x, b, z1], [x, b, s.step], [s.rx, q, s.step], [s.rx, q, zr]], [[s.x0, b, s.step], [s.x0, b, z1], [s.rx, q, zr], [s.rx, q, s.step]], [[s.x0, b, z1], [x, b, z1], [s.rx, q, zr]],
]; })();
export const LINK = { z0: 0.75, z1: 5.8, x1: -13.2, eaves: 9.4, ridge: 11.6, rz: 3.2 };
/** vstupní zeď do náměstí; brána, pole od východu, výšky římsy a korunních lunet */
export const GATE = { a: [-22.2, -27.2] as XZ, b: [2.1, -27.1] as XZ, t: 0.9, s: 17.1, w: 2.5, h: 4.4, half: 2.2, band: 4.75, top: 7.1, crest: 8.1, bounds: [0, 2.98, 5.96, 8.94, 11.92, 14.9, 19.3, 21.8, 24.3] };
/** dlažba nádvoří: sleduje spád náměstí a na jihu srovnává propad terénu */
export const courtFloor = (x: number): number => 0.48 - 0.0185 * x;
export const COURT: XZ[] = [[-22.2, -26.8], [2.1, -26.8], [2.1, 1.1], [-13.1, 1.2], [-13.1, 0.75], [-22.2, 0.75]];
/** terasa nad svahem s opěrnou zdí a slepými arkádami */
export const TERRACE = { x0: -33.4, x1: -13.4, z0: 5.8, z1: 14.6, y: 1.1, parapet: 2.1, bays: 6 };
/** přízemní vstupní budova na východním nádvoří: okrová zeď do náměstí s pilastry */
export const LODGE = { p: [[18.3, -30.8], [48.2, -30], [48.6, -22.4], [47.6, -9], [15.4, -9.4], [18.8, -26.9]] as XZ[], top: 4.4, wall: 4.9, bays: 9 };

/** sgrafitová psaníčka: střed bloku a jeho šířka; `clear` vynechá okna a oblouky [s0, s1, y0, y1] */
export const BLOCK = { w: 1.45, h: 0.67 };
export function blocks(len: number, y0: number, y1: number, clear: number[][]): [number, number, number][] {
  const rows = Math.max(1, Math.round((y1 - y0) / BLOCK.h)), h = (y1 - y0) / rows, n = Math.max(1, Math.round(len / BLOCK.w)), w = len / n, out: [number, number, number][] = [];
  for (let r = 0; r < rows; r++) for (let i = 0; i <= n; i++) {
    if (!(r % 2) && i === n) continue;
    let a = (r % 2 ? i - 0.5 : i) * w, b = a + w; a = Math.max(0, a); b = Math.min(len, b);
    const y = y0 + r * h;
    // blok u otvoru se zkrátí, příliš úzký zmizí
    for (const [c0, c1, d0, d1] of clear) if (y + h > d0 + 0.05 && y < d1 - 0.05 && a < c1 && b > c0) { if (c0 - a > b - c1) b = Math.min(b, c0); else a = Math.max(a, c1); }
    if (b - a > 0.45) out.push([a, b, y]);
  }
  return out;
}
export const rowsClear = (w: Wall): number[][] => [
  ...w.rows.flatMap((r) => r.s.map((s) => { const h = (r.pair ? r.w + 0.2 : r.w / 2) + 0.24; return [s - h, s + h, r.y - 0.22, r.y + r.h + (r.hood ? 0.5 : 0.22)]; })),
  ...(w.arches ?? []).map((a) => [a.s - a.w / 2 - 0.3, a.s + a.w / 2 + 0.3, -1, a.top + 0.5]), ...(w.strip !== undefined ? [[w.strip - 0.45, w.strip + 0.45, 0, 20]] : []),
  ...(w.id === 'front' ? [[DOOR.s - 1.35, DOOR.s + 1.35, -1, 5]] : []),
];
/** podíl světlých bloků: sgrafito začíná nad soklem nebo nad římsou arkády */
export const blockBase = (w: Wall): number => (w.batter ? Y.batter + 0.1 : w.id === 'nw' || w.id === 'court' ? Y.string + 0.05 : w.id === 'west' ? 2.2 : w.id.startsWith('east') || w.id === 'ne' ? 4.5 : Y.plinth);

/** plocha fabionu a vaničky lunet v souřadnicích stěny [s, y, vyložení]; čtyřúhelníky lícem dolů a ven */
export function coveMesh(len: number, lunettes: number[], ends: [number, number], arch: number, steps: number): { cove: P3[][]; vault: P3[][]; face: XZ[][] } {
  const { half, rise } = LUNETTE, cols: { s: number; y: number }[] = [{ s: 0, y: Y.cove }], cove: P3[][] = [], vault: P3[][] = [], face: XZ[][] = [];
  for (const c of [...lunettes].sort((a, b) => a - b)) {
    const row: XZ[] = [];
    for (let i = 0; i <= arch; i++) { const t = -Math.cos(Math.PI * i / arch), s = c + half * t, y = Y.cove + rise * Math.sqrt(Math.max(0, 1 - t * t)); row.push([s, y]); if (s > cols[cols.length - 1].s + 1e-3 && s < len) cols.push({ s, y }); }
    face.push(row);
    for (let i = 0; i < arch; i++) { const [s0, y0] = row[i], [s1, y1] = row[i + 1]; if (s0 >= 0 && s1 <= len) vault.push([[s0, y0, 0], [s0, y0, coveAt(y0)], [s1, y1, coveAt(y1)], [s1, y1, 0]]); }
  }
  cols.push({ s: len, y: Y.cove });
  const at = (c: { s: number; y: number }, i: number): P3 => {
    // rovnoměrně po oblouku od dolní hrany k okapu
    const t0 = Math.asin(Math.min(1, (c.y - Y.cove) / COVE.h)), t = t0 + (Math.PI / 2 - t0) * i / steps, y = Y.cove + COVE.h * Math.sin(t), d = COVE.d * (1 - Math.cos(t));
    return [c.s + (c.s === 0 ? -ends[0] * d : c.s === len ? ends[1] * d : 0), y, d];
  };
  for (let j = 0; j + 1 < cols.length; j++) for (let i = 0; i < steps; i++) cove.push([at(cols[j], i), at(cols[j], i + 1), at(cols[j + 1], i + 1), at(cols[j + 1], i)]);
  return { cove, vault, face };
}
/** kolizní obrysy: palác, západní křídlo, spojovací trakt, zeď po stranách brány, terasa, vstupní budova */
export const SOLIDS: { p: XZ[]; top: number }[] = [
  { p: MASS, top: Y.eaves }, { p: [[-33.2, -27.4], [-22.2, -27.4], [-22.2, 3.2], [-33.2, 3.2]], top: 11 }, { p: [[-33.2, 0.75], [-13.2, 0.75], [-13.2, 5.8], [-33.2, 5.8]], top: 9.4 },
  { p: [[-22.2, -27.2], [-6.35, -27.2], [-6.35, -26.3], [-22.2, -26.3]], top: 7.1 }, { p: [[-3.85, -27.2], [2.1, -27.1], [2.1, -26.3], [-3.85, -26.3]], top: 7.1 },
  { p: [[-33.4, 5.8], [-13.4, 5.8], [-13.4, 14.6], [-33.4, 14.6]], top: 1.1 }, { p: LODGE.p, top: LODGE.top },
];
