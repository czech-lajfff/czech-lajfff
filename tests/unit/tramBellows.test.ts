import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { articulatedTramLods } from '../../src/transit/models';
import { JOINT, splitBody } from '../../src/transit/tramSections';
import { TRAM_SEATS } from '../../src/transit/tramSeat';

const material = new THREE.MeshBasicMaterial();

/** Šikmé pohledy na konec článku u měchu; vrací, kolik jich projde dovnitř vozu (první zásah hluboko nebo žádný). */
function through(geometry: THREE.BufferGeometry, faces: [z: number, into: 1 | -1][]): number {
  const mesh = new THREE.Mesh(geometry, material), ray = new THREE.Raycaster();
  let open = 0;
  for (const [z, into] of faces) for (const side of [-1, 1]) for (const y of [0.8, 1.6, 2.1]) for (const deg of [10, 25, 40]) {
    const a = deg * Math.PI / 180, dir = new THREE.Vector3(-side * Math.cos(a), 0, into * Math.sin(a));
    ray.set(new THREE.Vector3(side * 1.165, y, z).addScaledVector(dir, -3), dir);
    const hit = ray.intersectObject(mesh)[0];
    if (!hit || hit.point.x * side < 1.1) open++;
  }
  return open;
}

describe('měch moderní tramvaje', () => {
  const { sections } = TRAM_SEATS.modern, gap = 0.4;
  const lod0 = articulatedTramLods('modern').lod0;

  it('celý vůz nemá u měchu průhled', () => {
    const faces = sections.slice(0, -1).flatMap((s): [number, 1 | -1][] => [[s.z0 + gap / 2, 1], [s.z0 - gap / 2, -1]]);
    expect(through(lod0, faces)).toBe(0);
  });

  it('rozdělený vůz (oblouk) nemá průhled na žádném článku', () => {
    splitBody(lod0, TRAM_SEATS.modern, JOINT).forEach((part, i) => {
      const s = sections[i], mid = (s.z0 + s.z1) / 2, faces: [number, 1 | -1][] = [];
      if (i) faces.push([s.z1 - gap / 2 - mid, -1]);
      if (i < sections.length - 1) faces.push([s.z0 + gap / 2 - mid, 1]);
      expect(through(part, faces), `článek ${i}`).toBe(0);
    });
  });
});
