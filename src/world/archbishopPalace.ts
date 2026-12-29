import { Color } from 'three';
import type { PortalMesh, P } from './portalParts';
import { palaceParts } from './hradcanyFront';

export const ARCHBISHOP = 295830;
export const passageStone = new Color('#796f61');
const ivory = new Color('#fff0d4'), buff = new Color('#d5c6a9'), bronze = new Color('#73583a');

// Vlastní kresba podle čelního pohledu Warrena LeMaye (Commons 48790880007, CC0).
// Nároží a osy průjezdu jsou odměřené po hranách OSM od západu k východu.
// Ulice je o 10 m výš než nejnižší bod budovy v Jelením příkopu.
export function archbishopFront(gb: PortalMesh, p: ArrayLike<number>, eave: number) {
  const base = 73.05, h = eave-base;
  const { half, paint, flat, box, quad, arch, window, gate, pediment, shaft, lathe, light, shade, stone, iron, wood } = palaceParts(gb,base,p,14,72);
  const a = h*.30, b = h*.52, c = h*.865, top = h+4.4;
  // Volný průchod v hraně 13. Pod obloukem ponechat i strop a boky z passagePlan.
  const pass = -18.3;
  gb.setColor(ivory);
  // Hrana 13 má skutečný výřez široký 2,55 m, za ostěním dál vede průchod.
  const west = -19.58, east = -17.04;
  flat(-half,west,-1,a+.9,.18);
  flat(east,half,-1,a+.9,.18);
  flat(west,east,3.8,a+.9,.18);
  flat(-half,half,a+.9,h,.18);
  gb.setColor(passageStone);
  for (const x of [west,east]) {
    const n = x === west ? 1 : -1;
    quad([x,-1,.19],[x,3.8,.19],[x,3.8,-.25],[x,-1,-.25],[n,0,0]);
    paint(stone,x,.42,-1,3.81,.32);
    gb.setColor(passageStone);
  }
  quad([west,3.8,.19],[east,3.8,.19],[east,3.8,-.25],[west,3.8,-.25],[0,-1,0]);
  for (let y=.35; y<a-.1; y+=.38) {
    gb.setColor(buff);
    flat(-half,west,y,y+.035,.21);
    flat(east,half,y,y+.035,.21);
  }
  for (const y of [a,b,h-.25]) {
    gb.setColor(light);
    box(-half,half,y-.12,y+.09,.15,.45);
    paint(shade,0,2*half,y-.2,y-.12,.33);
  }
  for (const sign of [-1,1]) {
    const x = sign*18.3;
    gb.setColor(stone);
    // Vrata východního křídla končí pod římsou, západní průchod má vlastní výšku.
    const spring = sign > 0 ? a-1.09 : 3.98;
    arch(x,spring,3.34,.86,.37,.18);
    if (sign>0) {
      paint(wood,x,2.96,-1,spring,.25);
      arch(x,spring,2.96,.68,.25);
    }
    for (const dx of [-1.6,1.6]) paint(stone,x+dx,.23,-1,spring+.02,.34);
    for (const u of [7.05,14.4,21.42]) {
      paint(light,sign*u,.63,a+.12,h-.4,.31);
      gb.setColor(stone);
      shaft(sign*(u-.42),.34,b+.12,h-.8,.23,.17);
      box(sign*(u-.42)-.31,sign*(u-.42)+.31,h-.8,h-.48,.26,.61);
    }
    for (const u of [2.05,5.92,10.75]) paint(light,sign*u,.48,b+.12,h-.41,.31);
    for (const u of [8.9,12.85]) window(sign*u,1.43,.68,a-.47,.25);
    paint(wood,sign*4.05,1.65,-.45,a-1.06,.27);
    paint(shade,sign*4.05,1.87,a-1.03,a-.24,.26);
    paint(iron,sign*4.05,1.25,a-.94,a-.31,.29);
  }
  // Dvojice výstupků obrysu OSM sahá až 1,15 m před základní líc.
  gb.setColor(ivory);
  box(-2.39,2.39,-1,h+.38,.16,1.19,false);
  for (const sign of [-1,1]) paint(light,sign*2.05,.48,a+.12,h-.41,1.22);
  gate(0,3.05,a-.43,1.21);
  gb.setColor(buff);
  box(-2.39,2.39,a-.25,a+.21,.16,1.36);
  // Devět os, ve středním a krajních rizalitech půlkruhy a oválná okénka.
  for (const x of [-18.3,-12.85,-8.9,-4.05,0,4.05,8.9,12.85,18.3]) {
    const offset = x === 0 ? 1.02 : 0;
    const curved = Math.abs(x)<6 || Math.abs(x)>15;
    window(x,1.41,x === pass ? 4.98 : a+.36,b-.38,offset+.28);
    window(x,1.55,b+.28,c-.48,offset+.28,curved ? .59 : 0);
    pediment(x,2.26,c-.43,offset+.39,curved);
    if (curved) {
      const cy = (c+h)*.5-.06;
      for (const sign of [-1,1]) {
        gb.setColor(light);
        arch(x,cy,1.88,sign*.59,offset+.31);
        gb.setColor(iron);
        arch(x,cy,1.52,sign*.46,offset+.34);
      }
      paint(light,x,.07,cy-.46,cy+.46,offset+.37);
      gb.setColor(iron);
      box(x-1.08,x+1.08,b+.02,b+.15,offset+.26,offset+.86);
      for (let j=-4;j<=4;j++) paint(iron,x+j*.24,.052,b+.15,b+.66,offset+.85);
      paint(iron,x,2.16,b+.66,b+.72,offset+.86);
    } else window(x,1.38,c+.26,h-.61,.28);
  }
  // Atika a tříosý nástavec s tympanonem, čelní kartuší a kamennými vázami.
  gb.setColor(stone);
  box(-half,half,h-.12,h+.38,-.3,.46);
  gb.setColor(ivory);
  box(-6.3,6.3,h+.38,top,-2.4,.15);
  for (const x of [-4,0,4]) {
    window(x,1.52,h+.61,top-.81,.21,.56);
    pediment(x,2.32,top-.76,.29,true);
  }
  gb.setColor(light);
  box(-6.65,6.65,top-.23,top+.11,-2.4,.48);
  const peak: P = [0,top+1.82,.33];
  quad([-6.45,top+.11,.33],[6.45,top+.11,.33],peak,peak,[0,0,1]);
  gb.setColor(buff);
  const inset: P = [0,top+1.57,.36];
  quad([-5.34,top+.23,.36],[5.34,top+.23,.36],inset,inset,[0,0,1]);
  for (const x of [-21,-15,-9,9,15,21,-5.7,0,5.7]) {
    const y = !x ? top+1.78 : Math.abs(x)<6 ? top+.1 : h+.38;
    gb.setColor(shade);
    lathe(x,0,[[.28,y],[.14,y+.3],[.38,y+.58],[.25,y+.87],[0,y+1.25]],6,true);
  }
  gb.setColor(stone);
  arch(0,h,5.6,1.6,1.59,.31);
  for (const sign of [-1,1]) {
    gb.setColor(bronze);
    arch(0,h+.25,2.05,sign*1.12,1.66);
    gb.setColor(iron);
    arch(0,h+.25,1.42,sign*.88,1.69);
  }
  paint(stone,0,.13,h-.36,h+.93,1.72);
  paint(stone,0,.76,h+.4,h+.54,1.73);
}
