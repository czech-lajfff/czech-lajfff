// Hmoty Pražského hradu od jihu: obrysy, okapy a hřebeny (docs/ultra-hrad.md, #1411).
//
// OSM má celé průčelí s nádvořími jako jeden obrys s jednou střechou. Výšky a hřebeny jsou proto odečtené z 3D modelu
// budov IPR Praha (list Praha 7-1, datový podklad © IPR Praha, CC BY 4.0), líce zdí drží obrys OSM, podle kterého zůstávají
// kolize a vstupy. Shodu s modelem IPR ověřuje tools/ultra-landmarks/hrad-check.ts.
//
// Rámec: u podél hřbetu k východu, v kolmo k jihu (počátek FRAME), výška = nad hladinou Vltavy pod Staroměstským jezem.
import { BLACK_TOWER, blackTower, EAST_GATE, eastGate, FOREWALL, forewall } from './blackTowerPlan';
import { PORTICO, PORTICO_BACK, farPortico, portico } from './porticoPlan';
import { gardenRailing, gardenWall, stoneCourses, street, streetAxes, STREET_GRILLED, windowGrilles } from './jirska';
import { LOBKOWICZ, lobkowicz } from './lobkowiczPlan';

export const FRAME = { x: -1500, z: -355, a: -0.36 } as const;
/** areál uvnitř hradeb od I. nádvoří po Jiřskou a Zlatou uličku: domy v něm nemají výlohy, štíty ani markýzy */
export function inCastleGrounds(x: number, z: number): boolean {
  const c = Math.cos(FRAME.a), s = Math.sin(FRAME.a), dx = x - FRAME.x, dz = z - FRAME.z, u = dx * c + dz * s, v = dz * c - dx * s;
  // I. a III. nádvoří s jižním křídlem sahají dál na jih než Jiřská, pod ní už stojí domy Malé Strany
  return u > -180 && u < 370 && v > -75 && v < (u < 200 ? 110 : 60);
}

export type P2 = readonly [u: number, v: number];
export type P3 = readonly [u: number, v: number, y: number];

/** členění stěny ve shaderu (castleFacade.ts) */
export const FRONT = { plain: 0, south: 1, court: 2, ladies: 3, ludvik: 4, vladislav: 5, church: 6, gallery: 7, cathedral: 8, gate: 9, lantern: 10, chapel: 11, gable: 12, aisle: 13, lobkowicz: 14, lobkowiczNorth: 15, /** lomové zdivo bez oken */ rubble: 16, /** uliční stěna Ústavu do Jiřské bez frontonů (s bílými kříži) */ ladiesStreet: 17, /** uliční stěna Ústavu do Jiřské s mřížemi (bez frontonů i bílých křížů za mříží) */ ladiesGrilled: 18 } as const;
export type Front = (typeof FRONT)[keyof typeof FRONT];

/**
 * Stěna podél lomené čáry; vnějšek je po pravé ruce, když se jde po mapě proti směru hodin (jižní strana k východu).
 * `axes` = počet os oken po úsecích, jinak se dopočítá z rozteče průčelí.
 */
export interface Wall { p: readonly P2[]; top: number; low: number; front: Front; color: string; axes?: readonly number[]; recess?: Recess }
/** Půlkruhově sklenutý výklenek uprostřed přímé stěny: poloviční šířka, dno, pata oblouku, hloubka a barva. */
export interface Recess { hw: number; y0: number; spring: number; depth: number; color: string }
/** Střešní rovina mezi okapem a hřebenem; oba konce téže strany leží proti sobě. `gable` = svislý zděný štít, `front` jeho kresba. Bez hřebene je to rovná plošina nad celým obrysem. */
export interface Slope { eave: readonly P3[]; ridge: readonly P3[]; color: string; tile: boolean; copper?: true; gable?: true; front?: Front }
/** Hranol od `y0` do `y1` nad obdélníkem se středem c: komíny a vikýře. */
export interface Block { c: P2; w: number; d: number; a: number; y0: number; y1: number; color: string; cap?: string }
/**
 * Deska před průčelím (portály): obrys v metrech od osy `c` doprava a ve výšce, proti směru hodin při pohledu zvenku.
 * Líc leží `z1` před zdí; s `z0` má deska i boky až k této hloubce, bez něj je to jen kresba na líci pod ní.
 */
export interface Plate { c: P2; a: number; pts: P2[]; z1: number; z0?: number; color: string }
/** Hranol nad obrysem v rámci (u, v). `rim` = jen boky (dříky sloupů), `rail` = tenký pás podél lomené čáry viditelný z obou stran. */
export interface Slab { pts: P2[]; y0: number; y1: number; color: string; shape?: 'rim' | 'rail' }
export interface CastlePart {
  walls: Wall[]; slopes: Slope[]; blocks: Block[]; plates?: Plate[]; slabs?: Slab[];
  /** hrubé hmoty pro vzdálené bloky (LOD1, zhruba od 900 m): bez stěn dvorů, které z dálky zakryjí střechy */
  far: { walls: Wall[]; slopes: Slope[] };
}

const CREAM = '#e9dfcc', YELLOW = '#eedcaa', SLATE = '#41464e', RED = '#a24c34', NEW_RED = '#b25534', OLD_RED = '#8f412f';
const WEST_TILE = '#754638';
const STONE = '#cdc2a9', SGRAFFITO = '#efe7d6', PLASTER = '#c9c9c6', GREEN = '#c9d2bb';
// komíny mají tón omítky pod sebou: šedé jižní křídlo, teplejší Starý palác (sgrafito z dálky)
const CHIMNEY = '#c4c2ba', OLD_CHIMNEY = '#cfc7b4';
export const GATE = '#b3a386';
const GATE_TRIM = '#a08f74', GATE_JOINT = '#7f7260', ARCHWAY = '#26231f', DOOR = '#4a3a2c', DOOR_PANEL = '#5c4937';

const at = (y: number, ...p: P2[]): P3[] => p.map(([u, v]) => [u, v, y]);

/**
 * Matyášova brána (1614) v ose západního křídla podle fotografií: průjezd s klenáky mezi bosovanými pilastry, kladí s triglyfy,
 * nástavec se štítem, prohnutá křídla a jehlance. V OSM je jen půl metru silný hranol uvnitř zdi, ze kterého čněl roh. Celá leží
 * pod lícem podrobné brány v Ultra. Nápis a znak nahrazují prázdné plochy.
 */
