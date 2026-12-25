// Hřiště z OSM, na kterých jde hrát malá kopaná a nohejbal: src/data/ballPitches.json.
// Kopaná: access=yes/public/permissive, nebo hřiště bez omezení ležící v parku či rekreační ploše.
// Nohejbal: kurty se sport=futnet bez zapsaného omezení (samy OSM vstup neuvádějí). Soukromá, klubová a zavřená vynechává.
// node tools/build-ball-pitches.mjs [data-raw/osm.json]
import { readFile, writeFile } from 'node:fs/promises';

const input = process.argv[2] ?? 'data-raw/osm.json';
const meta = JSON.parse(await readFile(input.replace(/\.json$/, '-meta.json'), 'utf8'));
const { elements } = JSON.parse(await readFile(input, 'utf8'));
const OPEN = new Set(['yes', 'public', 'permissive']);
const rings = (e) => e.geometry ? [e.geometry] : (e.members ?? []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry);
const inside = (p, rs) => {
  let c = false;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i].lat > p.lat) !== (r[j].lat > p.lat) && p.lon < (r[j].lon - r[i].lon) * (p.lat - r[i].lat) / (r[j].lat - r[i].lat) + r[i].lon) c = !c;
  return c;
};
const green = elements.filter((e) => (e.tags?.leisure === 'park' || e.tags?.landuse === 'recreation_ground') && !e.tags.building && !e.tags.access).map(rings);
const football = [], futnet = [];
for (const e of elements) {
  const t = e.tags;
  if (t?.leisure !== 'pitch' || !e.bounds || !t.sport) continue;
  const sports = t.sport.split(/[;,]/).map((s) => s.trim()), b = e.bounds, access = t.access;
  if (access && !OPEN.has(access)) continue;
  if (Math.hypot((b.maxlat - b.minlat) * 111200, (b.maxlon - b.minlon) * 71400) > 75) continue;
  const mid = { lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 };
  if (sports.includes('futnet')) futnet.push(e.id);
  else if (sports.some((s) => s === 'soccer' || s === 'futsal') && (access || green.some((g) => inside(mid, g)))) football.push(e.id);
}
const list = (a) => [...new Set(a)].sort((x, y) => x - y);
await writeFile('src/data/ballPitches.json', JSON.stringify({ source: '© OpenStreetMap contributors, ODbL 1.0', snapshot: meta.fetched.slice(0, 10), football: list(football), futnet: list(futnet) }, null, 1) + '\n');
console.log(`[ball-pitches] kopaná ${football.length}, nohejbal ${futnet.length}`);
