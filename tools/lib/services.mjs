import { completeResult } from './overpass.mjs';
import { BBOX, toLocal } from './proj.mjs';

const kinds = ['hospital', 'ambulance', 'fire', 'police'];
const key = (e) => e.type + '/' + e.id;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const isDoor = (t) => t.emergency === 'emergency_ward_entrance' || ['yes', 'main', 'service', 'ambulance'].includes(t.entrance);
function classify(t) {
  if (t.emergency === 'emergency_ward_entrance' ||
    ((t.amenity === 'hospital' || t.healthcare === 'hospital') && t.emergency === 'yes')) return 'hospital';
  if (t.amenity === 'police') return 'police';
  const org = [t.operator, t.name, t.short_name].filter(Boolean).join(' ').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if ([t.emergency, t.amenity].includes('ambulance_station') &&
      /(?:zzs|zdravotnicka zachranna sluzba)\s*(?:hmp|(?:hl\.?\s*m\.?|hlavniho mesta)\s*prah)/.test(org)) return 'ambulance';
  if (t.amenity === 'fire_station' &&
      /(?:hzs|hasicsky zachranny sbor)\s+(?:(?:hl\.?\s*m\.?|hlavniho mesta)\s*)?prah/.test(org)) return 'fire';
}

// Bodová služebna bývá uvnitř domu, nikoli přímo na uzlu vstupu.
// Dveře sousedního domu přes ulici nesmí zvítězit jen podle vzdálenosti.
function contains(ring, {lat, lon}) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > lat) !== (b.lat > lat) && lon < a.lon + (lat-a.lat)*(b.lon-a.lon)/(b.lat-a.lat)) inside = !inside;
  }
  return inside;
}

function coords(pair, id) {
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite) ||
      pair[0] < BBOX.south || pair[0] > BBOX.north || pair[1] < BBOX.west || pair[1] > BBOX.east)
    throw new Error('Bod mimo herní výřez: ' + id);
  return toLocal(...pair);
}

// Vstupní opravy: WGS84 [lat, lon]; road je vodítko pro projekci, nikdy hotový vjezd.
export function buildServices(raw, fixes, graph, warn = console.warn) {
  const elements = new Map(completeResult(raw).elements.map(e => [key(e), e]));
  const buildings = [...elements.values()].filter(e => e.type === 'way' && e.tags?.building && e.geometry?.length);
  const sites = [];
  for (const id of [...new Set([...elements.keys(), ...Object.keys(fixes)])].sort(cmp)) {
    const e = elements.get(id), f = fixes[id] ?? {};
    if (!e && !id.startsWith("manual/")) { warn(id + ": oprava bez prvku ve snímku."); continue; }
    if (f.skip) continue;
    const kind = f.kind ?? classify(e?.tags ?? {});
    if (!kind) continue;
    if (!kinds.includes(kind)) throw new Error('Neznámý druh: ' + id);
    const members = e?.type === 'relation' ? (e.members ?? []).filter(m => m.role !== 'inner') : [];
    const ways = e?.type === 'way' ? [e] : members.filter(m => m.type === 'way').map(m => elements.get('way/' + m.ref));
    if (e?.type === 'node') ways.push(...buildings.filter(w => w.nodes?.includes(e.id) || contains(w.geometry, e)));
    const nodes = [...ways.flatMap(w => w?.nodes ?? []), ...members.filter(m => m.type === 'node').map(m => m.ref)]
      .map(n => elements.get('node/' + n)).filter(n => n && isDoor(n.tags ?? {}));
    if (e?.type === 'node' && isDoor(e.tags ?? {})) nodes.push(e);
    const priority = n => n.tags.emergency === 'emergency_ward_entrance' ? 0 : n.tags.entrance === 'main' ? 1 : 2;
    const entry = nodes.sort((a,b) => priority(a) - priority(b) || a.id - b.id)[0];
    if (!entry && !f.door) { warn(id + ': chybí doložený vstup; doplňte opravu.'); continue; }
    const door = coords(f.door ?? [entry.lat, entry.lon], id);
    const [x,z] = f.road ? coords(f.road, id) : door;
    const pos = graph.nearest(x, z, 'car', 300);
    if (!pos) { warn(id + ': bez silničního napojení do 300 m.'); continue; }
    sites.push({ id, kind, door, doorSource: f.estimated ? "estimate" : f.door ? "manual" : "osm", drive: { edge: pos.edge, s: pos.s, x: pos.x, z: pos.z } });
  }
  // Urgentní vstup jako samostatný POI neopakujeme, pokud jej použila nemocnice.
  const areaDoors = new Set(sites.filter(p => p.kind === 'hospital' && !p.id.startsWith('node/')).map(p => p.door.join(',')));
  return { version: 1, sites: sites.filter(p => !(p.kind === 'hospital' && p.id.startsWith('node/') && areaDoors.has(p.door.join(',')))) };
}
