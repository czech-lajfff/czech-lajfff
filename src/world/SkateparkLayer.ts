import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WorldStream } from './WorldStream';
import type { Collision } from './Collision';
import { anchor, banks, bankHeight, vltavskaAnchor, vltavskaLayout } from './skatepark';
import { createBmxCourseGeometry } from './bmxCourseGeometry';
import { parkSurfaceHeight } from './bmxCourse';

export function bindSkatepark(scene:T.Scene, world:WorldStream, collision:Collision) {
  if (anchor) bindPrazacka(scene, world, collision);
  if (vltavskaAnchor) bindVltavska(scene, world, collision);
}

function bindPrazacka(scene:T.Scene, world:WorldStream, collision:Collision) {
  if (!anchor) return;
  const [x,z] = anchor, size = world.manifest.tileSize;
  const tx = Math.floor(x/size), tz = Math.floor(z/size);
  let group:T.Group | undefined;
  let lod:T.LOD | undefined;
  let bmxGroup:T.Group | undefined;
  let bmxLod:T.LOD | undefined;
  let bmxMaterial:T.MeshStandardMaterial | undefined;
  const add = (tile: import('./WorldStream').LoadedTile) => {
    if (tile.tx!==tx || tile.tz!==tz || group) return;
    group = new T.Group(); group.name='skatepark';
    // Za 120 m se drobné vybavení nekreslí ani z letadla.
    const baseY = collision.terrain.heightAt(x,z);
    lod = new T.LOD(); lod.position.set(x, baseY, z);
    group.position.y = -baseY;
    lod.addLevel(group,0); lod.addLevel(new T.Group(),120); scene.add(lod);
    const y = (dx:number,dz:number)=>collision.terrain.heightAt(x+dx,z+dz);
    const shape = new T.Shape();
    shape.moveTo(-2,0); shape.lineTo(2,1); shape.lineTo(2,0); shape.closePath();
    const wedge = new T.ExtrudeGeometry(shape,{depth:4,bevelEnabled:false});
    wedge.translate(0,0,-2); wedge.rotateY(-Math.PI/2);
    const mat = new T.MeshStandardMaterial({color:0xffffff,roughness:.92});
    applySnow(mat); applyLampLight(mat,'object');
    const ramps = new T.InstancedMesh(wedge,mat,banks.length);
    banks.forEach((b,i)=>{
      const m = new T.Matrix4().makeRotationY(b.dir<0 ? Math.PI : 0);
      m.setPosition(0,y(0,b.z),b.z); ramps.setMatrixAt(i,m);
      ramps.setColorAt(i,new T.Color(0xb7b2a7));
    });
    const rail = new T.InstancedMesh(new T.BoxGeometry(),mat,3);
    const ry=y(3,0);
    for(const [i,dz] of [0,-1.7,1.7].entries()){
      rail.setMatrixAt(i,new T.Matrix4().makeScale(.085,i===0?.085:.40,i===0?4:.085)
        .setPosition(3,ry+(i===0?.44:.2),dz));
      rail.setColorAt(i,new T.Color(0x64686b));
    }
    group.add(ramps,rail);
    collision.addSegs('sport:'+tile.key,[{ax:x+3,bx:x+3,az:z-2,bz:z+2,base:ry,top:ry+.4825,id:-1}]);
    const bankBases=banks.map(b=>y(0,b.z));
    collision.sportSurface=(px,pz)=>{
      const lx=px-x,lz=pz-z;
      const bank=banks.findIndex(b=>Math.abs(lx)<=2 && (lz-b.z)*b.dir+2>=0 && (lz-b.z)*b.dir+2<=4);
      if(bank>=0) return bankBases[bank]+bankHeight(lx,lz);
      const h=parkSurfaceHeight(lx,lz);
      return h===undefined ? undefined : collision.terrain.heightAt(px,pz)+h;
    };

    // BMX prvky jsou herní geometrie uvnitř skutečného veřejného OSM polygonu; nejsou přepisem dat sportoviště.
    bmxGroup = new T.Group(); bmxGroup.name='bmx-course'; bmxGroup.position.y=-baseY;
    bmxLod = new T.LOD(); bmxLod.position.set(x,baseY,z);
    bmxLod.addLevel(bmxGroup,0); bmxLod.addLevel(new T.Group(),120);
    bmxMaterial = new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.92,side:T.DoubleSide});
    applySnow(bmxMaterial); applyLampLight(bmxMaterial,'object');
    const course = createBmxCourseGeometry((dx,dz)=>y(dx,dz));
    const pump = new T.Mesh(course.pumpTrack,bmxMaterial); pump.name='bmx-pump-track';
    const pipe = new T.Mesh(course.uRamp,bmxMaterial); pipe.name='bmx-u-ramp';
    const support = new T.Mesh(course.structure,bmxMaterial); support.name='bmx-ramp-frame';
    for(const mesh of [pump,pipe,support]){ mesh.castShadow=true; mesh.receiveShadow=true; }
    bmxGroup.add(pump,pipe,support); scene.add(bmxLod);
  };
  const remove = (tile: import('./WorldStream').LoadedTile) => {
    if(tile.tx!==tx || tile.tz!==tz || !group) return;
    collision.removeTile('sport:'+tile.key); collision.sportSurface=undefined;
    if (lod) scene.remove(lod);
    if (bmxLod) scene.remove(bmxLod);
    lod = undefined;
    for(const mesh of group.children as T.InstancedMesh<T.BufferGeometry,T.Material>[]){
      mesh.geometry.dispose(); mesh.dispose();
    }
    (group.children[0] as T.Mesh<T.BufferGeometry,T.Material>).material.dispose();
    group=undefined;
    for(const mesh of bmxGroup?.children as T.Mesh<T.BufferGeometry,T.Material>[] ?? []) mesh.geometry.dispose();
    bmxMaterial?.dispose(); bmxMaterial=undefined;
    bmxGroup=undefined; bmxLod=undefined;
  };
  world.onTileLoaded.push(add);
  world.onTileUnloaded.push(remove);
  world.forEachTile(add);
}

