// Jedna geometrie pro celé vystoupení. Úchopy jsou lokální souřadnice dlaní v póze „drží“.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cyl, colored } from '../physics/propModels';
import type { Stand } from './buskers';

export function buskerProps(act: Stand['act'], hands: THREE.Vector3[]) {
  const wood = '#975029', dark = '#362c2a', gold = '#c99b42';
  const oval = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
    colored(new THREE.SphereGeometry(1, 10, 6).scale(w, h, d).translate(x, y, z), color);
  const parts = [
    cyl(.19, .13, .12, 12, 0, .07, .96, dark, false),
    cyl(.25, .25, .016, 12, 0, .13, .96, '#705746', false),
    cyl(.155, .155, .01, 12, 0, .14, .96, '#272021', false),
    cyl(.022, .022, .008, 8, .075, .15, .95, gold, false),
  ];
  const hand = act === 'jazz' ? hands[1] : hands[0];
  const { x, y, z } = hand;
  if (act === 'jazz' || act === 'guitar') {
    // Ozvučný otvor pod rukou; krk kytary míří vzhůru doleva z pohledu publika.
    parts.push(oval(.21, .19, .075, x-.14, y-.09, z-.085, wood), oval(.15, .15, .07, x+.05, y, z-.085, wood),
      oval(.059, .059, .012, x, y, z-.016, dark),
      box(.49, .055, .05, 0, 0, 0, dark).rotateZ(.47).translate(x+.28, y+.14, z-.085),
      box(.13, .08, .06, 0, 0, 0, wood).rotateZ(.47).translate(x+.54, y+.27, z-.085));
  }
  if (act === 'jazz') {
    const { x: bx, z: bz } = hands[0];
    parts.push(cyl(.014, .014, .3, 5, bx, .15, bz, dark),
      oval(.25, .34, .14, bx, .54, bz, wood), oval(.18, .24, .13, bx, .90, bz, wood),
      box(.07, .89, .075, bx, 1.30, bz, dark), oval(.065, .10, .045, bx, 1.77, bz, wood));
    const h = hands[2];
    // Od roztrubu přes dlaň k ústům: nástroj je při hře nakloněný k tělu.
    const pipe = (top: number, base: number, length: number, offset: number, color: string) =>
      cyl(top, base, length, 8, 0, offset, 0, color, false).rotateX(-.6).rotateZ(-.22).translate(h.x, h.y, h.z);
    parts.push(pipe(.012, .032, .80, .05, dark), pipe(.032, .068, .09, -.39, dark));
    for (let i = 0; i < 5; i++) parts.push(pipe(.033, .033, .014, -.25+i*.08, '#dad2c0'));
  }
  if (act === 'portrait') {
    for (const dx of [-.21, .21]) parts.push(box(.04, 1.35, .04, 0, 0, 0, wood).rotateZ(dx*.7).translate(x+dx+.20, .68, z+.12));
    parts.push(box(.54, .65, .045, x+.20, 1.10, z+.14, '#ebdcb6'),
      oval(.095, .135, .009, x+.20, 1.17, z+.17, '#786756'), oval(.16, .095, .009, x+.20, .97, z+.17, '#796c61'),
      box(.014, .014, .19, x, y, z+.07, dark));
  }
  if (act === 'puppet') {
    parts.push(box(.4, .03, .035, x, y, z, wood), oval(.068, .078, .057, x, y-.42, z, '#d7ad87'),
      box(.13, .18, .09, x, y-.56, z, '#994944'));
    for (const s of [-1, 1]) parts.push(box(.012, .48, .012, x+s*.13, y-.24, z, dark),
      box(.12, .04, .05, x+s*.108, y-.50, z, wood), box(.045, .15, .055, x+s*.045, y-.72, z, dark));
  }
  return mergeGeometries(parts);
}
