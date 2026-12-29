// Výška nohou chodce, který ji dál od kamery měří jen po popojití (`mustMeasure`), proti skutečné výšce povrchu.
// Projde pěší cesty a chodníky ve svazích a na schodech nad vydanými daty: npx vite-node tests/dev/ped-ground.ts
import { readFileSync } from 'node:fs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { toLatLon, toLocal } from '../../src/geo/proj';
import { buildRoadTile, terrainSurface } from '../../src/roads/roadGeometry';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { footingOf } from '../../src/world/footing';
import { sampleHeight } from '../../src/world/heightfield';
import { streetTops } from '../../src/world/streetLevels';
import { Collision } from '../../src/world/Collision';
import { mustMeasure, type GroundMemo } from '../../src/city/pedLogic';

const AREAS: [string, number, number][] = [
  ['Nerudova', 50.0884, 14.3972], ['Zámecké schody', 50.0894, 14.4010],
  ['Petřín', 50.0832, 14.3968], ['Kampa', 50.0845, 14.4078],
];
const REACH = 150, STEP = 1.4 / 60;
const FOOT = new Set(['footway', 'path', 'pedestrian', 'steps', 'living_street', 'residential', 'tertiary', 'secondary', 'service']);
const STREET = new Set(['living_street', 'residential', 'tertiary', 'secondary', 'service']);
const data = (name: string) => readFileSync('public/data/' + name);
const terrain = decodeTerrain(data('terrain.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const top = streetTops(terrain);

for (const [name, lat, lon] of AREAS) {
  const [cx, cz] = toLocal(lat, lon);
  const collision = new Collision({ bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, heightAt: height,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  const roads: ReturnType<typeof decodeTile>['roads'] = [];
  for (let tx = Math.floor((cx - REACH) / 500); tx <= Math.floor((cx + REACH) / 500); tx++)
    for (let tz = Math.floor((cz - REACH) / 500); tz <= Math.floor((cz + REACH) / 500); tz++) {
      let tile;
      try { tile = decodeTile(data(`world/t_${tx}_${tz}.bin`)); } catch { continue; }
      const key = `${tx}_${tz}`, rect = { minX: tx * 500, maxX: (tx + 1) * 500, minZ: tz * 500, maxZ: (tz + 1) * 500 };
      collision.addTile(key, [], tile.roads);
      const meshes = buildRoadTile({ rect, roads: tile.roads, rails: tile.rails, way: () => undefined, junctions: new Map(), crossings: [], stops: [],
        height: (x: number, z: number) => terrainSurface(terrain, x, z), grid: terrain, platforms: [] });
      collision.setRaisedRoads(key, raisedOf(meshes), rect);
      collision.setFooting(key, footingOf(meshes));
      collision.setBanks(key, banksOf(meshes));
      roads.push(...tile.roads);
    }
  let paths = 0, frames = 0, maxErr = 0, maxJump = 0, over = 0, id = 0;
  const worst: { err: number; x: number; z: number; way: number; type: string }[] = [];
  for (const road of roads) {
    if (!FOOT.has(road.t) || road.tunnel) continue;
    const p = road.p, side = STREET.has(road.t) ? (road.w ?? 6) / 2 + 1 : 0;
    for (const off of side ? [-side, side] : [0]) {
      const ped: GroundMemo = { id: id++, x: 0, y: NaN, z: 0 };
      const feet = (x: number, z: number) => {
        const street = road.bridge ? undefined : top(road.id, x, z);
        return collision.feetAt(x, z, road.bridge ? Infinity : Math.max(height(x, z), street ?? -Infinity) + 0.5);
      };
      let prevHeld = NaN, prevTrue = NaN, frame = 0, used = false;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], len = Math.hypot(dx, dz);
        for (let s = 0; s < len; s += STEP, frame++) {
          const x = p[i] + dx * s / len - dz / len * off, z = p[i + 1] + dz * s / len + dx / len * off;
          if (Math.hypot(x - cx, z - cz) > REACH) { prevHeld = NaN; ped.y = NaN; continue; }
          const truth = feet(x, z);
          if (mustMeasure(ped, x, z, frame, !!road.bridge, road.t === 'steps', false, false)) { ped.y = ped.gy = truth; ped.gx = x; ped.gz = z; }
          const err = Math.abs(ped.y - truth);
          frames++; used = true;
          if (err > 0.1) over++;
          if (err > maxErr) maxErr = err;
          // skok navíc proti tomu, co by se hnulo i při měření v každém snímku
          if (Number.isFinite(prevHeld)) maxJump = Math.max(maxJump, Math.abs(ped.y - prevHeld) - Math.abs(truth - prevTrue));
          prevHeld = ped.y; prevTrue = truth;
          if (err > 0.1 && !worst.some((w) => Math.hypot(w.x - x, w.z - z) < 8 && w.err >= err)) {
            worst.push({ err, x, z, way: road.id, type: road.t });
            worst.sort((a, b) => b.err - a.err);
            if (worst.length > 3) worst.pop();
          }
        }
      }
      if (used) paths++;
    }
  }
  console.log(`${name}: tras ${paths}, snímků ${frames}, největší odchylka ${(maxErr * 100).toFixed(1)} cm, ` +
    `největší skok navíc ${(maxJump * 100).toFixed(1)} cm, nad 10 cm ${(100 * over / Math.max(1, frames)).toFixed(3)} % snímků`);
  for (const w of worst) console.log(`  ${(w.err * 100).toFixed(1)} cm  cesta ${w.way} (${w.type})  ${toLatLon(w.x, w.z).map((v) => v.toFixed(6)).join(', ')}  x ${w.x.toFixed(1)} z ${w.z.toFixed(1)}`);
}
