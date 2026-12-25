// Vygeneruje malý syntetický vstup pipeline (OSM výřez, DEM jako ESRI ASCII grid, výřez GTFS) pro unit test
// tests/unit/pipeline.test.ts. Data jsou smyšlená (tvary inspirované okolím Karlova mostu), ne kopie OSM.
// Použití: node tests/fixtures/pipeline/make-fixture.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wgsToKrovak } from '../../../tools/fetch-dem.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const BBOX = [50.085, 14.408, 50.089, 14.418]; // S, W, N, E
const pt = (lat, lon) => ({ lat, lon });
const box = (lat, lon, dLat, dLon) => [pt(lat, lon), pt(lat, lon + dLon), pt(lat + dLat, lon + dLon), pt(lat + dLat, lon), pt(lat, lon)];
let nid = 1;
const way = (tags, geometry) => ({ type: 'way', id: 1000 + nid++, tags, geometry });
const elements = [
  // budovy východně od řeky
  way({ building: 'apartments', brand: 'Značka (test)', name: 'Podnik (test)', 'addr:street': 'Testovací', 'addr:housenumber': '12/3a', 'building:levels': '5', 'roof:shape': 'hipped' }, box(50.0868, 14.4145, 0.0003, 0.0004)),
  way({ building: 'yes', height: '18', 'building:colour': 'sand' }, box(50.0868, 14.4152, 0.0003, 0.0004)),
  way({ building: 'church', name: 'Kostel (test)' }, box(50.0874, 14.4146, 0.0004, 0.0006)),
  way({ building: 'yes', 'building:levels': '4' }, box(50.0880, 14.4160, 0.0003, 0.0005)),
  // divadlo s částmi: jméno obrysu se přenese na část (jako u Nové scény)
  way({ building: 'yes', amenity: 'theatre', name: 'Věž (test)' }, box(50.0860, 14.4160, 0.0003, 0.0003)),
  way({ 'building:part': 'yes', height: '40', 'roof:shape': 'pyramidal' }, box(50.08605, 14.41605, 0.0002, 0.0002)),
  // řeka (pás vody) a park
  way({ natural: 'water', name: 'Vltava' }, box(50.0845, 14.4105, 0.0050, 0.0022)),
  way({ leisure: 'park', name: 'Park (test)' }, box(50.0852, 14.4085, 0.0012, 0.0015)),
  // silnice: most přes řeku, ulice, chodník, průchod budovou
  way({ highway: 'pedestrian', bridge: 'yes', name: 'Karlův most', layer: '1' }, [pt(50.0865, 14.4092), pt(50.0865, 14.4140)]),
  way({ highway: 'residential', name: 'Testovací' }, [pt(50.0866, 14.4140), pt(50.0866, 14.4175), pt(50.0876, 14.4175), pt(50.0885, 14.4175)]),
  // silniční graf: hlavní ulice se semaforem a přechodem, jednosměrka (tools/build-roads.mjs)
  way({ highway: 'secondary', name: 'Hlavní (test)', lanes: '2', maxspeed: '50', surface: 'asphalt' }, [pt(50.0876, 14.4140), pt(50.0876, 14.4150), pt(50.0876, 14.4160), pt(50.0876, 14.4175)]),
  way({ highway: 'residential', name: 'Jednosměrná (test)', oneway: 'yes', surface: 'sett' }, [pt(50.0876, 14.4160), pt(50.0885, 14.4160), pt(50.0885, 14.4175)]),
  way({ highway: 'footway' }, [pt(50.0872, 14.4140), pt(50.0872, 14.4170)]),
  way({ highway: 'footway', tunnel: 'building_passage' }, [pt(50.08695, 14.4144), pt(50.08695, 14.4150)]),
  way({ railway: 'tram' }, [pt(50.0878, 14.4130), pt(50.0878, 14.4178)]),
  // železnice: na západě po povrchu, na východě v tunelu (build-transit z nich určí úseky v tunelu)
  way({ railway: 'rail' }, [pt(50.08848, 14.4085), pt(50.08848, 14.4140)]),
  way({ railway: 'rail', tunnel: 'yes', layer: '-1' }, [pt(50.08848, 14.4140), pt(50.08848, 14.4185)]),
];
// budova se dvorem (multipolygon)
elements.push({
  type: 'relation', id: 9001, tags: { type: 'multipolygon', building: 'yes', 'addr:street': 'Hlavní', 'addr:housenumber': '5', 'building:levels': '5' },
  members: [
    { type: 'way', ref: 1, role: 'outer', geometry: box(50.0882, 14.4140, 0.0005, 0.0009) },
    { type: 'way', ref: 2, role: 'inner', geometry: box(50.08835, 14.41425, 0.0002, 0.0004) },
  ],
});
// body: komerční POI (jméno se nesmí exportovat), muzeum, vyhlídka, stromy, vstup do metra
const node = (tags, lat, lon) => ({ type: 'node', id: 5000 + nid++, lat, lon, tags });
elements.push(
  node({ shop: 'supermarket', name: 'Značka (test)' }, 50.08685, 14.41470),
  node({ tourism: 'museum', 'operator:type': 'public', name: 'Muzeum (test)' }, 50.08760, 14.41480),
  node({ tourism: 'viewpoint' }, 50.08650, 14.41100),
  node({ natural: 'tree' }, 50.08700, 14.41600),
  node({ natural: 'tree' }, 50.08710, 14.41620),
  node({ railway: 'subway_entrance', name: 'Vstup (test)' }, 50.08840, 14.41720),
  node({ highway: 'traffic_signals' }, 50.0876, 14.4175),
  node({ highway: 'crossing', crossing: 'zebra' }, 50.0876, 14.4150),
);
// jez napříč řekou (úseky hladiny, #31); přidaný na konec, aby se neposunula id ostatních prvků
const WEIR_LAT = 0.0013 + 50.0845;
const weir = way({ waterway: 'weir', name: 'Jez (test)' }, [pt(WEIR_LAT, 14.4100), pt(WEIR_LAT, 14.4132)]);
elements.push(weir);
// dům s tělem bez roof:shape (0–20 m) a střechou jako částí bez min_height (32 m, #90, U Kamenného zvonu): střecha
// se zvedne na tělo a tělo dostane plochou střechu; přidaný na konec, aby se neposunula id ostatních prvků
elements.push(
  way({ building: 'yes', name: 'Dům (test)' }, box(50.0862, 14.4166, 0.0003, 0.0004)),
  way({ 'building:part': 'yes', height: '20', 'building:colour': 'sand' }, box(50.0862, 14.4166, 0.0003, 0.0004)),
  way({ 'building:part': 'yes', height: '32', 'roof:height': '12', 'roof:shape': 'hipped' }, box(50.08625, 14.41665, 0.0002, 0.0003)),
);
// #100: roh se shlukem drobných bodů (po 0,2 m na obou stranách, jako relation 86353) zjednodušení nesmí ukousnout;
// obrys, který část pokrývá jen zpředu (U Kamenného zvonu), zůstane jako zadní křídlo (zbytek obrysu)
const dLat = 0.0000018, dLon = 0.0000028; // ~0,2 m
/** obrys z rohů [lat, lon]; rohy s indexem v `cluster` mají navíc body 0,2 m před a za sebou */
const cornered = (corners, cluster) => {
  const out = [];
  corners.forEach(([la, lo], i) => {
    if (!cluster.includes(i)) { out.push(pt(la, lo)); return; }
    const step = ([a, b], [c, d]) => [Math.sign(c - a) * dLat, Math.sign(d - b) * dLon];
    const [pa, po] = step([la, lo], corners[(i - 1 + corners.length) % corners.length]);
    const [na, no] = step([la, lo], corners[(i + 1) % corners.length]);
    out.push(pt(la + pa, lo + po), pt(la, lo), pt(la + na, lo + no));
  });
  return [...out, out[0]];
};
// půdorys L (36 × 22 m, výřez 18 × 11 m) se shluky bodů ve dvou vnějších rozích
const L = [[50.0886, 14.4152], [50.0886, 14.4157], [50.0887, 14.4157], [50.0887, 14.41545], [50.0888, 14.41545], [50.0888, 14.4152]];
elements.push(
  way({ building: 'yes', 'building:levels': '3', name: 'Roh (test)' }, cornered(L, [1, 5])),
  way({ building: 'yes', 'building:levels': '3', name: 'Křídlo (test)' }, box(50.0853, 14.4150, 0.0003, 0.0003)),
  way({ 'building:part': 'yes', height: '20', 'building:colour': 'white', shop: 'books' }, box(50.0853, 14.4150, 0.00012, 0.0003)),
);
// kavárna se zahrádkou v domě u pěší cesty (lat 50.0872), zahrádka podél severní fasády (lat 50.0871); na konci,
// aby se neposunula id
elements.push(node({ amenity: 'cafe', outdoor_seating: 'yes' }, 50.08695, 14.4154));
// Dva různé obchody ve stejné budově (stejná souřadnice, různá OSM id).
elements.push(node({ shop: 'books' }, 50.08685, 14.41470));
elements.push(elements.at(-1)); // opakování téhož uzlu na překryvu stažených dlaždic
// Povrchy #211: multipolygon kolejiště s dírou, hřiště podle surface, garáž není povrchové stání.
elements.push({
  type: 'relation', id: 9201, tags: { type: 'multipolygon', landuse: 'railway' }, members: [
    { type: 'way', ref: 9202, role: 'outer', geometry: box(50.0861, 14.416, 0.0007, 0.0006) },
    { type: 'way', ref: 9203, role: 'inner', geometry: box(50.0863, 14.4162, 0.0001, 0.0001) },
  ],
});
for (const [i, tags] of [
  { leisure: 'pitch', surface: 'clay' }, { leisure: 'pitch', surface: 'artificial_turf' },
  { leisure: 'pitch', surface: 'grass' }, { leisure: 'pitch', surface: 'asphalt' },
  { landuse: 'allotments' }, { landuse: 'brownfield' }, { landuse: 'construction' }, { landuse: 'industrial' },
  { amenity: 'parking', parking: 'surface' }, { amenity: 'parking', parking: 'underground' }, { amenity: 'grave_yard' },
].entries()) elements.push(way(tags, box(50.0861 + i * 0.00014, 14.4161, 0.00010, 0.00013)));
elements.push(node({ amenity: 'theatre', 'operator:type': 'public', shop: 'tickets', name: 'Podnik (test)' }, 50.08760, 14.41485));
writeFileSync(path.join(DIR, 'osm.json'), JSON.stringify({ elements }, null, 0));
// zeleň (tools/fetch-osm-green.mjs): stromořadí přes vozovku, živý plot, záhon a keř; vlastní id, ostatní prvky se neposunou
writeFileSync(path.join(DIR, 'osm-green.json'), JSON.stringify({ elements: [
  { type: 'way', id: 8001, tags: { natural: 'tree_row', genus: 'Platanus' }, geometry: [pt(50.0878, 14.4165), pt(50.0874, 14.4165)] },
  { type: 'way', id: 8002, tags: { barrier: 'hedge', height: '1.5', leaf_cycle: 'evergreen' }, geometry: [pt(50.0855, 14.4087), pt(50.0855, 14.4092)] },
  { type: 'way', id: 8003, tags: { landuse: 'flowerbed' }, geometry: box(50.0858, 14.4090, 0.0001, 0.0001) },
  { type: 'node', id: 8004, lat: 50.0859, lon: 14.4095, tags: { natural: 'shrub' } },
] }));
// náměstí z relací a mobiliář (tools/fetch-osm-street.mjs): hranice náměstí ze dvou polovin obrysu (plaza), pěší plocha
// jako multipolygon (square), mobiliář a zastávky u ulice Testovací: přístřešek s lavičkou uvnitř (lavička se vynechá)
// a zastávka s přístřeškem bez samostatného uzlu přístřešku
{
  const sq = box(50.0860, 14.4098, 0.0004, 0.0006);
  writeFileSync(path.join(DIR, 'osm-street.json'), JSON.stringify({ elements: [
    { type: 'relation', id: 9001, tags: { place: 'square', type: 'multipolygon', name: 'Náměstí (test)' }, members: [
      { type: 'way', ref: 9101, role: 'outer', geometry: sq.slice(0, 3) },
      { type: 'way', ref: 9102, role: 'outer', geometry: sq.slice(2) },
    ] },
    { type: 'relation', id: 9002, tags: { highway: 'pedestrian', area: 'yes', type: 'multipolygon' }, members: [
      { type: 'way', ref: 9103, role: 'outer', geometry: box(50.0861, 14.4099, 0.0002, 0.0003) },
    ] },
    { type: 'way', id: 9011, tags: { leisure: 'dog_park' }, geometry: sq },
    { type: 'node', id: 9012, lat: 50.0862, lon: 14.4103, tags: { amenity: 'waste_basket', vending: 'excrement_bags' } },
    { type: 'node', id: 9013, lat: 50.0862, lon: 14.4104, tags: { leisure: 'dog_park' } },
    { type: 'node', id: 9003, lat: 50.0862, lon: 14.4100, tags: { amenity: 'bench' } },
    { type: 'node', id: 9004, lat: 50.08615, lon: 14.41005, tags: { barrier: 'bollard' } },
    { type: 'node', id: 9005, lat: 50.08625, lon: 14.4101, tags: { advertising: 'column' } },
    { type: 'node', id: 9006, lat: 50.0862, lon: 14.4102, tags: { amenity: 'bicycle_parking', bicycle_parking: 'shed' } },
    { type: 'node', id: 9007, lat: 50.08612, lon: 14.41015, tags: { amenity: 'bench', direction: '90' } },
    { type: 'node', id: 9008, lat: 50.08672, lon: 14.4155, tags: { amenity: 'shelter', shelter_type: 'public_transport' } },
    { type: 'node', id: 9009, lat: 50.086722, lon: 14.41551, tags: { amenity: 'bench' } },
    { type: 'node', id: 9010, lat: 50.08668, lon: 14.4161, tags: { highway: 'bus_stop', public_transport: 'platform', bus: 'yes', shelter: 'yes', bench: 'yes' } },
  ] }));
}
// katalog úseků pro build-terrain --river (jako tools/data/vltava.json): jih nad jezem, sever = datum
writeFileSync(path.join(DIR, 'river.json'), JSON.stringify({
  note: 'Syntetický katalog úseků řeky pro tests/unit/pipeline.test.ts.',
  pools: [
    { id: 'jih', name: 'nad jezem (test)', seeds: [[50.0850, 14.4116]] },
    { id: 'sever', name: 'pod jezem (test)', datum: true, seeds: [[50.0885, 14.4116]] },
  ],
  cuts: [{ name: 'Jez (test)', kind: 'weir', up: 'jih', down: 'sever', osm: [weir.id], head: 1.4 }],
}, null, 2) + '\n');
writeFileSync(path.join(DIR, 'osm-meta.json'), JSON.stringify({ bbox: BBOX, fetched: '2026-12-01T00:00:00.000Z', count: elements.length, source: 'syntetická data pro test' }, null, 2));

