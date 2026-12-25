// Fixed approach, midpoint and exit views. GAME_URL points to the version being captured.
import { readFileSync } from 'node:fs';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const base = decodeBase(readFileSync(new URL('../../public/data/world/base.bin', import.meta.url)));
const bridges = {
  'stvanice-rampa': 115327088,
  'certovka-cesta': 102252345,
  'libenska-spojka': 38254384,
  branicka: 48056114,
  'plovouci-budova': 475918302,
  'cisarsky-ostrov': 38104801,
  'staromestska-naplavka': 904269245,
  'libensky-pristav': 916606235,
  'hlavkuv-chodnik': 34186384,
};
const cameras = new Map();

for (const [name, id] of Object.entries(bridges)) {
  const way = base.bridges.find(bridge => bridge.id === id);
  if (!way) throw new Error(`Chybí cesta ${id}.`);
  const points = [];
  for (let i = 0; i < way.p.length; i += 2) points.push([way.p[i], way.p[i + 1]]);
  const segments = points.slice(1).map(([x, z], i) => {
    const [ax, az] = points[i];
    return { ax, az, dx: x - ax, dz: z - az, length: Math.hypot(x - ax, z - az) };
  });
  const length = segments.reduce((total, segment) => total + segment.length, 0);
  const position = distance => {
    for (const [i, segment] of segments.entries()) {
      if (distance <= segment.length || i === segments.length - 1) {
        const { ax, az, dx, dz, length } = segment;
        return [ax + dx * distance / length, az + dz * distance / length];
      }
      distance -= segment.length;
    }
  };
  const views = [['nastup', -3, 5], ['stred', length / 2, length / 2 + 5], ['vystup', length + 3, length - 5]];
  for (const [suffix, from, to] of views) {
    cameras.set(`${name}-${suffix}`, [...position(from), ...position(to)]);
  }
}

// Boční pohled podle snímku ŠJů (2009) a kontrolní schodiště na Vltavské (2016).
cameras.set('cisarsky-ostrov-z-kanalu', [...toLocal(50.111472, 14.403111), ...toLocal(50.11152, 14.40263)]);
cameras.set('hlavkuv-schody', [...toLocal(50.097639, 14.437750), ...toLocal(50.09761, 14.43763), 188.3]);

const only = arg('only', '').split(',').filter(Boolean);
await shootViews({
  views: [...cameras].map(([name, [x, z, tx, tz]]) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), 0.10, 0.4]),
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/lavky',
  only: only.length ? only : undefined,
  prepareView: async (page, name) => {
    await page.evaluate(([x, z, tx, tz, eyeAsl]) => {
      const g = window.game;
      const bank = g.terrain.isWater(x, z) ? g.terrain.waterLevelAt(x, z) : g.terrain.heightAt(x, z);
      const ground = g.collision.bridges.deckAt(x, z) ?? bank;
      const eye = eyeAsl === undefined ? ground + 1.65 : eyeAsl - g.terrain.waterLevelAsl;
      g.rig.update = () => {
        g.camera.position.set(x, eye, z);
        g.camera.lookAt(tx, eye - Math.hypot(tx - x, tz - z) * 0.10, tz);
      };
    }, cameras.get(name));
  },
});
