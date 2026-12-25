import * as THREE from 'three';
import { part } from '../attractions/common';

/** Tři podélné valené klenby; pásy sbíhají přímo na sloupy. Vše do dávky vybavení. */
export function vault(parts: THREE.BufferGeometry[], W: number, D: number) {
  function shell(x: number, radius: number, height: number, z: number, depth: number, rib: boolean) {
    const g = new THREE.PlaneGeometry(Math.PI,depth,24,1);
    const p = g.attributes.position;
    for (let i=0;i<p.count;i++) {
      const a = p.getX(i), dy = Math.cos(a)*height;
      p.setXYZ(i,x+Math.sin(a)*radius,9.4+dy-(rib ? .14 : 0),z+p.getY(i));
    }
    g.computeVertexNormals();
    parts.push(part(g,{color:rib?'#c5ad8c':'#eadbc3',extra:{surface:[1]}}));
  }
  for (const [x,r,h] of [[0,8,7],[-(W/2+8)/2,(W/2-8)/2,2],[(W/2+8)/2,(W/2-8)/2,2]]) {
    shell(x,r,h,0,D,false);
    for(let z=-D/2+6;z<D/2-3;z+=7) shell(x,r,h,z,.42,true);
  }
}

/** Tabule zakončená půlkruhem; lokální souřadnice zůstanou v dávce pro fragment shader. */
export function lancet(x:number,y:number,z:number,w:number,h:number) {
  const r=w/2, top=h/2-r;
  const shape=new THREE.Shape();
  shape.moveTo(-r,-h/2); shape.lineTo(r,-h/2); shape.lineTo(r,top);
  shape.absarc(0,top,r,0,Math.PI,false); shape.closePath();
  const g=part(new THREE.ShapeGeometry(shape,12),{color:'#ffffff'});
  const p=g.attributes.position, coords=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++) { coords[i*2]=p.getX(i); coords[i*2+1]=p.getY(i); }
  g.setAttribute('glassCoord',new THREE.BufferAttribute(coords,2));
  g.rotateY(-Math.sign(x)*Math.PI/2); g.translate(x,y,z);
  return g;
}
