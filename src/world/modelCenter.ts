// Plány některých paláců mají počátek v nároží nebo v ose průčelí, rámec landmarkRules.TOWERS je ale ve středu obrysu OSM.
// Pomocníci posunou hotový běžný i podrobný model o tento rozdíl [x, z] v osách památky.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import type { Mason } from './ultra/landmarks/mason';

/** po stavbě běžného modelu: díly, kolize i pochozí plocha */
export function centerKit(k: TowerKit, [cx, cz]: [number, number]): void {
  for (const o of k.group.children) { o.position.x -= cx; o.position.z -= cz; }
  for (const w of k.walls) w.p = w.p.map((v, i) => v - (i % 2 ? cz : cx));
  const floor = k.floorAt; if (floor) k.floorAt = (x, z) => floor(x + cx, z + cz);
  const crown = k.crownAt; if (crown) k.crownAt = (x, z, y) => crown(x + cx, z + cz, y);
}
/** před stavbou podrobného modelu: posun všech trojúhelníků */
export function centerMason(m: Mason, [cx, cz]: [number, number]): void {
  const o = new THREE.Vector3(-cx, 0, -cz), tri = m.tri;
  m.tri = (a, b, c, ...rest) => tri.call(m, a.clone().add(o), b.clone().add(o), c.clone().add(o), ...rest);
}
