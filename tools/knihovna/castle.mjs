import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { decodeTile, tileOf, tileFile } from '../../src/data/worldCodec.mjs';
import { BLACK_TOWER, FOREWALL, EAST_GATE } from '../../src/world/castle/blackTowerPlan';
import { CATHEDRAL_PARTS } from '../../src/world/castle/cathedralPlan';
import { castleTriangles } from '../../src/world/castle/castleMesh';

// Ultra kreslí kamenické detaily před samostatnou hmotou katedrály.
// Obrysy kaplí a bočních lodí bere castleTriangles z dlaždic OSM.
export function castleBody(mason, site, key) {
  const [x, z] = site.c, [tx, tz] = tileOf(x, z);
  const rings = new Map();
  for (let i = tx - 1; i <= tx + 1; i++) {
    for (let j = tz - 1; j <= tz + 1; j++) {
      const tile = decodeTile(readFileSync('public/data/world/' + tileFile(i, j)));
      for (const b of tile.buildings) rings.set(b.id, b.p);
    }
  }
  const up = new Vector3(0, 1, 0);
  const ids = key === 'hradKatedrala' ? CATHEDRAL_PARTS.map(([id]) => id) : [BLACK_TOWER, FOREWALL, EAST_GATE];
  for (const id of ids) {
    const ring = rings.get(id);
    assert(ring, 'Chybí část Hradu ' + id);
    for (const { p, color } of castleTriangles(id, false, ring)) {
      const point = i => new Vector3(p[i] - x, p[i+1], p[i+2] - z).applyAxisAngle(up, site.a);
      mason.tri(point(0), point(3), point(6), { color });
    }
  }
}