function matthiasGate(): Plate[] {
  const c: P2 = [-138.4, 42.95], a = Math.atan2(25.1, 6.2), Y = 72.1, TOP = Y + 9.2, U = TOP + 1.9, H = U + 4.5, out: Plate[] = [];
  const add = (color: string, z1: number, pts: P2[], z0?: number) => { out.push({ c, a, pts, z1, z0, color }); };
  const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const arc = (r: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => [r * Math.cos((Math.PI * i) / n), Y + 5.9 + r * Math.sin((Math.PI * i) / n)]);
  const inner = arc(1.8, 8), outer = arc(2.6, 8);
  // průjezd i oba vchody jsou otvory až do hmoty (ROOM v castlePassages.ts), boky desky tvoří jejich ostění
  add(GATE, 0.2, [[-6.4, Y - 1.5], [-4.6, Y - 1.5], [-4.6, Y + 4.3], [-3.3, Y + 4.3], [-3.3, Y - 1.5], [-1.8, Y - 1.5], ...[...inner].reverse(), [1.8, Y - 1.5], [3.3, Y - 1.5], [3.3, Y + 4.3], [4.6, Y + 4.3], [4.6, Y - 1.5], [6.4, Y - 1.5], [6.4, TOP], [-6.4, TOP]], 0);
  // spáry kvádrů; pilastry mají vlastní, o půl vrstvy posunuté
  for (let i = 1; i < 9; i++) for (const [x0, x1] of i < 5 ? [[-5, -4.6], [-3.3, -1.8], [1.8, 3.3], [4.6, 5]] : i < 8 ? [[-5, -1.8], [1.8, 5]] : [[-5, 5]]) add(GATE_JOINT, 0.24, rect(x0, x1, Y + i - 0.05, Y + i + 0.05));
  // oblouk průjezdu, překlady vchodů a okna nad nimi
  for (let i = 0; i < 8; i++) add(i % 2 ? GATE : GATE_TRIM, 0.28, [inner[i], outer[i], outer[i + 1], inner[i + 1]]);
  add(GATE_TRIM, 0.4, [[-0.38, Y + 7.6], [0.38, Y + 7.6], [0.55, Y + 9], [-0.55, Y + 9]], 0.28);
  for (const x of [-3.95, 3.95]) {
    add(GATE_TRIM, 0.3, rect(x - 0.85, x + 0.85, Y + 4.3, Y + 4.9));
    add(GATE_TRIM, 0.28, rect(x - 0.75, x + 0.75, Y + 6.2, Y + 8.2)); add(ARCHWAY, 0.32, rect(x - 0.5, x + 0.5, Y + 6.5, Y + 7.9));
  }
  for (const x of [-5.55, -2.5, 2.5, 5.55]) {
    add(GATE, 0.4, rect(x - 0.55, x + 0.55, Y - 1.5, TOP), 0.2);
    for (let i = 0; i < 9; i++) add(GATE_JOINT, 0.44, rect(x - 0.55, x + 0.55, Y + i + 0.45, Y + i + 0.55));
  }
  // kladí a hlavní římsa
  add(GATE, 0.46, rect(-6.5, 6.5, TOP, TOP + 1.4), 0);
  for (let i = -5; i <= 5; i++) add(GATE_TRIM, 0.5, rect(i * 1.12 - 0.22, i * 1.12 + 0.22, TOP + 0.4, TOP + 1.3));
  add(GATE_TRIM, 0.62, rect(-6.9, 6.9, TOP + 1.4, U), 0);
  // nástavec s pilastry, prázdným polem, římsou a štítem
  add(GATE, 0.24, rect(-2.95, 2.95, U, H), 0);
  add(GATE_JOINT, 0.28, rect(-1.9, 1.9, U + 0.25, U + 2.25)); add(GATE_TRIM, 0.28, rect(-1.95, 1.95, U + 2.4, H - 0.2));
  for (const x of [-2.45, 2.45]) add(GATE, 0.4, rect(x - 0.36, x + 0.36, U, H), 0.24);
  add(GATE_TRIM, 0.6, rect(-3.35, 3.35, H, H + 0.55), 0);
  add(GATE_TRIM, 0.5, [[-3.3, H + 0.55], [3.3, H + 0.55], [0, H + 2.05]], 0); add(GATE, 0.54, [[-2.5, H + 0.68], [2.5, H + 0.68], [0, H + 1.8]]);
  // prohnutá křídla a jehlance
  for (const e of [-1, 1]) {
    const wing: P2[] = [[e * 2.95, U], ...Array.from({ length: 5 }, (_, i): P2 => [e * (5.1 - 2.15 * Math.sin((i / 4) * Math.PI / 2)), U + 0.3 + 2.8 * (1 - Math.cos((i / 4) * Math.PI / 2))])];
    add(GATE, 0.2, e > 0 ? [[e * 2.95, U], [e * 5.1, U], ...wing.slice(1, -1), wing[wing.length - 1]] : [[e * 5.1, U], [e * 2.95, U], ...wing.slice(1).reverse()], 0);
    add(GATE, 0.5, rect(e * 5.55 - 0.48, e * 5.55 + 0.48, U, U + 1.2), 0); add(GATE_TRIM, 0.56, rect(e * 5.55 - 0.58, e * 5.55 + 0.58, U + 1.2, U + 1.4), 0);
    add(GATE, 0.4, [[e * 5.55 - 0.36, U + 1.4], [e * 5.55 + 0.36, U + 1.4], [e * 5.55 + 0.1, U + 4.3], [e * 5.55 - 0.1, U + 4.3]], 0);
  }
  return out;
}

/** balkon na III. nádvoří: nejnižší terén u průčelí (DMR tam klesá z 71,2 na 68,5 m), spodek desky a její pochozí líc */
export const BALCONY = { ground: 68.3, under: 75.45, top: 76.1 } as const;
/**
 * Vstup do jižního křídla ze III. nádvoří: balkon na sloupech nad dveřmi, v OSM plná budova 479465454. Obrys drží
 * OSM (střed vystupuje o 5,7 m), sloupy, zábradlí a vázy mají jen obecný tvar: autor dnešní podoby není ověřený (docs/ultra-hrad.md). Bez vlajek.
 */
function balcony(): CastlePart & { slabs: Slab[] } {
  const D = BALCONY.under + 0.45, stone = '#a59a83', dark = '#6d675b', iron = '#3f3c33', slabs: Slab[] = [];
  // s podél průčelí k východu, d od něj do nádvoří
  const p = (s: number, d: number): P2 => [6.3 + 0.8847 * s - 0.4662 * d, 74.63 - 0.4662 * s - 0.8847 * d];
  const edge: P2[] = [[-10.5, 0.1], [-10.5, 1.4], [-8, 1.4], [-5.7, 4], [-3.4, 5.3], [0.3, 5.7], [3.7, 4.5], [4.8, 2.7], [6.5, 1.4], [10.5, 1.4], [10.5, 0.1]];
  const grow = (e: number): P2[] => edge.map(([s, d], i) => p(s + e * Math.sign(s + 1) * (i % 10 ? 0.6 : 1), i % 10 ? d + e : 0));
  slabs.push({ pts: grow(0), y0: D - 0.45, y1: D, color: stone }, { pts: grow(0.25), y0: D, y1: D + 0.2, color: dark });
  const round = (s: number, d: number, r: number): P2[] => Array.from({ length: 6 }, (_, i) => p(s + r * Math.cos((i * Math.PI) / 3), d + r * Math.sin((i * Math.PI) / 3)));
  const square = (s: number, d: number, r: number): P2[] => [p(s - r, d - r), p(s + r, d - r), p(s + r, d + r), p(s - r, d + r)];
  // dvojice sloupů pod lomy balkonu, nad nimi pilířky s vázami
  // třetí číslo je terén pod soklem (DMR 5G), sokl je do něj zapuštěný
  for (const [s, d, g] of [[-10.1, 0.95, 68.93], [-7.8, 0.95, 68.84], [-5.4, 3.5, 69.52], [-3.2, 4.75, 69.86], [0.2, 5.15, 70.02], [3.4, 4.05, 69.65], [6.3, 0.95, 68.5], [10.1, 0.95, 68.48]]) {
    slabs.push({ pts: square(s, d, 0.36), y0: BALCONY.ground, y1: g + 1.1, color: stone }, { pts: round(s, d, 0.27), y0: g + 1.1, y1: D - 0.45, color: stone, shape: 'rim' });
    slabs.push({ pts: square(s, d + 0.12, 0.26), y0: D + 0.2, y1: D + 1.35, color: stone }, { pts: square(s, d + 0.12, 0.17), y0: D + 1.35, y1: D + 2.05, color: dark });
  }
  const line = edge.map(([s, d]) => p(s, d));
  for (const [y, h] of [[0.3, 0.07], [0.62, 0.22], [1.1, 0.08]]) slabs.push({ pts: line, y0: D + y, y1: D + y + h, color: iron, shape: 'rail' });
  // dvoje dveře pod balkonem, práh na terénu u zdi: kamenné ostění vystupuje před líc, dřevěná křídla s výplněmi a okno nad nimi leží 0,3 m za ním
  const doors = [-6.6, 2].flatMap((s): Plate[] => {
    const G = BALCONY.ground, a = Math.atan2(0.4662, -0.8847), c = p(s, 0);
    const add = (color: string, x0: number, x1: number, y0: number, y1: number, z1: number, z0?: number): Plate => ({ c, a, pts: [[x0, G + y0], [x1, G + y0], [x1, G + y1], [x0, G + y1]], z1, z0, color });
    return [
      add(stone, -1.6, -1.2, 0, 5.4, 0.34, 0), add(stone, 1.2, 1.6, 0, 5.4, 0.34, 0), add(stone, -1.6, 1.6, 5.4, 5.85, 0.34, 0),
      add(DOOR, -1.2, 1.2, 0, 5.4, 0.04), add(ARCHWAY, -1.08, 1.08, 4.15, 5.3, 0.09),
      ...[-0.6, 0.6].flatMap((x) => [add(DOOR_PANEL, x - 0.4, x + 0.4, 0.6, 1.7, 0.09), add(DOOR_PANEL, x - 0.4, x + 0.4, 1.95, 3.8, 0.09)]),
    ];
  });
  return { walls: [], slopes: [], blocks: [], plates: doors, slabs, far: { walls: [], slopes: [] } };
}

