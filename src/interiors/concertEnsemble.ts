import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from '../attractions/common';

/** Obecný, neportrétní orchestr ze sloučené low-poly geometrie; žádní konkrétní účinkující ani nástroje nejsou kopírováni. */
export function addConcertEnsemble(scene: THREE.Scene, stageZ: number, width: number, floorY: number): void {
  const pieces: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, color: string, pos: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]) => {
    pieces.push(part(geometry, { color, pos, rot, scale }));
  };
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) =>
    add(new THREE.BoxGeometry(w, h, d), color, [x, y, z]);
  const ball = (color: string, x: number, y: number, z: number, scale: [number, number, number]) =>
    add(new THREE.SphereGeometry(1, 7, 5), color, [x, y, z], undefined, scale);
  const cylinder = (top: number, bottom: number, height: number, color: string, x: number, y: number, z: number, segments = 6) =>
    add(new THREE.CylinderGeometry(top, bottom, height, segments), color, [x, y, z]);
  const segment = (a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string) => {
    const delta = b.clone().sub(a), rotation = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize()));
    add(new THREE.CylinderGeometry(radius, radius, delta.length(), 5), color,
      [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], [rotation.x, rotation.y, rotation.z]);
  };

  // Dvě řady abstraktních smyčcových a dechových hráčů, lavice a dirigent. Je to kulisa, ne realistické portréty.
  const rowWidth = Math.min(width * .62, 15.5);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * rowWidth / 5, z = stageZ + .7 + row * 1.8;
    const cloth = (i + row) % 3 === 0 ? '#3d4545' : '#272b31';
    const seatZ = z + .16;
    box(.48, .07, .42, '#49382b', x, floorY + .47, seatZ);
    // Each low-poly player sits on a visible chair; its feet meet the stage rather than hovering above it.
    for (const dx of [-.16, .16]) for (const dz of [-.12, .12])
      box(.05, .42, .05, '#49382b', x + dx, floorY + .21, seatZ + dz);
    cylinder(.25, .31, .62, cloth, x, floorY + .82, z);
    ball('#b58d6b', x, floorY + 1.32, z, [.15, .16, .15]);
    segment(new THREE.Vector3(x - .13, floorY + 1.05, z), new THREE.Vector3(x - .28, floorY + .76, z + .08), .055, cloth);
    segment(new THREE.Vector3(x + .13, floorY + 1.05, z), new THREE.Vector3(x + .31, floorY + .84, z - .02), .055, cloth);
    for (const side of [-1, 1]) {
      segment(new THREE.Vector3(x + side * .12, floorY + .52, z + .04),
        new THREE.Vector3(x + side * .18, floorY + .1, z + .24), .055, '#24272b');
      box(.18, .08, .3, '#24272b', x + side * .18, floorY + .04, z + .35);
    }
    if (row === 0) {
      ball('#8c5837', x + .24, floorY + .97, z - .12, [.25, .12, .09]);
      segment(new THREE.Vector3(x + .36, floorY + 1.04, z - .15), new THREE.Vector3(x + .73, floorY + 1.02, z - .17), .018, '#c6a878');
    } else {
      segment(new THREE.Vector3(x + .21, floorY + 1.1, z - .08), new THREE.Vector3(x + .21, floorY + 1.5, z - .08), .035, '#b7a277');
      ball('#a27a55', x + .21, floorY + 1.49, z - .08, [.07, .12, .07]);
    }
  }
  const conductorZ = stageZ + 3.9, cx = 0;
  cylinder(.27, .33, .77, '#34343a', cx, floorY + 1.13, conductorZ, 7);
  for (const side of [-1, 1]) {
    segment(new THREE.Vector3(cx + side * .12, floorY + .75, conductorZ),
      new THREE.Vector3(cx + side * .14, floorY + .1, conductorZ + .04), .07, '#26282c');
    box(.2, .08, .34, '#24272b', cx + side * .14, floorY + .04, conductorZ + .14);
  }
  ball('#b58d6b', cx, floorY + 1.7, conductorZ, [.16, .17, .16]);
  segment(new THREE.Vector3(cx - .18, floorY + 1.39, conductorZ), new THREE.Vector3(cx - .63, floorY + 1.55, conductorZ + .04), .06, '#34343a');
  segment(new THREE.Vector3(cx + .18, floorY + 1.39, conductorZ), new THREE.Vector3(cx + .62, floorY + 1.56, conductorZ - .03), .06, '#34343a');
  segment(new THREE.Vector3(cx + .62, floorY + 1.56, conductorZ - .03), new THREE.Vector3(cx + .94, floorY + 1.79, conductorZ - .06), .018, '#d6c6a7');

  const ensemble = new THREE.Group();
  ensemble.name = 'concert:ensemble';
  ensemble.visible = false;
  ensemble.add(new THREE.Mesh(mergeParts(pieces), vcMaterial(.9)));
  const light = new THREE.PointLight('#f4d5a5', 0, 28, 1.7);
  light.name = 'concert:stageLight';
  light.position.set(0, floorY + 5.2, stageZ + 1.8);
  scene.add(ensemble, light);
}
