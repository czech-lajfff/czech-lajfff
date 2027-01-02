import { Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { builtSolidParapets } from '../lib/solid-parapets';

it('parapet nájezdu u Legerovy drží v oblouku souvislou hranu', async () => {
  const { bridges } = await builtSolidParapets();
  bridges.group.updateMatrixWorld(true);
  const ray = new Raycaster();
  for (const [x, z, nx, nz] of [
    [892.154, 677.237, .855, -.519],
    [886.299, 672.362, .571, -.821],
    [882.661, 670.732, .419, -.908],
  ]) {
    const floor = bridges.deckAt(x, z, undefined, 31776958);
    expect(floor, `${x}, ${z}`).not.toBeNull();
    ray.set(new Vector3(x + nx * 1.5, floor! + .5, z + nz * 1.5), new Vector3(-nx, 0, -nz).normalize());
    expect(ray.intersectObject(bridges.group, true)[0]?.distance ?? Infinity).toBeLessThan(1.7);
  }
}, 30_000);