function palace(): CastlePart {
  const E = 89.7;
  const south = (p: P2[], axes?: number[], front: Front = FRONT.south, low = 56): Wall => ({ p, top: E, low, front, color: CREAM, axes });
  const court = (p: P2[], low = 66, color = CREAM): Wall => ({ p, top: E, low, front: FRONT.court, color });
  const slate = (eave: P3[], ridge: P3[]): Slope => ({ eave, ridge, color: SLATE, tile: false });
  const red = (eave: P3[], ridge: P3[], color = RED): Slope => ({ eave, ridge, color, tile: true });
  const walls: Wall[] = [
    // čelní pavilon k Hradčanskému náměstí a křídlo k rizalitu
    { ...south([[-167, 75.3], [-164, 91], [-138, 85], [-134, 89.2], [-114.5, 86.4]], [5, 8, 1, 6], FRONT.court, 62), color: YELLOW },
    south([[-114.5, 86.4], [-97, 80.7]], [5], FRONT.court, 62),
    south([[-97, 80.7], [-76, 89.7], [-29.5, 105.7], [25, 86.7], [36.3, 80.4]], [7, 15, 17, 4]),
    south([[36.3, 80.4], [32, 72.5], [42, 67.5], [63.3, 60.9]], [2, 3, 6]),
    // I. nádvoří a Matyášova brána
    court([[-132, 73.3], [-152.5, 79.5], [-154.2, 72.2], [-167, 75.3]]),
    court([[-145, 4], [-179.5, 11], [-176.3, 26.8], [-163.4, 24], [-164.5, 17], [-144, 12.8], [-141.5, 30.4], [-135.3, 55.5], [-132, 73.3]]),
    // severní křídlo se Španělským sálem
    court([[-41, -50.3], [-84.2, -57.5], [-82, -69.3], [-102, -71.8], [-146.6, -79.4], [-149.2, -55.3], [-145, 4]], 50),
    // II. nádvoří: stejná žlutá omítka jako plášť v Ultra
    court([[-123.5, 68.2], [-126.5, 23], [-132.3, -42]], 66, YELLOW),
    court([[-132.3, -42], [-81.1, -41.3]], 66, YELLOW),
    court([[-81.1, -41.3], [-80.7, 14], [-76.7, 45.6], [-74.3, 70], [-94.7, 68.2], [-123.5, 68.2]], 66, YELLOW),
    // III. nádvoří
    court([[-23.5, 86.9], [-48.9, 81.7], [-48.9, 70.7], [-56.2, 70.3], [-57.5, 48], [-59.6, -33], [-48.2, -31], [-48.4, -26.5], [-44, -26], [-41, -50.3]]),
    court([[42, 56], [39, 57.4], [-2, 79], [-23.5, 86.9]]),
    court([[61.7, 36.5], [59.2, 30.2], [58, 20.3], [44.5, 22], [47.8, 47.7], [40.3, 50.4], [42, 56]]),
  ];
  const slopes: Slope[] = [
    // jižní křídlo: břidlice, hřeben 97
    slate(at(E, [-164, 91], [-138, 85]), at(95.3, [-157, 83], [-133, 80.6])),
    slate(at(E, [-167, 75.3], [-164, 91]), at(95.3, [-160, 80], [-157, 83])),
    slate(at(E, [-152.5, 79.5], [-154.2, 72.2], [-167, 75.3]), at(95.3, [-157, 83], [-160, 80])),
    slate(at(E, [-132, 73.3], [-152.5, 79.5]), at(95.3, [-133, 80.6], [-157, 83])),
    slate(at(E, [-138, 85], [-134, 89.2]), [[-133, 80.6, 95.3], [-131, 81.5, 97.2]]),
    slate(at(E, [-134, 89.2], [-114.5, 86.4], [-97, 80.7], [-76, 89.7], [-29.5, 105.7]),
      at(97.2, [-131, 81.5], [-124, 78.6], [-91, 75], [-77, 79], [-57, 87.8], [-28.8, 96.8])),
    slate(at(E, [-29.5, 105.7], [25, 86.7], [36.3, 80.4]), at(97.2, [-28.8, 96.8], [7, 84.2], [23.3, 76.7])),
    slate(at(E, [36.3, 80.4], [32, 72.5]), [[23.3, 76.7, 97.2], [25.2, 71, 94.4]]),
    // úsek před Ludvíkovým křídlem má nižší hřeben a pálenou krytinu (fotografie z věže Staroměstské radnice)
    red(at(E, [32, 72.5], [42, 67.5], [63.3, 60.9]), at(94.4, [25.2, 71], [47.7, 60.2], [61, 53.5]), OLD_RED),
    red(at(E, [42, 56], [39, 57.4]), at(94.4, [56, 55.3], [47.7, 60.2], [25.2, 71]), OLD_RED),
    slate(at(E, [39, 57.4], [-2, 79]), [[25.2, 71, 94.4], [23.3, 76.7, 97.2], [7, 84.2, 97.2]]),
    slate(at(E, [-2, 79], [-23.5, 86.9]), at(97.2, [7, 84.2], [-28.8, 96.8])),
    slate(at(E, [-23.5, 86.9], [-48.9, 81.7]), at(97.2, [-28.8, 96.8], [-57, 87.8])),
    slate(at(E, [-48.9, 81.7], [-48.9, 70.7], [-56.2, 70.3]), [[-57, 87.8, 97.2], [-55, 78, 95], [-59, 73, 92.5]]),
    slate(at(E, [-94.7, 68.2], [-123.5, 68.2]), at(97.2, [-91, 75], [-124, 78.6])),
    slate(at(E, [-74.3, 70], [-94.7, 68.2]), at(97.2, [-77, 79], [-91, 75])),
    // střední křídlo mezi II. a III. nádvořím
    red(at(E, [-81.1, -41.3], [-80.7, 14], [-76.7, 45.6], [-74.3, 70]), [[-69, -42.5, 97.5], [-69, 15.5, 97.6], [-65, 68.6, 97.6]]),
    red(at(E, [-56.2, 70.3], [-57.5, 48], [-59.6, -33]), [[-65, 68.6, 97.6], [-69, 15.5, 97.6], [-69, -42.5, 97.5]]),
    // úžlabí a světlík mezi středním a jižním křídlem
    slate(at(88, [-70, 77], [-62, 82]), at(97.2, [-77, 79], [-57, 87.8])),
    slate(at(88, [-62, 82], [-70, 77]), [[-57, 87.8, 97.2], [-55, 78, 95], [-59, 73, 92.5], [-56.2, 70.3, E], [-65, 68.6, 97.6], [-74.3, 70, E], [-77, 79, 97.2]]),
    slate([[-132, 73.3, E], [-126.5, 75, 97.7], [-123.5, 68.2, E]], [[-133, 80.6, 95.3], [-131, 81.5, 97.2], [-124, 78.6, 97.2]]),
    // západní křídlo mezi I. a II. nádvořím
    red(at(E, [-149.2, -55.3], [-145, 4], [-144, 12.8], [-141.5, 30.4], [-135.3, 55.5], [-132, 73.3]), at(97.7, [-141, -53], [-136, 8], [-134, 23], [-128.6, 60.4], [-126.5, 75]), WEST_TILE),
    red(at(E, [-123.5, 68.2], [-126.5, 23], [-132.3, -42]), at(97.7, [-126.5, 75], [-134, 23], [-136, 8], [-141, -53]), WEST_TILE),
    red(at(E, [-179.5, 11], [-176.3, 26.8]), [[-170.7, 16.5, 95.4]]),
    red(at(E, [-176.3, 26.8], [-163.4, 24]), [[-170.7, 16.5, 95.4]]),
    red(at(E, [-163.4, 24], [-164.5, 17]), [[-170.7, 16.5, 95.4]]),
    red(at(E, [-164.5, 17], [-144, 12.8]), [[-170.7, 16.5, 95.4], [-138.9, 7.4, 95.4]]),
    red(at(E, [-145, 4], [-179.5, 11]), [[-138.9, 7.4, 95.4], [-170.7, 16.5, 95.4]]),
    // Španělský sál a severní křídlo
    slate(at(E, [-82, -69.3], [-102, -71.8], [-146.6, -79.4]), at(101.6, [-100.4, -58.8], [-135.4, -64.4])),
    slate(at(E, [-146.6, -79.4], [-149.2, -55.3]), [[-135.4, -64.4, 101.6]]),
    slate(at(E, [-84.2, -57.5], [-82, -69.3]), [[-100.4, -58.8, 101.6]]),
    slate([[-149.2, -55.3, E], [-141, -53, 97.7], [-132.3, -42, E], [-81.1, -41.3, E], [-69, -42.5, 97.5]],
      [[-135.4, -64.4, 101.6], [-100.4, -58.8, 101.6], [-79, -47.7, 97.4]]),
    slate(at(E, [-41, -50.3], [-84.2, -57.5]), [[-49.2, -41.2, 97.2], [-79, -47.7, 97.4], [-100.4, -58.8, 101.6]]),
    slate(at(E, [-59.6, -33], [-48.2, -31]), [[-69, -42.5, 97.5], [-49.2, -41.2, 97.2]]),
    slate([[-69, -42.5, 97.5]], [[-49.2, -41.2, 97.2], [-79, -47.7, 97.4]]),
    slate(at(E, [-48.2, -31], [-44, -26], [-41, -50.3]), [[-49.2, -41.2, 97.2]]),
  ];
  // Starý královský palác: příčné křídlo, Vladislavský sál, sněmovna a Ludvíkovo křídlo
  slopes.push(
    red(at(E, [44.5, 22], [47.8, 47.7], [40.3, 50.4], [42, 56]), at(97.2, [52, 26], [54.6, 46], [56, 55.3]), OLD_RED),
    red(at(E, [58, 20.3], [44.5, 22]), [[52, 26, 97.2]], OLD_RED),
    red([...at(E, [63.3, 60.9]), [62.3, 45.6, 95], ...at(E, [61.7, 36.5], [59.2, 30.2], [58, 20.3])], at(97.2, [56, 55.3], [54.6, 46], [52, 26]), OLD_RED),
    red(at(88.4, [62.3, 55.3], [124, 55.1]), at(98, [55, 45.6], [124, 45.6]), OLD_RED),
    red(at(88.6, [92.5, 36.5], [61.7, 36.5]), at(98, [101.6, 45.6], [55, 45.6]), OLD_RED),
    red(at(89, [92.5, 10.8], [92.5, 36.5]), at(97.5, [101.2, 18], [101.6, 45.6]), OLD_RED),
    red(at(89, [109.8, 10.5], [92.5, 10.8]), [[101.2, 18, 97.5]], OLD_RED),
    red([[109.2, 38.5, 89.8], [109.8, 10.5, 89]], at(97.5, [101.6, 45.6], [101.2, 18]), OLD_RED),
    red([[109.8, 17, 89], [109.2, 38.5, 89.8]], at(97.5, [116.7, 24.5], [117, 45.6]), OLD_RED),
    red([[109.2, 38.5, 89.8]], at(98, [117, 45.6], [101.6, 45.6]), OLD_RED),
    red(at(89, [124.5, 17.2], [109.8, 17]), [[116.7, 24.5, 97.5]], OLD_RED),
    red(at(89, [124, 45.6], [124.5, 17.2]), at(97.5, [117, 45.6], [116.7, 24.5]), OLD_RED),
    red(at(87.8, [63.3, 55.3], [63.1, 81.2]), at(94.4, [69, 50], [69, 73.7]), NEW_RED),
    red(at(87.8, [63.1, 81.2], [74.3, 81.3]), [[69, 73.7, 94.4]], NEW_RED),
    red(at(87.8, [74.3, 81.3], [74.3, 55.3]), at(94.4, [69, 73.7], [69, 50]), NEW_RED),
    red(at(86.4, [75.5, 57.4], [123, 57.3]), at(88.4, [75.5, 55.2], [123, 55.1]), OLD_RED),
  );
  walls.push(
    { p: [[63.3, 60.9], [63.1, 81.2], [74.3, 81.3], [74.3, 55.3]], top: 87.8, low: 53, front: FRONT.ludvik, color: STONE, axes: [4, 1, 5] },
    { p: [[74.3, 55.3], [124, 55.1]], top: 88.4, low: 53, front: FRONT.vladislav, color: SGRAFFITO, axes: [5] },
    { p: [[124.5, 17.2], [109.8, 17], [109.8, 10.5], [92.5, 10.8], [92.5, 36.5], [61.7, 36.5]], top: 89, low: 62, front: FRONT.court, color: SGRAFFITO },
    { p: [[124, 38], [124.5, 17.2]], top: 89, low: 62, front: FRONT.court, color: SGRAFFITO },
    // hrázděná chodba pod okapem sálu
    { p: [[75.5, 57.3], [123, 57.2]], top: 86.4, low: 83.2, front: FRONT.gallery, color: '#e3ddcf' },
  );
  // štít sálu nad střechou kostela Všech svatých
  const gable: Slope = { eave: [[124, 55.1, 87.1], [124, 36.5, 87.1]], ridge: [[124, 45.6, 98]], color: '#ddd6c6', tile: false, gable: true };
  slopes.push(gable);
  const chimney = (u: number, v: number, y0: number, y1: number, w = 1.6, d = 1, color = CHIMNEY): Block => ({ c: [u, v], w, d, a: 0, y0, y1, color });
  // komíny jižního křídla stojí na hřebeni, Ludvíkovo křídlo a sál mají vysoké u okapu
  const blocks: Block[] = [
    [-117, 78], [-84, 77.2], [-64, 85], [-44, 92.3], [-14, 91.7], [4, 85.5], [15, 80.5],
  ].map(([u, v]) => chimney(u, v, 95.5, 99.2, 2.2, 1));
  // Z dálky stačí jižní líc sedmi komínů na hřebeni. Sdílejí polohu a výšku s blízkými.
  const stacks: Slope[] = blocks.map(({ c: [u, v], w, y0, y1, color }) => ({
    eave: at(y0, [u - w / 2, v], [u + w / 2, v]), ridge: at(y1, [u - w / 2, v], [u + w / 2, v]),
    color, tile: false, gable: true,
  }));
  // u Starého paláce je hřeben o 2,7 m níž
  blocks.push(chimney(36, 65.8, 92.8, 96.5, 2.2, 1), chimney(48, 60, 92.8, 96.5, 2.2, 1));
  blocks.push(chimney(65, 68, 88, 96.4, 1.6, 1.6, OLD_CHIMNEY), chimney(66.5, 57, 90, 95.5, 1.4, 1.2, OLD_CHIMNEY), chimney(119, 50, 91, 98.6, 1.7, 1.3, OLD_CHIMNEY));
  // vikýře jižního křídla po dvou až třech osách
  for (const [a, b, n] of [[[-72, 87.2], [-33, 101], 6], [[-22, 99.4], [18, 85.2], 5]] as const) {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      blocks.push({ c: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], w: 1.3, d: 1.8, a: Math.atan2(b[1] - a[1], b[0] - a[0]), y0: 91, y1: 93.3, color: '#6f8d84', cap: '#7f9c92' });
    }
  }
  const plates = matthiasGate();
  const S = 97.2, W = 97.7;
  const far: CastlePart['far'] = {
    walls: [
      { ...south([[-167, 75.3], [-164, 88.5], [-114.5, 81.04]], undefined, FRONT.court, 62), color: YELLOW },
      south([[-114.5, 81.04], [-97, 78.4]], undefined, FRONT.court, 62),
      south([[-97, 78.4], [-29.5, 105.7], [36.3, 80.4], [31.3, 71], [63.3, 60]]),
      court([[-41, -50.3], [-102, -71.8], [-146.6, -79.4], [-149.2, -55.3], [-132, 73.3]], 50),
      { p: [[63.3, 60], [63.1, 81.2], [74.3, 81.3], [74.3, 55.3]], top: 87.8, low: 53, front: FRONT.ludvik, color: STONE },
      { p: [[74.3, 55.3], [124, 55.1]], top: 88.4, low: 53, front: FRONT.vladislav, color: SGRAFFITO },
      { p: [[124.5, 17.2], [92.5, 17]], top: 89, low: 62, front: FRONT.court, color: SGRAFFITO },
      { p: [[124, 38], [124.5, 17.2]], top: 89, low: 62, front: FRONT.court, color: SGRAFFITO },
    ],
    slopes: [
      ...stacks,
      slate(at(E, [-167, 75.3], [-164, 88.5], [-97, 78.4], [-29.5, 105.7], [36.3, 80.4]), at(S, [-158, 81], [-91, 75], [-28.8, 96.8], [23.3, 76.7])),
      slate(at(E, [36.3, 80.4], [31.3, 71]), [[23.3, 76.7, S], [25.2, 71, 95]]),
      red(at(E, [31.3, 71], [63.3, 60]), at(95, [25.2, 71], [61, 53.5]), OLD_RED),
      red(at(E, [42, 56]), at(95, [61, 53.5], [25.2, 71]), OLD_RED),
      slate(at(E, [42, 56], [-23.5, 86.9], [-48.9, 81.7]), [[25.2, 71, 95], [23.3, 76.7, S], [-28.8, 96.8, S], [-57, 87.8, S]]),
      slate(at(E, [-94.7, 68.2], [-167, 75.3]), at(S, [-91, 75], [-158, 81])),
      red(at(E, [-81.1, -41.3], [-74.3, 70]), at(97.6, [-69, -42.5], [-65, 80])),
      red(at(E, [-56.2, 70.3], [-59.6, -33]), at(97.6, [-65, 80], [-69, -42.5])),
      red(at(E, [-149.2, -55.3], [-132, 73.3]), at(W, [-141, -53], [-126.5, 75])),
      red(at(E, [-123.5, 68.2], [-132.3, -42]), at(W, [-126.5, 75], [-141, -53])),
      slate(at(E, [-41, -50.3], [-102, -71.8], [-146.6, -79.4], [-149.2, -55.3]), [[-49.2, -41.2, 97.2], [-100.4, -58.8, 101.6], [-135.4, -64.4, 101.6]]),
      slate(at(E, [-149.2, -55.3], [-48.2, -31]), [[-135.4, -64.4, 101.6], [-100.4, -58.8, 101.6], [-49.2, -41.2, 97.2]]),
      red(at(88.4, [62.3, 55.3], [124, 55.1]), at(98, [55, 45.6], [124, 45.6]), OLD_RED),
      red(at(88.6, [124, 36.5], [61.7, 36.5]), at(98, [124, 45.6], [55, 45.6]), OLD_RED),
      red(at(E, [51, 21], [42, 56]), at(S, [52, 26], [56, 55.3]), OLD_RED),
      red(at(E, [61.7, 36.5], [51, 21]), at(S, [56, 55.3], [52, 26]), OLD_RED),
      red(at(89, [124, 45.6], [124.5, 17.2], [92.5, 17], [92.5, 36.5]), at(97.5, [108, 45.6], [108, 25]), OLD_RED),
      red(at(87.8, [63.3, 55.3], [63.1, 81.2], [74.3, 81.3], [74.3, 55.3]), [[69, 50, 94.4], [69, 73.7, 94.4], [69, 73.7, 94.4], [69, 50, 94.4]], NEW_RED),
      gable,
    ],
  };
  return { walls, slopes, blocks, plates, far };
}

