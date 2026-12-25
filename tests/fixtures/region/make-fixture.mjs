// Generuje malý fixture pro test tools/build-region.mjs (deterministicky, bez sítě):
//   region/osm-region.json + meta  OSM prvky: areál letiště, dráhy 06/24 a 12/30, pojezdová dráha, plocha,
//                                  terminál, hangár, stání, dálnice, řeka, tunel (vynechá se), silnice ve městě
//   region/osm-buildings.json + meta  budovy okolí: dům, bytový dům s patry, hala, multipolygon; vynechá se kůlna,
//                                  část budovy, podzemní stavba, budova ve městě a budova v areálu letiště
//   region/worldcover.bin + .json  hrubý rastr krajinného pokryvu (třídy ESA WorldCover) přes celé okolí
//   dem.asc                        výškový ASCII grid ve stupních (sklon k severu, kopec u letiště)
//   terrain.bin                    městský terén (rovina 20 m) místo public/data/terrain.bin
// Použití: node tests/fixtures/region/make-fixture.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGION } from '../../../tools/lib/region.mjs';
import { encodeTerrain } from '../../../src/data/worldCodec.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(DIR, 'region'), { recursive: true });
const g = (lat, lon) => ({ lat, lon });
const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([a, b]) => g(a, b)) });
const ring = (s, w, n, e) => [[s, w], [s, e], [n, e], [n, w], [s, w]];
const elements = [
  { type: 'relation', id: 949871, tags: { aeroway: 'aerodrome', name: 'Letiště Václava Havla Praha' }, members: [
    { type: 'way', role: 'outer', geometry: [g(50.084, 14.215), g(50.084, 14.295), g(50.121, 14.295)] },
    { type: 'way', role: 'outer', geometry: [g(50.121, 14.295), g(50.121, 14.215), g(50.084, 14.215)] },
  ] },
  way(90078438, { aeroway: 'runway', ref: '06/24', width: '45', surface: 'concrete' }, [[50.10183, 14.2262884], [50.1094268, 14.2515965]]),
  way(1422086351, { aeroway: 'runway', ref: '06/24', width: '45', surface: 'concrete' }, [[50.1094268, 14.2515965], [50.1159554, 14.2733972]]),
  way(4052652, { aeroway: 'runway', ref: '12/30', width: '45', surface: 'concrete' }, [[50.1080241, 14.2453488], [50.0904538, 14.2816689]]),
  way(1417483969, { aeroway: 'runway', ref: '05/23', width: '30', surface: 'grass' }, [[50.081, 14.2202], [50.0838, 14.225]]),
  way(10, { aeroway: 'taxiway', ref: 'L' }, [[50.104, 14.24], [50.106, 14.25], [50.107, 14.26]]),
  way(11, { aeroway: 'apron' }, ring(50.1045, 14.262, 50.1075, 14.272)),
  way(12, { aeroway: 'terminal', building: 'yes', name: 'Terminál 1', height: '15' }, ring(50.1062, 14.2655, 50.1068, 14.2668)),
  way(13, { aeroway: 'hangar', building: 'hangar', name: 'Hangár Značka s.r.o.' }, ring(50.0951, 14.2824, 50.0959, 14.2843)),
  way(14, { aeroway: 'parking_position', ref: '22A' }, [[50.1058, 14.2640], [50.1060, 14.2648]]),
  way(15, { building: 'house' }, ring(50.13, 14.15, 50.1302, 14.1503)), // mimo areál
  way(20, { highway: 'motorway', ref: 'D5' }, [[50.05, 14.15], [50.06, 14.25], [50.07, 14.3]]),
  way(21, { waterway: 'river', name: 'Vltava' }, [[50.2, 14.40], [50.24, 14.38]]),
  way(22, { highway: 'primary', tunnel: 'yes' }, [[50.15, 14.2], [50.16, 14.21]]),
  way(23, { highway: 'primary' }, [[50.087, 14.42], [50.088, 14.43]]), // celé uvnitř města
  way(24, { railway: 'rail' }, [[49.95, 14.2], [49.96, 14.4]]),
  way(25, { railway: 'rail', service: 'siding' }, [[49.95, 14.3], [49.951, 14.31]]),
];
writeFileSync(path.join(DIR, 'region', 'osm-region.json'), JSON.stringify({ elements }));
writeFileSync(path.join(DIR, 'region', 'osm-region-meta.json'), JSON.stringify({ region: REGION, fetched: '2026-12-01T00:00:00.000Z', count: elements.length, source: 'fixture' }, null, 2));

