import { applyLampLight } from '../world/lampLight';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Jeden mesh: protiskluz, dřevěný profil s vyhnutými konci, osy a čtyři kolečka.
export function skateModel(){
  const parts:T.BufferGeometry[]=[];
  function part(geo:T.BufferGeometry,color:number){
    const c=new T.Color(color),n=geo.attributes.position.count;
    const rgb=new Float32Array(3*n);
    for(let i=0;i<n;i++) c.toArray(rgb,3*i);
    geo.setAttribute('color',new T.BufferAttribute(rgb,3)); parts.push(geo);
  }
  part(new T.BoxGeometry(.205,.023,.61).translate(0,.09,0),0xa67646);
  part(new T.BoxGeometry(.203,.005,.60).translate(0,.104,0),0x343338);
  for(const s of [-1,1]){
    part(new T.BoxGeometry(.196,.019,.106).rotateX(-s*.23).translate(0,.105,s*.35),0x484248);
    part(new T.CylinderGeometry(.012,.012,.20,8).rotateZ(Math.PI/2).translate(0,.031,s*.21),0x888888);
    for(const side of [-1,1]) part(new T.CylinderGeometry(.031,.031,.033,10).rotateZ(Math.PI/2)
      .translate(side*.091,.031,s*.21),0xe8c99a);
  }
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.8});
  applyLampLight(mat,'object');
  return new T.Mesh(mergeGeometries(parts),mat);
}
