import { Color } from 'three';
import type { P, PortalMesh } from './portalParts';
import { palaceParts } from './hradcanyFront';

export const TUSCAN = 140575;
export const tuscanPlaster = new Color('#eae4d7');
const sandstone = new Color('#c7a576'), ochre = new Color('#cfb78d');
export const tuscanCopper = new Color('#4a504e');
const copperLip = new Color('#686c67'), copperShadow = new Color('#3c4240');
const curvedPediments = new Set([1.73, 25.12, 28.38]);
const statueStone = new Color('#756c5b');

/** Západní části střechy jsou vzadu u dvora. Tady vybíráme jen oba pláště k náměstí. */
export function tuscanPavilionRoof(points: readonly (readonly number[])[]): boolean {
  return points.every(([x, y, z]) => x > -1864.5 && y > 99.26 && Math.abs(z + 204.55) > 8.3 && Math.abs(z + 204.55) < 18.1);
}

// Čelní pohled z náměstí: Jacek Halicki, Commons „2015 Pałac Toskański w Pradze“.
// Dvě osy s portály mezi skupinami 4 + 6 + 4 oken. Podélný sklon náměstí
// pohltí sokl, společný okap a valby zůstávají z měřených střech IPR.
export function tuscanFront(gb: PortalMesh, p: ArrayLike<number>, eave: number, hasIpr = true) {
  // Nejnižší okap patří do dvora (87,46 m). Nad náměstím leží obě křídla
  // ve výšce 92,4–92,7 m, střed 94,5 m a okap pavilonů je v 99,3 m.
  const base = 76.65, h = Math.max(eave,92.6)-base;
  const { half, window, paint, pediment, box, block, quad, gate, arch, lathe, shade, stone, iron, wood } = palaceParts(gb,base,p,15,6,'street');
  const a = .34*h, b = .71*h;
  gb.setColor(tuscanPlaster);
  box(-half,half,-1.7,h,-.1,.36,false);
  paint(sandstone,0,2*half,-1.7,.47,.4);
  for (const y of [a,b,h-.18]) {
    gb.setColor(stone);
    box(-half,half,y-.12,y+.12,.34,.66);
    paint(shade,0,2*half,y-.19,y-.12,.49);
  }
  for (const sign of [-1,1]) {
    const x = sign*13.4, face = sign<0 ? 1.63 : 1.74;
    // Jižní výstupek je v obrysu domu. Severní má vlastní díl 477657884,
    // až 1,66 m před lícem, od 9,81 m v ose průčelí. Zakrýt i jeho levý roh.
    const wing = sign<0 ? 3.54 : 3.65;
    gb.setColor(ochre);
    box(x-wing,x+wing,-1.7,h,.33,face,false);
    for (const dx of [-3.35,-1.55,1.55,3.35]) paint(ochre,x+dx,.32,a,h-.24,face+.04);
    gate(x,2.95,a-.44,face+.04);
    for (const y of [a,b,h-.18]) {
      gb.setColor(stone);
      box(x-3.67,x+3.67,y-.12,y+.12,face,face+.37);
    }
    window(x,1.72,a+.53,b-.6,face+.11,0,sandstone);
    for (const offset of [-2.4,2.4]) {
      window(x+offset,.93,a+.54,b-1.42,face+.09,.38,sandstone);
      window(x+offset,.93,b-1.07,b-.43,face+.09,0,sandstone);
      window(x+offset,1.04,b+1.23,h-1.10,face+.09,.32,sandstone);
    }
    window(x,1.68,b+1.23,h-1.10,face+.09,0,sandstone);
    // Korunovaný štít mezi okny nad balkonem.
    for (const side of [-1,1]) {
      gb.setColor(shade);
      arch(x,b,2.45,side*.86,face+.46);
      gb.setColor(iron);
      arch(x,b,1.46,side*.62,face+.51);
    }
    gb.setColor(stone);
    const d = face+.55;
    quad([x-.38,b+.3,d],[x+.38,b+.3,d],[x+.31,b-.09,d],[x-.31,b-.09,d],[0,0,1]);
    quad([x-.31,b-.09,d],[x+.31,b-.09,d],[x+.04,b-.42,d],[x-.04,b-.42,d],[0,0,1]);
    for (const u of [1.73,5.13,8.52,18.55,21.83,25.12,28.38]) {
      const centre = sign*u;
      window(centre,1.36,.98,a-.66,.46,0,sandstone,.48);
      window(centre,1.55,a+.65,b-.86,.46,0,sandstone,.48);
      pediment(centre,2.26,b-.8,.67,curvedPediments.has(u),4);
      window(centre,1.48,b+(u<10 ? 1.13 : 1.48),h-1.26,.46,0,sandstone,.48);
      for (const dx of [-.99,.99]) paint(ochre,centre+dx,.23,a+.17,b-.18,.43);
      for (const dx of [-.46,-.23,0,.23,.46]) paint(iron,centre+dx,.035,.98,a-.66,.59);
    }
    for (const u of [9.58,17.22,29.8]) paint(ochre,sign*u,.50,-.5,h-.24,.42);
    // Dvojice věžových nástavců: čela s obloukovým oknem před skutečným krovem.
    gb.setColor(tuscanPlaster);
    block(x-3.7,x+3.7,h,h+6.70,-2.8,face,false);
    for (const dx of [-2.35,0,2.35]) {
      window(x+dx,dx ? 1.04 : 1.49,h+.44,h+1.51,face+.05,0,sandstone);
      window(x+dx,dx ? 1.02 : 1.46,h+3.18,h+6.39,face+.05,dx ? 0 : .62,sandstone);
    }
    gb.setColor(stone);
    for (const y of [h+2.61,h+6.63]) box(x-3.86,x+3.86,y-.11,y+.08,-2.9,face+.33);
    // IPR: okap 99,30 m, přední lom 101,30 m, hřeben 102,50 m.
    // Límec se před okapem rozšiřuje a před lomem strmě stoupá.
    // Jeho poslední hrana se dotýká IPR, hřeben zůstává ze zaměření.
    const level = Math.max(eave,92.6);
    const bands = [
      [x-3.94, x+3.94, level+6.70-base, face+.45],
      [x-3.77, x+3.77, level+6.87-base, face+.19],
      [x-3.56, x+3.56, level+7.56-base, face+.03],
      [x-3.24, x+3.24, level+8.57-base, face-.19],
      sign < 0 ? [-16.33,-10.61,101.3-base,-.82] : [10.20,15.92,101.3-base,-1.10],
    ];
    for (let i=1; i<bands.length; i++) {
      const [l,r,y,d] = bands[i-1], [L,R,Y,D] = bands[i];
      gb.setColor(i === 1 ? copperLip : tuscanCopper);
      quad([l,y,d],[r,y,d],[R,Y,D],[L,Y,D],[0,1,1]);
      gb.setColor(copperShadow);
      quad([l,y,d],[L,Y,D],[L,Y,-2.84],[l,y,-2.84],[-1,0,0]);
      quad([r,y,d],[r,y,-2.84],[R,Y,-2.84],[R,Y,D],[1,0,0]);
    }
    if (!hasIpr) {
      const [l,r,y,d] = bands[bands.length-1];
      gb.setColor(tuscanCopper);
      quad([l,y,d],[r,y,d],[r,y,-2.84],[l,y,-2.84],[0,1,0]);
      quad([x-3.87,h+6.70,-2.84],[l,y,-2.84],[r,y,-2.84],[x+3.87,h+6.70,-2.84],[0,0,-1]);
    }
    // Malý plechový vikýř se zapuštěnou tmavou výplní uprostřed čelního pásu.
    const loft = level+7.40-base, front = face+.14;
    gb.setColor(copperShadow);
    block(x-.60,x+.60,loft,loft+1.14,-1.05,front);
    paint(wood,x,.81,loft+.14,loft+.91,front+.02);
    gb.setColor(tuscanCopper);
    const brow: P = [x,loft+1.44,front+.12];
    quad([x-.72,loft+1.12,front+.12],[x+.72,loft+1.12,front+.12],brow,brow,[0,0,1]);
    quad([x-.72,loft+1.12,front+.12],brow,[x,loft+1.47,-1.13],[x-.72,loft+1.17,-1.13],[-1,1,0]);
    quad(brow,[x+.72,loft+1.12,front+.12],[x+.72,loft+1.17,-1.13],[x,loft+1.47,-1.13],[1,1,0]);
  }
  gb.setColor(tuscanPlaster);
  box(-9.7,9.7,h,h+2.03,-1.2,.23);
  for (let k=0;k<6;k++) window((k-2.5)*3.2,1.75,h+.41,h+1.51,.31,0,sandstone);
  for (let k=-19;k<=19;k++) paint(stone,k*.49,.14,h+2.02,h+2.48,.29);
  paint(shade,0,19.4,h+2.48,h+2.61,.3);
  for (const [i, x] of [-9.42,-6.28,-3.14,0,3.14,6.28,9.42].entries()) {
    const y = h+2.60, scale = 1.32 * [1,.93,1.07,1.04,.95,1.02,.92][i];
    gb.setColor(statueStone);
    lathe(x,.17,[[.25,y],[.19,y+.61*scale],[.27,y+1.15*scale],[.10,y+1.38*scale],[.13,y+1.54*scale],[0,y+1.71*scale]],4);
    const side = i % 2 ? 1 : -1;
    const elbow: P = [x+side*.43,y+(i%3===0 ? 1.20 : .94)*scale,.31];
    const hand: P = [x+side*.59,y+(i%3===0 ? 1.53 : 1.12)*scale,.35];
    quad([x+side*.15,y+1.09*scale,.35],[x+side*.24,y+1.23*scale,.31],
      [elbow[0],elbow[1]+.10,elbow[2]],elbow,[0,0,1]);
    quad(elbow,[elbow[0],elbow[1]+.10,elbow[2]],hand,hand,[0,0,1]);
  }
}