// DEM: ESRI ASCII grid v EPSG:5514, buňka 20 m, mírný svah k severu + pahorek na západě
let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
for (const [la, lo] of [[BBOX[0], BBOX[1]], [BBOX[0], BBOX[3]], [BBOX[2], BBOX[1]], [BBOX[2], BBOX[3]]]) {
  const [e, n] = wgsToKrovak(la, lo);
  xmin = Math.min(xmin, e); xmax = Math.max(xmax, e); ymin = Math.min(ymin, n); ymax = Math.max(ymax, n);
}
const C = 20, M = 600;
// obdélník řeky a jez v S-JTSK (stejné jako vodní plocha a jez výše)
const rc = [wgsToKrovak(50.0845, 14.4105), wgsToKrovak(50.0895, 14.4127)];
const RIVER_E = [Math.min(rc[0][0], rc[1][0]), Math.max(rc[0][0], rc[1][0])];
const RIVER_N = [Math.min(rc[0][1], rc[1][1]), Math.max(rc[0][1], rc[1][1])];
const WEIR_N = wgsToKrovak(WEIR_LAT, 14.4116)[1];
xmin = Math.floor((xmin - M) / C) * C; ymin = Math.floor((ymin - M) / C) * C;
const ncols = Math.ceil((xmax + M - xmin) / C), nrows = Math.ceil((ymax + M - ymin) / C);
const lines = [`ncols ${ncols}`, `nrows ${nrows}`, `xllcorner ${xmin}`, `yllcorner ${ymin}`, `cellsize ${C}`, 'NODATA_value -9999'];
for (let r = 0; r < nrows; r++) {
  const row = [];
  const n = ymin + (nrows - r - 0.5) * C;
  for (let c = 0; c < ncols; c++) {
    const e = xmin + (c + 0.5) * C;
    const hill = 40 * Math.exp(-(((e - (xmin + 300)) ** 2 + (n - (ymin + nrows * C / 2)) ** 2) / 250 ** 2));
    // hladina řeky: nad jezem 190,9 m, pod ním 189,5 m (DMR 5G má vodní plochy zarovnané)
    const inRiver = e >= RIVER_E[0] && e <= RIVER_E[1] && n >= RIVER_N[0] && n <= RIVER_N[1];
    row.push((inRiver ? (n < WEIR_N ? 190.9 : 189.5) : 190 + (n - ymin) * 0.004 + hill).toFixed(1));
  }
  lines.push(row.join(' '));
}
writeFileSync(path.join(DIR, 'dem.asc'), lines.join('\n') + '\n');

