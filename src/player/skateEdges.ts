import type { BufferGeometry, Group, Mesh } from 'three';
import type { Collision } from '../world/Collision';
import type { GrindEdge } from './skateMotion';
import { KIND } from '../roads/roadGeometry';

// Horní hrany skutečných pásů obrubníků, nikoli odhad šířky ze středu ulice.
// Cache jen pro navštívené kvadranty; zánik meshe při unloadu zneplatní i hrany.
export class SkateEdges {
  private cache=new WeakMap<BufferGeometry,GrindEdge[]>();
  constructor(private roads:Group,private collision:Collision){}
  near(x:number,z:number):GrindEdge[] {
    const edges:GrindEdge[]=this.collision.segmentsNear(x,z,.35)
      .filter(s=>s.id<0 && !s.noGrip && Math.max(s.top,s.topB??s.top)-s.base<1.6)
      .map(s=>({ax:s.ax,az:s.az,bx:s.bx,bz:s.bz,top:s.top,endTop:s.topB}));
    for(const obj of this.roads.children){
      const geo=(obj as Mesh).geometry,b=geo.boundingBox;
      if(!b || x<b.min.x-.3 || x>b.max.x+.3 || z<b.min.z-.3 || z>b.max.z+.3) continue;
      let list=this.cache.get(geo);
      if(!list){
        list=[];
        const pos=geo.attributes.position,road=geo.attributes.aRoad,idx=geo.index!;
        // strip() emituje pro svislou stěnu dvě trojúhelníkové plochy [a,b,c, b,d,c].
        for(let i=0;i<idx.count;i+=3){
          const a=idx.getX(i);
          // bit 8 = kamenná zeď: její líc dávají kolize, tady by z ní vznikly šikmé hrany z paty na korunu
          if((road.getW(a)>>8)!==KIND.curb || road.getW(a)&8) continue;
          const b=idx.getX(i+1),c=idx.getX(i+2),d=idx.getX(i+4); i+=3;
          const start=pos.getY(a)>pos.getY(b)?a:b,end=pos.getY(c)>pos.getY(d)?c:d;
          list.push({ax:pos.getX(start),az:pos.getZ(start),top:pos.getY(start),bx:pos.getX(end),bz:pos.getZ(end),endTop:pos.getY(end)});
        }
        this.cache.set(geo,list);
      }
      for(const s of list) if(x>=Math.min(s.ax,s.bx)-.2 && x<=Math.max(s.ax,s.bx)+.2 &&
        z>=Math.min(s.az,s.bz)-.2 && z<=Math.max(s.az,s.bz)+.2) edges.push(s);
    }
    return edges;
  }
}