function bindVltavska(scene:T.Scene, world:WorldStream, collision:Collision) {
  if (!vltavskaAnchor) return;
  const [x,z] = vltavskaAnchor, size = world.manifest.tileSize;
  const tx = Math.floor(x/size), tz = Math.floor(z/size);
  let group:T.Group | undefined;
  let lod:T.LOD | undefined;
  let sportSurface:((x:number,z:number)=>number|undefined)|undefined;
  let previousSurface:((x:number,z:number)=>number|undefined)|undefined;
  const add = (tile: import('./WorldStream').LoadedTile) => {
    if (tile.tx!==tx || tile.tz!==tz || group) return;
    const ground = collision.terrain.heightAt(x,z), layout = vltavskaLayout(x,z,(px,pz)=>collision.terrain.heightAt(px,pz));
    group = new T.Group(); group.name='skatepark-vltavska';
    lod = new T.LOD(); lod.position.set(x,ground,z);
    lod.addLevel(group,0); lod.addLevel(new T.Group(),120); scene.add(lod);

    // Vlastní sestava se sloučí do jediné geometrie a jedné materialové dávky.
    // Nad ní je skutečná modelovaná deska Hlávkova mostu; sníh na kryté překážky neaplikujeme.
    const parts:T.BufferGeometry[]=[];
    const addPart=(geo:T.BufferGeometry,color:number)=>{
      const pos=geo.getAttribute('position') as T.BufferAttribute;
      for(let i=0;i<pos.count;i++){
        const px=pos.getX(i),pz=pos.getZ(i);
        pos.setY(i,pos.getY(i)+collision.terrain.heightAt(x+px,z+pz)-ground);
      }
      geo.deleteAttribute('uv'); geo.computeVertexNormals();
      if(!geo.index)geo.setIndex(Array.from({length:pos.count},(_,i)=>i));
      const c=new T.Color(color),colors=new Float32Array(pos.count*3);
      for(let i=0;i<pos.count;i++)colors.set([c.r,c.g,c.b],i*3);
      geo.setAttribute('color',new T.BufferAttribute(colors,3));
      parts.push(geo);
    };
    const concrete=0xb9b8b2,steel=0x747c80;
    for(const piece of layout.pieces){
      if(piece.kind==='box'){
        const body=new T.BoxGeometry(piece.width,piece.height,piece.depth);
        body.translate(piece.x,piece.height/2,piece.z); addPart(body,concrete);
        // Ocelové copingy po celém obvodu vystupují 8 cm nad beton a mají vlastní grind kolizi.
        for(const side of [-1,1]){
          const cap=new T.BoxGeometry(piece.width,.08,.055);
          cap.translate(piece.x,piece.height+.04,piece.z+side*(piece.depth/2-.0275)); addPart(cap,steel);
        }
        for(const side of [-1,1]){
          const cap=new T.BoxGeometry(.055,.08,piece.depth);
          cap.translate(piece.x+side*(piece.width/2-.0275),piece.height+.04,piece.z); addPart(cap,steel);
        }
      }else if(piece.kind==='stairs'){
        for(let i=0;i<piece.count;i++){
          const h=(i+1)*piece.rise,sx=piece.x+i*piece.run+piece.run/2,step=new T.BoxGeometry(piece.run,h,piece.width);
          step.translate(sx,h/2,piece.z); addPart(step,concrete);
          for(const side of [-1,1]){
            const nosing=new T.BoxGeometry(piece.run,.08,.055);
            nosing.translate(sx,h+.04,piece.z+side*(piece.width/2-.0275)); addPart(nosing,steel);
          }
          const front=new T.BoxGeometry(.055,.08,piece.width);
          front.translate(sx+piece.run/2-.0275,h+.04,piece.z); addPart(front,steel);
        }
      }else if(piece.kind==='rail'){
        const beam=new T.CylinderGeometry(piece.radius,piece.radius,piece.length,10);
        beam.rotateZ(Math.PI/2).translate(piece.x,piece.height-piece.radius,piece.z); addPart(beam,steel);
        for(const dx of [-piece.length/2+.12,piece.length/2-.12]){
          const postH=piece.height-piece.radius,post=new T.CylinderGeometry(piece.radius*1.25,piece.radius*1.25,postH,8);
          post.translate(piece.x+dx,postH/2,piece.z); addPart(post,steel);
        }
      }else{
        const shape=new T.Shape();
        shape.moveTo(piece.x,0);
        if(piece.kind==='quarter'){
          const arcSteps=10;
          for(let i=1;i<=arcSteps;i++){
            const a=(Math.PI/2)*i/arcSteps;
            shape.lineTo(piece.x+piece.run*Math.sin(a),piece.rise*(1-Math.cos(a)));
          }
        }else shape.lineTo(piece.x+piece.run,piece.rise);
        shape.lineTo(piece.x+piece.run+piece.platform,piece.rise);
        shape.lineTo(piece.x+piece.run+piece.platform,0); shape.closePath();
        const ramp=new T.ExtrudeGeometry(shape,{depth:piece.width,bevelEnabled:false,curveSegments:12});
        ramp.translate(0,0,piece.z-piece.width/2); addPart(ramp,concrete);
        const coping=new T.CylinderGeometry(.04,.04,piece.width,8);
        coping.rotateX(Math.PI/2).translate(piece.x+piece.run,piece.rise+.04,piece.z); addPart(coping,steel);
      }
    }
    const geometry=mergeGeometries(parts,false);
    for(const part of parts)part.dispose();
    if(!geometry)throw new Error('Skatepark Vltavská: sloučení geometrie selhalo.');
    geometry.computeBoundingSphere();
    const material=new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.78,metalness:.12});
    applyLampLight(material,'object');
    const set=new T.Mesh(geometry,material); set.name='skatepark-vltavska-set'; set.castShadow=true; set.receiveShadow=true;
    group.add(set);
    collision.addSegs(`sport:vltavska:${tile.key}`,layout.edges);
    previousSurface=collision.sportSurface;
    sportSurface=(px,pz)=>layout.surface(px,pz) ?? previousSurface?.(px,pz);
    collision.sportSurface=sportSurface;
  };
  const remove = (tile: import('./WorldStream').LoadedTile) => {
    if(tile.tx!==tx || tile.tz!==tz || !group) return;
    collision.removeTile(`sport:vltavska:${tile.key}`);
    if(collision.sportSurface===sportSurface)collision.sportSurface=previousSurface;
    sportSurface=undefined; previousSurface=undefined;
    if (lod) scene.remove(lod);
    const set = group.getObjectByName('skatepark-vltavska-set') as T.Mesh | undefined;
    set?.geometry.dispose(); (set?.material as T.Material|undefined)?.dispose();
    group=undefined; lod=undefined;
  };
  world.onTileLoaded.push(add);
  world.onTileUnloaded.push(remove);
  world.forEachTile(add);
}
