// Doplněk původního výřezu osm.json: pouze obrysy a druh povrchu bez názvů.
// node tools/extract-ground-areas.mjs praha.osm.pbf [výstup.json.gz]; vyžaduje osmium-tool.
// Zdroj: Geofabrik, https://download.geofabrik.de/europe/czech-republic/praha.html (OSM, ODbL 1.0).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BBOX, M_PER_DEG_LAT, M_PER_DEG_LON } from './lib/proj.mjs';
import { groundArea } from './lib/groundArea.mjs';

const [pbf, out = 'tools/data/ground-areas.json.gz'] = process.argv.slice(2);
if (!pbf) throw Error('Chybí cesta k pražskému výřezu PBF.');
const tmp = mkdtempSync(join(tmpdir(), 'plochy-'));
try {
  const part = join(tmp, 'cast.osm.pbf'), geo = join(tmp, 'plochy.geojson');
  execFileSync('osmium', ['tags-filter', pbf, 'wr/landuse=railway,industrial,allotments,brownfield,construction', 'wr/amenity=parking,grave_yard', '-o', part]);
  execFileSync('osmium', ['export', '--geometry-types=polygon', '-a', 'type,id', part, '-o', geo]);
  const entries = [];
  for (const { properties: t, geometry: g } of JSON.parse(readFileSync(geo)).features) {
    const k = groundArea(t);
    if (!k) continue;
    const polygons = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).filter(([ring]) => {
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      return Math.max(...xs) >= BBOX.west - 150 / M_PER_DEG_LON && Math.min(...xs) <= BBOX.east + 150 / M_PER_DEG_LON &&
        Math.max(...ys) >= BBOX.south - 150 / M_PER_DEG_LAT && Math.min(...ys) <= BBOX.north + 150 / M_PER_DEG_LAT;
    });
    if (polygons.length) entries.push({ type: t['@type'], id: t['@id'], k, polygons });
  }
  entries.sort((a, b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);
  const snapshot = execFileSync('osmium', ['fileinfo', '-g', 'header.option.osmosis_replication_timestamp', pbf], { encoding: 'utf8' }).trim();
  writeFileSync(out, gzipSync(JSON.stringify({ source: '© OpenStreetMap contributors, ODbL 1.0 / Geofabrik Praha', snapshot, entries }), { level: 9 }));
  console.log(out, snapshot, entries.length);
} finally { rmSync(tmp, { recursive: true, force: true }); }