// GTFS: tramvaj (2 směry, 3 zastávky) a metro (2 stanice, vstup u jedné z GTFS, u druhé z OSM)
const G = path.join(DIR, 'gtfs');
mkdirSync(G, { recursive: true });
const csv = (name, rows) => writeFileSync(path.join(G, name), rows.map((r) => r.join(',')).join('\n') + '\n');
csv('agency.txt', [['agency_id', 'agency_name', 'agency_url', 'agency_timezone'], ['T', 'Test', 'https://example.org', 'Europe/Prague']]);
csv('feed_info.txt', [['feed_publisher_name', 'feed_publisher_url', 'feed_lang', 'feed_start_date', 'feed_end_date', 'feed_version'], ['Test', 'https://example.org', 'cs', '20261130', '20261213', 'test-1']]);
csv('calendar.txt', [['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'], ['WD', 1, 1, 1, 1, 1, 0, 0, '20261130', '20261213']]);
csv('routes.txt', [['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color', 'is_night'],
  ['L17', 'T', '17', 'Testovací tramvaj', 0, '7A0603', 'FFFFFF', 0], ['L991', 'T', 'A', 'Testovací metro', 1, '00A562', 'FFFFFF', 0],
  ['L97', 'T', '97', 'Testovací noční tramvaj', 0, '7A0603', 'FFFFFF', 1], ['L1007', 'T', 'S7', 'Testovací vlak', 2, '251E62', 'FFFFFF', 0],
  ['L1999', 'T', 'Ex1', 'Dálkový vlak (vynechá se)', 2, '000000', 'FFFFFF', 0]]);
