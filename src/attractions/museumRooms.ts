import * as THREE from 'three';
import type { Kit } from './interiorKit';
import type { MUSEUM_ENTRIES } from './catalogMuseums';
import type { AreaRec, TileData } from '../data/types';
import { buildLangweilModel } from './langweilModel';
import { vcMaterial } from './common';
import portraitUrl from './art/rousseau.jpg?url';

let painting: THREE.MeshBasicMaterial | undefined;

/** Small exhibition rooms use a merged kit; Florenc's map is generated from the game's own OSM tiles. */
export function museumRoom(k: Kit, id: keyof typeof MUSEUM_ENTRIES, read: () => void, exit: () => void,
  mapData: { tiles: readonly TileData[]; water: readonly AreaRec[] } = { tiles: [], water: [] }) {
  k.scene.add(new THREE.HemisphereLight('#fff8e9', '#cbc7b9', 2));
  k.shell(id === 'florenc' ? 5.2 : 3.8, '#ada090', id === 'florenc' ? '#eee1cd' : '#f2f0eb', '#f4efe4');
  if (id === 'florenc') {
    k.box(2.9, .92, 2.12, [0, .46, -3.25], '#63594d', true);
    k.box(2.72, .04, 1.94, [0, .94, -3.25], '#c3b38f');
    const model = buildLangweilModel(mapData.tiles, mapData.water, .963);
    const city = new THREE.Mesh(model.geometry, vcMaterial(0.9, { side: THREE.DoubleSide }));
    city.position.set(0, 0, -3.25);
    city.name = 'museum:langweil-model';
    city.userData.langweil = model.stats;
    k.scene.add(city);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.72, .68, 1.94), new THREE.MeshBasicMaterial({
      color: '#d8e6e2', transparent: true, opacity: 0.075, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    glass.position.set(0, 1.3, -3.25);
    glass.name = 'museum:display-glass';
    k.scene.add(glass);

    // Two connected galleries: a broad opening frames the quieter Langweil display hall.
    for (const x of [-4.35, 4.35]) {
      k.box(3.1, 4.5, .2, [x, 2.25, 1.1], '#d8cbb7');
      for (const z of [-5.8, -1.2, 3.2, 6.4]) {
        const px = x * 0.87;
        k.geo(new THREE.CylinderGeometry(.13, .18, 4.8, 8), [px, 2.4, z], '#c8b99f');
        k.geo(new THREE.CylinderGeometry(.24, .24, .12, 8), [px, .28, z], '#bba98e');
        k.geo(new THREE.CylinderGeometry(.21, .21, .12, 8), [px, 4.66, z], '#bba98e');
      }
    }
    k.geo(new THREE.TorusGeometry(2.55, .1, 6, 28, Math.PI), [0, 2.4, 1.1], '#d2c2a8');
    k.box(5.3, .18, .2, [0, 4.94, 1.1], '#d2c2a8');
    k.box(4.5, .12, 8.4, [0, .02, -3.4], '#e4dac9');
    k.box(4.2, .18, 5.0, [0, .09, 4.6], '#d6c7ad');
    k.box(3.3, 1.2, .1, [0, 2.2, -7.82], '#b39b78');
    k.box(2.8, .06, 1.7, [0, 1.05, 4.2], '#8f795d');
    for (const side of [-1, 1]) {
      k.box(11.5, .24, .1, [0, .12, side * 7.86], '#b8a78d');
      k.box(.1, .24, 15.5, [side * 5.86, .12, 0], '#b8a78d');
      for (const z of [-5.8, -2.5, 2.8, 6.0]) {
        k.box(.08, 1.2, 1.8, [side * 5.82, 2.55, z], '#c6b79f');
        k.box(.04, .92, 1.48, [side * 5.75, 2.55, z], '#d8cab5');
      }
      const x = side * 4.25;
      k.box(2.1, .12, .55, [x, .55, 5.3], '#755b42');
      for (const dx of [-.78, .78]) k.box(.12, .48, .12, [x + dx, .28, 5.3], '#594733');
    }
    for (let x = -5.2; x <= 5.21; x += 1.3) for (let z = -7.2; z <= 7.21; z += 1.3) {
      const tile = Math.round((x + 5.2) / 1.3) + Math.round((z + 7.2) / 1.3);
      k.box(1.22, .028, 1.22, [x, .014, z], tile % 2 ? '#c7baa5' : '#d0c4b2');
    }
    for (const z of [-4.8, 4.8]) for (const x of [-3.6, 3.6]) {
      k.box(1.5, .06, .9, [x, 5.0, z], '#d8cbb7');
      k.geo(new THREE.SphereGeometry(.09, 8, 5), [x, 4.86, z], '#f3d9a1');
    }
    k.spot(0, 3.8, 'museum.mainHall', read);
    k.spot(0, -1.65, 'museum.model', read);
    k.spot(0, -6.7, 'museum.modelHall', read);
  } else {
    k.box(1.23, 1.56, .06, [0, 1.65, -3.94], '#957247');
    if (!painting) {
      const map = new THREE.TextureLoader().load(portraitUrl);
      map.colorSpace = THREE.SRGBColorSpace;
      painting = new THREE.MeshBasicMaterial({ map });
    }
    const canvas = new THREE.Mesh(new THREE.PlaneGeometry(1.13, 1.46), painting);
    canvas.position.set(0, 1.65, -3.90);
    k.scene.add(canvas);
    k.spot(0, -3.2, 'museum.portrait', read);
  }
  if (id !== 'florenc') k.spot(0, 3.2, 'ix.leave', exit);
  else k.spot(0, 7.15, 'ix.leave', exit);
  return k.finish(id === 'florenc' ? { x: 0, z: 6.1 } : { x: 0, z: 2.8 });
}
