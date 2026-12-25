import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, tileFile, tileKey, tileOf, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { scene } from './support/marathonScene';

it('tři běžci projdou celou trať po 25 cm bez skoku mezi překážkami', async () => {
  const { graph, m, lamp } = await scene();
  lamp.x = Infinity;
  const track = m['track']!;
  Object.assign(m, { groundAt: () => ({ y: 0, bridge: false }) });
  for (const point of track.points) {
    const [tx, tz] = tileOf(point.x, point.z);
    for (let x = tx - 1; x <= tx + 1; x++) for (let z = tz - 1; z <= tz + 1; z++) {
      const minX = x * TILE_SIZE, minZ = z * TILE_SIZE;
      const key = tileKey(x, z);
      if (m['obstacles'].has(key) || Math.max(minX - point.x, point.x - minX - TILE_SIZE, minZ - point.z, point.z - minZ - TILE_SIZE) > 40) continue;
      const data = decodeTile(readFileSync('public/data/world/' + tileFile(x, z)));
      m['getHazards']({ tx: x, tz: z, key, rect: { minX, minZ, maxX: minX + TILE_SIZE, maxZ: minZ + TILE_SIZE }, data });
    }
  }
  // Krok 25 cm. V ostré zatáčce se otáčí také kolmice k ose trati,
  // proto hlídáme zvlášť změnu boční stopy a celkový posun v rovině.
  // Největší změny na trase jsou 11,93 cm do strany (33 843,25 m)
  // a 32,88 cm v rovině. Meze 15 a 35 cm nechávají rezervu na zaokrouhlení.
  for (const rank of [378, 5003, 9001]) {
    let prev, worst = 0, where = 0, missing = 0, step = 0;
    for (let s = 0; s < track.length; s += 0.25) {
      const p = m.positionAtKm(s / track.length * m.officialCourseKm)!;
      if (!m['placeRunner'](graph, track, p, rank, 600)) missing++;
      if (prev) {
        const d = Math.abs(p.lateral! - prev.lateral!);
        if (d > worst) { worst = d; where = s; }
        step = Math.max(step, Math.hypot(p.x - prev.x, p.z - prev.z));
      }
      prev = p;
    }
    const detail = JSON.stringify({ rank, worst, where, missing, step });
    console.log(detail);
    expect.soft(missing, detail).toBe(0);
    expect.soft(worst, detail).toBeLessThan(0.15);
    expect.soft(step, detail).toBeLessThan(0.35);
  }
}, 30000);