function allSaints(): CastlePart {
  const E = 87.1, ring: P2[] = [[124, 55.1], [140.8, 55.6], [148.8, 52.4], [155.4, 48.6], [154.4, 41.6], [149.8, 40.2], [141.5, 36], [124.5, 35.4]];
  const red = (eave: P3[], ridge: P3[]): Slope => ({ eave, ridge, color: RED, tile: true });
  return {
    walls: [
      { p: ring.slice(0, 2), top: E, low: 55, front: FRONT.church, color: PLASTER, axes: [2] },
      { p: ring.slice(1), top: E, low: 55, front: FRONT.church, color: '#a39a86', axes: [1, 1, 1, 1, 1, 2] },
    ],
    slopes: [
      red(at(E, ring[0], ring[1], ring[2]), at(95.6, [124, 45.8], [137, 46.2], [149, 46.3])),
      red(at(E, ring[2], ring[3], ring[4], ring[5]), at(95.6, [149, 46.3])),
      red(at(E, ring[5], ring[6], ring[7]), at(95.6, [149, 46.3], [137, 46.2], [124, 45.8])),
    ],
    blocks: [],
    far: {
      walls: [{ p: [ring[0], [142, 55.6], ring[3], ring[4], ring[7]], top: E, low: 55, front: FRONT.church, color: '#b3ac9e' }],
      slopes: [red(at(E, ring[0], [142, 55.6], ring[3], ring[4], ring[7]), at(95.6, [124, 45.8], [149, 46.3], [149, 46.3], [124, 45.8]))],
    },
  };
}

