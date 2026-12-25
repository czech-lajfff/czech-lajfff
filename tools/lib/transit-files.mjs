// Formát výstupů sdílí sestavení z feedu i jednorázový převod.
import fs from 'node:fs';
import path from 'node:path';
import { round1 } from './proj.mjs';

const MODE_ORDER = { metro: 0, tram: 1, funicular: 2, ferry: 3, trolleybus: 4, bus: 5, rail: 6 };
// UTF-8 řadí platné řetězce podle kódových bodů bez závislosti na ICU.
export const compareText = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
export const compareRoute = (a, b) => MODE_ORDER[a.mode] - MODE_ORDER[b.mode] || compareText(a.short, b.short);
export const compareDeparture = (a, b) => a[0] - b[0] || compareText(a[1], b[1]) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);

/** Upřesnění vstupu metra ve feedu PID i v OSM občas jmenuje obchodní řetězec; ten do vydaných dat nepatří. */
const RETAIL = /(?<!\p{L})(albert|billa|globus|kaufland|lidl|penny|tesco)(?!\p{L})/iu;
export const entranceName = (name) => name && !RETAIL.test(name) ? { name } : {};

export function osmEntrances(stations, nodes) {
  const groups = new Map();
  for (const e of nodes) {
    let best = null, bd = 350;
    for (const st of stations) {
      const d = Math.hypot(st.x - e.x, st.z - e.z);
      if (d < bd) { bd = d; best = st; }
    }
    if (!best) continue;
    if (!groups.has(best.id)) groups.set(best.id, []);
    groups.get(best.id).push({ x: round1(e.x), z: round1(e.z), ...entranceName(e.name) });
  }
  return groups;
}

export function ferryGeometry(route) {
  return { id: route.id, variants: route.variants.map(({ dir, shape, length, stops, runSec }) => ({
    dir, shape, length, stops: stops.map(({ s, x, z, t }) => ({ s, x, z, t })), runSec,
  })) };
}

export function ferrySchedule(id, season, hours, synthetic) {
  return { id, ...(season ? { season } : {}), hours, ...synthetic };
}

export function writeTransitFiles(out, data, osm, ferries) {
  // Seřazení je také součástí migrace: starý publikovaný snapshot ještě používal localeCompare.
  data.routes.sort(compareRoute);
  data.metroStations.sort((a, b) => compareText(a.name, b.name));
  data.railStations?.sort((a, b) => compareText(a.name, b.name));
  for (const station of data.railStations ?? []) {
    station.lines.sort(compareText);
    station.departures.sort(compareDeparture);
  }
  const header = { serviceDate: data.serviceDate, feedVersion: data.feedVersion };
  const outputs = {
    'transit.json': data,
    'transit-osm.json': {
      ...header,
      rail: osm.rail.sort((a, b) => compareText(a.id, b.id) || a.dir - b.dir),
      metro: osm.metro.sort((a, b) => compareText(a.id, b.id)),
      ferries: osm.ferries.sort((a, b) => compareText(a.id, b.id)),
    },
    'transit-ferries.json': { ...header, routes: ferries.sort((a, b) => compareText(a.id, b.id)) },
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [file, value] of Object.entries(outputs)) {
    const json = JSON.stringify(value);
    fs.writeFileSync(path.join(out, file), json);
    console.log(`zapsán ${file}: ${Buffer.byteLength(json)} B`);
  }
}
