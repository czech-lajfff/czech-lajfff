import * as THREE from 'three';

/** Jednoduchá otevřená budka před každým gigantem, bez znaků. Osa x míří do nádvoří. */
export function sentryBox(x: number, y: number, z: number, yaw: number,
  add: (g: THREE.BufferGeometry, color: string) => void, flatStripes = false) {
  const dark = '#22334b', light = '#eee9d9';
  const put = (g: THREE.BufferGeometry, color: string) => add(g.rotateY(yaw).translate(x, y, z), color);
  const box = (a: number, b: number, c: number, w: number, h: number, d: number, color: string) =>
    put(new THREE.BoxGeometry(w, h, d).translate(a, b, c), color);
  box(0, -.10, 0, 1, .34, 1.14, '#797875');
  box(.43, 1.16, 0, .08, 2.2, 1, '#172031');
  box(0, 2.26, 0, 1.06, .12, 1.20, light);
  for (const side of [-1, 1]) {
    box(0, 1.14, side * .49, .94, 2.18, .08, light);
    // Šikmé pásy na bočnici, na čelní hraně pokračují až k otvoru.
    for (let i = 0; i < 5; i++) {
      const h = .12 + i * .38;
      // V LOD1 stačí čelní plocha pruhu. Otevřená strana budky míří do −x.
      if (flatStripes) put(new THREE.PlaneGeometry(.081, .18).rotateY(-Math.PI/2).translate(-.48, h + .09, side * .49), dark);
      else box(-.474, h + .09, side * .49, .012, .18, .081, dark);
      const points = [[-.47, h], [.47, h + .36], [.47, h + .54], [-.47, h + .18]];
      if (side < 0) points.reverse();
      const p = points.flatMap(([a, b]) => [a, b, side * .534]);
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      put(g, dark);
    }
    put(new THREE.BoxGeometry(1.18, .10, .72).rotateX(side * .48).translate(0, 2.48, side * .31), dark);
  }
  box(0, 2.36, 0, 1.02, .10, .64, dark);
}
