// První veřejný venkovní skatepark z místního OSM výřezu. Rozměry vybavení jsou herní, nikoli zaměření.
import sites from '../data/skateparks.json';
import { toLocal } from '../geo/proj';

export const park = sites.sites.find(s => s.osm === 'way/98836453' && s.access === 'yes' && s.covered === 'no');
function centre(ring: number[][]): [number, number] {
  const p = ring.slice(0,-1).map(([lat,lon])=>toLocal(lat,lon));
  return [p.reduce((v,a)=>v+a[0],0)/p.length, p.reduce((v,a)=>v+a[1],0)/p.length];
}
export const anchor = park ? centre(park.paths[0]) : null;
const outline = park?.paths[0].slice(0,-1).map(([lat,lon])=>toLocal(lat,lon)) ?? [];

/** Ověří, že hráč stojí uvnitř skutečného veřejného sportoviště, nikoli jen poblíž jeho kotvy. */
export function contains(x:number,z:number):boolean {
  let inside=false;
  for(let i=0,j=outline.length-1;i<outline.length;j=i++){
    const [ax,az]=outline[i], [bx,bz]=outline[j];
    if((az>z)!==(bz>z) && x<(bx-ax)*(z-az)/(bz-az)+ax) inside=!inside;
  }
  return inside;
}

// OSM bod 386620211 je u Hlávkova mostu, ale není to plocha areálu. Sestava je
// posunutá do suché, volné kapsy pod deskou mostu: bod + 28 m na východ a 21 m
// k severu. Mapový bod Prague City Tourism leží severněji u stanice, ne u překážek.
const vltavskaOsmPoint = toLocal(50.0974269,14.4366884);
export const vltavskaAnchor: [number, number] = [vltavskaOsmPoint[0] + 28, vltavskaOsmPoint[1] - 21];
// Dvě protilehlé banky se sklonem 1:4, mezi nimi prostor pro rozjezd.
export const banks = [{z:-6,dir:-1},{z:6,dir:1}];
export function bankHeight(x:number,z:number) {
  if (Math.abs(x)>2) return 0;
  for (const b of banks) {
    const run = (z-b.z)*b.dir + 2;
    if (run>=0 && run<=4) return run/4;
  }
  return 0;
}

export type SkateparkPiece =
  | { kind: 'quarter' | 'bank'; x: number; z: number; width: number; run: number; rise: number; platform: number }
  | { kind: 'box'; x: number; z: number; width: number; depth: number; height: number }
  | { kind: 'stairs'; x: number; z: number; width: number; count: number; run: number; rise: number }
  | { kind: 'rail'; x: number; z: number; length: number; height: number; radius: number };
export interface SkateEdge { ax:number; az:number; bx:number; bz:number; base:number; endBase?:number; top:number; topB?:number; id:-1 }