// Tytéž osy a šířky jako na plášti Ultra, od západu k východu. Každý díl
// OSM nese vlastní sokl a arkýř namísto běžného domu od úrovně zahrady.
export const LADIES_TERRACE_STONE = '#bfb6a2';
export const LADIES_TERRACES = [
  [171.1, 7.8, 476905454], [193.7, 8.6, 476905452], [215.6, 9.8, 476905450],
  [232.6, 17.6, 476905448], [248.5, 10.2, 476905446], [270, 8.4, 476905443], [292.9, 7.8, 476905442],
] as const;
const ladiesSouth: P2[] = [[161, 56.8], [218.5, 48.4], [262, 39.9], [289, 36.7], [303, 35.7]];

function ladiesTerrace(u: number, width: number): CastlePart {
  const i = ladiesSouth.findIndex(([x]) => x > u);
  const [x, z] = ladiesSouth[i - 1], [x1, z1] = ladiesSouth[i];
  const slope = (z1 - z) / (x1 - x), v = z + slope * (u - x), scale = 1 / Math.hypot(1, slope);
  const point = (a: number, b: number): P2 => [u + (a - b * slope) * scale, v + (b + a * slope) * scale];
  // Zadní hrany zajíždějí do průčelí i u zlomu stěny. Líc zůstává pod pláštěm Ultra.
  const ring = (extra: number) => {
    const h = width / 2 + extra;
    return [point(-h, -0.75), point(-h + 0.46, 1.1 + extra), point(-h + 2.3, 3.4 + extra),
      point(h - 2.3, 3.4 + extra), point(h - 0.46, 1.1 + extra), point(h, -0.75)];
  };
  const top = ring(0), foot = ring(1.7);
  const slopes: Slope[] = top.slice(1).map((b, j) => ({
    eave: at(48, foot[j], foot[j + 1]), ridge: at(64.2, top[j], b), gable: true, tile: false, color: LADIES_TERRACE_STONE,
  }));
  slopes.push({ eave: at(68.9, ...top), ridge: [], tile: false, color: '#a7a596' });
  return { walls: [{ p: top, low: 64.2, top: 68.9, color: GREEN, front: FRONT.ladies, axes: [1, 1, width > 15 ? 2 : 1, 1, 1] }],
    slopes, blocks: [], far: { walls: [], slopes: [] } };
}

