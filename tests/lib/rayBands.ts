import { BufferGeometry, Mesh, type Raycaster } from 'three';

/** Pro vodorovné paprsky proti statickému oděvu. Trojúhelník patří do všech
 * pásů, kterých se dotkne. Přesný průsečík i pořadí dál určuje Raycaster. */
export function rayBands(meshes: Mesh[]) {
  const band = (y: number) => Math.floor(y * 32);
  const bands = new Map<number, Mesh[]>();
  for (const mesh of meshes) {
    const geometry = mesh.geometry, p = geometry.getAttribute('position'), index = geometry.getIndex();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const rows = new Map<number, number[]>();
    // Oděv leží v původní poloze, zavazadlo může být posunuté k hrudi.
    const height = (i: number) => p.getY(i) + mesh.position.y;
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
      const low = band(Math.min(height(a), height(b), height(c)) - 1e-9);
      const high = band(Math.max(height(a), height(b), height(c)) + 1e-9);
      for (let row = low; row <= high; row++) {
        let faces = rows.get(row);
        if (!faces) rows.set(row, faces = []);
        faces.push(a, b, c);
      }
    }
    for (const [row, faces] of rows) {
      const slice = new BufferGeometry().setAttribute('position', p);
      slice.setIndex(faces);
      slice.boundingSphere = geometry.boundingSphere;
      const part = new Mesh(slice, mesh.material);
      part.matrixWorld.copy(mesh.matrixWorld);
      let pieces = bands.get(row);
      if (!pieces) bands.set(row, pieces = []);
      pieces.push(part);
    }
  }
  return (ray: Raycaster) => ray.intersectObjects(bands.get(band(ray.ray.origin.y)) ?? [])[0];
}
