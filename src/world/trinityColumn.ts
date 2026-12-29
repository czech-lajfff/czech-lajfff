// Malostranské náměstí, morový sloup z roku 1715. Prameny k výšce 20 m,
// orientaci sousoší k jihu, kašnám a zlacenému oku:
// https://prazskyprehled.cz/clanek/5927/morovy-sloup-nejsvetejsi-trojice
// https://prazskekasny.cz/kasna/morovy-sloup-s-kasnou
// Poměry podle fotografií Benfoto, Pere López Brosa a Chabe01 (pouze předlohy,
// docs/vyzkum/mista/TISIC-FOTOGRAFIE.md č. 245). Stupně a dřík podle OSM
// 94117986 a 482512400. Jižní líc trojbokého dříku směřuje k +z.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const limestone = '#988775', trim = '#b7a58d', base = '#766b60', pink = '#c99f89';
const dark = '#504942', bronze = '#493f34', marble = '#c2b49c';
export const GILT = '#f2c65a';
const apron = [-3.9,.1, -2,-3.3, 2.1,-3.4, 3.9,.5, 2,3.4, -2.1,3.4];
type Add = (geometry: THREE.BufferGeometry, color: string) => void;

export function trinityShape(lod: number, under: number, add: Add) {
  const close = lod === 0, mid = lod < 2;
  const block = (x: number, z: number, w: number, d: number, y: number, h: number, color: string, a = 0) =>
    add(new THREE.BoxGeometry(w,h,d).rotateY(a).translate(x,y+h/2,z),color);
  const drum = (x: number,z: number,r: number,rt: number,y: number,top: number,n: number,color: string,open = false) => {
    const g = new THREE.CylinderGeometry(rt,r,top-y,n,1,open).rotateY(Math.PI/n).translate(x,(y+top)/2,z).toNonIndexed();
    g.computeVertexNormals();
    add(g,color);
  };
  const oval = (x: number,y: number,z: number,w: number,h: number,d: number,color: string) =>
    add(new THREE.IcosahedronGeometry(1).scale(w,h,d).translate(x,y,z),color);
  const rod = (x: number,y: number,z: number,dx: number,dy: number,dz: number,r: number,color: string) => {
    const dir = new THREE.Vector3(dx,dy,dz);
    const g = new THREE.CylinderGeometry(r*.78,r,dir.length(),4,1,true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));
    add(g.translate(x+dx/2,y+dy/2,z+dz/2),color);
  };
  // Obrys nejnižšího stupně je zároveň hranicí kolize, i u zkosených rohů.
  const steps = close ? 3 : 1;
  for (let j=0;j<steps;j++) {
    const s = 1-j*.064, shape = new THREE.Shape();
    for (let i=0;i<apron.length;i+=2) (i ? shape.lineTo(apron[i]*s,-apron[i+1]*s) : shape.moveTo(apron[i]*s,-apron[i+1]*s));
    const y = j ? j*.16 : -under;
    add(new THREE.ExtrudeGeometry(shape,{depth:(j+1)*.48/steps-y,bevelEnabled:false}).rotateX(-Math.PI/2).translate(0,y,0),j===1 ? trim : base);
  }
  // Balustráda s pilířky. Na třech stranách ze soklu vybíhají mísy kašen.
  if (mid) for (let j=0;j<6;j++) {
    const a = j*Math.PI/3, x = Math.sin(a), z = Math.cos(a);
    block(x*2.7,z*2.7,3.18,.23,close ? 1.15 : .48,close ? .18 : .85,trim,a);
    if (close) for (let i=-2;i<=2;i++) drum(x*2.7+i*.51*z,z*2.7-i*.51*x,.105,.072,.48,1.15,4,limestone,true);
    const corner = a+Math.PI/6;
    drum(Math.sin(corner)*3.1,Math.cos(corner)*3.1,.29,.26,.48,1.49,4,base);
    if (j%2) {
      drum(x*1.95,z*1.95,.58,.87,.52,1.11,8,trim);
      if (close) drum(x*1.95,z*1.95,.74,.74,1.11,1.14,8,'#576864');
    }
  }
  drum(0,0,2.2,2,.48,2.65,6,base);
  drum(0,0,1.97,1.86,2.65,5.64,6,limestone);
  drum(0,0,2.14,2.2,5.64,5.96,6,dark);
  if (mid) {
    drum(0,0,2.1,2.16,2.44,2.68,6,trim);
    for (let j=0;j<6;j++) {
      const a = j*Math.PI/3, x = Math.sin(a), z = Math.cos(a);
      block(x*1.73,z*1.73,1.24,.105,2.98,2.32,j%2 ? pink : base,a);
      if (close) {
        // Tenké linky ostění jsou na líci, nepotřebují zadní ani boční stěny.
        for (const sign of [-1,1]) add(new THREE.PlaneGeometry(.105,2.58)
          .translate(sign*.68,4.15,1.81).rotateY(a),trim);
        block(x*1.8,z*1.8,1.45,.14,5.37,.11,trim,a);
      }
    }
  }
  drum(0,0,1.55,1.31,5.96,9.19,3,base);
  drum(0,0,1.59,1.85,9.19,9.59,3,trim);
  // Tři úzká růžová pole sledují sklon jehlanu.
  drum(0,0,.98,.44,9.59,19.1,3,limestone);
  drum(0,0,.44,0,19.1,19.59,3,trim);
  if (mid) for (let j=0;j<3;j++) {
    const a = j*2*Math.PI/3;
    const g = new THREE.PlaneGeometry(1,7.44), pos = g.attributes.position;
    for (let i=0;i<4;i++) {
      const y = pos.getY(i)+15.08, r = .98-(y-9.59)*.54/9.51;
      pos.setXYZ(i,pos.getX(i)*r*1.16,y,r*.5+.012);
    }
    g.computeVertexNormals();
    add(g.rotateY(a),pink);
  }
  // Postavy v řasených pláštích, uprostřed Marie, výše dvě sedící
  // postavy na oblaku. Paže směřují ke kříži, žezlu a svatozáři.
  function statue(x: number,z: number,y: number,size: number,sign: number,color: string) {
    drum(x,z,.44*size,.23*size,y,y+1.48*size,close ? 6 : 4,color,true);
    if (!mid) return;
    oval(x,y+1.72*size,z,.235*size,.29*size,.24*size,color);
    if (!close) return;
    oval(x,y+1.25*size,z,.45*size,.45*size,.29*size,color);
    rod(x-.32*size*sign,y+1.4*size,z,.49*size*sign,-.46*size,.39*size,.15*size,color);
    rod(x+.32*size*sign,y+1.38*size,z,.21*size*sign,.38*size,.22*size,.125*size,color);
    rod(x-.27*size*sign,y+.06*size,z+.21*size,.39*size*sign,1.04*size,.11*size,.12*size,color);
  }
  if (mid) {
    for (const sign of [-1,1]) {
      statue(sign*1.49,.64,5.96,1.04,sign,dark);
      statue(sign*.84,.84,9.63,.93,-sign,bronze);
      if (close) {
        statue(sign*2.68,1.55,1.49,.62,sign,marble);
        statue(sign*1.12,-1.23,5.96,.97,-sign,dark);
        oval(sign*.52,9.85,1.08,.7,.42,.51,base);
      }
    }
    statue(0,1.31,6.32,1.04,1,marble);
    oval(0,6.24,1.31,.43,.42,.43,trim);
    rod(-1.26,9.81,1.04,-.24,2.72,0,.066,GILT);
    rod(-2,11.97,1.04,1.09,.1,0,.068,GILT);
    if (close) add(new THREE.TorusGeometry(.36,.038,3,10).translate(0,8.2,1.22),GILT);
  }
  // Holubice s paprsky a Boží oko. Paprsky jsou vidět z obou stran.
  const rays = (y: number,z: number,r: number,n: number) => {
    for (let j=0;j<n;j++) {
      const a = j*2*Math.PI/n, len = r*(j%2 ? .72 : 1);
      add(new THREE.ConeGeometry(.079,len,3,1,true).translate(0,len/2,0).rotateZ(a).translate(0,y,z),GILT);
    }
  };
  if (mid) {
    rays(15.16,.5,.92,close ? 18 : 8);
    oval(0,15.16,.65,.49,.15,.13,bronze);
  }
  rays(19.54,0,.66,close ? 18 : 8);
  add(new THREE.CylinderGeometry(.42,.42,.14,3).rotateX(Math.PI/2).rotateZ(Math.PI).translate(0,19.54,0),GILT);
  if (close) oval(0,19.54,.08,.15,.085,.045,dark);
}

export function trinityColumn(k: TowerKit) {
  k.matteOnly = true;
  trinityShape(k.lod,k.under,(g,color) => k.add(g,color));
  k.wall(apron.slice(),1.5);
  k.wall([-1.9,-1.1,0,-2.2,1.9,-1.1,1.9,1.1,0,2.2,-1.9,1.1],5.96);
}
