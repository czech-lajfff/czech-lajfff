// Jediný doplňkový dotaz ke snímku světa; build-world.mjs žádnou síť nepoužívá.
// Použití: node tools/fetch-osm-addr.mjs [--out=data-raw/osm-addr.json] [--bbox=S,W,N,E] [--endpoint=https://server/api/interpreter]
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BBOX } from './lib/proj.mjs';
import { completeResult } from './lib/overpass.mjs';

const opt = (k) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
const out = opt('out') ?? 'data-raw/osm-addr.json';
const box = opt('bbox')?.split(',').map(Number) ?? [BBOX.south, BBOX.west, BBOX.north, BBOX.east];
const [south, west, north, east] = box;
if (box.length !== 4 || !box.every(Number.isFinite) || !(south < north && west < east)) {
  throw new Error('Neplatný výřez --bbox=S,W,N,E.');
}
const bbox = box.join(',');
const keys = ['addr:conscriptionnumber', 'addr:streetnumber', 'addr:housenumber', 'addr:street', 'addr:place', 'entrance'];
const date = '2026-12-01T00:00:00Z';
const selects = keys.slice(0, 3).map(k => `node["${k}"](${bbox});`).join('');
const query = `[out:json][timeout:120][date:"${date}"];(${selects}node["entrance"]["entrance"!="no"](${bbox}););out body;`;
let elements;
const endpoint = opt('endpoint');
const endpoints = endpoint ? [endpoint] : ['https://overpass-api.de', 'https://overpass.private.coffee', 'https://overpass.kumi.systems']
  .map(host => host + '/api/interpreter');
for (const target of endpoints) {
  try {
    const url = new URL(target);
    url.searchParams.set('data', query);
    const res = await fetch(url, {
      signal: AbortSignal.timeout(135_000),
      headers: { 'User-Agent': 'prague-life-osm-addr/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    elements = completeResult(await res.json()).elements;
    break;
  } catch (e) { console.warn(target + ': ' + e.message); }
}
if (!elements?.length) throw new Error('Doplňková adresní data se nepodařilo stáhnout.');
const nodes = elements.sort((a, b) => a.id - b.id).map(({ type, id, lat, lon, tags }) => ({
  type, id, lat, lon, tags: Object.fromEntries(keys.filter(k => tags?.[k] != null).map(k => [k, tags[k]])),
}));
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ snapshot: date, elements: nodes }));
console.log(`[osm-addr] ${nodes.length} uzlů (adresy a vchody)`);
