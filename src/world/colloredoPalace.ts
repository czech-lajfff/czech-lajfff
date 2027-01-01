import { Color } from 'three';
import surveyed from '../data/iprColloredoLevels.json';
import { palaceParts } from './hradcanyFront';
import type { P, PortalMesh } from './portalParts';

export const COLLOREDO = 71503;
export const COLLOREDO_PASSAGE = 30619201;
export const COLLOREDO_PIER = 1350871305;

const measured = ({ eaveAsl, ridgeAsl }: typeof surveyed.karlova) => ({
  eave: eaveAsl - surveyed.waterLevelAsl,
  ridge: ridgeAsl - surveyed.waterLevelAsl,
});
const eastRoof = measured(surveyed.karlova);
const westRoof = measured(surveyed.west);
export const colloredoRoof = (id: number) => id === COLLOREDO ? eastRoof : id === COLLOREDO_PASSAGE ? westRoof : undefined;

export const COLLOREDO_PLASTER = '#e1dac9';
export const colloredoPlaster = new Color(COLLOREDO_PLASTER);
const paleStone = new Color('#ece2cc'), warmStone = new Color('#ddcdb2');
const shade = new Color('#aba08b'), joint = new Color('#bfb39f');
const portalStone = new Color('#948a7a'), stoneShadow = new Color('#817668');
const relief = new Color('#aca08e'), escutcheon = new Color('#baae9b');
const gateWood = new Color('#583c2a'), panelWood = new Color('#70513b'), recessedWood = new Color('#3c281c');
const mainEdges = [3, 4, 5, 6, 7, 8, 9];
const passageEdges = [5];

// Karlova 189/2. VitVit, „Křižovnické náměstí Colloredo-Mansfeld 1“ a „Čelo (3)“:
// 11 os se světlým ostěním, čtyři zvýrazněné osy nad pískovcovým portálem.
// Rozteč 3,14 m a rozdělení 7 + 4 mezi obrysy jsou odhad podle délky uličního líce.
const mainAxes = [-487.40, -484.26, -481.12, -477.98, -474.84, -471.70, -468.56];
const passageAxes = [-500.95, -497.81, -494.67, -491.53];

export function colloredoStreetEdge(id: number, p: ArrayLike<number>, edge: number): boolean {
  return id === COLLOREDO && p.length === 38 && (edge === 2 || mainEdges.includes(edge)) ||
    id === COLLOREDO_PASSAGE && p.length === 16 && passageEdges.includes(edge) ||
    id === COLLOREDO_PIER && p.length === 16;
}

/** Průčelí nad stávajícím parterem. Dveře, ostění průchodu a obrys zůstávají z původního plánu. */
export function colloredoFront(gb: PortalMesh, id: number, p: ArrayLike<number>, ground: number, eave: number, wallBase: number) {
  const main = id === COLLOREDO, height = eave - ground;
  const storeys = Math.min(eave, westRoof.eave) - ground;
  if (storeys < 7.5) return;
  const left = main ? 10 : 5, right = main ? 3 : 6;
  const { half, window, paint, box, flat, arch, quad } = palaceParts(gb, ground, p, left, right, 'street');
  // Stěna IPR 63159 má rovný líc. Okenní pole spočívají na jedné
  // rovině před zuby OSM, které zůstávají v původním parteru i v kolizi.
  const face = main ? .64 : .012, foot = main ? 3.48 : wallBase - ground + .16;
  gb.setColor(colloredoPlaster);
  if (main) box(-half, half, foot, height - .01, -.04, face, false);
  else flat(-half, half, foot, height - .01, face);
  const ledges = [[.404 * storeys, .20, .17], [.716 * storeys, .11, .13], [height - .30, .26, .21]];
  for (const [y, depth, width] of ledges) {
    gb.setColor(shade);
    box(-half, half, y - width, y, face - .16, face + depth, false);
    gb.setColor(paleStone);
    box(-half, half, y, y + width * .46, face - .16, face + depth + .045, false);
  }
  for (const y of [.205, .227, .249, .272, .295, .319, .344, .369, .393]) {
    const level = y * storeys;
    if (level > foot) paint(joint, 0, 2 * half, level, level + .018, face + .008);
  }
  const rows = [[.255, .359, 1.14], [.495, .660, 1.43], [.765, .902, 1.32]];
  for (const [i, x] of (main ? mainAxes : passageAxes).entries()) {
    const s = ((x - p[2 * left]) / (p[2 * right] - p[2 * left]) * 2 - 1) * half;
    for (const [lo, hi, w] of rows) window(s, w, lo * storeys, hi * storeys, face + .016, 0, lo > .4 ? warmStone : paleStone);
    if (main && i < 4) {
      const y = .681 * storeys;
      gb.setColor(shade);
      arch(s, y, 1.92, .23, face + .076, 0, 6);
      paint(paleStone, s, 1.98, y - .045, y + .027, face + .11);
      const point: P = [s, y - .34, face + .10];
      gb.setColor(paleStone);
      quad([s - .16, y, face + .125], [s + .16, y, face + .125], point, point, [0, 0, 1]);
    } else {
      paint(paleStone, s, 1.85, storeys * .682, storeys * .682 + .10, face + .086);
    }
  }
  if (main) {
    // Mezi hlavním portálem a průjezdem je plný pás parteru.
    // Rezerva na koncích nechá ostění a ústí pěšího průchodu volné.
    const parter = palaceParts(gb, ground, p, 4, 3, 'street');
    const width = 2 * parter.half - .80;
    for (const y of [.64, 1.24, 1.84, 2.44, 3.04]) parter.paint(joint, 0, width, y, y + .021, .015);
    colloredoPortal(gb, p, ground, face);
  }
}

