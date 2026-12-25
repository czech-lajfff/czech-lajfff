// Nezapojená dávka. Příprava pokusné kopie a příkazy: docs/IPR-p1-petrin.md.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

if (!process.argv.some(arg => arg.startsWith('--mode='))) process.argv.push('--mode=main');

const audit = process.argv.find(arg => arg.startsWith('--check-joins='));
if (audit) await checkJoins(audit.slice('--check-joins='.length));
else await checkIprBuildingBatch({
  label: 'p1-petrin',
  tile: [-4, 0],
  previous: [{ tile: [-4, -1], ridge: [-1646.2, 57.6, -117.3] }],
  views: [
    ...(process.argv.includes('--detail') ? [
      ['vychod', [-1624, 89.9, 410], [-1626.74, 90.2, 410]],
      ['rub', [-1629, 89.9, 410], [-1626.74, 90.2, 410]],
    ] : []),
    ['stezka', [-1622, null, 432], [-1633, 90, 419]],
    ['zapad', [-1653, null, 415], [-1634, 91, 416]],
    ['strechy', [-1618, 118, 424], [-1633, 89, 408]],
    ['hrana', [-1628, 139, 503], [-1633, 90, 413]],
  ],
  ridges: [[-1633.2, 95.3, 408.8]],
  routes: [
    // Od vstupu areálu podél východní stěny čp. 393 a zpět.
    [[-1625.2, 393.7], [-1625, 403], [-1625.7, 415], [-1625.6, 424], [-1623, 431]],
    [[-1628, 493], [-1627.3, 500], [-1627, 506]],
  ],
  // Interakce restaurace patří severnímu objektu; jižní nemá samostatné dveře.
  entrances: [{ osm: 4440184291, type: 'restaurant' }],
});

// Volitelná integrační brána nad výstupem převodníku. Spouštět přes vite-node.
// Samotné normály nestačí: o viditelnosti rozhoduje pořadí indexů trojúhelníků.
async function checkJoins(directory) {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { Ray, Vector3 } = await import('three');
  const { batch, probe: pair } = await import('../../tools/ipr-3d/candidates/p1-petrin.mjs');
  const { decodeTerrain, decodeTile, tileFile } = await import('../../src/data/worldCodec.mjs');
  const { decodeIprTile } = await import('../../src/data/ipr3dCodec.mjs');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { buildTileGeometry, buildLodGeometry } = await import('../../src/world/buildingGeometry.ts');

  const [tx, tz] = batch.tile, file = tileFile(tx, tz);
  const read = name => readFileSync(join(directory, name));
  const { slot } = JSON.parse(read('osm-links.json')).buildings.find(b => b.id === pair.id);
  if (!JSON.parse(read('manifest.json')).objects.some(o => o.id === pair.iprId && o.slot === slot)) {
    throw new Error('Doplněk nemá očekávanou vazbu OSM a IPR.');
  }
  const faces = decodeIprTile(Uint8Array.from(read(file)).buffer, tx, tz).get(slot);
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const rec = decodeTile(readFileSync('public/data/world/' + file)).buildings.find(b => b.id === pair.id);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const iprRoof = fitIprRoof(rec, faces, base);
  if (!iprRoof) throw new Error('Střechu nelze osadit.');
  const info = { rec, base, top, iprRoof };
  const meshes = [
    buildTileGeometry([info], () => false),
    buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[rec.id, info]])),
  ];
  const errors = [];
  for (const [lod, { index, position }] of meshes.entries()) {
    const joins = lod ? iprRoof.farJoins : iprRoof.joins;
    if (joins.length !== 10) throw new Error(`LOD${lod} má ${joins.length} výplní místo 10.`);
    for (const { a, b, nx, nz } of joins) {
      // Uvnitř výplně, mimo úhlopříčku a společné hrany.
      const point = new Vector3(...a).lerp(new Vector3(...b), 0.54);
      point.y = (point.y + iprRoof.eave) / 2;
      const [outside, inside] = [1, -1].map(side => {
        const direction = new Vector3(nx, 0, nz).multiplyScalar(-side);
        const ray = new Ray(point.clone().addScaledVector(direction, -0.2), direction);
        const vertex = i => new Vector3().fromArray(position, 3 * index[i]);
        for (let i = 0; i < index.length; i += 3) {
          const hit = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
          if (hit && hit.distanceTo(point) < 0.001) return true;
        }
        return false;
      });
      if (!outside || inside) errors.push({ lod, a, b, outside, inside });
    }
  }
  if (errors.length) throw new Error('Chybná orientace výplní: ' + JSON.stringify(errors));
}