// budovy okolí (Kralupy n. Vlt. a Hostivice, mimo herní oblast i areál letiště)
const rect = (lat, lon, dLat, dLon) => ring(lat, lon, lat + dLat, lon + dLon);
const buildings = [
  way(101, { building: 'house' }, rect(50.2300, 14.3100, 0.0001, 0.00016)), // ~11 × 11 m
  way(102, { building: 'apartments', 'building:levels': '8' }, rect(50.2310, 14.3120, 0.00012, 0.0008)), // ~13 × 57 m
  way(103, { building: 'industrial' }, rect(50.0500, 14.2500, 0.0006, 0.0012)), // ~67 × 86 m
  way(104, { building: 'shed' }, rect(50.2320, 14.3100, 0.00002, 0.00003)), // ~2 × 2 m → vynechat
  way(105, { 'building:part': 'yes', building: 'yes' }, rect(50.2330, 14.3100, 0.0001, 0.0001)), // část → vynechat
  way(106, { building: 'yes', location: 'underground' }, rect(50.2340, 14.3100, 0.0001, 0.0001)), // podzemní → vynechat
  way(107, { building: 'yes' }, rect(50.0870, 14.4200, 0.0001, 0.0001)), // ve městě → vynechat
  way(108, { building: 'yes' }, rect(50.1000, 14.2400, 0.0001, 0.0001)), // v areálu letiště → vynechat
  { type: 'relation', id: 201, tags: { building: 'school', type: 'multipolygon' }, members: [
    { type: 'way', role: 'outer', geometry: rect(50.0600, 14.2000, 0.0004, 0.0006).map(([a, b]) => g(a, b)) },
    { type: 'way', role: 'inner', geometry: rect(50.0601, 14.2001, 0.0002, 0.0004).map(([a, b]) => g(a, b)) },
  ] },
];
writeFileSync(path.join(DIR, 'region', 'osm-buildings.json'), JSON.stringify({ elements: buildings }));
writeFileSync(path.join(DIR, 'region', 'osm-buildings-meta.json'), JSON.stringify({ region: REGION, fetched: '2026-12-01T00:00:00.000Z', count: buildings.length, source: 'fixture' }, null, 2));

// krajinný pokryv: 60 × 50 px přes okolí (pruhy lesa, pole, zástavba kolem středu, voda)
const W = 60, H = 50, lon0 = REGION.west - 0.01, lat0 = REGION.north + 0.01;
const dLon = (REGION.east - REGION.west + 0.02) / W, dLat = -(REGION.north - REGION.south + 0.02) / H;
const wc = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const cx = x - W / 2, cy = y - H / 2;
  wc[y * W + x] = Math.hypot(cx, cy) < 8 ? 50 : x === 40 ? 80 : (x + y) % 7 === 0 ? 10 : 40;
}
writeFileSync(path.join(DIR, 'region', 'worldcover.bin'), wc);
writeFileSync(path.join(DIR, 'region', 'worldcover.json'), JSON.stringify({ source: 'fixture', width: W, height: H, lon0, lat0, dLon, dLat, license: 'CC BY 4.0' }, null, 2));

// DEM: 80 × 70 buněk ve stupních, výška 300 m + sklon k jihu + kopec u Řípu (sever)
const NC = 80, NR = 70, xll = REGION.west - 0.05, yll = REGION.south - 0.05, cs = (REGION.east - REGION.west + 0.1) / NC;
const rows = [];
for (let r = 0; r < NR; r++) {
  const lat = yll + (NR - r - 0.5) * cs;
  const row = [];
  for (let c = 0; c < NC; c++) {
    const lon = xll + (c + 0.5) * cs;
    const hill = 80 * Math.exp(-((lat - 50.24) ** 2 + (lon - 14.3) ** 2) / 0.0004);
    row.push((300 - (lat - 50) * 400 + hill).toFixed(1));
  }
  rows.push(row.join(' '));
}
writeFileSync(path.join(DIR, 'dem.asc'), `ncols ${NC}\nnrows ${NR}\nxllcorner ${xll}\nyllcorner ${yll}\ncellsize ${cs}\n${rows.join('\n')}\n`);

// městský terén (rovina 20 m nad hladinou 185,2 m n. m.)
const cnx = 62, cnz = 58;
writeFileSync(path.join(DIR, 'terrain.bin'), encodeTerrain({ x0: -6000, z0: -5500, cell: 200, nx: cnx, nz: cnz, waterLevelAsl: 185.2, heights: new Float32Array(cnx * cnz).fill(20) }));
console.log('fixture okolí hotový');
