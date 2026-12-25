import * as THREE from 'three';
import type { Collision } from './Collision';

// Bod OSM 4799904800, rozměry a odhady viz docs/visuals/kampa-kolo.md.
export const KAMPA_MILL_WHEEL = { lat: 50.0862363, lon: 14.4075823, radius: 4, width: 1.5 };
export const MILL_WHEEL_PART = 'mill-wheel';
const { radius, width } = KAMPA_MILL_WHEEL;
const timber = new THREE.MeshStandardMaterial({ color: 0x4e3426 });
const rimWood = new THREE.MeshStandardMaterial({ color: 0x644938 });
const wetWood = new THREE.MeshStandardMaterial({ color: 0x3c2b21 });

/** Osa je v lokálním +Z. Všechny dřevěné díly sdílí jeden pohyblivý slot dávky. */
export function kampaMillWheel(lod: 0 | 1 | 2): THREE.Group {
  const root = new THREE.Group();
  root.name = 'kampa-mill-wheel';
  root.userData.part = MILL_WHEEL_PART;
  root.userData.moving = true;
  const segments = [32, 16, 8][lod];
  const spokes = [8, 6, 4][lod];
  const paddles = [24, 12, 8][lod];
  const ring = new THREE.LatheGeometry([
    new THREE.Vector2(radius - .32, -.1), new THREE.Vector2(radius, -.1),
    new THREE.Vector2(radius, .1), new THREE.Vector2(radius - .32, .1),
    new THREE.Vector2(radius - .32, -.1),
  ], segments).rotateX(Math.PI / 2);
  const beam = new THREE.BoxGeometry(.20, radius - .34, .18);
  const paddle = new THREE.BoxGeometry(.10, .45, width - .15);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.28, .28, width + .8, segments / 2), timber);
  hub.rotation.x = Math.PI / 2;
  root.add(hub);
  for (const z of [-width / 2 + .1, width / 2 - .1]) {
    const rim = new THREE.Mesh(ring, rimWood);
    rim.position.z = z;
    root.add(rim);
    for (let i = 0; i < spokes; i++) {
      const angle = i * 2 * Math.PI / spokes;
      const spoke = new THREE.Mesh(beam, timber);
      spoke.rotation.z = angle;
      spoke.position.set(-Math.sin(angle) * 1.87, Math.cos(angle) * 1.87, z);
      root.add(spoke);
    }
  }
  for (let i = 0; i < paddles; i++) {
    const angle = (i + .5) * 2 * Math.PI / paddles;
    const blade = new THREE.Mesh(paddle, wetWood);
    blade.rotation.z = angle;
    blade.position.set(-Math.sin(angle) * (radius - .24), Math.cos(angle) * (radius - .24), 0);
    root.add(blade);
  }
  return root;
}

/** Stálá obálka pohybujícího se kola, na rozdíl od dekorace platí i pro plavidla. */
export function addMillWheelCollision(collision: Collision, x: number, y: number, z: number): void {
  const corners = [
    [x - width / 2, z - radius], [x + width / 2, z - radius],
    [x + width / 2, z + radius], [x - width / 2, z + radius],
  ];
  for (const [i, [ax, az]] of corners.entries()) {
    const [bx, bz] = corners[(i + 1) % corners.length];
    const seg = { ax, az, bx, bz, base: y - radius, top: y + radius, id: -1 };
    collision.addSeg(seg);
    collision.addNavigationObstacle(seg);
  }
}
