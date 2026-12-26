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

// Stropní svítidla sdílená mezi modelem stropnic a mapou osvětlení vozovky (StreetLamps.addMapLights).
export const tunnelCeilingLights = (() => {
  const out: { x: number; y: number; z: number }[] = [];
  for (let z = north.z + 4.5; z < south.z; z += 9) {
    const i = bore.findIndex(p => p[0] >= z), a = bore[i - 1], b = bore[i];
    const at = (k: number) => a[k] + (b[k] - a[k]) * (z - a[0]) / (b[0] - a[0]);
    out.push({ x: (at(1) + at(2)) / 2, y: at(3), z });
  }
  return out;
})();

export function buildBore(level:number,emit:Triangle,collision?:Pick<Collision,'addSeg'|'tramView'>) {
  if (collision) collision.tramView=tunnelView();
  const ashlar=new Color('#928b7f'), rubble=new Color('#5a544d'), trim=new Color('#c8bda6'), lining=new Color('#3b3835'), niche=new Color('#262320'), northRecess=new Color('#a99f8c'), southRecess=new Color('#645d54');
  const n=level===0 ? 20 : level===1 ? 12 : 10;
  function quad(a:Point,b:Point,c:Point,d:Point,color:Color,kind=3) {
    emit(a,b,c,color,kind);
    emit(a,c,d,color,kind);
  }
  function box(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number,color:Color,kind=7,capColor=trim) {
    quad([x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],color,kind);
    quad([x1,y0,z1],[x0,y0,z1],[x0,y1,z1],[x1,y1,z1],color,kind);
    quad([x0,y0,z1],[x0,y0,z0],[x0,y1,z0],[x0,y1,z1],color,kind);
    quad([x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0],color,kind);
    quad([x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1],capColor,4);
  }
  function turret(cx:number,cz:number,r:number,y0:number,y1:number,sides:number,merlons:number,kind=7) {
    for (let k=0;k<sides;k++) {
      const a0=k*2*Math.PI/sides, a1=(k+1)*2*Math.PI/sides;
      const p0=(h:number,rad=r):Point=>[cx+Math.cos(a0)*rad,h,cz+Math.sin(a0)*rad];
      const p1=(h:number,rad=r):Point=>[cx+Math.cos(a1)*rad,h,cz+Math.sin(a1)*rad];
      quad(p0(y0),p1(y0),p1(y1),p0(y1),rubble,kind);
      if (level===0) {
        // Vysazená pískovcová římsa na koruně věžičky
        quad(p0(y1-0.45),p1(y1-0.45),p1(y1-0.15,r+0.18),p0(y1-0.15,r+0.18),trim,4);
        quad(p0(y1-0.15,r+0.18),p1(y1-0.15,r+0.18),p1(y1+0.05,r+0.18),p0(y1+0.05,r+0.18),trim,4);
        quad(p0(y1+0.05,r+0.18),p1(y1+0.05,r+0.18),p1(y1+0.05,r),p0(y1+0.05,r),trim,4);
      }
      emit(p0(y1),p1(y1),[cx,y1,cz],trim,4);
    }
    if (level!==2 && merlons>0) {
      const rm=level===0?r+0.14:r;
      for (let m=0;m<merlons;m++) {
        const am=(m+0.15)*2*Math.PI/merlons, bm=(m+0.7)*2*Math.PI/merlons;
        const q=(a:number,h:number):Point=>[cx+Math.cos(a)*rm,h,cz+Math.sin(a)*rm];
        quad(q(am,y1),q(bm,y1),q(bm,y1+0.68),q(am,y1+0.68),rubble,kind);
        if (level===0) {
          quad(q(am,y1+0.68),q(bm,y1+0.68),[cx+Math.cos(bm)*(rm-0.25),y1+0.68,cz+Math.sin(bm)*(rm-0.25)],[cx+Math.cos(am)*(rm-0.25),y1+0.68,cz+Math.sin(am)*(rm-0.25)],trim,4);
        }
      }
    }
  }
  function wall(ax:number,az:number,bx:number,bz:number,top:number) {
    collision?.addSeg({ax,az,bx,bz,base:0,top,id:-1});
  }
  // Zapuštěné stropnice stranou od troleje, ve společné dávce s ostěním.
  if (level!==2) for (const l of tunnelCeilingLights) {
    const h=crown(l.y)-0.11;
    quad([l.x-0.18,h,l.z-0.6],[l.x+0.18,h,l.z-0.6],[l.x+0.18,h,l.z+0.6],[l.x-0.18,h,l.z+0.6],trim,6);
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
    const {west,east,top}=portal(row), sign=i===0?-1:1, isNorth=i===0;
    const p=(u:number,h:number,d=0):Point=>[u,h,z+d*sign];
    // Nepravidelné kyklopské zdivo (kind 7) na bocích a patách portálu, pískovec (kind 4) na oblouku a římse.
    for (const [a,b] of [[west,x],[r,east]]) {
      quad(p(a,0),p(b,0),p(b,top),p(a,top),rubble,7);
      wall(a,z,b,z,top);
    }
    for (let k=1;k<=n;k++) {
      const a=ring[k], b=ring[k+1];
      quad(a,b,p(b[0],top),p(a[0],top),rubble,7);
      if (level===0) {
        const rim=([u,h]:Point):Point=>p(mid+(u-mid)*1.12,h+(h-crown(y)+2.15)*0.27,0.08);
        quad(p(a[0],a[1],0.08),p(b[0],b[1],0.08),rim(b),rim(a),k%2?trim:ashlar,4);
      }
    }
    // Podle fotografií stojí na OBOU portálech věžička na západní (říční) straně:
    // severní portál (Vysehrad tunnel in 2011.JPG) vpravo při pohledu k jihu, jižní (southern portal-6680.jpg) vlevo při pohledu k severu.
    const tx = west - (isNorth ? 2.95 : 1.15), tz = z + sign * (isNorth ? -0.35 : 0.45);
    if (level===2) {
      // Hrubá silueta věžičky z dálky (jen nízký hranol)
      box(tx-1.1,tx+1.1,0,top+2.4,tz-1.1,tz+1.1,rubble,7);
      continue;
    }
    // Řada mělkých slepých obloučků na krakorcích pod cimbuřím (na vysehrad_2011.jpg světlé, ne černá okna).
    const archCount = isNorth ? 8 : 7;
    const spanW = east - west, stepW = spanW / archCount;
    const archBot = top - 1.35, archTop = top - 0.35;
    quad(p(west,archBot,isNorth?0.09:0.06),p(east,archBot,isNorth?0.09:0.06),p(east,archTop,isNorth?0.09:0.06),p(west,archTop,isNorth?0.09:0.06),isNorth?northRecess:southRecess,4);
    quad(p(west,top-0.35,0.16),p(east,top-0.35,0.16),p(east,top,0.16),p(west,top,0.16),trim,4);
    quad(p(west,top,0.16),p(east,top,0.16),p(east,top,-0.65),p(west,top,-0.65),trim,4);
    for (let k=0;k<=archCount;k++) {
      const cx=west+k*stepW, cw=0.22;
      // Svislý krakorec mezi obloučky
      quad(p(cx-cw,archBot-0.25,0.14),p(cx+cw,archBot-0.25,0.14),p(cx+cw,archTop,0.16),p(cx-cw,archTop,0.16),trim,4);
      if (level===0) {
        quad(p(cx-cw,archBot-0.25,0.03),p(cx-cw,archBot-0.25,0.14),p(cx-cw,archTop,0.16),p(cx-cw,archTop,0.03),ashlar,4);
        quad(p(cx+cw,archBot-0.25,0.14),p(cx+cw,archBot-0.25,0.03),p(cx+cw,archTop,0.03),p(cx+cw,archTop,0.16),ashlar,4);
      }
      // Jižní portál: kulatý reliéfní medailon nad každým krakorcem (6 nebo 8 stran podle LOD)
      if (!isNorth && level===0) {
        const mr=0.24, my=top-0.14, segs=6;
        for (let s=0;s<segs;s++) {
          const a0=s*2*Math.PI/segs, a1=(s+1)*2*Math.PI/segs;
          emit(p(cx,my,0.2),p(cx+Math.cos(a0)*mr,my+Math.sin(a0)*mr,0.2),p(cx+Math.cos(a1)*mr,my+Math.sin(a1)*mr,0.2),trim,4);
        }
      }
      // Segmentový oblouk nad každým polem
      if (k<archCount) {
        const ox=cx+stepW/2, or=stepW/2-cw;
        const asegs=level===0?4:2;
        for (let s=0;s<asegs;s++) {
          const a0=Math.PI*s/asegs, a1=Math.PI*(s+1)/asegs;
          const x0=ox-Math.cos(a0)*or, y0=archTop-or*0.65+Math.sin(a0)*or*0.65;
          const x1=ox-Math.cos(a1)*or, y1=archTop-or*0.65+Math.sin(a1)*or*0.65;
          quad(p(x0,y0,0.15),p(x1,y1,0.15),p(x1,archTop,0.15),p(x0,archTop,0.15),trim,4);
        }
      }
    }
    // Cimbuří: na severním portálu vyšší středový stínek se znakem (Vysehrad tunnel in 2011.JPG)
    const merlonN = isNorth ? 9 : 11, pitch = spanW / merlonN;
    for (let j=0;j<merlonN;j++) {
      const a=west+(j+0.16)*pitch, b=a+pitch*0.68;
      const center = isNorth && j===4;
      const h = top + (center ? 1.55 : (j===0||j===merlonN-1 ? 1.05 : 0.72));
      quad(p(a,top,0.16),p(b,top,0.16),p(b,h,0.16),p(a,h,0.16),center?trim:ashlar,center?4:7);
      if (level===0) {
        for (const u of [a,b]) quad(p(u,top,0.16),p(u,h,0.16),p(u,h,-0.65),p(u,top,-0.65),ashlar,7);
        quad(p(a,h,0.16),p(b,h,0.16),p(b,h,-0.65),p(a,h,-0.65),trim,4);
        quad(p(a,top,-0.65),p(b,top,-0.65),p(b,h,-0.65),p(a,h,-0.65),ashlar,7);
        if (center) {
          const sx=(a+b)/2;
          quad(p(sx-0.36,top+0.25,0.21),p(sx+0.36,top+0.25,0.21),p(sx+0.36,top+1.05,0.21),p(sx-0.36,top+1.05,0.21),rubble,3);
        }
      }
    }
    // Západní věžička + širší kulatý bastion / říční křídlo s přesahem do líce portálu (žádná škvíra oblohy).
    // Přesah končí na west + 0.35 (= okraj silnice - 1.25 m), průjezd i chodník zůstávají volné.
    const sides = level===0 ? 12 : 8;
    if (isNorth) {
      // Spojovací zeď mezi portálem a bastionem/věžičkou (uzavře boční škvíru z šikmých pohledů, zůstává západně od chodníku)
      box(west-2.15,west+0.35,0,top+0.05,z-0.02,z+0.55,rubble,7);
      wall(west-2.15,z-0.02,west+0.35,z-0.02,top+0.05);
      // Severní portál (Vysehrad tunnel in 2011.JPG): kulatý bastion mimo chodník i lampu (východní líc <= -380,4) + vlastní cimbuří + nižší věžička
      const br = 2.05;
      turret(tx,tz,br,0,top-2.3,sides,level===0?8:0);
      turret(tx+0.95,tz,1.05,top-2.5,top+2.45,level===0?10:6,6);
      // Kolize obvodu severního bastionu (odpovídá viditelné zdi)
      if (collision) for (let k=0;k<8;k++) {
        const a0=k*2*Math.PI/8, a1=(k+1)*2*Math.PI/8;
        wall(tx+Math.cos(a0)*br,tz+Math.sin(a0)*br,tx+Math.cos(a1)*br,tz+Math.sin(a1)*br,top-2.3);
      }
      if (level===0) {
        // Malé tmavé okénko a dvířka na severní straně bastionu
        quad([tx-0.3,top-5.6,tz-br-0.03],[tx+0.3,top-5.6,tz-br-0.03],[tx+0.3,top-4.3,tz-br-0.03],[tx-0.3,top-4.3,tz-br-0.03],niche,4);
        // Východní (skalní, vlevo) stupňovaný pilíř s tmavým polem (bez prodloužení k domku)
        box(east,east+1.5,0,top+0.35,z-0.65,z+0.55,rubble,7);
        quad([east+0.15,top-4.8,z-0.68],[east+1.35,top-4.8,z-0.68],[east+1.35,top-2.0,z-0.68],[east+0.15,top-2.0,z-0.68],niche,4);
      }
    } else {
      // Spojovací zeď mezi portálem a věžičkou/chodbou (uzavře boční škvíru z šikmých pohledů)
      box(west-1.35,west+0.35,0,top+0.05,z-0.55,z+0.02,rubble,7);
      // Jižní portál (southern portal-6680.jpg): říční bastionová chodba + robustnější nižší věžička
      box(west-2.55,west+0.35,0,top-3.6,z-0.65,z+3.7,rubble,7);
      turret(tx,tz,1.45,top-3.8,top+2.05,level===0?10:6,6);
      // Kolize jižní říční bastionové chodby (východní a jižní líc)
      wall(west+0.35,z-0.65,west+0.35,z+3.7,top-3.6);
      wall(west-2.55,z+3.7,west+0.35,z+3.7,top-3.6);
      if (level===0) {
        // Tři oblouková okénka směřující k Vltavě
        for (const wz of [z+0.5,z+1.6,z+2.7]) {
          quad([west-2.59,top-6.0,wz-0.28],[west-2.59,top-6.0,wz+0.28],[west-2.59,top-4.7,wz+0.28],[west-2.59,top-4.7,wz-0.28],niche,4);
        }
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
