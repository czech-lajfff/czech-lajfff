// npx vite-node tests/dev/bridge-light.ts > lampy.json
// Odhad před filtrací mapy, ořezem počtu světel a tónováním. Vzorky po 1 m²,
// vodu evidujeme zvlášť (odlesky na hladině nepoužívají mapu pouličního osvětlení).
import { cityLamps } from '../lib/cityLamps';
import { lampFalloff, lampFan, lampReach, RAYS } from '../../src/world/lampLight';

const { lamps, tiles } = cityLamps();
const col = lamps['collision'], { bridges, terrain } = col;
lamps.addPassageLights('vyton', bridges.vytonLamps);
lamps.addPassageLights('footbridges', bridges.footbridgeLamps);
if (lamps.pending) throw Error('Nedokončené rozmístění lamp');
const key = (x: number, z: number) => Math.floor(x) + 32768 * Math.floor(z);
const ways = new Map<number, string>();
for (const tile of tiles.values()) for (const r of tile.roads) {
  if (r.bridge || r.tunnel) continue;
  const name = r.name || r.t + ' ' + r.id;
  for (let i = 2; i < r.p.length; i += 2) {
    const x = r.p[i - 2], z = r.p[i - 1], dx = r.p[i] - x, dz = r.p[i + 1] - z;
    const n = Math.ceil(Math.hypot(dx, dz));
    if (!n || !bridges.deckNear(Math.min(x, x + dx) - 8, Math.min(z, z + dz) - 8, n + 16)) continue;
    for (let j = 0; j <= n; j++) for (let w = -r.w / 2; w <= r.w / 2; w += 0.8) {
      ways.set(key(x + (dx * j - dz * w) / n, z + (dz * j + dx * w) / n), name);
    }
  }
}

const all = lamps['index'].query(0, 0, 15000, [], false);
const rows = [];
for (const lamp of all) {
  const { x, z, h, power, color } = lamp.light, radius = lampReach(h);
  if (!bridges.deckNear(x - radius, z - radius, radius * 2)) continue;
  const deck = bridges.deckAt(lamp.x, lamp.z);
  const above = deck !== null && Math.abs(lamp.y - deck) < 1 && lamp.y - terrain.heightAt(lamp.x, lamp.z) > 1;
  const fan = lamp.light.fan ?? lampFan(x, z, h, (a, b) => col.rayDistance(x, z, a, b, lamp.y + (lamp.ceiling ? 1.5 : 3.2)));
  let area = 0, sum = 0, water = 0, route = 0, peak = 0, aim = 0;
  let target = [x, lamp.y, z], street = '';
  for (let a = Math.floor(x - radius) + 0.5; a < x + radius; a++) for (let b = Math.floor(z - radius) + 0.5; b < z + radius; b++) {
    const d = Math.hypot(a - x, b - z);
    if (d >= radius || d > fan[(Math.round(Math.atan2(a - x, b - z) * RAYS / (2 * Math.PI)) + RAYS) % RAYS]) continue;
    const top = bridges.deckAt(a, b);
    if (top === null) continue;
    const wet = terrain.isWater(a, b), bottom = wet ? terrain.waterLevelAt(a, b) : terrain.heightAt(a, b);
    if (top - bottom < 2 || (above ? Math.abs(top - lamp.y) > 2 : top - lamp.y < 2)) continue;
    const value = lampFalloff(d, h) * power * (color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722);
    if (value < 0.025) continue;
    if (above && wet) { water++; continue; }
    const road = ways.get(key(a, b));
    area++; sum += value; peak = Math.max(peak, value);
    if (road) { route++; street ||= road; }
    const weight = value * (road ? 2 : 1);
    if (weight > aim) { aim = weight; target = [a, above ? bottom : top, b]; if (road) street = road; }
  }
  if (area || water) rows.push({ above, x, z, y: lamp.y, area, sum, peak, water, route, street, target });
}
console.log(JSON.stringify({ total: all.length, rows: rows.sort((a, b) => b.sum - a.sum) }));
