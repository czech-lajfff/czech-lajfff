import { roofFile } from './ipr-catalog.mjs';
import { readFileSync } from 'node:fs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import polygon from 'polygon-clipping';
import { cross } from '../../tools/ipr-3d/geometry.mjs';

// Známé vrcholy po dekódování a osazení v obou LOD.
const knownRidges = {
  '-4,-1': [[-1646.2, 57.6, -117.3]],
  '-3,-1': [[-1383.9, 42.7, -135.7]],
  '-3,0': [[-1283.3, 30.3, 52.9]],
  '-2,0': [[-927.6, 20.9, 124.8]],
  '-1,0': [[-41.1, 29.5, 376], [-33.7, 29.6, 367.6]],
  '-2,-1': [[-744, 29.6, -395.2], [-755.97, 29.5, -410.59]],
  '-5,0': [[-2172.7, 112.3, 165.4], [-2175.3, 112.3, 162.2]],
};

// Od D7 nejvyšší bod nosné plochy po ořezu na obrys OSM. Přítomnost v obou
// skutečných sítích hlídá iprBatches.test.mjs i bez zdrojových archivů.
const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url)));
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
function ring(p) {
  const points = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  return [...points, points[0]];
}
/** nejmenší průnik plochy IPR s domem (m²), ze kterého se bere kontrolní bod */
const MIN_OVERLAP = 1e-4;
const ringArea = r => Math.abs(r.reduce((s, [x, z], i) => {
  const [x1, z1] = r[(i + 1) % r.length];
  return s + (x - r[0][0]) * (z1 - r[0][1]) - (x1 - r[0][0]) * (z - r[0][1]);
}, 0)) / 2;
export const batchSizes = {};
const entriesByKey = new Map();
for (const [file, entries] of Object.entries(registry)) {
  const [, tx, tz] = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(file);
  const key = [+tx, +tz].join(',');
  batchSizes[key] = entries.length;
  entriesByKey.set(key, { file, entries });
}

/**
 * Domy z registru, které kreslí hmota Pražského hradu (#1411): východní brána a Lobkowiczký palác.
 * Střechu IPR nemají zblízka ani zdálky, jejich hřeben by proto na nakreslené střeše nebyl.
 * Modul běží i v holém Node, seznam proto proti `isCastle` hlídá budgetRidges.test.mjs.
 */
export const castleRoofs = [1568419068, 3367881];

const ridgeCache = new Map();
function computeRidges(key) {
  let ridges = ridgeCache.get(key);
  if (ridges) return ridges;
  const { file, entries } = entriesByKey.get(key);
  const { tx, tz, buildings } = decodeTile(read('world/' + file));
  const tile = decodeIprTile(Uint8Array.from(read('ipr-3d/' + roofFile(file))).buffer, tx, tz);
  ridges = entries.map(({ slot, id }) => {
    const b = buildings.find(b => b.id === id);
    const footprint = [b.p, ...(b.holes ?? [])].map(ring);
    let peak;
    for (const { kind, points } of tile.get(slot)) {
      if (kind !== 1) continue;
      const [nx, ny, nz] = cross(points);
      if (Math.abs(ny) < .02) continue;
      const triangle = points.map(([x, , z]) => [x, z]);
      const clipped = polygon.intersection(footprint, [[...triangle, triangle[0]]]);
      const [a, h, c] = points[0];
      // Sousední plocha může o obrys jen škrtnout (dům 604257351: 2,4·10⁻⁶ m²). Takový zbytek hra nekreslí.
      for (const [x, z] of clipped.filter(([outer]) => ringArea(outer) > MIN_OVERLAP).flat(2)) {
        const y = h - ((x - a) * nx + (z - c) * nz) / ny;
        // Při shodné kótě vezmi krajní bod. Průsečík vnitřní úhlopříčky
        // s obrysem po sloučení koplanárních desek v LOD1 nemusí být vrcholem.
        if (!peak || y > peak[1] || (y === peak[1] && (x < peak[0] || (x === peak[0] && z < peak[2])))) {
          peak = [x, y, z];
        }
      }
    }
    if (!peak) throw new Error('Chybí kontrolní vrchol IPR pro OSM ' + id);
    return peak;
  });
  ridgeCache.set(key, ridges);
  return ridges;
}

// Každá dlaždice se dekóduje a počítá až při prvním přístupu. Testy jsou
// rozdělené do oddílů, takže se jinak celý registr počítal v každém z nich.
export const batchRidges = {};
export const iprRidges = {};
const iprCache = new Map();
const iprGetter = key => () => {
  let ridges = iprCache.get(key);
  if (!ridges) {
    const { entries } = entriesByKey.get(key);
    ridges = [...(knownRidges[key] ?? []), ...computeRidges(key).filter((_, i) => !castleRoofs.includes(entries[i].id))];
    iprCache.set(key, ridges);
  }
  return ridges;
};
/** Jen ručně ověřené dlaždice centra. Celý registr má přes 500 dlaždic a jeho výpočet trvá 9–25 s (#1383). */
export const centreRidges = {};
for (const key of Object.keys(knownRidges)) {
  Object.defineProperty(centreRidges, key, { enumerable: true, get: iprGetter(key) });
  Object.defineProperty(iprRidges, key, { enumerable: true, configurable: true, get: iprGetter(key) });
}
for (const key of entriesByKey.keys()) {
  Object.defineProperty(batchRidges, key, {
    enumerable: true, configurable: true,
    get: () => computeRidges(key),
  });
  if (!Object.hasOwn(iprRidges, key)) {
    Object.defineProperty(iprRidges, key, { enumerable: true, configurable: true, get: iprGetter(key) });
  }
}
