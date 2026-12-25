// Jediná valba u Strahovského kláštera. Reprodukce v docs/IPR-3D-PRAHA1-D6.md.
import assert from 'node:assert/strict';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';

await checkIprBuildingBatch({
  label: 'ipr-praha1-d6', tile: [-5, 0],
  previous: [{ tile: [-4, -1], ridge: iprRidges['-4,-1'][0] }],
  views: [
    ['zahrada', [-2187, 115, 177], [-2174, 109, 164]],
    ['valba', [-2159, 133, 149], [-2174, 109, 164]],
    ['cesta', [-2193, null, 139.2], [-2174, 106, 164]],
    ['pruceli', [-2170.6, 107.25, 160.7], [-2171.65, 107.25, 161.9]],
  ],
  ridges: iprRidges['-5,0'],
  route: [[-2193, 139.2], [-2177.9, 159.2], [-2174, 156], [-2170.6, 160.7]],
  walkViewport: { width: 480, height: 270 },
  entrances: [{ osm: 3393811969, type: 'cafe' }],
  async inspect(page) {
    const collision = await page.evaluate(() => {
      const { collision: c, terrain } = window.game;
      const corners = [[-2174.5, 158.3], [-2168.8, 165.5], [-2174, 169.5], [-2179.5, 162.5]];
      const samples = [];
      for (const [i, [x, z]] of corners.entries()) {
        const [u, v] = corners[(i + 1) % corners.length];
        for (let j = 0; j < 20; j++) {
          const px = x + j * (u - x) / 20, pz = z + j * (v - z) / 20;
          samples.push([terrain.heightAt(px, pz), c.groundAt(px, pz).y]);
        }
      }
      return { samples, wall: c.rayDistance(-2170.6, 160.7, -2174, 164, 107.25) };
    });
    assert.ok(collision.wall > 1 && collision.wall < 2, 'Průčelí zastaví paprsek ze zahrady.');
    for (const [height, ground] of collision.samples) assert.ok(Number.isFinite(height) && Number.isFinite(ground));
    return { collision };
  },
});
