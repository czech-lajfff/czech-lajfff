import { Color } from 'three';
import type { PortalMesh } from './portalParts';
import { palaceParts } from './hradcanyFront';

export const TUSCAN = 140575;
export const tuscanPlaster = new Color('#eae4d7');
const sandstone = new Color('#b79c7e'), ochre = new Color('#cfb78d');

// Čelní pohled z náměstí: Jacek Halicki, Commons „2015 Pałac Toskański w Pradze“.
// Dvě osy s portály mezi skupinami 4 + 6 + 4 oken. Podélný sklon náměstí
// pohltí sokl, společný okap a valby zůstávají z měřených střech IPR.
export function tuscanFront(gb: PortalMesh, p: ArrayLike<number>, eave: number) {
  // Nejnižší okap patří do dvora (87,46 m). Nad náměstím leží obě křídla
  // ve výšce 92,4–92,7 m, střed 94,5 m a věže končí těsně pod 100 m.
  const base = 76.65, h = Math.max(eave,92.6)-base;
  const { half, window, paint, pediment, box, flat, quad, gate, arch, light, shade, stone, iron } = palaceParts(gb,base,p,15,6,'street');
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
    for (const dx of [-3.35,-1.55,1.55,3.35]) paint(light,x+dx,.23,a,h-.24,face+.04);
    gate(x,2.95,a-.44,face+.04);
    for (const y of [a,b,h-.18]) {
      gb.setColor(stone);
      box(x-3.67,x+3.67,y-.12,y+.12,face,face+.37);
    }
    window(x,1.72,a+.53,b-.6,face+.11,0,sandstone);
    for (const offset of [-2.4,2.4]) {
      window(x+offset,.93,a+.54,b-1.42,face+.09,.38,sandstone);
      window(x+offset,.93,b-1.07,b-.43,face+.09,0,sandstone);
      window(x+offset,1.04,b+.56,h-.79,face+.09,.38,sandstone);
    }
    window(x,1.68,b+.56,h-.79,face+.09,0,sandstone);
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
      window(centre,1.36,.98,a-.66,.46,0,sandstone);
      window(centre,1.55,a+.65,b-.86,.46,0,sandstone);
      pediment(centre,2.26,b-.8,.58,u<2 || (u>5 && u<6));
      window(centre,1.48,b+.63,h-.79,.46,0,sandstone);
      for (const dx of [-.99,.99]) paint(light,centre+dx,.16,a+.17,b-.18,.43);
      for (const dx of [-.46,-.23,0,.23,.46]) paint(iron,centre+dx,.035,.98,a-.66,.59);
    }
    for (const u of [9.58,17.22,29.8]) paint(light,sign*u,.29,-.5,h-.24,.42);
    // Dvojice věžových nástavců: čela s obloukovým oknem před skutečným krovem.
    gb.setColor(tuscanPlaster);
    box(x-3.7,x+3.7,h,h+7.26,-2.8,face);
    for (const dx of [-2.35,0,2.35]) {
      window(x+dx,dx ? 1.04 : 1.49,h+.44,h+1.51,face+.05,0,sandstone);
      window(x+dx,dx ? 1.02 : 1.46,h+3.18,h+6.39,face+.05,dx ? 0 : .62,sandstone);
    }
    gb.setColor(stone);
    for (const y of [h+2.61,h+7.18]) box(x-3.86,x+3.86,y-.11,y+.08,-2.9,face+.33);
    gb.setColor(shade);
    flat(x-3.81,x+3.81,h+7.27,h+7.55,face+.15);
  }
  gb.setColor(tuscanPlaster);
  box(-9.7,9.7,h,h+2.03,-1.2,.23);
  for (let k=0;k<6;k++) window((k-2.5)*3.2,1.75,h+.41,h+1.51,.31,0,sandstone);
  for (let k=-19;k<=19;k++) paint(stone,k*.49,.14,h+2.02,h+2.48,.29);
  paint(shade,0,19.4,h+2.48,h+2.61,.3);
}
