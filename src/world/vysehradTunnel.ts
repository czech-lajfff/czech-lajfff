// Portály podle pohledu z Císařské louky.
// https://commons.wikimedia.org/wiki/File:Vysehrad_as_seen_over_the_Vltava_from_Cisarska_louka_716.jpg
import { passage } from './vysehradStreet';
import { vysehrad } from '../data/streetLevels.json';
import { Color } from 'three';
import { CONTACT_HEIGHT } from '../transit/tramWireHeight';
import type { Collision } from './Collision';

type Point = [number,number,number];
type UV = [number,number];
type Triangle = (a:Point,b:Point,c:Point,color:Color,kind:number,uv?:UV[])=>void;

// Podélný profil je společný s vozovkou a trolejí.
const bore=passage.map(([z,x,r])=>[z,x,r,vysehrad.start+(vysehrad.end-vysehrad.start)*(z-2640)/70]);

function crown(y:number) { return y+CONTACT_HEIGHT+1; }
function portal([z,x,r,y]:number[]) {
  return {z, west:x-1.6, east:r+1.6, top:crown(y)+1.55};
}
export const north = portal(bore[0]), south = portal(bore[bore.length-1]);

export function buildBore(level:number,emit:Triangle,collision?:Pick<Collision,'addSeg'|'tramView'>) {
  if (collision) collision.tramView=tunnelView();
  const ashlar=new Color('#928b7f'), trim=new Color('#c8bda6'), lining=new Color('#524d47');
  const n=level===0 ? 20 : level===1 ? 12 : 10;
  function quad(a:Point,b:Point,c:Point,d:Point,color:Color,kind=3) {
    emit(a,b,c,color,kind);
    emit(a,c,d,color,kind);
  }
  function wall(ax:number,az:number,bx:number,bz:number,top:number) {
    collision?.addSeg({ax,az,bx,bz,base:0,top,id:-1});
  }
  // Zapuštěné stropnice stranou od troleje, ve společné dávce s ostěním.
  if (level!==2) for (let z=north.z+4.5;z<south.z;z+=9) {
    const i=bore.findIndex(p=>p[0]>=z), a=bore[i-1], b=bore[i];
    const at=(k:number)=>a[k]+(b[k]-a[k])*(z-a[0])/(b[0]-a[0]);
    const x=(at(1)+at(2))/2, h=crown(at(3))-0.11;
    quad([x-0.18,h,z-0.6],[x+0.18,h,z-0.6],[x+0.18,h,z+0.6],[x-0.18,h,z+0.6],trim,6);
  }
  // Jediná rozvinutá délka referenčního oblouku pro všechny řezy. Při změně
  // šířky tunelu tak stejná řada pokračuje ve stejném úhlu až k portálu.
  const arc=[0];
  for (let k=1;k<=n;k++) {
    const a=Math.PI*(k-1)/n, b=Math.PI*k/n;
    arc.push(arc[k-1]+Math.hypot(4.7*(Math.cos(b)-Math.cos(a)),2.15*(Math.sin(b)-Math.sin(a))));
  }
  let last:Point[] | undefined, previous:UV[]=[], along=0;
  for (const [i,row] of bore.entries()) {
    const [z,x,r,y]=row, mid=(x+r)/2, radius=(r-x)/2;
    const ring:Point[]=[[x,0,z]];
    for (let k=0;k<=n;k++) {
      const t=Math.PI*k/n;
      ring.push([mid-radius*Math.cos(t),crown(y)-2.15*(1-Math.sin(t)),z]);
    }
    ring.push([r,0,z]);
    if (last) along+=Math.hypot(z-last[0][2],mid-(last[0][0]+last[n+2][0])/2);
    const uv:UV[]=[-ring[1][1],...arc,arc[n]+ring[n+1][1]].map(d=>[along,d]);
    if (last) {
      for (let k=1;k<ring.length;k++) {
        emit(last[k-1],last[k],ring[k],lining,5,[previous[k-1],previous[k],uv[k]]);
        emit(last[k-1],ring[k],ring[k-1],lining,5,[previous[k-1],uv[k],uv[k-1]]);
      }
      for (const k of [0,n+2]) wall(last[k][0],last[k][2],ring[k][0],z,Math.max(crown(y),crown(bore[i-1][3])));
    }
    last=ring; previous=uv;
    if (i!==0 && i!==bore.length-1) continue;
    const {west,east,top}=portal(row), sign=i===0?-1:1;
    const p=(u:number,h:number,d=0):Point=>[u,h,z+d*sign];
    for (const [a,b] of [[west,x],[r,east]]) {
      quad(p(a,0),p(b,0),p(b,top),p(a,top),ashlar);
      wall(a,z,b,z,top);
    }
    for (let k=1;k<=n;k++) {
      const a=ring[k], b=ring[k+1];
      quad(a,b,p(b[0],top),p(a[0],top),ashlar);
      if (level===0) {
        const rim=([u,h]:Point):Point=>p(mid+(u-mid)*1.1,h+(h-crown(y)+2.15)*0.25,0.07);
        quad(p(a[0],a[1],0.07),p(b[0],b[1],0.07),rim(b),rim(a),k%2?trim:ashlar,4);
      }
    }
    // Cimbuří a průběžná římsa. V dálce stačí silueta čela.
    if (level===2) continue;
    const pitch=(east-west)/11;
    quad(p(west,top-0.44,0.02),p(east,top-0.44,0.02),p(east,top-0.28,0.12),p(west,top-0.28,0.12),lining,4);
    quad(p(west,top,0.12),p(east,top,0.12),p(east,top,-0.65),p(west,top,-0.65),trim,4);
    quad(p(west,top-0.28,0.12),p(east,top-0.28,0.12),p(east,top,0.12),p(west,top,0.12),trim,4);
    for (let j=0;j<11;j++) {
      const a=west+(j+0.16)*pitch,b=a+pitch*0.68,h=top+(j===0||j===10?1.05:0.65);
      quad(p(a,top,0.12),p(b,top,0.12),p(b,h,0.12),p(a,h,0.12),ashlar);
      if (level===0) {
        for (const u of [a,b]) quad(p(u,top,0.12),p(u,h,0.12),p(u,h,-0.65),p(u,top,-0.65),ashlar);
        quad(p(a,h,0.12),p(b,h,0.12),p(b,h,-0.65),p(a,h,-0.65),trim,4);
        quad(p(a,top,-0.65),p(b,top,-0.65),p(b,h,-0.65),p(a,h,-0.65),ashlar);
      }
    }
  }
}

