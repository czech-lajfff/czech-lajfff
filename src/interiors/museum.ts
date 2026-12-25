import * as THREE from 'three';
import { part } from '../attractions/common';
import type { Block } from './fittings';

const collections = {
  medieval: ['panel', 'print'],
  geology: ['minerals','meteorite'],
  maps: ['globe','print'],
  city: ['tram','model'],
} as const;

/** Pojmenované sbírky mají přednost; anonymní dveře si drží zaměření přes semínko. */
export function collection(name: string, seed: number) {
  if (/anežsk|convent of st agnes/i.test(name)) return collections.medieval;
  if (/techn|doprav|měst|transport|city/i.test(name)) return collections.city;
  if (/map|kartograf|zeměpis|knih|liter/i.test(name)) return collections.maps;
  if (/národní|national|přírod|miner|geolog/i.test(name)) return collections.geology;
  return [collections.geology,collections.maps,collections.city][(seed>>>0)%3];
}

export type Piece = typeof collections[keyof typeof collections][number];
export function exhibit(piece: Piece, i: number, x:number,z:number, b:Block, parts:THREE.BufferGeometry[]) {
  const shape = (g:THREE.BufferGeometry,dx:number,y:number,dz:number,color:string,rz=0) =>
    parts.push(part(g,{pos:[x+dx,y,z+dz],rot:[0,0,rz],color}));
  switch(piece) {
    case 'minerals':
      for(let j=0;j<5;j++) {
        const a=j*2.4+i, h=.32+.09*(j%3), dx=.26*Math.cos(a), dz=.24*Math.sin(a);
        const c=['#638c93','#7883af','#a393be'][j%3];
        shape(new THREE.CylinderGeometry(.13,.16,h,6),dx,1+h/2,dz,c);
        shape(new THREE.ConeGeometry(.13,.18,6),dx,1+h+.09,dz,c);
      } break;
    case 'meteorite':
      shape(new THREE.DodecahedronGeometry(.41).scale(1,.72,.83),0,1.28,0,'#66574b',i*.24); break;
    case 'globe':
      shape(new THREE.CylinderGeometry(.18,.26,.12,12),0,1.06,0,'#8e7754');
      shape(new THREE.SphereGeometry(.31,14,10),0,1.48,0,'#8cb4ab');
      shape(new THREE.TorusGeometry(.36,.022,6,36),0,1.47,0,'#b89862',.25); break;
    case 'panel':
      // Stylizovaný deskový oltář, nikoli kopie konkrétního díla.
      b(.74, .7, .07, x, 1.38, z, '#745034');
      b(.62, .57, .025, x, 1.4, z+.04, '#cfab56');
      b(.12, .32, .03, x, 1.32, z+.065, '#9d4549');
      shape(new THREE.CircleGeometry(.093, 12),0,1.56,.082,'#ead484');
      shape(new THREE.CircleGeometry(.051, 12),0,1.54,.085,'#dbad89');
      for (const side of [-1,1]) {
        b(.08,.51,.02,x+side*.24,1.39,z+.056,'#475857');
        b(.11,.055,.03,x+side*.24,1.16,z+.061,'#ebc577');
      }
      break;
    case 'print':
      b(.8,.08,.54,x,1.05,z,'#806146');
      for(const side of [-1,1]) {
        b(.38,.035,.51,x+side*.2,1.11,z,'#e1cfa6');
        for(let j=0;j<7;j++) b(.24,.006,.008,x+side*.2,1.132,z+(j-3)*.052,'#655449');
      } break;
    case 'tram':
      b(.98,.15,.38,x,1.17,z,'#9b483b'); b(.85,.21,.33,x,1.35,z,'#c7c5ad');
      for(const side of [-1,1]) for(let j=0;j<5;j++) b(.12,.13,.01,x+(j-2)*.16,1.36,z+side*.167,'#657a7a');
      b(1,.06,.41,x,1.48,z,'#726452'); break;
    case 'model':
      b(1.02,.08,.87,x,1.05,z,'#a8a185');
      for(let j=0;j<9;j++) {
        const dx=(j%3-1)*.31,dz=(Math.floor(j/3)-1)*.24,h=.12+.03*((i+j)%3);
        b(.22,h,.15,x+dx,1.09+h/2,z+dz,'#dfcbab');
        shape(new THREE.ConeGeometry(.165,.12,4),dx,1.15+h,dz,'#995b44');
      } break;
  }
}
