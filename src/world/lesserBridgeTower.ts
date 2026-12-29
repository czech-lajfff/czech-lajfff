// Malostranská mostecká věž a štít Juditiny věže (#1412): členění průčelí k mostu podle fotografií. Znaky a sochy
// jen obecné. Rámec věže: x podél mostu k městu.
import type { TowerKit } from './towerModels';

const NICHE = '#574c40', TRIM = '#6a5d4d', STONE = '#8c7d68', FIGURE = '#a39478', PANE = '#211f1d';
const JOINT = '#76694f', FRAME = '#b4a68a';
/** slepé niky: odsazení od osy stěny, spodní hrana, výška po záklenek */
const NICHES: [number, number, number][] = [[-2.55, 17.6, 2.6], [-0.85, 18.3, 2.9], [0.85, 18.3, 2.9], [2.55, 17.6, 2.6]];

/** okna na zbylých třech stěnách; průčelí k mostu má jedno okno, římsu, čtyři slepé niky s fiálami a sochu */
export function lesserBridgeFront(k: TowerKit, w: number, d: number): void {
  k.windows4(0, 0, w, d, [12, 18.5], 2, 1.1, 2.4, [1, 2, 3]);
  const x = w / 2;
  k.window(x, 0, 1, 0, 10.4, 1.5, 3);
  if (k.lod >= 2) return;
  k.box(x + 0.06, 0, 0.2, d - 0.6, 15.9, 16.25, TRIM);
  for (const [z, y, h] of NICHES) {
    k.window(x, z, 1, 0, y, 1.2, h, NICHE);
    k.box(x + 0.12, z, 0.3, 1.45, y - 0.35, y, TRIM);
    // fiála nad vrcholem záklenku
    const top = y + h + 1;
    k.spire(x + 0.14, z, 0.2, 4, top, top + 2.1, TRIM);
  }
  for (const z of [-3.4, -1.7, 0, 1.7, 3.4]) {
    k.box(x + 0.09, z, 0.18, 0.2, 17.2, 22.6, TRIM);
    k.spire(x + 0.09, z, 0.16, 4, 22.6, 24.3, TRIM);
  }
  // socha na krakorci mezi prostředními nikami
  k.box(x + 0.35, 0, 0.7, 0.7, 18.3, 18.7, TRIM);
  k.prism(x + 0.3, 0, 0.3, 6, 18.7, 20.3, FIGURE, 0.18);
  k.prism(x + 0.3, 0, 0.17, 6, 20.3, 20.7, FIGURE);
}

/** tmavé otvory parapetu ochozu (mezi nárožními věžičkami) */
export function galleryOpenings(k: TowerKit, gw: number, gd: number, y: number): void {
  if (k.lod >= 1) return;
  for (const s of [-1, 1]) for (const u of [-2.7, -0.9, 0.9, 2.7]) {
    k.window(s * (gw / 2), u, s, 0, y, 0.8, 0.55, PANE);
    k.window(u, s * (gd / 2), 0, s, y, 0.8, 0.55, PANE);
  }
}

/** kvádry, ložné spáry a obdélná renesanční okna Juditiny věže; `body` je obrys zdi, `face` obrys pro spáry */
export function judithWalls(k: TowerKit, face: number[]): void {
  if (k.lod >= 2) return;
  if (k.lod === 0) for (const y of [8, 10.4, 12, 13.6, 15.2]) k.poly(face, y, y + 0.07, JOINT);
  const pane = (x: number, z: number, alongZ: boolean, y: number) => {
    const [w, d] = alongZ ? [0.12, 0.8] : [0.8, 0.12];
    k.box(x, z, w, d, y, y + 1.3, PANE);
    if (k.lod > 0) return;
    const [fw, fd] = alongZ ? [0.2, 1.04] : [1.04, 0.2];
    k.box(x, z, fw, fd, y - 0.14, y, FRAME);
    k.box(x, z, fw, fd, y + 1.3, y + 1.46, FRAME);
  };
  for (const y of [9, 13]) {
    for (const x of [-2.2, 2.2]) pane(x, 5.62, false, y);
    for (const z of [-2.5, 2.5]) pane(4.68 + z * 0.026, z, true, y);
  }
}

/** renesanční štít Juditiny věže nad průčelím k mostu (+x) a vysoké hroty na hřebeni */
export function judithGable(k: TowerKit): void {
  for (const s of [-1, 1]) k.spire(-0.25, -0.35 + s * 2.3, 0.14, 4, 28.9, 32.4, '#383b3f');
  if (k.lod >= 2) return;
  const x = 4.5, z = -0.35;
  k.box(x, z, 0.5, 5.6, 17, 20.6, STONE);
  k.box(x + 0.05, z, 0.65, 6, 20.6, 20.95, TRIM);
  k.box(x, z, 0.45, 3.2, 20.95, 23, STONE);
  k.box(x + 0.05, z, 0.6, 3.6, 23, 23.3, TRIM);
  k.spire(x, z, 1.2, 4, 23.3, 24.8, STONE);
  for (const s of [-1, 1]) {
    k.window(x + 0.25, z + s * 0.65, 1, 0, 18, 0.7, 1.3);
    // voluty a koule na krajích
    k.prism(x, z + s * 2.15, 0.6, 6, 20.95, 22, STONE, 0.2);
    k.spire(x, z + s * 2.8, 0.22, 4, 20.95, 22.6, TRIM);
  }
  // menší štíty na bočních stěnách, z průčelí jsou vidět hranou u nároží střechy
  for (const zs of [5.55, -5.45]) { // zeď na −z je u středu zalomená dovnitř (z ≈ −5,35)
    k.box(-0.25, zs, 4.2, 0.45, 17, 19.6, STONE);
    k.box(-0.25, zs, 4.6, 0.6, 19.6, 19.9, TRIM);
    k.box(-0.25, zs, 2.2, 0.4, 19.9, 21.4, STONE);
    k.spire(-0.25, zs, 0.8, 4, 21.4, 22.8, STONE);
  }
}
