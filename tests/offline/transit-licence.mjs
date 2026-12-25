// #221: ověření licenčního oddělení vydaných souborů MHD.
// Čte jen public/data/transit.json, transit-osm.json, transit-ferries.json
// a příslušné řádky public/data/LICENSE-DATA.md. Data ani tools/lib nemění.
// Použití: node tests/offline/transit-licence.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readJson = (root, file) => JSON.parse(readFileSync(join(root, 'public/data', file), 'utf8'));

function keysIn(value, keys, at = '') {
  if (Array.isArray(value)) return value.flatMap((item, i) => keysIn(item, keys, `${at}[${i}]`));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(keys.has(key) ? [`${at}.${key}`] : []),
    ...keysIn(child, keys, `${at}.${key}`),
  ]);
}

function licenseRows(root) {
  const section = readFileSync(join(root, 'public/data/LICENSE-DATA.md'), 'utf8').split(/\n## Podklady/)[0];
  return section.split('\n').flatMap((line) => {
    if (!line.startsWith('|') || line.startsWith('|---') || line.startsWith('| Soubory')) return [];
    const cols = line.slice(1, -1).split('|').map((s) => s.trim());
    if (cols.length < 4) return [];
    return [{ files: cols[0], source: cols[1], license: cols[2], updates: cols[3] }];
  });
}

export function auditTransitLicences(root = ROOT) {
  const base = readJson(root, 'transit.json');
  const osm = readJson(root, 'transit-osm.json');
  const ferries = readJson(root, 'transit-ferries.json');
  const findings = [];
  const expect = (ok, message) => { if (!ok) findings.push(message); };

  const header = [base.serviceDate, base.feedVersion];
  for (const [name, doc] of [['transit-osm.json', osm], ['transit-ferries.json', ferries]]) {
    expect(doc.serviceDate === header[0] && doc.feedVersion === header[1], `${name}: hlavička feedu nesouhlasí s transit.json`);
  }

  // V transit.json nesmí být žádná pole patřící OSM ani rozpisu přívozů z webu PID.
  const forbiddenBaseKeys = new Set(['railOff', 'tunnels', 'synthetic', 'season', 'hours', 'pierNames']);
  const leaked = keysIn(base, forbiddenBaseKeys);
  expect(leaked.length === 0, `transit.json obsahuje pole mimo PID GTFS: ${leaked.join(', ')}`);

  const baseRouteIds = new Set(base.routes.map((route) => route.id));
  const osmFerryIds = new Set(osm.ferries.map((route) => route.id));
  for (const id of osmFerryIds) expect(!baseRouteIds.has(id), `transit.json obsahuje OSM dlaždici přívozu ${id} (patří do transit-osm.json)`);
  const baseRail = new Map(base.routes.filter((route) => route.mode === 'rail').flatMap((route) =>
    route.variants.map((variant) => [`${route.id}|${variant.dir}`, variant])));
  for (const offset of osm.rail) {
    const variant = baseRail.get(`${offset.id}|${offset.dir}`);
    expect(variant !== undefined, `transit-osm.json.rail: ${offset.id}/${offset.dir} není v transit.json (GTFS)`);
    if (variant) {
      expect(!Object.hasOwn(variant, 'railOff') && !Object.hasOwn(variant, 'tunnels'),
        `transit.json: ${offset.id}/${offset.dir} už obsahuje OSM posun nebo tunel`);
    }
  }
  for (const station of osm.metro) {
    const gtfsStation = base.metroStations.find((s) => s.id === station.id);
    expect(gtfsStation !== undefined, `transit-osm.json.metro: stanice ${station.id} není v transit.json`);
    if (gtfsStation) expect(gtfsStation.entrances.length === 0,
      `transit.json: ${station.id} už obsahuje OSM vstupy (patří do transit-osm.json)`);
  }

  // transit-osm.json nese jen OSM geometrii: posuny/tunely železnic, náhradní vstupy metra a přívozovou geometrii.
  expect(Array.isArray(osm.rail) && osm.rail.every((r) => typeof r.id === 'string' && (r.dir === 0 || r.dir === 1)),
    'transit-osm.json.rail nemá očekávaný tvar');
  expect(osm.rail.some((r) => r.railOff || r.tunnels), 'transit-osm.json neobsahuje žádný OSM railOff/tunnels');
  for (const ferry of osm.ferries) {
    expect(!('hours' in ferry) && !('season' in ferry) && !('pierNames' in ferry),
      `transit-osm.json.ferries/${ferry.id}: obsahuje rozpis (patří do transit-ferries.json)`);
    for (const variant of ferry.variants) {
      expect(!('headsign' in variant), `transit-osm.json.ferries/${ferry.id}: headsign patří do GTFS/rozpisu`);
      expect(variant.stops.every((s) => !('name' in s) && !('id' in s)),
        `transit-osm.json.ferries/${ferry.id}: jména/ID zastávek patří do rozpisu`);
    }
  }

  // transit-ferries.json nese jen rozpis z webu PID, ne geometrii ani OSM trasy.
  const forbiddenFerryKeys = new Set(['variants', 'shape', 'length', 'runSec', 'stops', 'railOff', 'tunnels', 'entrances']);
  const ferryLeaks = keysIn(ferries.routes, forbiddenFerryKeys);
  expect(ferryLeaks.length === 0, `transit-ferries.json obsahuje geometrická pole: ${ferryLeaks.join(', ')}`);
  const knownFerryIds = new Set([...baseRouteIds, ...osmFerryIds]);
  for (const schedule of ferries.routes) {
    expect(knownFerryIds.has(schedule.id), `transit-ferries.json: neznámá linka ${schedule.id}`);
    expect(schedule.hours !== undefined, `transit-ferries.json: ${schedule.id} nemá provozní doby`);
  }

  const rows = licenseRows(root);
  const rowFor = (file) => rows.find((row) => new RegExp('`' + file.replace('.', '\\.') + '`').test(row.files));
  const baseRow = rowFor('transit.json'), osmRow = rowFor('transit-osm.json'), ferryRow = rowFor('transit-ferries.json');
  expect(baseRow && /PID GTFS/.test(baseRow.source) && /CC BY 4\.0/.test(baseRow.license) && !/OpenStreetMap|ODbL/.test(baseRow.source + baseRow.license),
    'LICENSE-DATA.md: transit.json nemá výhradně licenci PID GTFS / CC BY 4.0');
  expect(osmRow && /OpenStreetMap/.test(osmRow.source) && /ODbL/.test(osmRow.license),
    'LICENSE-DATA.md: transit-osm.json nemá výhradně OpenStreetMap / ODbL');
  expect(ferryRow && /ROPID|PID/.test(ferryRow.source) && /CC BY 4\.0/.test(ferryRow.license) && /nikoli GTFS/.test(ferryRow.source),
    'LICENSE-DATA.md: transit-ferries.json nemá výhradně rozpis PID / CC BY 4.0');

  return {
    ok: findings.length === 0,
    findings,
    summary: {
      base: { routes: base.routes.length, metroStations: base.metroStations.length, railStations: base.railStations?.length ?? 0, forbiddenFields: leaked.length },
      osm: {
        rail: osm.rail.length,
        railOff: osm.rail.filter((r) => r.railOff).length,
        tunnels: osm.rail.filter((r) => r.tunnels).length,
        metro: osm.metro.length,
        ferries: osm.ferries.map((f) => f.id),
      },
      ferries: { routes: ferries.routes.map((r) => r.id), geometryFields: ferryLeaks.length },
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = auditTransitLicences();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
