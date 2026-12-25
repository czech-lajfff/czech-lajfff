// Anežský klášter (od 1231): společné rozměry běžného i podrobného modelu. +x k závěru sv. Salvátora do ulice U Milosrdných,
// −z do klášterní zahrady k Vltavě; výšky jsou světové. Půdorys, okapy a hřebeny z 3D modelu IPR Praha (listy Praha 6-1 a 7-1),
// osy a tvar oken na zahradní straně, v závěru a v severním štítě z fotografií. Dvory uvnitř a jižní strany jsou odhad.
export type XZ = [number, number];
export type P3 = [number, number, number];
export type Wall = 'opuka' | 'brick' | 'plaster' | 'modern' | 'house';

/** křídlo: obvod zvenku zleva doprava (nejdřív strana +z), okap a dva konce hřebene; strana s hřebenem v líci je štít */
export interface Hall { plan: XZ[]; eave: number; ridge: [P3, P3]; wall: Wall; over?: number; tile?: 'new' | 'old' }
const box = (x0: number, x1: number, z0: number, z1: number): XZ[] => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

export const HALLS = {
  /** kostel sv. Salvátora */
  salvator: { plan: [[29.9, 13.8], [53.9, 13.9], [57.5, 10.3], [57.5, 5.3], [53.9, 1.7], [29.9, 1.6]], eave: 16.7, ridge: [[34.7, 24.2, 7.8], [53.8, 24.2, 7.8]], wall: 'opuka', tile: 'new' },
  /** presbytář sv. Františka, kaple Panny Marie podél něj a kaple u Salvátora */
  presbytery: { plan: [[11.4, 22.7], [28.3, 22.7], [31.2, 19.8], [31.2, 15.4], [27.8, 12], [11.4, 12]], eave: 14.8, ridge: [[11.4, 21.4, 17.5], [26.2, 21.4, 17.5]], wall: 'opuka' },
  aisle: { plan: box(11, 29.9, 3.5, 12), eave: 9.5, ridge: [[11, 14.7, 12], [28, 14.7, 12]], wall: 'opuka', tile: 'new' },
  chapel: { plan: box(21.4, 31, -3.7, 3.6), eave: 9.5, ridge: [[25.7, 15, 0.5], [31, 15, 0.5]], wall: 'opuka', tile: 'new' },
  /** loď sv. Františka pod novodobou střechou */
  nave: { plan: box(-9.9, 11.5, 9.9, 24.3), eave: 13.8, ridge: [[-9.9, 26.1, 16.4], [11.5, 26.1, 16.4]], wall: 'modern', over: 0.5 },
  strip: { plan: box(-9.8, 11.6, 24.2, 27.7), eave: 12.3, ridge: [[-9.8, 13.7, 24.2], [11.6, 13.7, 24.2]], wall: 'opuka' },
  turret: { plan: box(-15.2, -9.4, 9.7, 14.9), eave: 19.9, ridge: [[-12.3, 24.1, 12.3], [-12.3, 24.1, 12.3]], wall: 'opuka' },
  sacristy: { plan: box(-11.3, 5.3, 27.6, 38.5), eave: 13, ridge: [[-7.1, 18, 33], [1.3, 18, 33]], wall: 'plaster' },
  /** cihlové křídlo klarisek mezi zahradou a dvorem */
  clares: { plan: box(-1, 12.7, -47.8, 9.8), eave: 9.5, ridge: [[5.9, 17.3, -47.8], [5.9, 17.3, 8.3]], wall: 'brick' },
  /** čtyři křídla kolem rajského dvora */
  north: { plan: box(-36.3, 3.6, -19.6, -11.9), eave: 11.2, ridge: [[-32.4, 14.7, -15.75], [3.6, 14.7, -15.75]], wall: 'plaster' },
  east: { plan: box(-5.3, 0.9, -19, 9.8), eave: 11.2, ridge: [[-2.2, 14.4, -15.9], [-2.2, 14.4, 9.8]], wall: 'plaster' },
  south: { plan: box(-29.9, -0.2, 4.2, 11.9), eave: 11.2, ridge: [[-26, 14.7, 8.05], [-0.2, 14.7, 8.05]], wall: 'plaster' },
  // západní křídlo i chodba končí až u sousedního domu, v datech OSM stojí o metr dál než v IPR
  west: { plan: box(-30.1, -22, -19.2, 29.3), eave: 11.25, ridge: [[-26.05, 14.6, -15.8], [-26.05, 14.6, 29.3]], wall: 'plaster' },
  kitchen: { plan: box(-41, -28.6, -7.5, 7), eave: 11.3, ridge: [[-34.8, 18.8, -7.5], [-34.8, 18.8, 3.3]], wall: 'opuka' },
  /** spojení ambitu s kuchyňským křídlem v severozápadním rohu */
  corner: { plan: box(-36.3, -28.6, -15.7, -7.4), eave: 11.2, ridge: [[-32.4, 14.7, -15.7], [-32.4, 14.7, -7.4]], wall: 'plaster' },
  /** nízké přístavky */
  annex: { plan: box(5.2, 9.3, 29.1, 34.9), eave: 6.1, ridge: [[5.2, 6.7, 29.1], [5.2, 6.7, 34.9]], wall: 'plaster' },
  porch: { plan: box(-37.6, -30.1, 7, 12.1), eave: 5.6, ridge: [[-37.6, 6.9, 7], [-30.1, 6.9, 7]], wall: 'plaster' },
  passage: { plan: box(-22, -18.3, 11.9, 29.3), eave: 6, ridge: [[-22, 7.5, 29.3], [-22, 7.5, 11.9]], wall: 'plaster' },
} satisfies Record<string, Hall>;
export type HallKey = keyof typeof HALLS;

