// npx vite-node tests/dev/underpass-lights.ts > src/data/underpassLights.json
// Podklady jsou stejné jako při sestavení města. OSM udává osvětlení cesty,
// nikoliv souřadnice jednotlivých stropních svítidel.
import { readFileSync } from 'node:fs';
import { cityLamps } from '../lib/cityLamps';
import { TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { cechApproaches } from '../../src/world/historicBridgeLayout';
import { streetTops } from '../../src/world/streetLevels';
import { rampApproach } from '../../src/world/strakonickaRamp';
import { upperWays } from '../../src/world/strakonicka';
import { lampFan } from '../../src/world/lampLight';

const tags = new Map<number, Record<string, string>>();
for (const e of JSON.parse(readFileSync('data-raw/osm.json', 'utf8')).elements) {
  if (e.type === 'way' && e.tags?.highway) tags.set(e.id, e.tags);
}

const { lamps, tiles } = cityLamps(), collision = lamps['collision'];
const { bridges, terrain } = collision;
const street = streetTops(terrain.data);
const seen = new Set<string>();
const lights: { x: number; z: number; h: number; fan: string; id: number }[] = [];
const allowed = new Set(['footway', 'cycleway', 'pedestrian', 'path', 'residential', 'living_street',
  'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'trunk', 'trunk_link', 'unclassified']);

function covered(x: number, z: number, id?: number) {
  const top = bridges.deckAt(x, z);
  if (top === null || terrain.isWater(x, z)) return false;
  // Nábřeží má nad terénem vlastní vozovku. Její lit=yes neplatí pro prostor pod ní.
  const ground = terrain.heightAt(x, z);
  const road = id === undefined ? ground : (cechApproaches.has(id) ? bridges.cech?.deckAt(x, z) : null)
    ?? street(id, x, z) ?? ground;
  if (Math.abs(road - ground) > 1) return false;
  const clearance = top - road;
  return clearance >= 2.3 && clearance <= 8;
}

function illuminate(id: number, points: [number, number][]) {
  if (points.length < 17) return;
  const tag = tags.get(id);
  if (tag?.lit !== 'yes' || !allowed.has(tag.highway) ||
      (tag.access && !['yes', 'public', 'permissive', 'designated'].includes(tag.access))) {
    console.error(id, points[points.length >> 1], tag?.highway, tag?.lit ?? '?', tag?.access ?? '?');
    return;
  }
  const n = Math.ceil((points.length - 1) / 12);
  for (let i = 0; i < n; i++) {
    const [a, b] = points[Math.floor(points.length * (i + 0.5) / n)];
    const x = Math.round(a * 10) / 10, z = Math.round(b * 10) / 10;
    if (!covered(x, z, id) || lights.some(l => Math.hypot(l.x - x, l.z - z) < 9)) continue;
    const y = terrain.heightAt(x, z);
    if (lamps['index'].query(x, z, 12, [], false).some(l => Math.abs(l.y - y) < 1.8 && Math.hypot(l.x - x, l.z - z) < 12)) continue;
    const h = Math.round(Math.min(5, bridges.deckAt(x, z)! - y - 0.8) * 10) / 10;
    const rays = lampFan(x, z, h, (endX, endZ) => {
      const dx = endX - x, dz = endZ - z, d = Math.hypot(dx, dz);
      const wall = collision.rayDistance(x, z, endX, endZ, y + 1.5);
      // lampFan přičte 70 cm. U okraje desky ponech ještě 20 cm rezervu.
      for (let m = 0.5; m < d; m += 0.5) {
        if (!covered(x + dx * m / d, z + dz * m / d)) return Math.min(wall, m - 0.9);
      }
      return wall;
    });
    const fan = Array.from(rays, v => String.fromCharCode(65 + Math.floor(2 * v))).join('');
    lights.push({ x, z, h, fan, id });
  }
}

for (const tile of tiles.values()) for (const r of tile.roads) {
  if (r.bridge || r.tunnel || r.bp || r.plate || upperWays.has(r.id) || rampApproach(r.id) || !allowed.has(r.t)) continue;
  const p = r.p, key = [r.id, ...p].join(',');
  if (seen.has(key)) continue;
  seen.add(key);
  const pts: [number, number][] = [];
  function flush() { illuminate(r.id, pts); pts.length = 0; }
  let next = 0;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, len = Math.hypot(dx, dz);
    if (!bridges.deckNear(Math.min(ax, p[i]) - 2, Math.min(az, p[i + 1]) - 2, len + 4)) {
      flush(); next = 0; continue;
    }
    for (; next < len; next++) {
      const x = ax + next * dx / len, z = az + next * dz / len;
      if (covered(x, z, r.id)) pts.push([x, z]);
      else flush();
    }
    next -= len;
  }
  flush();
}

const chunks: Record<string, typeof lights> = {};
for (const l of lights) (chunks[Math.floor(l.x / TILE_SIZE) + ',' + Math.floor(l.z / TILE_SIZE)] ??= []).push(l);
console.log(JSON.stringify(chunks));