/** Obecná sestava o půdorysu přibližně 18 × 6 m; nejde o zaměření konkrétních překážek. */
export function vltavskaLayout(x:number,z:number,terrainAt:(x:number,z:number)=>number) {
  const groundAt=(dx:number,dz:number)=>terrainAt(x+dx,z+dz);
  const pieces: SkateparkPiece[] = [
    {kind:'quarter',x:-8.1,z:0,width:4.8,run:1.25,rise:1.05,platform:.42},
    {kind:'box',x:-5,z:-1.25,width:2.4,depth:.68,height:.38},
    {kind:'box',x:-2.1,z:1.25,width:2.4,depth:.64,height:.44},
    {kind:'stairs',x:.45,z:-.1,width:2.5,count:4,run:.34,rise:.12},
    {kind:'box',x:1.13,z:1.75,width:1.35,depth:.55,height:.24},
    {kind:'rail',x:1.13,z:1.75,length:1.35,height:.58,radius:.045},
    {kind:'box',x:3.85,z:-1.3,width:2.2,depth:.58,height:.34},
    {kind:'bank',x:6.45,z:0,width:4.6,run:1.85,rise:.86,platform:.42},
  ];
  const edges: SkateEdge[]=[];
  const push=(ax:number,az:number,bx:number,bz:number,baseA:number,baseB:number,topA:number,topB:number)=>
    edges.push({ax:x+ax,az:z+az,bx:x+bx,bz:z+bz,base:Math.min(baseA,baseB),endBase:baseB,top:topA,topB,id:-1});
  const rectEdges=(cx:number,cz:number,w:number,d:number,h:number,cap=.08)=>{
    const c:[[number,number],[number,number],[number,number],[number,number]]=[
      [cx-w/2,cz-d/2],[cx+w/2,cz-d/2],[cx+w/2,cz+d/2],[cx-w/2,cz+d/2],
    ];
    for(let i=0;i<4;i++){
      const a=c[i],b=c[(i+1)%4],ga=groundAt(...a),gb=groundAt(...b);
      push(a[0],a[1],b[0],b[1],ga,gb,ga+h+cap,gb+h+cap);
    }
  };
  for(const p of pieces){
    if(p.kind==='box') rectEdges(p.x,p.z,p.width,p.depth,p.height);
    else if(p.kind==='stairs'){
      for(let i=0;i<p.count;i++) rectEdges(p.x+i*p.run+p.run/2,p.z,p.run,p.width,(i+1)*p.rise,.08);
    }else if(p.kind==='rail'){
      const yA=groundAt(p.x-p.length/2,p.z)+p.height,yB=groundAt(p.x+p.length/2,p.z)+p.height;
      push(p.x-p.length/2,p.z,p.x+p.length/2,p.z,groundAt(p.x-p.length/2,p.z),groundAt(p.x+p.length/2,p.z),yA,yB);
    }else{
      // Náběhová hrana, horní hrana a hrany boků rampy jsou skutečné grindovací úseky.
      const endX=p.x+p.run+p.platform;
      for(const dx of [p.x,endX]){
        const a=groundAt(dx,p.z-p.width/2),b=groundAt(dx,p.z+p.width/2),h=dx===p.x?0:p.rise+.08;
        push(dx,p.z-p.width/2,dx,p.z+p.width/2,a,b,a+h,b+h);
      }
      const topX=p.x+p.run;
      const a=groundAt(topX,p.z-p.width/2)+p.rise,b=groundAt(topX,p.z+p.width/2)+p.rise;
      push(topX,p.z-p.width/2,topX,p.z+p.width/2,groundAt(topX,p.z-p.width/2),groundAt(topX,p.z+p.width/2),a+.08,b+.08);
    }
  }
  const profile=(p:Extract<SkateparkPiece,{kind:'quarter'|'bank'}>,dx:number)=>{
    if(dx<=p.x)return 0;
    if(p.kind==='quarter'){
      const t=Math.max(0,Math.min(1,(dx-p.x)/p.run));
      if(t<1)return p.rise*(1-Math.sqrt(Math.max(0,1-t*t)));
      return p.rise;
    }
    if(dx<p.x+p.run)return p.rise*(dx-p.x)/p.run;
    return p.rise;
  };
  const surface=(px:number,pz:number):number|undefined=>{
    const dx=px-x,dz=pz-z;
    let best:number|undefined;
    const take=(height:number)=>{best=best===undefined?height:Math.max(best,height);};
    for(const p of pieces){
      if(p.kind==='box'&&Math.abs(dx-p.x)<=p.width/2&&Math.abs(dz-p.z)<=p.depth/2)take(groundAt(dx,dz)+p.height);
      else if((p.kind==='quarter'||p.kind==='bank')&&Math.abs(dz-p.z)<=p.width/2&&dx>=p.x&&dx<=p.x+p.run+p.platform)take(groundAt(dx,dz)+profile(p,dx));
      else if(p.kind==='stairs'&&Math.abs(dz-p.z)<=p.width/2&&dx>=p.x&&dx<=p.x+p.count*p.run){const i=Math.min(p.count-1,Math.floor((dx-p.x)/p.run));take(groundAt(dx,dz)+(i+1)*p.rise);}
    }
    return best;
  };
  return {pieces,edges,surface,groundAt};
}