/** prosklené schodiště z 20. století jen jako obecný hranol se svislými pruty */
export const BAY = { x: -28.7, z: -21.7, r: 3.2, top: 10.4 };

export interface Face { a: P3; b: P3; top: P3[] }
/** střešní plochy (okap zleva doprava, pak hřeben) a štíty (pata a, b ve výši okapu, vrchol zprava doleva) */
export function roofOf(h: Hall): { slopes: Face[]; gables: (Face & { edge: number })[] } {
  const n = h.plan.length, [r0, r1] = h.ridge, over = h.over ?? 0.32, d2 = (p: XZ, r: P3) => Math.hypot(p[0] - r[0], p[1] - r[2]);
  const end = h.plan.map((p) => (d2(p, r0) <= d2(p, r1) ? r0 : r1));
  const line = h.plan.map((a, i) => { const b = h.plan[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as XZ, a }; });
  const dist = (i: number, r: P3) => (r[0] - line[i].a[0]) * line[i].u[1] - (r[2] - line[i].a[1]) * line[i].u[0];
  const gable = line.map((_, i) => Math.abs(dist(i, end[i])) < 0.06 && Math.abs(dist(i, end[(i + 1) % n])) < 0.06);
  const slope = Math.min(...line.flatMap((_, i) => (gable[i] ? [] : [(end[i][1] - h.eave) / Math.max(0.5, Math.abs(dist(i, end[i])))]))), low = h.eave - over * slope;
  // okap předsazený před líc stěn; štít jen o tloušťku krycích prejzů
  const eaves = h.plan.map((p, i): P3 => {
    const j = (i + n - 1) % n, A = line[j], B = line[i], da = gable[j] ? 0.1 : over, db = gable[i] ? 0.1 : over;
    const na: XZ = [-A.u[1], A.u[0]], nb: XZ = [-B.u[1], B.u[0]], k = na[0] * nb[1] - na[1] * nb[0];
    return [p[0] + (da * nb[1] - db * na[1]) / k, low, p[1] + (db * na[0] - da * nb[0]) / k];
  });
  const slopes: Face[] = [], gables: (Face & { edge: number })[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, top = end[i] === end[j] ? [end[i]] : [end[j], end[i]];
    if (gable[i]) { const y = h.eave; gables.push({ edge: i, a: [h.plan[i][0], y, h.plan[i][1]], b: [h.plan[j][0], y, h.plan[j][1]], top }); } else slopes.push({ a: eaves[i], b: eaves[j], top });
  }
  return { slopes, gables };
}