function ladies(): CastlePart {
  const E = 78.5, R = 85.1;
  const red = (eave: P3[], ridge: P3[], color = RED): Slope => ({ eave, ridge, color, tile: true });
  const wall = (p: P2[], axes?: number[], front: Front = FRONT.ladies): Wall => ({ p, top: E, low: 48, front, color: GREEN, axes });
  const inner = (p: P2[]): Wall => ({ ...wall(p, undefined, FRONT.plain), low: 60 });
  const walls: Wall[] = [
    // 16 + 13 + 11 + 4 os podle fotografie z Petřína
    wall(ladiesSouth, [16, 13, 11, 4]),
    wall([[154, 40], [155.5, 46], [159.5, 46], [161, 56.8]], [3, 1, 3]),
    wall([[303, 35.7], [301.4, 1.8]], [8], FRONT.plain),
    ...streetAxes.map((axes, i): Wall => ({
      p: [street[i], street[i + 1]], top: E, low: 48,
      front: STREET_GRILLED.has(i) ? FRONT.ladiesGrilled : FRONT.ladiesStreet,
      color: '#e5dfd0', axes: [axes],
    })),
    inner([[170.2, 32], [198, 28.2], [199.2, 38], [171.5, 42], [170.2, 32]]),
    inner([[209.5, 24.8], [239, 18], [240, 29.5], [211.4, 36.2], [209.5, 24.8]]),
    inner([[265.7, 10], [286, 9.4], [286.5, 21.8], [266.6, 23.7], [265.7, 10]]),
    wall([[147.5, 22.5], [141.5, 31.5], [141.5, 39.5], [154, 40]], undefined, FRONT.plain),
  ];
  const slopes: Slope[] = [
    red(at(E, [161, 56.8], [218.5, 48.4], [262, 39.9], [303, 35.7]), at(R, [166, 49.5], [206, 43.8], [247, 34.7], [269, 31], [296, 27])),
    red(at(E, [303, 35.7], [301.4, 1.8]), [[296, 27, R], [294.6, 5.4, 82.3]]),
    red(at(E, [301.4, 1.8], [289, 0.7], [261, 1.5], [251, 2.4], [222, 9.3], [195, 17.3], [154, 20.7], [147.5, 22.5]),
      [[294.6, 5.4, 82.3], [264, 6.5, 82.3], ...at(R, [258, 7], [232, 12.8], [203, 20.6], [160.4, 26.4], [150, 27.2])]),
    red(at(E, [147.5, 22.5], [141.5, 31.5], [141.5, 39.5], [154, 40]), at(R, [150, 27.2], [148, 34])),
    red(at(E, [154, 40], [155.5, 46], [161, 56.8]), at(R, [148, 34], [160.4, 38], [166, 49.5])),
    red(at(R, [160.4, 26.4], [150, 27.2]), at(R, [160.4, 38], [148, 34])),
    // křídla kolem tří dvorů
    red(at(E, [198, 28.2], [170.2, 32]), at(R, [203, 20.6], [160.4, 26.4])),
    red(at(E, [170.2, 32], [171.5, 42]), at(R, [160.4, 26.4], [160.4, 38], [166, 49.5])),
    red(at(E, [171.5, 42], [199.2, 38]), at(R, [166, 49.5], [206, 43.8])),
    red(at(E, [199.2, 38], [198, 28.2]), at(R, [206, 43.8], [203, 20.6])),
    red(at(E, [209.5, 24.8], [211.4, 36.2]), at(R, [203, 20.6], [206, 43.8])),
    red(at(E, [211.4, 36.2], [240, 29.5]), at(R, [206, 43.8], [247, 34.7])),
    red(at(E, [240, 29.5], [239, 18]), [[247, 34.7, R], [246, 28, 84], [245, 14, 84], [232, 12.8, R]]),
    // mezi středním a východním dvorem stojí dvě souběžná křídla s úžlabím
    red(at(79, [252.5, 14], [252.5, 27]), at(84, [245, 14], [246, 28])),
    red(at(79, [252.5, 27], [252.5, 14]), at(84.5, [260.5, 29], [259.5, 10])),
    red([[252.5, 27, 79]], [[246, 28, 84], [247, 34.7, R], [269, 31, R], [260.5, 29, 84.5]]),
    red([[252.5, 14, 79]], [[259.5, 10, 84.5], [258, 7, R], [232, 12.8, R], [245, 14, 84]]),
    red(at(E, [239, 18], [209.5, 24.8]), at(R, [232, 12.8], [203, 20.6])),
    red(at(E, [265.7, 10], [266.6, 23.7]), [[258, 7, R], [259.5, 10, 84.5], [260.5, 29, 84.5], [269, 31, R]]),
    red(at(E, [266.6, 23.7], [286.5, 21.8]), at(R, [269, 31], [296, 27])),
    red(at(E, [286.5, 21.8], [286, 9.4]), [[296, 27, R], [294.6, 5.4, 82.3]]),
    red(at(E, [286, 9.4], [265.7, 10]), [[294.6, 5.4, 82.3], [258, 7, R]]),
  ];
  const far: CastlePart['far'] = {
    walls: [wall([[161, 56.8], [303, 32.6]]), wall([[141.5, 39.5], [161, 56.8]]),
      wall([[303, 32.6], [301.4, 1.8]], undefined, FRONT.plain),
      { p: [[301.4, 1.8], [251, 2.4], [147.5, 22.5], [141.5, 39.5]], top: E, low: 48, front: FRONT.ladiesStreet, color: '#e5dfd0' }],
    slopes: [
      // Světlá atika a trojúhelný štít podle osy a rozměrů modelu Ultra.
      { eave: at(E, [161, 56.8], [303, 32.6]), ridge: at(E + 0.8, [161, 56.8], [303, 32.6]), color: '#ebe2cc', tile: false, gable: true },
      { eave: at(E + 0.8, [223.7, 46.11], [240.9, 43.18]), ridge: [[232.3, 44.65, 80.82]], color: '#ebe2cc', tile: false, gable: true },
      red(at(E, [161, 56.8], [303, 32.6]), at(R, [166, 49.5], [247, 34.7], [296, 27])),
      red(at(E, [303, 32.6], [301.4, 1.8]), [[296, 27, R], [294.6, 5.4, 82.3]]),
      red(at(E, [301.4, 1.8], [251, 2.4], [147.5, 22.5]), at(R, [294.6, 5.4], [258, 7], [150, 27.2])),
      red(at(E, [147.5, 22.5], [141.5, 39.5], [161, 56.8]), at(R, [150, 27.2], [166, 49.5])),
      // vnitřní strany střech ke dvorům
      red(at(E, [286.5, 21.8], [171.5, 42]), at(R, [296, 27], [247, 34.7], [166, 49.5])),
      red(at(E, [170.2, 32], [286, 9.4]), at(R, [150, 27.2], [258, 7], [294.6, 5.4])),
    ],
  };
  const entrance = farPortico();
  far.walls.push(...entrance.walls);
  far.slopes.push(...entrance.slopes);
  return { walls, slopes, blocks: [...gardenWall, ...gardenRailing], plates: [...windowGrilles(), ...stoneCourses()], far };
}

