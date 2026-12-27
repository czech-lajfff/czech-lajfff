// Jižní věž od III. nádvoří. Rozměry členění jsou odhady z fotografie
// https://commons.wikimedia.org/wiki/File:Ji%C5%BEn%C3%AD_v%C4%9B%C5%BE_se_Zlatou_branou.jpg
import * as THREE from 'three';
import type { TowerKit } from '../towerModels';

const stone = '#bea989', shadow = '#5b5045', glass = '#312e2b', gilt = '#dbb35e';

export function southTracery(k: TowerKit) {
  // Čelní pásy s obloukem. Vnořené profily mají společné paty záklenku.
  function arch(x: number, z: number, y: number, spring: number, r: number, color: string) {
    const s = new THREE.Shape();
    s.moveTo(-r, y);
    s.lineTo(r, y);
    s.lineTo(r, spring);
    s.quadraticCurveTo(r, spring + .8*r, 0, spring + 1.4*r);
    s.quadraticCurveTo(-r, spring + .8*r, -r, spring);
    s.closePath();
    k.add(new THREE.ShapeGeometry(s, 6).translate(x, 0, z), color);
  }
  function bar(x: number, y: number, z: number, w: number, h: number, color: string, angle = 0) {
    k.add(new THREE.PlaneGeometry(w,h).rotateZ(angle).translate(x,y,z), color);
  }
  function ring(x: number, y: number, z: number, r: number) {
    k.add(new THREE.RingGeometry(.72*r, r, 12).translate(x,y,z), stone);
  }
  function window(x: number, z: number, y: number, spring: number, r: number, n: number) {
    arch(x,z,y-.2,spring,r+.42,shadow);
    arch(x,z+.04,y-.1,spring,r+.26,stone);
    arch(x,z+.08,y,spring,r,glass);
    const step = 2*r/n;
    for (let i=1; i<n; i++) bar(x-r+i*step,(y+spring)/2,z+.12,.13,spring-y,stone);
    for (let i=0; i<n; i++) ring(x-r+(i+.5)*step,spring,z+.13,step*.49);
    ring(x,spring+r*.69,z+.13,r*.39);
    k.box(x,z,r*2+1,.54,y-.34,y,stone);
  }
  window(2.5,11.63,6.6,15,2.1,4);
  // Kaple leží za dvěma opěráky, skutečný líc je u z = 11,3.
  window(-8.2,11.36,5.8,14.4,1.26,2);
  arch(2.5,11.65,0,2.55,.93,stone);
  arch(2.5,11.7,0,2.55,.72,glass);
  for (const x of [-1.4,6.4]) k.box(x,11.64,.42,.46,3.8,21.3,stone);
  for (const y of [4.1,20.8]) k.box(2.5,11.6,8.35,.55,y,y+.26,shadow);

  // Kamenná kružba a zlacená mříž pod hodinami.
  window(0,7.58,24.5,32.4,2.15,4);
  for (let i=-3;i<=3;i++) bar(i*.55,28.5,7.75,.075,7.85,gilt);
  for (let i=0;i<8;i++) bar(0,25+i,7.76,4.2,.075,gilt);
  for (const side of [-1,1]) for (let i=0;i<3;i++) {
    ring(side*(1.67+i*.8),40,7.68,.37);
  }
  for (const [y,r,z] of [[40,1.15,7.79],[48.6,1.65,7.81]]) {
    for (let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      bar(-Math.sin(a)*r*.71,y+Math.cos(a)*r*.71,z,.09,r*.23,gilt,a);
    }
    // Dva samostatné ciferníky, hodiny nahoře a minuty dole.
    const a = y > 45 ? Math.PI * .75 : Math.PI;
    bar(-Math.sin(a)*r*.27,y+Math.cos(a)*r*.27,z,.095,r*.85,gilt,a);
  }
}