/**
 * Otvory: křídlo, strana obvodu, poloha na ose x nebo z (`null` = střed strany), výška parapetu, šířka, výška vrcholu.
 * star/foil = dvoudílné okno s hvězdou nebo šestilistem, twin = raně gotické s kruhem, blind = slepý výklenek.
 */
export type Kind = 'star' | 'foil' | 'twin' | 'lancet' | 'round' | 'rect' | 'framed' | 'blind' | 'niche' | 'arcade' | 'door';
export type Opening = [HallKey, number, number | null, number, number, number, Kind];
export const OPENINGS: Opening[] = [
  // sv. Salvátor: zahrada, závěr, jih
  ['salvator', 4, 35.5, 4.7, 2.3, 15.1, 'star'], ['salvator', 4, 44.3, 4.7, 2.3, 15.1, 'star'], ['salvator', 4, 51.4, 4.7, 2, 13.2, 'foil'],
  ['salvator', 1, null, 4.6, 2.6, 13.3, 'foil'], ['salvator', 2, null, 4.6, 2.7, 13.3, 'foil'], ['salvator', 3, null, 4.6, 2.6, 13.3, 'foil'],
  ['salvator', 0, 35.5, 4.7, 2.3, 15.1, 'star'], ['salvator', 0, 44.3, 4.7, 2.3, 15.1, 'star'], ['salvator', 0, 51.4, 4.7, 2, 13.2, 'foil'],
  // kaple u Salvátora a kaple Panny Marie
  ['chapel', 2, 28.6, 2.6, 1.15, 6.3, 'round'], ['chapel', 2, 26.3, 6.9, 0.35, 7.7, 'rect'], ['chapel', 3, -1.2, 5.4, 0.9, 7.8, 'rect'],
  ['aisle', 2, 20.2, 4.7, 2, 8.3, 'twin'], ['aisle', 2, 15.3, 4.7, 2, 8.3, 'twin'],
  // presbytář a loď sv. Františka
  ['presbytery', 1, null, 5, 1.7, 12.6, 'twin'], ['presbytery', 2, null, 5, 1.8, 12.6, 'twin'], ...[14.5, 19.5, 24.8].map((x): Opening => ['presbytery', 0, x, 5, 1.8, 12.6, 'twin']),
  ['nave', 3, 17.3, 15.6, 1.5, 19.6, 'blind'],
  // cihlové křídlo: zahradní strana, dvůr, severní štít
  ...[-44, -39.5, -35.5, -31, -26.5, -22, -17.5, -13, -8.5, -4.2, 0].map((z): Opening => ['clares', 1, z, 5.6, 0.85, 7.7, 'round']),
  ...[-42, -33, -24.3, -15.3, -6.3].map((z): Opening => ['clares', 1, z, 2.3, 0.6, 3.7, 'rect']),
  ...[-45, -42, -38.5, -35, -31.5, -28, -24.5].map((z, i): Opening => ['clares', 3, z, i % 3 === 1 ? 5.4 : 6.2, 0.85, i % 3 === 1 ? 7.2 : 7.7, 'round']), ...[-44, -36, -26].map((z): Opening => ['clares', 3, z, 2.2, 0.55, 3.4, 'rect']),
  ['clares', 2, 10.2, 7.4, 0.95, 9.9, 'blind'], ['clares', 2, 5, 7.4, 1.25, 10.6, 'framed'], ['clares', 2, 1.9, 7.3, 1.15, 10.2, 'blind'],
  ['clares', 2, 4.2, 3.9, 1.3, 6.9, 'niche'], ['clares', 2, 2.3, 3.9, 1.2, 6.9, 'niche'], ['clares', 2, 10.5, 4.2, 0.75, 6.6, 'framed'], ['clares', 2, 11, 1, 1.15, 2.9, 'niche'],
  // rajský dvůr: lomené arkády v přízemí a okna patra
  ...[-19.4, -15.2, -11.1, -7.5].flatMap((x): Opening[] => [['north', 0, x, 1.7, 2.1, 5.6, 'arcade'], ['south', 2, x, 1.7, 2.1, 5.6, 'arcade'], ['north', 0, x, 7.4, 0.95, 9.3, 'rect'], ['south', 2, x, 7.4, 0.95, 9.3, 'rect']]),
  ...[-9.6, -5.7, -1.8, 2.1].flatMap((z): Opening[] => [['west', 1, z, 1.7, 2.1, 5.6, 'arcade'], ['east', 3, z, 1.7, 2.1, 5.6, 'arcade'], ['west', 1, z, 7.4, 0.95, 9.3, 'rect'], ['east', 3, z, 7.4, 0.95, 9.3, 'rect']]),
  // vnější strany ambitu a hospodářská část
  ...[-22, -17, -12, -7].flatMap((x): Opening[] => [['north', 2, x, 7.2, 1, 9.2, 'rect'], ['north', 2, x, 2.6, 0.9, 4.2, 'rect']]),
  ...[14.5, 19, 23.5].map((z): Opening => ['west', 3, z, 7.2, 1, 9.2, 'rect']), ...[14, 18, 22].map((z): Opening => ['west', 1, z, 8.2, 0.9, 10, 'rect']), ['west', 0, -26, 7, 1.1, 9.2, 'rect'], ['west', 0, -26, 1, 1.5, 3.8, 'door'],
  ...[-4, 0.5].flatMap((z): Opening[] => [['kitchen', 3, z, 6.8, 1.1, 9.2, 'lancet'], ['kitchen', 3, z, 2.4, 0.9, 4, 'rect']]), ['kitchen', 2, -34.8, 12, 0.9, 14.4, 'lancet'],
  ...[30.4, 33, 35.7].flatMap((z): Opening[] => [['sacristy', 1, z, 8.6, 1.1, 10.7, 'rect']]), ...[30.4, 33, 35.7].map((z): Opening => ['sacristy', 3, z, 8.6, 1.1, 10.7, 'rect']),
  ...[-6, 0.5, 7].map((x): Opening => ['strip', 0, x, 5.5, 1.5, 11, 'twin']),
];

