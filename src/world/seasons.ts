// Zeleň během roku (#208): olistění, květ a barva listu podle druhu a dne v roce, barva trávy a lesa a spadané listí.
// Čistá logika (test tests/unit/seasons.test.ts). Dny odpovídají nížinám kolem Prahy v průměrném roce, doladěné podle
// datovaných fotografií pražských parků (docs/VISUALS.md); ve skutečnosti kolísají o jeden až dva týdny.
import { TREE_KINDS, type TreeKind } from './treeKinds';
import { lerp, smoothstep } from '../core/util';

type RGB = [number, number, number];
const MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** den v roce (0–364) */
export const doy = (month: number, day: number): number => MONTH[month - 1] + day - 1;
export const dayOfYear = (d: Date): number => Math.min(364, doy(d.getMonth() + 1, d.getDate()));

/** sRGB → lineární */
export function hex(h: string): RGB {
  return [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as RGB;
}

interface Year {
  /** rašení → plné olistění */
  leaf: [number, number];
  /** první barevné listy → celá koruna */
  turn: [number, number];
  /** první spadané listy → holý strom */
  fall: [number, number];
  spring: string;
  summer: string;
  /** krajní odstíny podzimu (strom dostane něco mezi) */
  autumn: [string, string];
  /** květ: od, do, barva, podíl koruny; třešně kvetou před olistěním */
  bloom?: [number, number, string, number];
}
const D = doy;
const YEAR: Partial<Record<TreeKind, Year>> = {
  lipa: { leaf: [D(4, 12), D(5, 5)], turn: [D(10, 6), D(11, 1)], fall: [D(10, 20), D(11, 18)], spring: '#8fae45', summer: '#4f7432', autumn: ['#c9a431', '#a9a43c'], bloom: [D(6, 12), D(7, 2), '#a3a659', 0.1] },
  jirovec: { leaf: [D(4, 5), D(4, 25)], turn: [D(9, 10), D(10, 14)], fall: [D(10, 3), D(11, 8)], spring: '#7fa63e', summer: '#42692c', autumn: ['#a8692c', '#b98a35'], bloom: [D(4, 30), D(5, 20), '#f4ece0', 0.24] },
  platan: { leaf: [D(4, 24), D(5, 18)], turn: [D(10, 12), D(11, 6)], fall: [D(10, 26), D(12, 2)], spring: '#95ad55', summer: '#5b7d3a', autumn: ['#b98f3c', '#a08a3f'] },
  javor: { leaf: [D(4, 14), D(5, 4)], turn: [D(10, 5), D(10, 30)], fall: [D(10, 19), D(11, 19)], spring: '#93b24a', summer: '#48702f', autumn: ['#cfa436', '#b9713a'], bloom: [D(4, 4), D(4, 24), '#c3cf52', 0.55] },
  dub: { leaf: [D(4, 22), D(5, 13)], turn: [D(10, 12), D(11, 5)], fall: [D(10, 26), D(12, 4)], spring: '#97a94a', summer: '#476a30', autumn: ['#a8682f', '#b98a34'] },
  topol: { leaf: [D(4, 10), D(4, 30)], turn: [D(9, 30), D(10, 24)], fall: [D(10, 14), D(11, 14)], spring: '#9bb350', summer: '#547a38', autumn: ['#d2b032', '#bda63a'] },
  briza: { leaf: [D(4, 7), D(4, 26)], turn: [D(9, 28), D(10, 22)], fall: [D(10, 13), D(11, 16)], spring: '#9cbb4c', summer: '#5f8640', autumn: ['#dcb42e', '#cfae3c'] },
  vrba: { leaf: [D(3, 24), D(4, 18)], turn: [D(10, 16), D(11, 8)], fall: [D(10, 26), D(11, 28)], spring: '#b4bf4e', summer: '#6f8d48', autumn: ['#c2ac45', '#a8a64c'] },
  ovocny: { leaf: [D(4, 16), D(5, 9)], turn: [D(10, 18), D(11, 10)], fall: [D(10, 28), D(11, 25)], spring: '#8fae4c', summer: '#567a3a', autumn: ['#bb9a38', '#ad803a'], bloom: [D(4, 17), D(5, 9), '#f6e6e4', 0.8] },
  tresen: { leaf: [D(4, 18), D(5, 8)], turn: [D(10, 10), D(11, 2)], fall: [D(10, 20), D(11, 17)], spring: '#92a84c', summer: '#4f7436', autumn: ['#bb7a42', '#c29a44'], bloom: [D(4, 7), D(4, 30), '#fbf4f2', 0.95] },
  akat: { leaf: [D(4, 26), D(5, 19)], turn: [D(10, 15), D(11, 6)], fall: [D(10, 26), D(11, 23)], spring: '#a0b655', summer: '#5d8341', autumn: ['#bda83c', '#98a044'], bloom: [D(5, 20), D(6, 8), '#f3eed8', 0.3] },
  jinan: { leaf: [D(4, 18), D(5, 10)], turn: [D(10, 16), D(11, 4)], fall: [D(11, 3), D(11, 22)], spring: '#9cb853', summer: '#66893f', autumn: ['#e3b81f', '#dcb92c'] },
  modrin: { leaf: [D(4, 1), D(4, 22)], turn: [D(10, 16), D(11, 5)], fall: [D(11, 2), D(11, 30)], spring: '#95bb52', summer: '#587b3e', autumn: ['#cf9a34', '#bd8c34'] },
  ker: { leaf: [D(3, 26), D(4, 22)], turn: [D(10, 6), D(10, 30)], fall: [D(10, 16), D(11, 20)], spring: '#86a545', summer: '#4c6f33', autumn: ['#b98935', '#9f5c2c'] },
  plot: { leaf: [D(4, 4), D(4, 26)], turn: [D(10, 16), D(11, 6)], fall: [D(10, 28), D(12, 4)], spring: '#86a845', summer: '#48692f', autumn: ['#a98236', '#94793a'] },
  kulovity: { leaf: [D(4, 14), D(5, 4)], turn: [D(10, 5), D(10, 30)], fall: [D(10, 19), D(11, 19)], spring: '#93b24a', summer: '#48702f', autumn: ['#cfa436', '#b9713a'] },
};
/** stálezelené: celoroční barva, v květnu světlejší přírůstky */
const EVERGREEN: Partial<Record<TreeKind, string>> = { smrk: '#2f4d30', borovice: '#3d5a38', tis: '#2c4527', plot_zeleny: '#385a2c' };
/** květ keřů podle semínka: zlatice před olistěním, šeřík v květnu, ostatní nekvetou nápadně */
const SHRUB_BLOOM: ([number, number, string, number] | undefined)[] = [[D(3, 20), D(4, 18), '#e8c62a', 0.85], undefined, undefined, [D(4, 28), D(5, 18), '#a98bc0', 0.5], undefined, undefined, [D(5, 10), D(6, 5), '#f2eee4', 0.45], undefined];

/** odstínů a posunů období v rámci druhu: sousední stromy nekvetou a nežloutnou ve stejný den */
export const VARIANTS = 8;
/** dnů mezi nejčasnější a nejpozdější variantou */
const SPREAD = 12;

const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export interface LeafState {
  /** podíl olistěné koruny 0–1 */
  leaf: number;
  color: RGB;
  /** podíl koruny v květu 0–1 */
  bloom: number;
  bloomColor: RGB;
}

/** stav koruny druhu v daný den; `variant` 0…VARIANTS−1 posouvá období a vybírá odstín */
export function leafState(kind: TreeKind, day: number, variant = 3): LeafState {
  // odstíny listí nesouvisejí s posunem období
  const hue = ((variant * 5) % VARIANTS) / (VARIANTS - 1), shade = 0.9 + 0.2 * (((variant * 3) % VARIANTS) / (VARIANTS - 1));
  // koruna je směs listů, stínu a mezer: méně sytá než jednotlivý list
  const tint = (c: RGB): RGB => { const l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1; return [0, 1, 2].map((i) => (c[i] + (l - c[i]) * 0.16) * shade) as RGB; };
  const ever = EVERGREEN[kind];
  if (ever) {
    const fresh = smoothstep(D(5, 1), D(5, 20), day) * (1 - smoothstep(D(6, 5), D(7, 15), day));
    return { leaf: 1, color: tint(mix(hex(ever), hex('#6d8f45'), fresh * 0.3)), bloom: 0, bloomColor: [1, 1, 1] };
  }
  const y = YEAR[kind]!, d = day - (variant / (VARIANTS - 1) - 0.5) * SPREAD;
  const leaf = smoothstep(y.leaf[0], y.leaf[1], d) * (1 - smoothstep(y.fall[0], y.fall[1], d));
  // čerstvá zeleň ještě měsíc po olistění tmavne
  const green = mix(hex(y.spring), hex(y.summer), smoothstep(y.leaf[1] - 8, y.leaf[1] + 26, d));
  const autumn = mix(hex(y.autumn[0]), hex(y.autumn[1]), hue);
  const color = tint(mix(green, autumn, smoothstep(y.turn[0], y.turn[1], d)));
  const b = kind === 'ker' ? SHRUB_BLOOM[variant] : y.bloom;
  const bloom = b ? b[3] * smoothstep(b[0], b[0] + 6, d) * (1 - smoothstep(b[1] - 7, b[1], d)) : 0;
  return { leaf, color, bloom, bloomColor: b ? hex(b[2]) : [1, 1, 1] };
}

/** data textury pro shader stromů: sloupec = druh, řádky po dvojicích (varianta): [barva listu, olistění], [barva květu, podíl květu] */
export function seasonTable(day: number, out = new Float32Array(TREE_KINDS.length * VARIANTS * 2 * 4)): Float32Array {
  const W = TREE_KINDS.length;
  TREE_KINDS.forEach((kind, k) => {
    for (let v = 0; v < VARIANTS; v++) {
      const s = leafState(kind, day, v);
      out.set([...s.color, s.leaf], (v * 2 * W + k) * 4);
      out.set([...s.bloomColor, s.bloom], ((v * 2 + 1) * W + k) * 4);
    }
  });
  return out;
}

/** skladba pražských lesíků a parků na svahu (barva z dálky, kam se stromy nenačítají) */
const WOOD_MIX: [TreeKind, number][] = [['dub', 0.4], ['javor', 0.25], ['lipa', 0.15], ['akat', 0.15], ['briza', 0.05]];
/** holé větve a listí na zemi při pohledu z dálky */
const BARE = hex('#6a5d50');

export interface GroundSeason {
  /** násobek barvy trávníku proti letní malované textuře */
  grass: RGB;
  /** dva odstíny korun lesa shora, shader je střídá po skupinách stromů */
  woodA: RGB;
  woodB: RGB;
  /** spadané listí 0–1 */
  litter: number;
  /** stáří listí 0–1: od barevného k tmavě hnědému */
  litterAge: number;
  /** záhony: 0 holá zem, 1 v květu */
  beds: number;
}

/** tráva po roce: [den, barva]; mezi body lineárně, dokola přes Silvestra */
const GRASS: [number, RGB][] = [
  [D(1, 15), hex('#78844f')], [D(3, 5), hex('#7b864e')], [D(4, 5), hex('#7b9a48')], [D(4, 25), hex('#76a446')], [D(6, 10), hex('#78a24e')],
  [D(7, 25), hex('#8e9e55')], [D(8, 25), hex('#8f9c55')], [D(9, 25), hex('#7b9b4e')], [D(10, 30), hex('#77904b')], [D(12, 5), hex('#7b8550')],
];
const GRASS_BASE = hex('#78a352');

export function grassColor(day: number): RGB {
  let i = GRASS.findIndex(([d]) => d > day);
  if (i < 0) i = 0;
  const b = GRASS[i], a = GRASS[(i + GRASS.length - 1) % GRASS.length], span = (b[0] - a[0] + 365) % 365;
  return mix(a[1], b[1], ((day - a[0] + 365) % 365) / span);
}

export function groundSeason(day: number): GroundSeason {
  const g = grassColor(day);
  const wood = (variant: number): RGB => {
    const c: RGB = [0, 0, 0];
    for (const [kind, w] of WOOD_MIX) {
      const s = leafState(kind, day, variant), col = mix(BARE, mix(s.color, s.bloomColor, s.bloom * 0.5), Math.max(s.leaf, s.bloom * 0.6));
      for (let k = 0; k < 3; k++) c[k] += col[k] * w;
    }
    return c;
  };
  const winter = day < 182 ? day + 365 : day;
  // listí leží od začátku října, nejvíc začátkem listopadu; většinu uklidí nebo slehne do ledna
  const litter = smoothstep(D(10, 2), D(11, 4), winter) * (1 - 0.75 * smoothstep(D(11, 18), D(12, 28), winter)) * (1 - smoothstep(365 + D(2, 1), 365 + D(4, 5), winter));
  const beds = smoothstep(D(3, 25), D(4, 20), day) * (1 - smoothstep(D(10, 10), D(11, 5), day));
  return { grass: [g[0] / GRASS_BASE[0], g[1] / GRASS_BASE[1], g[2] / GRASS_BASE[2]], woodA: wood(1), woodB: wood(6), litter, litterAge: smoothstep(D(11, 5), 365 + D(1, 5), winter), beds };
}
