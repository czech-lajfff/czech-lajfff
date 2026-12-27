import { hasIprFill } from './iprWallMesh';
import type { IprRoof } from './iprRoof';
import type { Seg } from './Collision';
import { ANTONIN_NAVE, portalPoint, portalRect } from './antoninPlan';
import { naveEave, naveRidge, towerEave } from '../data/antoninRoof.json';
import { datum, museumPoint, MUSEUM_CENTRE, MUSEUM_WINGS, plan } from './florencMuseumPlan';
import museum from '../data/florencRoof.json';
import palace from '../data/korunaRoof.json';

type Point = readonly [number,number];
type Push = (s: Seg) => void;

function panel(push:Push,a:Point,b:Point,base:number,top:number,topB=top) {
  push({ax:a[0],az:a[1],bx:b[0],bz:b[1],base,top,topB,slopedGuard:true,id:-1});
}

export function museumFront(id:number,push:Push) {
  const {half,face,end,street}=plan;
  for(const sign of [-1,1]) {
    const y=museum.centreEave-datum;
    if(id===MUSEUM_CENTRE)
      panel(push,museumPoint(0,face),museumPoint(sign*half,face),y,museum.pediment-datum,y);
    if(id===MUSEUM_WINGS)
      panel(push,museumPoint(sign*half,street),museumPoint(sign*end,street),museum.wingEave-datum,museum.attic-datum);
  }
}

// Stěny odpovídají tělesům v antonin.ts. Portikus, sloupy a schody mají vlastní kolize.
export function antoninBody(id:number,base:number,push:Push) {
  if(id===ANTONIN_NAVE) {
    const top=base+naveEave;
    for(const d of [.04,-35.6]) for(const sign of [-1,1])
      panel(push,portalPoint(0,d),portalPoint(sign*10.4,d),top,base+naveRidge,top);
    return {p:portalRect(-10.4,10.4,-35.6,0),base:base-3,top};
  }
  const s=id===456174860?-7.65:7.65;
  return {p:portalRect(s-3.04,s+3.04,-.12,6.12),base:base-3,top:base+towerEave};
}

// Válec stojí nad mansardou. Průchod v přízemí řeší běžná stěna s výřezem.
export function korunaDrum(base:number) {
  const [x,z,y]=palace.tower;
  const ring=(radius:number)=>Array.from({length:32},(_,i)=>{
    const a=i*Math.PI/16;
    return [x+radius*Math.cos(a),z+radius*Math.sin(a)];
  }).flat();
  const offset=base-palace.foot;
  return [{p:ring(3.8),base:offset+palace.prikopy,top:offset+y},
    {p:ring(3.62),base:offset+y,top:offset+palace.peak-1.6}];
}

// Na okapu jsou tři stupňovité štíty. Osa průčelí ve wiehlRoof jde od konce hrany.
export function wiehlFills(joins:IprRoof['joins'],eave:number,push:Push) {
  for(const join of joins) {
    if(!hasIprFill(join,eave)) continue;
    const {a,b}=join;
    panel(push,[a[0],a[2]],[b[0],b[2]],eave,a[1],b[1]);
  }
}

export function wiehlGables(p:ArrayLike<number>,eave:number,push:Push) {
  for(const i of [0,6]) {
    const dx=p[i]-p[i+2],dz=p[i+1]-p[i+3],len=Math.hypot(dx,dz);
    const at=(s:number):Point=>[p[i+2]+(s*dx-.08*dz)/len,p[i+3]+(s*dz+.08*dx)/len];
    for(const centre of i===6?[len/2]:[3.1,len-2.8]) for(const sign of [-1,1]) {
      const shoulder=at(centre+sign*1.65);
      panel(push,at(centre),shoulder,eave,eave+5.7,eave+3.8);
      panel(push,shoulder,at(centre+sign*2.65),eave,eave+1.8);
    }
  }
}

export const squareRise=palace.square-palace.prikopy;