/** poloha otvoru na straně obvodu (vzdálenost od jejího začátku) */
export function along(h: Hall, edge: number, p: number | null): number {
  const a = h.plan[edge], b = h.plan[(edge + 1) % h.plan.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (p === null) return l / 2;
  const i = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1; return Math.abs(p - a[i]) / Math.abs(b[i] - a[i]) * l;
}

/** kamenné opěráky: pata u stěny, směr ven, šířka, vyložení dole a nahoře, výška odstupku a vrcholu; štítek nahoře nebo pult */
export interface Buttress { x: number; z: number; yaw: number; w: number; d: number; top: number; cap: 'gable' | 'shed' }
const R = Math.PI / 2, gable = (x: number, z: number, yaw: number, top = 14.2): Buttress => ({ x, z, yaw, w: 1.05, d: 1.75, top, cap: 'gable' });
export const BUTTRESSES: Buttress[] = [
  { x: 31.3, z: 1.6, yaw: 2 * R, w: 1.15, d: 1.3, top: 14.6, cap: 'shed' }, gable(39.8, 1.6, 2 * R), gable(48.6, 1.7, 2 * R), gable(39.8, 13.8, 0), gable(48.6, 13.9, 0),
  gable(53.9, 1.7, 2 * R - Math.PI / 8, 13.9), gable(57.5, 5.3, R + Math.PI / 8, 13.9), gable(57.5, 10.3, R - Math.PI / 8, 13.9),
  ...[22.7].flatMap((z) => [17, 22.2, 28.3].map((x): Buttress => ({ x, z, yaw: x > 28 ? Math.PI / 8 : 0, w: 1, d: 1.3, top: 12.6, cap: 'shed' }))), { x: 31.2, z: 19.8, yaw: R - Math.PI / 8, w: 1, d: 1.3, top: 12.6, cap: 'shed' }, { x: 31.2, z: 15.4, yaw: R + Math.PI / 8, w: 1, d: 1.2, top: 12.6, cap: 'shed' },
];
/** dlouhá opěrná zeď od závěru sv. Salvátora k jihu */
export const FLYER = { x: 53.4, w: 1.05, z0: 13.8, z1: 20.4, high: 13.2, low: 7.6 };
/** cihlové opěráky zahradní strany křídla klarisek: osa z; dole hlubší s prejzovou stříškou */
export const BRICK_BUTTRESSES = [-41.5, -33.2, -28.7, -24.2, -19.7, -15.2, -10.8, -6.3, -2];
export const BRICK_BUTTRESS = { w: 0.95, d0: 1.7, d1: 0.95, y0: 5.1, y1: 8.7 };

/** pultové vikýřky: křídlo, střešní plocha v pořadí stran, poloha na ose, výška paty */
export const DORMERS: [HallKey, number, number, number][] = [
  ...[[33.5, 19.2], [38.6, 19.2], [43.7, 19.2], [49, 19.2], [36.6, 21.8], [41.6, 21.8], [46.7, 21.8]].flatMap(([x, y]): [HallKey, number, number, number][] => [['salvator', 4, x, y], ['salvator', 0, x, y]]),
  ['salvator', 2, 7.8, 18.8], ['chapel', 2, 28.4, 11.2], ['aisle', 2, 14.6, 10.4], ['aisle', 2, 19.6, 10.4], ...[14, 18.5, 23].map((x): [HallKey, number, number, number] => ['presbytery', 4, x, 16.7]), ...[14, 18.5, 23].map((x): [HallKey, number, number, number] => ['presbytery', 0, x, 16.7]),
  ...[-43, -34, -25, -16, -7].flatMap((z): [HallKey, number, number, number][] => [['clares', 1, z, 12], ['clares', 3, z - 1.5, 12]]),
];
/** pata vikýřku na střešní ploše, natočení ven a stoupání střechy na metr */
export function dormerSpots(): { p: P3; yaw: number; rise: number; tile: 'new' | 'old' }[] {
  return DORMERS.flatMap(([key, edge, pos, y]) => {
    const h: Hall = HALLS[key], a = h.plan[edge], b = h.plan[(edge + 1) % h.plan.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (b[0] - a[0]) / l, v = (b[1] - a[1]) / l;
    const out = (x: number, z: number): number => (z - a[1]) * u - (x - a[0]) * v, face = roofOf(h).slopes.find((f) => Math.abs(out(f.a[0], f.a[2]) - out(f.b[0], f.b[2])) < 0.01 && out(f.a[0], f.a[2]) > 0);
    if (!face) return [];
    const o = out(face.a[0], face.a[2]), t = face.top[0], rise = (t[1] - face.a[1]) / (o - out(t[0], t[2])), d = o - (y - face.a[1]) / rise, s = along(h, edge, pos);
    return [{ p: [a[0] + u * s - v * d, y, a[1] + v * s + u * d] as P3, yaw: Math.atan2(-v, u), rise, tile: h.tile ?? 'old' }];
  });
}
/** sanktusník sv. Salvátora */
export const FLECHE = { x: 51.8, z: 7.8, r: 1.02, foot: 23, sill: 25.6, head: 28.3, eave: 28.6, ball: 34.7, top: 38.2 };
