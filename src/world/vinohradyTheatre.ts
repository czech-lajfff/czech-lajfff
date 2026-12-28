import { MODEL_PANE } from './shopRooms';
import { Color } from 'three';
import h from '../data/vinohradyTheatreRoof.json';
import { BAY_W, FLOOR_H, packFacade } from './facade';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { THEATRE, blocks, capHeight, capInset, wingCap, wingMansard, mansardSkirt, datum, foyer, hall, point, rear, stage, upperStage, lantern, pylons, type Block } from './vinohradyPlan';

const plaster=new Color('#eee4ce'), stone=new Color('#f5e9d2'), slate=new Color('#675f53');
const crown=new Color('#384440');
const patina=new Color('#51746b'), oak=new Color('#563729'), sand=new Color('#cbb394'), wings=new Color('#244e43');
const up:P=[0,1,0], out:P=[0,0,1];
export function vinohradyTheatre(g:PortalMesh,id:number,tile?:[number,number],support=false) {
  if(id!==THEATRE) return;
  const a=point(-1,0), b=point(1,0);
  const mesh:PortalMesh=tile ? {
    setColor:c=>g.setColor(c),tri:(i,j,k)=>g.tri(i,j,k),
    vert:(x,y,z,nx,ny,nz)=>g.vert(x,y,z,nx,ny,nz,...tile,1),
  } : {
    setColor:c=>g.setColor(c),tri:(i,j,k)=>g.tri(i,j,k),
    // Portálové díly jinak nesou příznak průchodu bez útlumu pouličních lamp.
    vert:(x,y,z,nx,ny,nz)=>g.vert(x,y,z,nx,ny,nz,0,-1,0),
  };
  const {quad,box,flat,lathe}=portalParts(mesh,-datum,a,b);
  // Čtyři boky valby nebo svislého nástavce, vždy s lícem ven.
  function tier(l:number,r:number,d:number,f:number,y:number,Y:number,x:number,z:number) {
    const low:P[]=[[l,y,f],[r,y,f],[r,y,d],[l,y,d]];
    const high:P[]=[[l+x,Y,f-z],[r-x,Y,f-z],[r-x,Y,d+z],[l+x,Y,d+z]];
    const normals:P[]=[out,[1,0,0],[0,0,-1],[-1,0,0]];
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      quad(low[i],low[j],high[j],high[i],normals[i]);
    }
  }
  function lid(l:number,r:number,d:number,f:number,y:number) {
    quad([l,y,f],[r,y,f],[r,y,d],[l,y,d],up);
  }
  function roof(p:Block) {
    const {l,r,back:d,front:f,eave:y,top}=p;
    g.setColor(slate);
    if(p===stage) {
      tier(l,r,d,f,y,h.stageShoulder,5,5);
      const u=upperStage;
      tier(u.l,u.r,u.back,u.front,h.stageShoulder,u.eave,0,0);
      tier(u.l,u.r,u.back,u.front,u.eave,u.top,4,4);
    } else if(p===hall) {
      tier(l,r,d,f,y,h.ridge,6.5,2);
      const u=lantern;
      lid(u.l,u.r,d+2,u.back,h.ridge);
      tier(u.l,u.r,u.back,u.front,h.ridge,u.eave,0,0);
      tier(u.l,u.r,u.back,u.front,u.eave,u.top,2.5,2.5);
    } else if(y===top) lid(l,r,d,f,y);
    else if(p!==rear && p!==foyer) {
      g.setColor(patina);
      const u=wingCap(p);
      tier(l,r,d,f,y,top-capHeight,capInset,capInset);
      g.setColor(slate);
      tier(u.l,u.r,u.back,u.front,top-capHeight,top,0,0);
      const {l:left,r:right,back,front,eave:shoulder,top:peak}=wingMansard(r<0);
      lid(u.l,u.r,u.back,back,top);
      lid(u.l,u.r,front,u.front,top);
      lid(u.l,left,back,front,top);
      lid(right,u.r,back,front,top);
      const skirt=mansardSkirt, rim=.28;
      g.setColor(patina);
      tier(left,right,back,front,top,shoulder,skirt,skirt);
      g.setColor(crown);
      tier(left+skirt,right-skirt,back+skirt,front-skirt,shoulder,peak,rim,rim);
      const inset=skirt+rim;
      lid(left+inset,right-inset,back+inset,front-inset,peak);
      if(!support && !tile) lathe((left+right)/2,(front+back)/2,[[.085,peak],[.035,peak+2.6]],4);
    } else {
      const inset=p===rear ? 4 : 2;
      tier(l,r,d,f,y,top,inset,inset);
      if(p!==rear) lid(l+inset,r-inset,d+inset,f-inset,top);
    }
  }
  // Rozdělení stěn u sousedních traktů zabrání dvojímu zdivu na společné hraně.
  function wall(p:Block,side:boolean,sign:number) {
    const axis=side ? (sign>0?p.r:p.l) : (sign>0?p.front:p.back);
    const lo=side?p.back:p.l, hi=side?p.front:p.r;
    const adjacent=blocks.filter(q=>axis===(side ? (sign>0?q.l:q.r) : (sign>0?q.back:q.front)));
    const bounds=(q:Block)=>side?[q.back,q.front]:[q.l,q.r];
    const cuts=[lo,...new Set(adjacent.flatMap(bounds).filter(v=>v>lo&&v<hi)),hi].sort((a,b)=>a-b);
    for(let i=1;i<cuts.length;i++) {
      const start=cuts[i-1],end=cuts[i];
      const other=adjacent.find(q=>bounds(q)[0]<=start&&bounds(q)[1]>=end);
      const bottom=other?.eave ?? 239;
      if(bottom>=p.eave) continue;
      const at=(u:number,y:number):P=>side?[axis,y,u]:[u,y,axis];
      const normal:P=side?[sign,0,0]:[0,0,sign];
      const width=Math.max(1,Math.round((end-start)/3.6))*BAY_W;
      const windows:PortalMesh={
        setColor:c=>g.setColor(c),tri:(i,j,k)=>g.tri(i,j,k),
        vert:(x,y,z,nx,ny,nz)=>{
          if(tile) return g.vert(x,y,z,nx,ny,nz,...tile,0);
          const u=(side ? z-1273.1-.273*(x-1122.15) : x-1122.15+.273*(z-1273.1))/Math.hypot(1,.273);
          const sill=p.front>=-14 ? 243.8 : 241;
          return g.vert(x,y,z,nx,ny,nz,(u-start)*width/(end-start),(y+datum-sill)*4*FLOOR_H/(p.eave-sill),width,packFacade(4*FLOOR_H,0));
        },
      };
      g.setColor(plaster);
      const draw=other || end-start<2.8 || (!tile && p===foyer && !side && sign>0) ? quad : portalParts(windows,-datum,a,b).quad;
      draw(at(start,bottom),at(end,bottom),at(end,p.eave),at(start,p.eave),normal);
    }
  }
  for(const p of blocks) {
    roof(p);
    if(!support) for(const sign of [-1,1]) { wall(p,true,sign); wall(p,false,sign); }
  }
  g.setColor(stone);
  for(const p of pylons) {
    tier(p.l,p.r,p.back,p.front,h.eave,p.top,0,0);
    lid(p.l,p.r,p.back,p.front,p.top);
  }
  if(support) return;
  // Výřez shaderu okna pokračuje i v oblouku.
  function arch(s:number,y:number,Y:number,w:number,door=false,round=true) {
    g.setColor(door?oak:plaster);
    const at=(u:number,v:number)=>{
      const [x,z]=point(s+u,.035), [X,Z]=point(0,1);
      if(door) return g.vert(x,v-datum,z,X-1122.15,0,Z-1273.1,0,-1,0);
      return g.vert(x,v-datum,z,X-1122.15,0,Z-1273.1,
        Math.round(s/3.6)+4,round?-2:-3,MODEL_PANE,18);
    };
    const i=at(-w,y),j=at(w,y),k=at(w,Y),m=at(-w,Y);
    g.tri(i,j,k);g.tri(i,k,m);
    const c=round?at(0,Y):0;
    if(round) for(let t=0;t<8;t++) {
      const arc=(n:number,r:number):P=>[s+r*Math.cos(n*Math.PI/8),Y+r*Math.sin(n*Math.PI/8),.065];
      const u=arc(t,w),v=arc(t+1,w);
      g.setColor(door?oak:plaster);
      g.tri(c,at(u[0]-s,u[1]),at(v[0]-s,v[1]));
      g.setColor(stone);
      quad(u,arc(t,w+.16),arc(t+1,w+.16),v,out);
    }
    g.setColor(oak);
    flat(s-.055,s+.055,y,Y+(round?w:0),.08);
    const bar=round?Y:Y-.65;
    flat(s-w,s+w,bar-.065,bar+.065,.085);
  }
  for(const sign of [-1,1]) {
    const s=7.15*sign;
    g.setColor(stone);
    box(s-1.75,s+1.75,262.65,262.95,-3.3,.12);
    g.setColor(sand);
    // Drapérie a dvě nižší postavy rozšiřují skupinu u paty.
    const n=tile?4:7;
    lathe(s,-1.45,[[.78,263.1],[.39,265.45],[.53,266.4],[.18,266.67],[.32,267.02],[0,267.42]],n);
    for(const dir of [-1,1]) {
      g.setColor(sand);
      lathe(s+dir*.92,-1.15,[[.58,263.1],[.4,264.35],[.19,264.51],[.28,264.78],[0,265.07]],n);
      g.setColor(wings);
      const wing:P[]=[[s,265.9,-1.72],[s+dir*1.03,267.5,-1.72],[s+dir*2.85,268.18,-1.72],[s+dir*1.5,266.94,-1.72]];
      for(const face of [-1,1]) quad(wing[0],wing[1],wing[2],wing[3],[0,0,face]);
    }
    g.setColor(sand);
    const arm:P[]=[[s,266.32,-1],[s+sign*.38,266.1,-1],[s+sign*.82,268.15,-1],[s+sign*.6,268.2,-1]];
    for(const face of [-1,1]) quad(arm[0],arm[1],arm[2],arm[3],[0,0,face]);
    lathe(s+sign*.71,-1,[[.065,267.8],[.065,268.85],[.15,269],[0,269.24]],4);
    g.setColor(stone);
    box(sign*14.5-5.6,sign*14.5+5.6,260.52,260.94,-3.55,-3.18);
  }
  g.setColor(stone);
  for(const y of [248.3,255.7,260.55]) box(-9.18,9.18,y,y+.36,-.1,.36);
  g.setColor(patina);
  box(-5.65,5.65,248,248.25,0,2.65);
  g.setColor(stone);
  box(-9.25,9.25,255.48,255.78,0,.68);
  box(-6,6,255.85,256.12,0,1.04);
  // Zaoblený obrys kartuše a mělký zkosený okraj.
  const contour=[
    [-2.18,260.91],[-2.18,261.72],[-1.61,261.62],[-1.09,262.02],
    [-.56,262.28],[0,262.36],[.56,262.28],[1.09,262.02],
    [1.61,261.62],[2.18,261.72],[2.18,260.91],
  ];
  const inner=contour.map(([s,y]):P=>[s*.91,261.2+(y-261.2)*.86,.35]);
  const outer=contour.map(([s,y]):P=>[s,y,.22]);
  const center:P=[0,261.35,.35];
  for(let i=0;i<inner.length;i++) {
    const next=(i+1)%inner.length;
    if(!tile) quad(outer[next],outer[i],inner[i],inner[next],out);
    quad(inner[next],inner[i],center,center,out);
  }
  if(tile) return;
  for(const [index,s] of [-5.4,-1.8,1.8,5.4].entries()) {
    const dir=index%2===0 ? -1 : 1;
    const raised=index===1 || index===2;
    const base=257.33, front=.95;
    g.setColor(stone);
    box(s-.29,s+.29,257.08,base,.63,1.24);
    g.setColor(sand);
    // Odstupňovaná drapérie, ramena, krk a samostatná hlava.
    lathe(s,front,[[.26,base],[.21,base+.5],[.17,base+.88],
      [.25,base+1.31],[.11,base+1.49],[.085,base+1.55]],6);
    lathe(s+.06*dir,front+.02,[[.10,base+1.53],[.148,base+1.62],
      [.135,base+1.8],[.068,base+1.86],[0,base+1.88]],6);
    const hand=raised ? 1.52 : .82;
    for(const side of [-1,1]) {
      const end=side===dir ? hand : .96;
      const arm:P[]=end>1.3 ? [
        [s+side*.17,base+1.37,front+.12],
        [s+side*.34,base+end,front+.21],
        [s+side*.42,base+end-.08,front+.21],
        [s+side*.25,base+1.23,front+.12],
      ] : [
        [s+side*.17,base+1.37,front+.12],
        [s+side*.39,base+1.16,front+.13],
        [s+side*.34,base+end,front+.21],
        [s+side*.24,base+end+.045,front+.21],
      ];
      quad(arm[0],arm[1],arm[2],arm[3],out);
      quad(arm[3],arm[2],arm[1],arm[0],[0,0,-1]);
    }
  }
  g.setColor(stone);
  for(let i=-14;i<=14;i++) box(i*.4-.075,i*.4+.075,256.12,257,.73,.92);
  box(-5.94,5.94,257,257.15,.66,.99);
  for(const s of [-3.6,0,3.6]) {
    arch(s,243,246.15,.88,true);
    arch(s,249.1,253.35,1.22);
  }
  for(const s of [-7.15,-3.6,0,3.6,7.15]) arch(s,257.1,259.64,.65,false,false);
  for(const s of [-7.15,7.15]) arch(s,252.42,252.65,.9);
  g.setColor(stone);
  for(const s of [-5.4,-1.8,1.8,5.4]) {
    lathe(s,.28,[[.41,248.66],[.28,249.2],[.24,255.15],[.45,255.45],[.45,255.7]],8);
    box(s-.19,s+.19,256.06,260.55,0,.24);
  }
}