function colloredoPortal(gb: PortalMesh, p: ArrayLike<number>, ground: number, face: number) {
  // Vrata 189/2 jsou uprostřed hrany 6. Líc výplně je za značkou vstupu,
  // která je 20 cm před hranou. Průjezd u nábřeží leží mimo portál.
  const { arch, box, lathe, paint, quad } = palaceParts(gb, ground, p, 7, 6, 'street');
  const spring = 3.43, crown = 4.91, depth = face + .16;
  const archWidth = 3.38, archRise = .86, rim = .24;
  const gateWidth = archWidth - 2 * rim, gateRise = archRise - rim, gateDepth = .09;
  gb.setColor(portalStone);
  arch(0, spring, archWidth, archRise, depth + .03, rim, 10);
  gb.setColor(relief);
  arch(0, spring, archWidth + .05, archRise + .05, depth + .055, .09, 10);
  for (const side of [-1, 1]) {
    const x = side * 1.64;
    gb.setColor(portalStone);
    box(x - .29, x + .29, -.10, 3.30, -.25, depth);
    paint(relief, x - .10, .08, .27, 3.14, depth + .015);
    paint(stoneShadow, x + .12, .07, .27, 3.14, depth + .01);
    gb.setColor(stoneShadow);
    box(x - .36, x + .36, -.16, .26, -.28, depth + .07);
    gb.setColor(relief);
    box(x - .41, x + .41, 3.26, spring, -.26, depth + .14);
  }

  // Spodní okraj pole kopíruje archivoltu. Obě křivky dosedají na hlavice.
  const at = (i: number, radius: number, rise: number, d: number): P =>
    [radius * Math.cos(i * Math.PI / 10), spring + rise * Math.sin(i * Math.PI / 10), d];
  // Nadsvětlík leží před rovným lícem patra. Spodní výplň zůstává u prahu.
  const fanDepth = depth - .025, halfGate = gateWidth / 2;
  gb.setColor(recessedWood);
  arch(0, spring, gateWidth, gateRise, fanDepth, 0, 10);
  quad([-halfGate, spring, gateDepth], [halfGate, spring, gateDepth],
    [halfGate, spring, fanDepth], [-halfGate, spring, fanDepth], [0, -1, 0]);
  paint(gateWood, 0, gateWidth, -.09, spring, gateDepth);
  paint(recessedWood, 0, .035, 0, spring, gateDepth + .01);
  paint(panelWood, 0, gateWidth, spring - .10, spring + .027, gateDepth + .013);
  for (const side of [-1, 1]) {
    for (const y of [.29, 1.37, 2.45]) paint(panelWood, side * gateWidth / 4, .97, y, y + .81, gateDepth + .014);
    const jamb = side * gateWidth / 2;
    gb.setColor(stoneShadow);
    quad([jamb, -.09, gateDepth], [jamb, -.09, depth], [jamb, spring, depth], [jamb, spring, gateDepth], [-side, 0, 0]);
  }
  for (let i = 0; i < 10; i++) {
    const angle = (i + .5) * Math.PI / 10;
    quad(at(i, halfGate, gateRise, fanDepth), at(i+1, halfGate, gateRise, fanDepth), at(i+1, halfGate, gateRise, depth + .03),
      at(i, halfGate, gateRise, depth + .03), [-Math.cos(angle), -Math.sin(angle), 0]);
  }

  gb.setColor(portalStone);
  for (let i = 0; i < 10; i++) {
    quad(at(i, 2.00, crown - spring, depth), at(i+1, 2.00, crown - spring, depth),
      at(i+1, archWidth / 2 - .025, archRise - .025, depth), at(i, archWidth / 2 - .025, archRise - .025, depth), [0, 0, 1]);
  }
  gb.setColor(relief);
  arch(0, spring, 4.00, crown - spring, depth + .04, .10, 10);

  const shieldY = crown - .32;
  const oval = (i: number, xRadius: number, yRadius: number, d: number): P => {
    const a = i * Math.PI / 6;
    return [xRadius * Math.cos(a), shieldY + yRadius * Math.sin(a), d];
  };
  const centre: P = [0, shieldY, depth + .15];
  for (let i = 0; i < 12; i++) {
    const a = oval(i, .30, .25, depth + .13), b = oval(i+1, .30, .25, depth + .13);
    gb.setColor(relief);
    quad(oval(i, .39, .33, depth + .03), oval(i+1, .39, .33, depth + .03), b, a, [0, 0, 1]);
    gb.setColor(escutcheon);
    quad(a, b, centre, centre, [0, 0, 1]);
  }

  gb.setColor(portalStone);
  lathe(0, depth - .04, [[.26,crown-.01],[.28,crown+.10],[.20,crown+.20],
    [.31,crown+.31],[.36,crown+.45],[.32,crown+.58],[.18,crown+.70],[.23,crown+.76]], 8, true);
  for (const side of [-1, 1]) {
    const x = side * .54, y = crown - .08;
    lathe(x, depth - .01, [[.21,y],[.215,y+.15],[.16,y+.29],[.095,y+.44],
      [.15,y+.53],[.14,y+.66],[0,y+.72]], 7, true);
    const arm = (s: number, h: number, d: number): P => [side * s, y + h, depth + d];
    quad(arm(.46,.26,.12), arm(.44,.40,.12), arm(.31,.43,.075), arm(.30,.34,.085), [0, 0, 1]);
  }
}