/** Kolize balkonu v rámci (u, v): obrys desky a sokly sloupů. Pod deskou se prochází ke dveřím. */
export function balconyCollision(): { deck: P2[]; posts: P2[][] } {
  const { slabs } = balcony();
  return { deck: slabs[1].pts, posts: slabs.filter((b) => b.y0 === BALCONY.ground).map((b) => b.pts) };
}

/** kaple sv. Kříže: dlažba, okap a hřeben (m nad hladinou) */
export const CHAPEL = { ground: 72, eave: 86, ridge: 88.8, top: 93.6 } as const;
/** výklenky závěru se sochami, výšky nad dlažbou; podrobný výklenek v Ultra leží uvnitř i proti ploškám hrubé klenby */
export const CHAPEL_NICHE = { hw: 0.68, y0: 6.6, spring: 9.6, depth: 0.6 } as const;
const CHAPEL_NW: P2 = [-96.01, 33.1], CHAPEL_SW: P2 = [-94.6, 60.56];
/** schody ke dvojím dveřím kaple; pochozí plochy jim dávají sochy téže kaple (courtyardModels.ts) */
export function chapelSteps(): Slab[] {
  const [a, b] = [CHAPEL_NW, CHAPEL_SW], L = Math.hypot(b[0] - a[0], b[1] - a[1]), du = (b[0] - a[0]) / L, dv = (b[1] - a[1]) / L, G = CHAPEL.ground;
  const p = (x: number, d: number): P2 => [a[0] + du * x - dv * d, a[1] + dv * x + du * d];
  return [0.5, 6.5].flatMap((axis) => Array.from({ length: 5 }, (_, j): Slab => {
    const x = (axis * L) / 7, d = 2.1 - j * 0.33;
    return { pts: [p(x - 1.6, 0), p(x + 1.6, 0), p(x + 1.6, d), p(x - 1.6, d)], y0: j ? G + j * 0.18 : G - 1, y1: G + (j + 1) * 0.18, color: '#9c9382' };
  }));
}
/**
 * Kaple sv. Kříže na II. nádvoří (A. Lurago 1756–1763, úprava 1852–1858) podle fotografií: k západu pět vysokých oken pod
 * štíty a na krajích dveře se schody, k severu zaoblený závěr se třemi okny a dvěma výklenky, nad ním lucerna, v OSM
 * samostatná budova 455569006. Obrys drží OSM. Bez znaku nad vchodem.
 */
