// Západní průčelí sv. Antonína na Strossmayerově náměstí. Osy z obrysů OSM,
// výšky okapů, hřebene a špic ze samostatného souboru IPR.
import { ANTONIN_NAVE, cheeks, halfPillar, halfStep, landing, north, pillars, porch, south, steps } from './antoninPlan';
import { Color } from 'three';
import { naveEave, naveRidge, towerEave, towerPeak } from '../data/antoninRoof.json';
import { portalParts, type P, type PortalMesh } from './portalParts';

const NORTH = 456174860, SOUTH = 456174863;
export const isAntonin = (id: number) => id === NORTH || id === SOUTH || id === ANTONIN_NAVE;
const wall = new Color('#e5d9bb'), trim = new Color('#f4ebd4'), stone = new Color('#b5a789');
const slate = new Color('#424c5c'), metal = new Color('#596371'), glass = new Color('#343942');
const recess = new Color('#c6b99e');
const wood = new Color('#634437'), gold = new Color('#e4bf70');

export function antonin(g: PortalMesh, id: number, base: number, tile?: [number, number], support = false) {
  const mesh: PortalMesh = tile ? {
    setColor: c => g.setColor(c), tri: (a,b,c) => g.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => g.vert(x,y,z,nx,ny,nz,...tile,1),
  } : g;
  const { quad, block, flat, box, lathe } = portalParts(mesh, base, north, south);
  const fine = !tile && !support, h = id === ANTONIN_NAVE ? naveRidge : towerPeak;
  const front: P = [0,0,1], rear: P = [0,0,-1];
  function solid(c: Color, l: number, r: number, lo: number, hi: number, back: number, face: number) {
    g.setColor(c);
    block(l,r,lo,hi,back,face);
    quad([l,lo,back],[r,lo,back],[r,hi,back],[l,hi,back],rear);
  }
  // Lomené oblouky v líci průčelí nebo v boční stěně lodi.
  function arch(c: Color, s: number, w: number, lo: number, hi: number, d: number, side = 0) {
    g.setColor(c);
    const at = (u: number, y: number): P => side ? [side*d,y,s+u] : [s+u,y,d];
    const out: P = side ? [side,0,0] : front;
    const spring = hi - 1.4*w;
    quad(at(-w,lo),at(w,lo),at(w,spring),at(-w,spring),out);
    for (const sign of [-1,1]) {
      const mid = at(sign*w*.69,spring+w*.84), peak = at(0,hi);
      quad(at(0,spring),at(sign*w,spring),mid,peak,out);
    }
  }
  function lancet(s: number, w: number, lo: number, hi: number, d: number, side = 0) {
    arch(stone,s,w+.19,lo-.16,hi+.3,d+.035,side);
    arch(glass,s,w,lo,hi,d+.07,side);
    arch(trim,s,.072,lo,hi-.32,d+.11,side);
  }
  if (id !== ANTONIN_NAVE) {
    const s = id === NORTH ? -7.65 : 7.65, y = towerEave;
    solid(wall,s-3.04,s+3.04,-3,y,-.12,6.12);
    solid(stone,s-3.21,s+3.21,y-.62,y+.05,-.21,6.21);
    g.setColor(slate);
    // Rovné plochy špice od římsy až po vrchol. Zkosené rohy nechávají místo věžičkám.
    const tip: P = [s,h,3];
    for (const sign of [-1,1]) {
      const a = 3.16*sign, b = 1.4*sign;
      quad([s-b,y,3+a],[s+b,y,3+a],tip,tip,[0,1,sign]);
      quad([s+a,y,3-b],[s+a,y,3+b],tip,tip,[sign,1,0]);
      for (const side of [-1,1])
        quad([s+a,y,3+side*b],[s+b,y,3+side*a],tip,tip,[sign,1,side*sign]);
    }
    for (const dx of [-2.57,2.57]) for (const dz of [.43,5.57]) {
      solid(trim,s+dx-.44,s+dx+.44,y,y+1.05,dz-.44,dz+.44);
      g.setColor(slate);
      lathe(s+dx,dz,[[.68,y+1.05],[0,y+4.9]],6);
    }
    if (!fine) return;
    g.setColor(gold);
    lathe(s,3,[[0,h-.8],[.22,h-.6],[0,h-.39]],8);
    for (const x of [s-2.79,s+2.79]) boxStrip(x,6.12,.22,0,y-.62);
    for (const t of [2.4,11.8,20.9,28.7,35.6]) solid(stone,s-3.15,s+3.15,t-.2,t,-.16,6.25);
    for (const t of [5,14,23]) lancet(s,.27,t,t+3.8,6.12);
    lancet(s,1.02,29.3,35.1,6.12);
    lancet(3,1.02,29.3,35.1,Math.abs(s)+3.04,Math.sign(s));
    return;
  }
  function boxStrip(s: number, d: number, w: number, lo: number, hi: number) {
    g.setColor(trim);
    box(s-w,s+w,lo,hi,d-.04,d+.16);
  }
  const y = naveEave, w = 10.4, back = -35.6;
  solid(wall,-w,w,-3,y,back,0);
  for (const sign of [-1,1]) {
    const x = sign*w;
    g.setColor(slate);
    quad([x,y,.04],[x,y,back],[0,h,back],[0,h,.04],[sign,1,0]);
    g.setColor(wall);
    quad([0,y,back],[x,y,back],[0,h,back],[0,h,back],rear);
    quad([0,y,.04],[x,y,.04],[0,h,.04],[0,h,.04],front);
    for (let i=1;i<=3;i++) {
      const s = sign*i*1.35, cap = h - Math.abs(s)*(h-y)/w;
      solid(trim,s-.2,s+.2,y-.5,cap-.2,0,.42);
      g.setColor(stone);
      lathe(s,.21,[[.42,cap-.2],[0,cap+1.48]],4);
    }
  }
  if (!fine) return;
  for (const sign of [-1,1]) {
    for (let i=0;i<5;i++) {
      const d = -3.4-i*6.7;
      lancet(d,1.52,6.2,18.9,w,sign);
      const x = sign*(w+.25);
      solid(stone,x-.36,x+.36,-1,y-.6,d-3.37,d-2.78);
    }
    boxStrip(sign*4.23,0,.32,0,y+.8);
    for (let i=1;i<=2;i++) arch(recess,sign*(i-.5)*1.32,.42,y+1,h-1.6*i,.1);
  }
  lancet(0,2.47,8.35,19.92,.03);
  for (const x of [-1.22,1.22]) boxStrip(x,.15,.07,8.35,17.1);
  for (const { face, y } of steps) solid(stone,-halfStep,halfStep,y-.22,y,0,face);
  for (const { l, r, face, top } of cheeks) solid(stone,l,r,0,top,0,face);
  for (const s of pillars) {
    solid(trim,s-halfPillar,s+halfPillar,landing,5.7,porch-halfPillar,porch+halfPillar);
    solid(stone,s-.29,s+.29,landing,landing+.55,porch-.29,porch+.29);
    solid(stone,s-.29,s+.29,5.38,5.65,porch-.29,porch+.29);
  }
  for (let i=0;i<3;i++) {
    const l = pillars[i], r = pillars[i+1], c = (l+r)/2;
    const peak = i === 1 ? 8.15 : 7.72;
    arch(stone,c,1.13,landing,6.6,.04);
    arch(wood,c,.91,landing,6.19,.09);
    // Otevřený lomený oblouk mezi sloupky a kamenný štítek nad ním.
    for (const edge of [l,r]) {
      const sign = Math.sign(edge-c), inner = edge-sign*halfPillar;
      const d = porch+halfPillar;
      g.setColor(stone);
      quad([edge,5.6,d],[inner,5.6,d],[c,peak-.67,d],[c,peak,d],front);
      g.setColor(trim);
      quad([edge,5.6,d],[c,peak,d],[c,peak,0],[edge,5.6,0],[sign,1,0]);
      quad([inner,5.6,d],[c,peak-.67,d],[c,peak-.67,porch-halfPillar],[inner,5.6,porch-halfPillar],[-sign,-1,0]);
    }
    g.setColor(gold);
    lathe(c,porch,[[.13,peak-.2],[0,peak+.34]],6);
  }
}
