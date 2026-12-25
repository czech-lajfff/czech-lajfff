// Jediný průchod: východní stěnu tvoří průhledy do zrcadlené kulisy za hranicí kolize.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { InteriorCollision, type BuiltInterior } from '../interiors/Interiors';
import type { Avatar } from '../player/Avatar';
import type { MirrorImage } from '../people/ultra/ultraMirror';
import { t } from '../i18n';
import { mulberry32 } from '../core/util';
import { part, mergeParts, vcMaterial } from './common';

export function buildMirrorMaze(avatar: Avatar, inspect: () => void, exit: () => void): BuiltInterior {
  const scene = new THREE.Scene(), parts: THREE.BufferGeometry[] = [];
  const room = { x0: -4, x1: 4, z0: -9, z1: 9 }, boxes = [];
  const wood = '#865337', dark = '#492e29', brass = '#c79b5a', teal = '#799f9b';
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, tilt = 0) {
    parts.push(part(new THREE.BoxGeometry(w, h, d), { pos: [x, y, z], color, rot: [0, 0, tilt] }));
  }
  // Skutečná místnost i její obraz: táflování, kazety, parkety a příčné příčky.
  for (const sign of [1, -1]) {
    const X = (x: number) => 4 + sign * (x - 4);
    // Na snímku předlohy jsou úzká dřevěná prkna s posunutými spárami.
    // Obě strany dostanou stejnou skladbu včetně odstínů jednotlivých prken.
    const rng = mulberry32(1891);
    const tones = ['#b49a7d', '#a99175', '#baa186', '#ac9479', '#b9a184'];
    box(X(0), -.063, 0, 8, .12, 18, '#76634e');
    for (let row = 0; row < 32; row++) {
      const px = -4 + (row + .5) / 4;
      for (let z = -9; z < 9;) {
        const next = z + 1.65 + rng() * 1.8;
        const end = next > 8.7 ? 9 : next;
        parts.push(part(new THREE.PlaneGeometry(.244, end - z - .01), {
          pos: [X(px), 0, (z + end) / 2], rot: [-Math.PI / 2, 0, 0], color: tones[Math.floor(rng() * tones.length)],
        }));
        z = end;
      }
    }
    box(X(0), 3.65, 0, 8, .1, 18, '#dbc9a6');
    box(X(-4), 1.8, 0, .14, 3.6, 18, teal);
    for (const z of [-9, 9]) box(X(0), 1.8, z, 8, 3.6, .15, teal);
    for (let z = -8.5; z < 9; z += 1) {
      box(X(-3.9), .52, z, .08, .96, .94, wood);
    }
    for (let z = -9; z <= 9; z += 3) {
      box(X(0), 3.52, z, 8, .16, .15, dark);
      box(X(-3.88), 1.8, z, .22, 3.6, .2, wood);
    }
    for (const [lo, hi, z] of [[-4, .9, 4], [-1.2, 4, 0]]) {
      const w = hi - lo, cx = (hi + lo) / 2;
      if (sign === 1) boxes.push({ x0: lo, x1: hi, z0: z - .12, z1: z + .12 });
      box(X(cx), 1.6, z, w, 3.2, .24, dark);
      box(X(cx), 1.72, z, w - .22, 2.64, .25, '#728f90');
      for (let x = lo + .12; x < hi; x += 1.3) box(X(x), 1.6, z, .09, 3.18, .28, brass);
    }
    // Nízký reliéf: mostní oblouky, věž a dvě skupiny s praporci.
    box(X(-1.7), 1.75, -8.87, 4.2, 2.4, .15, dark);
    box(X(-1.7), 1.75, -8.77, 3.95, 2.18, .1, '#c29b79');
    box(X(-1.7), 1.02, -8.7, 3.9, .68, .05, '#768f90');
    box(X(-1.7), 1.38, -8.64, 3.9, .20, .06, '#69554b');
    for (let i = 0; i < 5; i++) box(X(-3.48 + i * .8), 1.16, -8.64, .18, .43, .06, '#69554b');
    box(X(-3.23), 1.85, -8.63, .43, .8, .08, dark);
    parts.push(part(new THREE.ConeGeometry(.38, .47, 4), { color: '#5d4c46', pos: [X(-3.23), 2.48, -8.63], scale: [1, 1, .26] }));
    for (let i = 0; i < 10; i++) {
      const x = -2.85 + i * .28, c = i < 5 ? '#8f4039' : '#394e6d';
      box(X(x), 1.60, -8.57, .14, .27, .08, c);
      box(X(x), 1.79, -8.57, .11, .11, .08, '#d7b092');
      box(X(x + .08), 1.87, -8.55, .025, .79, .03, dark, sign * (i < 5 ? -.23 : .23));
      if (i === 1 || i === 8) box(X(x + .2), 2.18, -8.55, .32, .19, .04, c);
    }
    box(X(2.6), 1.18, -8.85, 1.3, 2.36, .2, wood);
    box(X(3.02), 1.08, -8.72, .1, .1, .08, brass);
  }
  // Rámy a zalomené hlavice nad jednotlivými tabulemi. Rám i obraz sdílejí jeden statický mesh.
  for (let z = -9; z <= 9; z += 1.5) {
    box(4, 1.8, z, .18, 3.6, .12, wood);
    box(3.89, 1.8, z, .05, 3.6, .045, brass);
    for (const y of [.12, .28, 2.95, 3.52]) {
      box(4, y, z, .30, .11, .24, dark);
      box(4, y + .065, z, .26, .026, .22, brass);
    }
    if (z < 9) for (const side of [-1, 1]) {
      parts.push(part(new THREE.BoxGeometry(.2, .14, .85), { pos: [4, 3.17, z + .75 + side * .37], rot: [side * .48, 0, 0], color: wood }));
    }
  }
  for (const y of [.15, 3.46]) box(4, y, 0, .2, .22, 18, wood);
  const geometry = mergeParts(parts);
  scene.add(new THREE.Mesh(geometry, vcMaterial(.82)));
  scene.add(new THREE.HemisphereLight('#fff0d3', '#c8ae97', 2.2));
  const light = new THREE.DirectionalLight('#fff7df', 1.45);
  light.position.set(-2, 5, 4); scene.add(light);

  // Vlastní kostra, sdílená síť a paleta. První osoba skrývá hráčův trup, ne jeho obraz.
  // V Ultra zrcadlo ukáže podrobnou postavu; jednoduchá ji zastoupí, než se stáhne.
  const image = clone(avatar.mesh) as THREE.SkinnedMesh;
  image.castShadow = false;
  image.layers.set(0); // v Ultra je jednoduchá síť hráče skrytá vrstvami
  const reflected = new THREE.Group();
  reflected.name = 'maze-reflection';
  scene.add(reflected); reflected.add(image);
  let detail: MirrorImage | null = null;
  const drop = () => { detail?.dispose(); detail = null; };
  scene.onBeforeRender = () => {
    const { root, detailed } = avatar;
    if (detail && (!detailed || !detail.sync())) drop();
    if (detailed && !detail) { detail = detailed.mirror(root); detail.sync(); detail.root.position.set(0, 0, 0); detail.root.scale.setScalar(1); reflected.add(detail.root); }
    const depth = Math.max(0, -2 - root.position.z);
    const stretch = 1 + .38 * Math.sin(depth * 1.25);
    reflected.position.set(8 - root.position.x, root.position.y, root.position.z);
    reflected.scale.set(-root.scale.x / stretch, root.scale.y * stretch, root.scale.z / stretch);
    (detail?.root ?? image).rotation.y = root.rotation.y;
    image.visible = !detail;
    const { bones } = avatar.mesh.skeleton; // i s kostmi rukou
    for (let i = 0; i < bones.length; i++) {
      const dst = image.skeleton.bones[i];
      dst.position.copy(bones[i].position);
      dst.quaternion.copy(bones[i].quaternion);
      dst.scale.setScalar(1);
    }
    reflected.updateMatrixWorld(true);
  };
  geometry.addEventListener('dispose', () => { image.skeleton.dispose(); drop(); });
  return {
    scene, collision: new InteriorCollision(room, boxes), spawn: { x: 1.9, z: 7.8 }, spots: [
      { x: 1.9, z: 8.6, label: () => t('ix.leave'), action: exit },
      { x: -1.7, z: -7.9, label: () => t('maze.panel'), action: inspect },
      { x: 2.6, z: -8, label: () => t('ix.leave'), action: exit },
    ]
  };
}
