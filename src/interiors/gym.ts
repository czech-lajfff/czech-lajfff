import * as THREE from 'three';
import { part } from '../attractions/common';
import type { Block } from './fittings';
import { roomMaterial } from './roomMaterials';

export type Station = 'weights' | 'bag' | 'pads';
export interface BoxingEquipment { bag: THREE.Group; hitBag(impulse?: number): void; update(dt: number): void }
export const admission = { gym: 200, boxing: 250 } as const;
export const interval = (s: Station, rep: number) => s === 'weights' ? 1.8 : s === 'bag' ? 1.2 : rep % 2 ? .85 : 1.45;
export const onBeat = (seconds: number, target: number) => Math.abs(seconds - target) <= .24;
/** Pytel letí dál při přesnějším zásahu a vyšší Síle; mimo rytmus úder žádný tréninkový impuls nedostane. */
export function bagImpact(seconds: number, strengthLevel: number): number {
  const accuracy = Math.max(0, 1 - Math.abs(seconds - interval('bag',0)) / .24);
  return 1 + .55 * accuracy + .05 * Math.max(0, Math.min(9, strengthLevel - 1));
}

/** Všechny pevné díly míří do společné geometrie místnosti, pytel zůstává samostatný kvůli fyzice kyvadla. */
export function gymEquipment(type: 'gym' | 'boxing', b: Block, parts: THREE.BufferGeometry[],
  obstacle: (x: number,z: number,w: number,d: number) => void, station: (s: Station,x: number,z: number) => void): BoxingEquipment | null {
  const steel = '#9daab0', rubber = '#262d35', red = '#a13f42', canvas = '#456c82';
  const cylinder = (r: number,h: number,x: number,y: number,z: number,c: string, side = false) =>
    parts.push(part(new THREE.CylinderGeometry(r,r,h,12), { pos:[x,y,z], rot:[0,0,side ? Math.PI/2 : 0], color:c }));
  if (type === 'gym') {
    for (const x of [-2.7,1.6]) {
      b(2.6,.04,3.2,x,.02,-2,rubber);
      for (const dx of [-.7,.7]) {
        b(.12,1.5,.12,x+dx,.78,-2.6,steel);
        b(.23,.1,.75,x+dx,.09,-2.6,steel);
        for (const offset of [.82,.96]) cylinder(.23,.11,x+Math.sign(dx)*offset,1.4,-2.6,rubber,true);
      }
      cylinder(.034,2.4,x,1.4,-2.6,steel,true);
      b(.47,.13,1.55,x,.52,-2,'#295755');
      for (const z of [-2.5,-1.5]) b(.32,.44,.12,x,.25,z,steel);
      obstacle(x,-2,2.4,1.85);
      station('weights',x,-.55);
    }
    b(2.6,.09,.46,-2.8,.66,2.25,steel);
    for (const x of [-3.8,-1.8]) b(.12,.64,.54,x,.32,2.25,rubber);
    for (let i=0;i<4;i++) {
      const x = -3.76 + .63*i, r = .11 + i*.011;
      cylinder(.027,.42,x,.71+r,2.25,steel,true);
      for (const dx of [-.16,.16]) cylinder(r,.10,x+dx,.71+r,2.25,rubber,true);
    }
    obstacle(-2.8,2.25,2.6,.55); station('weights',-2.8,3.1);
    for (const dx of [-.48,.48]) b(.09,2.35,.1,3+dx,1.2,2,steel);
    b(1.12,.15,.65,3,2.35,2,rubber);
    for (let i=0;i<9;i++) b(.72,.07,.45,3,.12+i*.09,2,rubber);
    cylinder(.02,1.33,3,1.55,2,steel);
    b(.72,.06,.08,3,1.25,2.25,steel);
    obstacle(3,2,1.1,.8); station('weights',3,3);
    return null;
  }

  const z = -2.35;
  // Vyvýšená plocha ringu a schůdky z jižní strany.
  b(5,.5,5,0,.25,z,canvas);
  b(1.2,.25,.5,0,.125,z+2.75,steel);
  for (const sign of [-1,1]) {
    for (const other of [-1,1]) {
      cylinder(.09,1.78,sign*2.35,1.27,z+other*2.35,steel);
      b(.24,.76,.24,sign*2.35,1.76,z+other*2.35,sign>0 ? red : canvas);
      obstacle(sign*2.35,z+other*2.35,.3,.3);
    }
    for (const y of [1.16,1.51,1.86,2.16]) {
      const c = y === 1.51 ? '#eee5d9' : red;
      b(4.7,.045,.045,0,y,z+sign*2.35,c);
      b(.045,.045,4.7,sign*2.35,y,z,c);
    }
  }

  // Závěs je pevný, pytel visí na čepu a jeho tlumené kývání po zásahu je viditelné jako kyvadlo.
  cylinder(.035,1.4,-3,2.91,2.3,steel);
  const bag = new THREE.Group();
  bag.name = 'boxing-heavy-bag';
  bag.position.set(-3,2.2,2.3);
  bag.add(new THREE.Mesh(part(new THREE.CylinderGeometry(.29,.29,1.35,18), { color:red, pos:[0,-.7,0] }), roomMaterial));
  bag.add(new THREE.Mesh(part(new THREE.CylinderGeometry(.296,.296,.09,18), { color:rubber, pos:[0,-.06,0] }), roomMaterial));
  bag.add(new THREE.Mesh(part(new THREE.CylinderGeometry(.296,.296,.09,18), { color:rubber, pos:[0,-1.34,0] }), roomMaterial));
  obstacle(-3,2.3,.65,.65); station('bag',-2,2.3);
  // Druhá řada pro cvičící; statické pytle jsou sloučené s ostatním zařízením.
  for (const zBag of [-3.6,-.7]) {
    cylinder(.027,.7,-4.55,2.62,zBag,steel);
    cylinder(.25,1.05,-4.55,1.72,zBag,red);
    for (const y of [1.22,2.22]) cylinder(.255,.07,-4.55,y,zBag,rubber);
    obstacle(-4.55,zBag,.58,.58);
  }
  // Lapy drží trenér v rukou, prostor mezi ním a hráčem zůstává volný.
  station('pads',2,2.3);

  // Zrcadlový pás, zamykatelné skříňky a lavička – typové vybavení bez značek.
  for (const zMirror of [-3.2,.1,3.4]) {
    b(.08,.07,2.73,-4.84,.82,zMirror,'#555b5d');
    b(.08,.07,2.73,-4.84,2.34,zMirror,'#555b5d');
  }
  for (let i=0;i<5;i++) {
    const x = 4.65, zLocker = -6.3 + i*.72;
    b(.62,1.9,.56,x,1,zLocker,'#667579');
    b(.025,1.77,.035,x-.2,1,zLocker+.3,'#a8b5b5');
    b(.03,.07,.07,x-.22,1,zLocker+.15,'#d3b264');
    obstacle(x,zLocker,.64,.58);
  }
  b(1.3,.42,.42,4.15,.21,-2.05,'#705540');
  obstacle(4.15,-2.05,1.35,.5);

  let angle = 0, velocity = 0;
  return {
    bag,
    hitBag(impulse = 1.5) { velocity += angle < 0 ? impulse : -impulse; },
    update(dt: number) {
      const step = Math.min(.05, Math.max(0, dt));
      velocity += (-30 * angle - 2.2 * velocity) * step;
      angle += velocity * step;
      angle = Math.max(-.34, Math.min(.34, angle));
      bag.rotation.x = angle;
    },
  };
}