// Před ústím přejde vnější pohled plynule nad střechu vozu. Výška kamery
// i cíle je pod patou oblouku. Na každém zlomu zkontrolujeme oba boky
// celého ramene. V jednotlivých úsecích je stěna i rameno přímka.
function tunnelView(): NonNullable<Collision['tramView']> {
  const view={eye:0,arm:0,pitch:0};
  return (x,y,z,eye,arm,yaw,pitch)=>{
    if (z<2590 || z>2750 || x< -420 || x> -330 || y<4 || y>10) return;
    const t=Math.min(1,(z-2590)/50,(2750-z)/50), k=t*t*(3-2*t);
    view.eye=eye+(y+3.8-eye)*k;
    view.pitch=pitch+(Math.max(-0.02,Math.min(0.09,pitch))-pitch)*k;
    let reach=arm+(Math.min(arm,5.5)-arm)*k;
    const dx=-Math.sin(yaw)*Math.cos(view.pitch), dz=-Math.cos(yaw)*Math.cos(view.pitch);
    for(let i=1;i<bore.length;i++){
      const a=bore[i-1], b=bore[i];
      if (Math.max(z,z+dz*reach)<a[0] || Math.min(z,z+dz*reach)>b[0]) continue;
      for(let j=1;j<=2;j++){
        const slope=(b[j]-a[j])/(b[0]-a[0]), sign=j===1?1:-1;
        const speed=(slope*dz-dx)*sign;
        if(speed<=0) continue;
        const hit=((x-a[j]-slope*(z-a[0]))*sign-0.65)/speed;
        if(hit>0 && hit<reach && z+hit*dz>=a[0] && z+hit*dz<=b[0]) reach=hit;
      }
    }
    view.arm=reach;
    return view;
  };
}
