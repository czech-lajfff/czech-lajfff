// Severní průčelí sv. Vavřince a blízká Kalvárie. Osy a fotografie viz docs/visuals/dalka-dominanty.md.
import { Color } from 'three';
import { PASSAGE_PLASTER } from './passageShape';
import { portalParts, type P, type PortalMesh } from './portalParts';

import { CALVARY, chapelBody, crossing, doorD, doorS, facade, front, threshold, nave, petrinAxis, towers } from './petrinPlan';
export { PETRIN_CHURCH, isPetrinChurch } from './petrinPlan';

const rose = new Color('#eb9978'), trim = new Color('#ffc8a7'), white = new Color('#f1e7d8');
const red = new Color('#c9794b'), copper = new Color('#8fb6af'), dark = new Color('#474e53');
const wood = new Color('#90502b');
const gold = new Color('#edc05b'), rim = new Color('#608f87');

export function petrinChurch(g: PortalMesh, id: number, base: number, tile?: [number, number], support = false): void {
  const chapel = id === CALVARY;
  // Lokální osa s vede po hřebeni k východu (u kaple k jihu), d směřuje k Hladové zdi (u kaple na západ).
  // Na opravených zdech jen jemná omítka. Měď, sklo a další díly mají čistou barvu
  // portálů, nikoli náhodně opadanou štítovou zeď z obecného shaderu domů.
  let plaster = false;
  const mesh: PortalMesh = {
    setColor: c => {
      plaster = c === rose || c === trim || c === white;
      g.setColor(c);
    },
    tri: (a,b,c) => g.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => tile ? g.vert(x,y,z,nx,ny,nz,...tile,1)
      : g.vert(x,y,z,nx,ny,nz,...PASSAGE_PLASTER,0,plaster ? y-base+1 : 0),
  };
  const [a,b] = petrinAxis(id);
  const { quad, block, lathe } = portalParts(mesh,base,a,b);
  const fine = !tile && !support;
  function solid(s: number, d: number, w: number, depth: number, lo: number, hi: number, top = true, frontColor?: Color) {
    block(s-w,s+w,lo,hi,d-depth,d+depth,top);
    if (frontColor) mesh.setColor(frontColor);
    quad([s-w,lo,d-depth],[s+w,lo,d-depth],[s+w,hi,d-depth],[s-w,hi,d-depth],[0,0,-1]);
  }
  function saddle(left: number, right: number, width: number, eave: number, peak: number) {
    for (const sign of [-1,1]) {
      const d = sign*width, s = sign > 0 ? right : left;
      quad([s,-1,-width],[s,-1,width],[s,eave,width],[s,eave,-width],[sign,0,0]);
      quad([s,eave,-width],[s,eave,width],[s,peak,0],[s,peak,0],[sign,0,0]);
      quad([left,-1,d],[right,-1,d],[right,eave,d],[left,eave,d],[0,0,sign]);
    }
    mesh.setColor(red);
    for (const d of [-width,width]) quad([left,eave,d],[right,eave,d],[right,peak,0],[left,peak,0],[0,1,d]);
  }
  // Obloukový otvor na svislé stěně, normála v lokálních osách.
  function opening(s: number, d: number, nx: number, nz: number, y: number, w: number, h: number, door = false) {
    const at = (u: number, v: number): P => [s-nz*u+nx*.035,y+v,d+nx*u+nz*.035];
    mesh.setColor(door ? wood : dark);
    const out: P = [nx,0,nz];
    quad(at(-w,0),at(w,0),at(w,h),at(-w,h),out);
    const arc = (i: number) => at(w*Math.cos(i*Math.PI/6),h+w*Math.sin(i*Math.PI/6));
    for (let i=0;i<6;i++) quad(arc(i),arc(i+1),at(0,h),at(0,h),out);
  }
  function lantern(s: number, d: number, y: number, peak: number, r: number) {
    const sill = peak - 2.55;
    mesh.setColor(dark);
    lathe(s,d,[[r*.7,y],[r*.7,sill]],8);
    mesh.setColor(copper);
    lathe(s,d,[[r,sill],[r*1.14,sill+.47],[r*.34,sill+1.1],[.09,peak-1]],8,true);
    if (fine) for (let k=0;k<6;k++) {
      const a = k*Math.PI/3;
      solid(s+r*.81*Math.cos(a),d+r*.81*Math.sin(a),.065,.065,y,sill,false);
    }
    if (support) return;
    mesh.setColor(gold);
    lathe(s,d,[[.09,peak-1],[.19,peak-.82],[.08,peak-.65],[.055,peak],[0,peak]],6);
    solid(s,d,.31,.05,peak-.45,peak-.35);
  }
  if (chapel) {
    mesh.setColor(white);
    solid(...chapelBody,false);
    mesh.setColor(red);
    for (const s of [-3.2,3.2]) quad([s,6.1,-2.7],[s,6.1,2.7],[0,8.35,2.7],[0,8.35,-2.7],[s,1,0]);
    mesh.setColor(white);
    for (const d of [-2.7,2.7]) quad([-3.2,6.1,d],[3.2,6.1,d],[0,8.35,d],[0,8.35,d],[0,0,d]);
    if (fine) {
      for (let i=-3;i<=3;i++) {
        const h = 8.78-Math.abs(i)*.67;
        solid(i*.89,2.78,.45,.16,6,h);
      }
      opening(0,2.7,0,1,.4,1.42,3.8,true);
      for (const s of [-3.2,3.2]) opening(s,0,Math.sign(s),0,3,.48,1.42);
    }
    mesh.setColor(copper);
    lathe(0,-1.7,[[.54,7.9],[.54,8.95],[.81,9.24],[.66,9.74],[.16,10.22],[.36,10.6],[0,11.8]],8,true);
    return;
  }
  mesh.setColor(rose);
  saddle(...nave);
  mesh.setColor(rose);
  solid(...crossing,false);
  mesh.setColor(red);
  for (const side of [-1,1]) {
    const s = 7.36*side, d = 1.11+5.9*side;
    quad([-7.36,9.9,d],[7.36,9.9,d],[3,14,1.11],[-3,14,1.11],[0,1,side]);
    quad([s,9.9,-4.79],[s,9.9,7.01],[3*side,14,1.11],[3*side,14,1.11],[side,1,0]);
  }
  // Tambur je za osou věží, nikoli mezi nimi v rovině průčelí.
  mesh.setColor(rose);
  lathe(0,1.45,[[3.48,10],[3.48,16.3],[3.72,16.58]],16);
  mesh.setColor(copper);
  lathe(0,1.45,[[3.72,16.58],[3.44,17.4],[2.65,18.3],[1.56,19.02],[.64,19.27]],16,true);
  lantern(0,1.45,19.27,22.95,.49);
  for (const tower of towers) {
    const [s,d] = tower;
    mesh.setColor(rose);
    solid(...tower,false);
    mesh.setColor(trim);
    for (const y of [8.91,15.73]) solid(s,d,2.07,2.08,y,y+.32);
    mesh.setColor(copper);
    lathe(s,d,[[1.99,16.05],[1.23,16.78],[1.43,17.34],[1.31,17.94],[.85,18.54],[.58,18.96],[.67,19.14]],8,true);
    mesh.setColor(rim);
    lathe(s,d,[[.67,19.14],[.67,19.46]],8);
    lantern(s,d,19.46,24.5,.61);
    if (fine) for (const dir of [-1,1]) {
      opening(s,d+dir*1.92,0,dir,10.69,.55,3.22);
      opening(s+dir*1.91,d,dir,0,10.69,.55,3.22);
      for (const x of [9.06,12.28]) opening(Math.sign(s)*x,dir*3.96,0,dir,4.12,.58,2.46);
    }
  }

  if (fine) for (let i=0;i<8;i++) {
    const angle = (i+.5)*Math.PI/4, x = Math.cos(angle), z = Math.sin(angle);
    opening(3.43*x,1.45+3.43*z,x,z,13.92,.51,1.52);
  }
  mesh.setColor(rose);
  // Severní stěna je vidět skrz otvor niky. Ostatní stěny zůstávají růžové.
  solid(...facade,true,white);
  mesh.setColor(trim);
  solid(0,-5,3.3,1.62,9.6,10.05);
  // Zvlněný štít vstupu a dvě nižší čela na koncích lodi.
  function gable(end: number) {
    const profile = end ? [[0,13.43],[1.06,13.1],[1.39,11.87],[2.5,11.02],[3.96,8.65]]
      : [[0,13.94],[.88,13.68],[1.46,13.03],[1.87,11.42],[2.48,10.96],[3.27,10.61]];
    const point = (u: number, y: number, v: number): P =>
      end ? [end*(end < 0 ? 14.53+v : 14.4+v),y,u] : [u,y,-6.45-v];
    const out: P = end ? [end,0,0] : [0,0,-1];
    for (const sign of [-1,1]) for (let k=1;k<profile.length;k++) {
      const [a,h] = profile[k-1], [b,t] = profile[k];
      const u = sign*a, v = sign*b, bottom = end ? 8.53 : 10.02;
      mesh.setColor(rose);
      quad(point(u,bottom,.04),point(v,bottom,.04),point(v,t,.04),point(u,h,.04),out);
      quad(point(u,bottom,-.32),point(v,bottom,-.32),point(v,t,-.32),point(u,h,-.32),[-out[0],0,-out[2]]);
      quad(point(u,h,.04),point(v,t,.04),point(v,t,-.32),point(u,h,-.32),[0,1,0]);
      mesh.setColor(trim);
      quad(point(u,h-.2,.09),point(v,t-.2,.09),point(v,t,.09),point(u,h,.09),out);
    }
    if (fine) opening(end < 0 ? -14.57 : end > 0 ? 14.44 : 0,end ? 0 : -6.49,end,end ? 0 : -1,10.53,.47,1.32);
  }
  gable(0);
  gable(-1);
  gable(1);
  // Zvlněné průčelí. Prostřední pole je slepá nika nad plným soklem.
  const [radius,face] = front[0];
  const north: P = [0,0,-1];
  function panel(l: number,r: number,lo: number,hi: number,d: number) {
    quad([l,lo,d],[r,lo,d],[r,hi,d],[l,hi,d],north);
  }
  mesh.setColor(rose);
  panel(-radius,radius,-1,2.1,face);
  for (const sign of [-1,1]) {
    mesh.setColor(rose);
    for (let i=1;i<front.length;i++) {
      const [x,z] = front[i-1], [u,v] = front[i];
      quad([sign*x,-1,z],[sign*u,-1,v],[sign*u,9.7,v],[sign*x,9.7,z],north);
      quad([sign*x,9.7,z],[sign*u,9.7,v],[sign*u,9.7,-6.45],[sign*x,9.7,-6.45],[0,1,0]);
    }
    mesh.setColor(white);
    quad([sign*radius,2.1,face],[sign*radius,7.34,face],[sign*radius,7.34,-6.45],[sign*radius,2.1,-6.45],[-sign,0,0]);
  }
  const arch = (i: number,d: number): P => [radius*Math.cos(i*Math.PI/8),7.34+radius*Math.sin(i*Math.PI/8),d];
  for (let i=0;i<8;i++) {
    const l=arch(i,face), r=arch(i+1,face);
    mesh.setColor(rose);
    quad(l,r,[r[0],9.7,face],[l[0],9.7,face],north);
    mesh.setColor(white);
    quad(l,r,arch(i+1,-6.45),arch(i,-6.45),[0,-1,0]);
  }
  mesh.setColor(trim);
  solid(0,-6.82,1.32,.42,1.98,2.14);
  solid(0,-6.83,1.32,.42,9.6,9.84);
  mesh.setColor(new Color('#bda98f'));
  solid(...threshold);
  if (!fine) return;
  for (const sign of [-1,1]) {
    opening(sign*2.28,-6.69,sign*.202,-.979,4.27,.49,2.68);
    opening(sign*5.15,doorD,0,-1,4.27,.63,2.54);
  }
  // Socha sv. Vojtěcha, F. Dvořáček, 1842. Sokl, plášť, mitra, žehnající paže a kniha.
  mesh.setColor(new Color('#847363'));
  solid(0,-6.83,.77,.34,2.14,2.33);
  solid(0,-6.83,.65,.31,2.33,3.38);
  mesh.setColor(new Color('#807569'));
  lathe(0,-6.86,[[.40,3.30],[.35,4.75],[.49,5.24],[.16,5.48],[.22,5.71],[.18,5.86],[.26,5.93],[0,6.42]],6);
  mesh.setColor(new Color('#675c50'));
  solid(-.42,-7.07,.15,.13,4.75,5.27);
  mesh.setColor(new Color('#807569'));
  solid(.88,-7.12,.09,.08,4.92,5.15);
  quad([.21,5.33,-7.07],[.89,5.03,-7.13],[.79,4.51,-7.13],[.25,4.68,-7.07],north);
  // Zazděné pole ve východní věži. Na západě kamenná šambrána a dvě křídla.
  mesh.setColor(new Color('#b46c52'));
  panel(-doorS-.8,-doorS+.8,.21,3.22,doorD-.02);
  mesh.setColor(rose);
  panel(-doorS-.71,-doorS+.71,.21,3.11,doorD-.04);
  mesh.setColor(new Color('#ae9276'));
  const sill = threshold[5];
  for (const sign of [-1,1]) solid(doorS+sign*.825,doorD-.045,.095,.075,sill,3.16);
  solid(doorS,doorD-.045,.92,.075,3.16,3.35);
  quad([doorS-.73,3.16,doorD],[doorS+.73,3.16,doorD],
    [doorS+.73,3.16,doorD-.12],[doorS-.73,3.16,doorD-.12],[0,-1,0]);
  mesh.setColor(new Color('#271e1a'));
  panel(doorS-.73,doorS+.73,sill,3.16,doorD-.025);
  const plank = new Color('#57392a'), light = new Color('#684633');
  for (const sign of [-1,1]) {
    // Oříznutí šikmých prken u prahu a nadpraží.
    const edge = (u: number,y: number): P =>
      [doorS+sign*u,Math.max(sill+.04,Math.min(3.12,y)),doorD-.044];
    for (let i=-2;i<10;i++) {
      const y=sill+i*.29;
      mesh.setColor(i%2 ? light : plank);
      const a=edge(.03,y), b=edge(.69,y+.58), c=edge(.69,y+.84), d=edge(.03,y+.26);
      if (b[1]===c[1]) quad(a,b,d,d,north);
      else quad(a,b,c,a[1]===d[1] ? c : d,north);
    }
  }
  mesh.setColor(new Color('#ac8955'));
  solid(doorS-.13,doorD-.075,.095,.04,1.44,1.51);
}