csv('stops.txt', [
  ['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station'],
  ['T1', 'Západ', '50.08700', '14.40950', 0, ''], ['T2', 'Most', '50.08700', '14.41350', 0, ''], ['T3', 'Východ', '50.08700', '14.41700', 0, ''],
  ['S1', 'Staroměstská (test)', '50.08840', '14.41660', 1, ''], ['S1P', 'Staroměstská (test)', '50.08840', '14.41660', 0, 'S1'], ['S1E', 'Vstup S1', '50.08820', '14.41620', 2, 'S1'],
  ['S2', 'Čapí (test)', '50.08580', '14.40920', 1, ''], ['S2P', 'Čapí (test)', '50.08580', '14.40920', 0, 'S2'],
  ['RS1', 'Nádraží Západ (test)', '50.08850', '14.40950', 1, ''], ['RS1P', 'Nádraží Západ (test)', '50.08850', '14.40950', 0, 'RS1'],
  ['RT', 'Odb Test', '50.08850', '14.41300', 0, ''],
  ['RS2', 'Nádraží Východ (test)', '50.08850', '14.41750', 1, ''], ['RS2P', 'Nádraží Východ (test)', '50.08850', '14.41750', 0, 'RS2'],
]);
const shapeRows = [['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence']];
const tramPts = [[50.087, 14.4070], [50.087, 14.4110], [50.087, 14.4150], [50.087, 14.4190]];
tramPts.forEach(([la, lo], i) => shapeRows.push(['SH17A', la, lo, i + 1]));
[...tramPts].reverse().forEach(([la, lo], i) => shapeRows.push(['SH17B', la, lo, i + 1]));
const metroPts = [[50.0884, 14.4166], [50.0870, 14.4130], [50.0858, 14.4092]];
metroPts.forEach(([la, lo], i) => shapeRows.push(['SHA', la, lo, i + 1]));
const railPts = [[50.0885, 14.4070], [50.0885, 14.4130], [50.0885, 14.4190]];
railPts.forEach(([la, lo], i) => shapeRows.push(['SHS7', la, lo, i + 1]));
csv('shapes.txt', shapeRows);
const trips = [['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id', 'shape_id']];
const st = [['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence', 'pickup_type', 'drop_off_type']];
const hhmm = (s) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:00`;
for (let k = 0; k < 6; k++) {
  const t = 10 * 3600 + k * 600;
  trips.push(['L17', 'WD', `T17A${k}`, 'Východ', 0, 'SH17A'], ['L17', 'WD', `T17B${k}`, 'Západ', 1, 'SH17B']);
  ['T1', 'T2', 'T3'].forEach((s, i) => st.push([`T17A${k}`, hhmm(t + i * 120), hhmm(t + i * 120), s, i + 1, 0, 0]));
  ['T3', 'T2', 'T1'].forEach((s, i) => st.push([`T17B${k}`, hhmm(t + i * 120), hhmm(t + i * 120), s, i + 1, 0, 0]));
  trips.push(['L991', 'WD', `TA${k}`, 'Čapí', 0, 'SHA']);
  ['S1P', 'S2P'].forEach((s, i) => st.push([`TA${k}`, hhmm(t + i * 90), hhmm(t + i * 90), s, i + 1, 0, 0]));
}
// noční tramvaj po půlnoci (časy dne služby > 24:00), vlak S7 přes technický bod (bez nástupu a výstupu)
for (let k = 0; k < 4; k++) {
  const t = 24 * 3600 + 10 * 60 + k * 1800;
  trips.push(['L97', 'WD', `T97A${k}`, 'Východ', 0, 'SH17A']);
  ['T1', 'T2', 'T3'].forEach((s, i) => st.push([`T97A${k}`, hhmm(t + i * 120), hhmm(t + i * 120), s, i + 1, 0, 0]));
}
for (let k = 0; k < 3; k++) {
  const t = 8 * 3600 + k * 1800;
  trips.push(['L1007', 'WD', `S7A${k}`, 'Beroun', 0, 'SHS7'], ['L1999', 'WD', `EX${k}`, 'Daleko', 0, 'SHS7']);
  [['RS1P', 0, 0], ['RT', 1, 1], ['RS2P', 0, 0]].forEach(([s, pu, dr], i) => {
    st.push([`S7A${k}`, hhmm(t + i * 150), hhmm(t + i * 150), s, i + 1, pu, dr]);
    st.push([`EX${k}`, hhmm(t + i * 150), hhmm(t + i * 150), s, i + 1, pu, dr]);
  });
}
csv('trips.txt', trips);
csv('stop_times.txt', st);
// sezónní přívoz z rozpisu (feed ho nemá) a celoroční mimo výřez
writeFileSync(path.join(DIR, 'ferries.json'), JSON.stringify({
  note: 'syntetický rozpis pro test',
  ferries: [
    { short: 'P9', long: 'Levý břeh – Pravý břeh', season: { from: '04-01', to: '10-31' }, hours: { weekday: [28800, 72000], weekend: [32400, 72000] }, headwayMin: 30,
      pierNames: ['Levý břeh', 'Pravý břeh'] },
    { short: 'P8', long: 'Mimo výřez', season: null, hours: { weekday: [28800, 72000], weekend: [28800, 72000] }, headwayMin: 15,
      pierNames: ['Daleko A', 'Daleko B'] },
  ],
}, null, 2) + '\n');
writeFileSync(path.join(DIR, 'ferry-piers.json'), JSON.stringify({
  note: 'Syntetické polohy pro test.',
  routes: {
    P9: { piers: [{ lat: 50.0858, lon: 14.4102 }, { lat: 50.0858, lon: 14.4129 }], via: [[], [{ lat: 50.0860, lon: 14.4115 }]] },
    P8: { piers: [{ lat: 50.0, lon: 14.3 }, { lat: 50.0, lon: 14.31 }] },
  },
}, null, 2) + '\n');
console.log(`fixture: ${elements.length} OSM elementů, DEM ${ncols}×${nrows}, GTFS ${trips.length - 1} spojů`);