function holyCross(): CastlePart {
  const G = CHAPEL.ground, E = CHAPEL.eave, R = CHAPEL.ridge, color = '#ddd8ca', trim = '#c9c2b0', dark = '#4a3a2c', lead = '#4c5450';
  const NE: P2 = [-84.17, 32.86], NW = CHAPEL_NW, SW = CHAPEL_SW, SE: P2 = [-81.74, 59.63];
  const apse: P2[] = [NE, [-84.88, 30.77], [-86.21, 29.2], [-88.17, 28.15], [-90.31, 27.87], [-92.25, 28.21], [-94.56, 29.8], [-95.6, 31.44], NW];
  const wall = (p: P2[], front: Front = FRONT.chapel, axes?: number[]): Wall => ({ p, top: E, low: 66, front, color, axes });
  const n: P3 = [-90, 35.2, R], s: P3 = [-88.4, 55, R], slate = (eave: P3[], ridge: P3[]): Slope => ({ eave, ridge, color: SLATE, tile: false });
  const slopes = [slate(at(E, NW, SW), [n, s]), slate(at(E, SW, SE), [s]), slate(at(E, SE, NE), [s, n])];
  const walls = [wall([NW, SW], FRONT.chapel, [7]), wall([SW, SE], FRONT.plain), wall([SE, NE], FRONT.chapel, [7])];
  // okna a výklenky závěru se střídají
  const recess: Recess = { hw: CHAPEL_NICHE.hw, y0: G + CHAPEL_NICHE.y0, spring: G + CHAPEL_NICHE.spring, depth: CHAPEL_NICHE.depth, color: '#b5afa1' };
  apse.slice(1).forEach((q, i) => walls.push({ ...wall([apse[i], q], [1, 3, 5].includes(i) ? FRONT.chapel : FRONT.plain, [1]), recess: i === 2 || i === 4 ? recess : undefined }));
  // západní strana: osa s měřená od severu, d před lícem
  const L = Math.hypot(SW[0] - NW[0], SW[1] - NW[1]), du = (SW[0] - NW[0]) / L, dv = (SW[1] - NW[1]) / L, bay = L / 7;
  const p = (x: number, d: number): P2 => [NW[0] + du * x - dv * d, NW[1] + dv * x + du * d], a = Math.atan2(dv, du);
  const plates: Plate[] = [], slabs: Slab[] = [];
  const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  for (let i = 0; i < 7; i++) {
    const c = p((i + 0.5) * bay, 0);
    if (i % 6) {
      plates.push({ c, a, pts: rect(-1.35, 1.35, G + 5.45, G + 5.75), z1: 0.22, z0: 0, color: trim }, { c, a, pts: [[-1.5, G + 11.5], [1.5, G + 11.5], [0, G + 12.45]], z1: 0.26, z0: 0, color: trim });
      continue;
    }
    plates.push({ c, a, pts: rect(-1.15, 1.15, G, G + 4.6), z1: 0.14, z0: 0, color: trim }, { c, a, pts: rect(-0.8, 0.8, G + 0.9, G + 4.2), z1: 0.2, color: dark }, { c, a, pts: rect(-1.45, 1.45, G + 4.6, G + 4.95), z1: 0.4, z0: 0, color: trim });
  }
  slabs.push(...chapelSteps());
  // výklenky závěru se sochami (sochy staví castle/courtyardModels.ts)
  for (const i of [2, 4]) {
    const [q, r] = [apse[i], apse[i + 1]], c: P2 = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], b = Math.atan2(r[1] - q[1], r[0] - q[0]);
    plates.push({ c, a: b, pts: rect(-0.75, 0.75, G + 6.1, G + 6.6), z1: 0.6, z0: 0, color: trim });
  }
  // hlavní římsa a kordon pod okny vystupují před líc
  const ring = [...apse.slice(0, -1), NW, SW, SE], mid: P2 = [-88.8, 44.5];
  const grow = (d: number): P2[] => ring.map(([u, v]) => { const l = Math.hypot(u - mid[0], v - mid[1]); return [u + (Math.abs(u - mid[0]) > 3 ? Math.sign(u - mid[0]) * d : ((u - mid[0]) / l) * d), v + ((v - mid[1]) / l) * d]; });
  slabs.push({ pts: grow(0.45), y0: E - 0.45, y1: E + 0.04, color: trim }, { pts: grow(0.2), y0: E - 0.8, y1: E - 0.45, color });
  // lucerna: osmiboký dřík, stříška s makovicí a kříž
  const [lu, lv] = [-89.98, 34.94], oct = (r: number): P2[] => Array.from({ length: 8 }, (_, i) => [lu + r * Math.cos((i + 0.5) * Math.PI / 4), lv + r * Math.sin((i + 0.5) * Math.PI / 4)]);
  slabs.push({ pts: oct(1.2), y0: R - 1.2, y1: 91, color, shape: 'rim' }, { pts: oct(1.45), y0: 91, y1: 91.2, color: trim });
  const o = oct(1.4).reverse(), dome = oct(0.95).reverse();
  slopes.push(slate(at(91.2, ...o, o[0]), at(92, ...dome, dome[0])), slate(at(92, ...dome, dome[0]), [[lu, lv, 92.8]]));
  slabs.push({ pts: [[lu - 0.06, lv - 0.06], [lu + 0.06, lv - 0.06], [lu + 0.06, lv + 0.06], [lu - 0.06, lv + 0.06]], y0: 92.6, y1: CHAPEL.top, color: lead }, { pts: [[lu - 0.06, lv - 0.35], [lu + 0.06, lv - 0.35], [lu + 0.06, lv + 0.35], [lu - 0.06, lv + 0.35]], y0: 93.1, y1: 93.22, color: lead });
  const far = { walls: [wall([NW, SW], FRONT.chapel, [7]), wall([SW, SE], FRONT.plain), wall([SE, NE], FRONT.chapel, [7]), wall([NE, [-90.31, 27.87], NW], FRONT.plain)],
    slopes: [...slopes.slice(0, 3), slate(at(E, NE, [-90.31, 27.87], NW), [n])] };
  slopes.push(slate(at(E, ...apse), [n]));
  return { walls, slopes, blocks: [], plates, slabs, far };
}

/** Krytá chodba na oblouku mezi Starým palácem a královskou oratoří katedrály (OSM 901190410); prochází se pod ní. */
function oratoryPassage(): CastlePart {
  // spodek nad pásem malých oken nádvoří (s ostěním do 75,75 m), jinak by z nich na zdi zbyl proužek
  const LOW = 75.9, E = 81.2, R = 82.7, east: P2[] = [[57.16, 20.45], [55.29, 8.1]], west: P2[] = [[51.72, 7.93], [52.86, 15.41], [53.57, 20.91]];
  const ridge: P3[] = at(R, [55.4, 20.7], [53.5, 8]), wall = (p: P2[]): Wall => ({ p, top: E, low: LOW, front: FRONT.court, color: STONE });
  const walls = [wall(east), wall(west)], slopes: Slope[] = [{ eave: at(E, ...east), ridge, color: OLD_RED, tile: true }, { eave: at(E, ...west), ridge: [...ridge].reverse(), color: OLD_RED, tile: true }];
  return { walls, slopes, blocks: [], slabs: [{ pts: [...east, ...west], y0: LOW - 0.25, y1: LOW, color: STONE }], far: { walls, slopes } };
}

/** Paláce podle budovy OSM, která geometrii nese; katedrálu přidává cathedralPlan.ts. */
export const PALACE_PARTS: ReadonlyMap<number, () => CastlePart> = new Map([
  [3367557, palace],
  [1568419129, allSaints],
  [28649, ladies],
  ...LADIES_TERRACES.map(([u, w, id]) => [id, () => ladiesTerrace(u, w)] as const),
  [PORTICO, portico],
  [479465454, balcony],
  [1568419064, holyCross],
  [901190410, oratoryPassage],
  [LOBKOWICZ, lobkowicz],
  [BLACK_TOWER, blackTower],
  [FOREWALL, forewall],
  [EAST_GATE, eastGate],
]);
/** Budovy, jejichž vykreslení převzala jiná část; kolize, vstupy a noční zóny dál platí podle OSM. */
export const CASTLE_COVERED: ReadonlySet<number> = new Set([PORTICO_BACK, 455569006, 1052956887, 479512076, 1175378493, 1175378494, 481427404, 480145508, 480145509]);
/**
 * Podrobný plášť jižního průčelí v Ultra (ultra/landmarks/castle.ts): střed úseku (u, v) a poloměr obalu. Leží před
 * hmotami výše, které pod ním zůstávají.
 */
export const CASTLE_ULTRA = {
  hradZapad: { c: [-132, 82], r: 40 },
  hradJih: { c: [-17, 85], r: 86 },
  hradStaryPalac: { c: [109, 62], r: 52 },
  hradUstav: { c: [231, 46], r: 96 },
  hradNadvori1: { c: [-152, 38], r: 60 },
  hradKatedrala: { c: [22, -11], r: 72 },
  hradNadvori2: { c: [-103, 14], r: 66 },
  hradLobkowicz: { c: [338, 18], r: 52 },
  hradCernaVez: { c: [365, -5], r: 32 },
} as const satisfies Record<string, { c: P2; r: number }>;
