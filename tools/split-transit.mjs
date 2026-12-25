#!/usr/bin/env node
// Použití: node tools/split-transit.mjs <původní transit.json> <world/base.bin> <výstupní adresář>
// Převod smíšeného exportu před #221. Bázový soubor musí být ze stejného OSM snímku.
import fs from 'node:fs';
import { decodeBase } from '../src/data/worldCodec.mjs';
import { ferryGeometry, ferrySchedule, osmEntrances, writeTransitFiles } from './lib/transit-files.mjs';

const [input, worldBase, out] = process.argv.slice(2);
if (!input || !worldBase || !out) {
  console.error('Použití: node tools/split-transit.mjs <původní transit.json> <world/base.bin> <výstupní adresář>');
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(input, 'utf8'));
const nodes = decodeBase(fs.readFileSync(worldBase)).subwayEntrances;
const groups = osmEntrances(data.metroStations, nodes);
const osm = { rail: [], metro: [], ferries: [] };
for (const station of data.metroStations) {
  const { id, entrances } = station;
  // Starý generátor nikdy nemíchal zdroje u jedné stanice. OSM je jen přesná shoda
  // celé skupiny, včetně pořadí a názvů, s výstupem tehdejšího algoritmu náhrady.
  if (entrances.length && JSON.stringify(entrances) === JSON.stringify(groups.get(id))) {
    osm.metro.push({ id, entrances });
    station.entrances = [];
  }
}
const schedules = [];
data.routes = data.routes.filter((route) => {
  if (route.mode === 'rail') {
    for (const v of route.variants) {
      const { tunnels, railOff } = v;
      if (tunnels || railOff) osm.rail.push({ id: route.id, dir: v.dir, ...(tunnels ? { tunnels } : {}), ...(railOff ? { railOff } : {}) });
      delete v.tunnels;
      delete v.railOff;
    }
  }
  if (route.mode !== 'ferry') return true;
  const { id, synthetic, short, long, variants, season, hours } = route;
  if (hours) schedules.push(ferrySchedule(id, season, hours, synthetic ? { short, long, headwaySec: variants[0].headwaySec, pierNames: variants[0].stops.map(s => s.name) } : undefined));
  if (route.synthetic) {
    osm.ferries.push(ferryGeometry(route));
    return false;
  }
  delete route.season;
  delete route.hours;
  return true;
});
writeTransitFiles(out, data, osm, schedules);
console.log(`Náhradní vstupy z OSM: ${osm.metro.length} stanic`);
