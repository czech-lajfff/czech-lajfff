import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Fireworks } from '../../src/attractions/Fireworks';
import { buildShow } from '../../src/attractions/fireworkShow';

describe('uvolnění ohňostroje', () => {
  it('odebere se ze scény a uvolní geometrie i materiály', () => {
    const scene = new THREE.Scene(), show = new Fireworks(buildShow(), () => 0, 0);
    scene.add(show.group);
    let freed = 0;
    for (const o of show.group.children as THREE.Mesh[]) for (const part of [o.geometry, o.material as THREE.Material]) part.addEventListener('dispose', () => freed++);
    show.dispose();
    expect(show.group.parent).toBeNull();
    expect(freed).toBe(4);
  });
});
