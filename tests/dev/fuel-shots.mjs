// Dvě pražské stanice ze stejných kamer (main s --baseline); den a noc na každé.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { checkRenderer, T } from '../lib/browser.mjs';

// Běžná kontrola používá malý offline výřez. Pro produkční záběry se skutečnými cestami a terénem:
const baseline = process.argv.includes('--baseline');
const real = baseline || process.env.FUEL_REAL_WORLD === '1' || process.argv.includes('--real-world');
const fixture = real ? null : mkdtempSync(join(tmpdir(), 'pl-fuel-browser-'));
if (fixture) {
  process.on('exit', () => rmSync(fixture, { recursive: true, force: true }));
  execFileSync(process.execPath, ['tools/build-world.mjs', '--osm=tests/fixtures/pipeline/fuel.osm.json',
    '--bbox=50.086,14.42,50.089,14.426', `--out=${fixture}`], { stdio: 'pipe' });
}
const places = real ? [
  { name: 'karlin', roof: 1422982023, eye: toLatLon(1518, -102), target: toLatLon(1533, -102) },
  { name: 'ceskomoravska', roof: 985414446, eye: [50.102306, 14.498472], target: toLatLon(5538, -1619) },
] : [{ name: 'fixture', roof: 202, eye: toLatLon(22, 38), target: toLatLon(32, 38) }];
let checked = false;
await shootViews({
  views: places.map(({ name, eye, target }) => [name, ...eye, ...target, -0.035, 0.1]),
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out: pos[0] ?? 'test-results/palivo', only: arg('only')?.split(','),
  ...(fixture && { async setupPage(page) {
    // Malá fixture nemá pražské mosty, přehled ani vzdálený LOD. Nad skutečným světem přepíšeme
    // pouze katalog a dotčenou dlaždici, aby zkouška používala produkční start a skutečný streaming.
    const world = join(fixture, 'world'), manifest = JSON.parse(readFileSync(join(world, 'index.json'), 'utf8'));
    for (const [x, z] of manifest.list) {
      const file = tileFile(x, z);
      await page.context().route(`**/data/world/${file}`, (route) => route.fulfill({ path: join(world, file) }));
    }
    await page.context().route('**/data/world/index.json', async (route) => {
      const response = await route.fetch();
      const original = await response.json();
      const overlay = new Map([...original.list, ...manifest.list].map((row) => [row.slice(0, 2).join(','), row]));
      await route.fulfill({ response, json: { ...original, list: [...overlay.values()], fuelStations: manifest.fuelStations } });
    });
  } }),
  async prepareView(page, name, state) {
    if (!checked) { await checkRenderer(page); checked = true; }
    if (baseline) return;
    const { roof } = places.find((p) => p.name === name);
    await page.waitForFunction(({ roof, night }) => {
      const g = window.game;
      const station = [...g.fuelStations.active.values()].flat().find(({ rec }) => rec.roof === roof);
      if (!station || !g.fuelStations.stats.drawn) return false;
      const { x, z } = station.rec;
      const lamps = g.city.lamps.mapLights.query(x, z, 28);
      return lamps.length > 0 && (night ? g.city.lamps.on.value > 0.2 && lamps.every((l) => l.light.fan) : g.city.lamps.on.value < 0.02);
    }, { roof, night: state.label === 'noc' }, { timeout: 15000 * T });
    const data = await page.evaluate((roof) => {
      const g = window.game;
      const [key, stations] = [...g.fuelStations.active].find(([, list]) => list.some(({ rec }) => rec.roof === roof));
      const { rec, mesh } = stations.find(({ rec }) => rec.roof === roof);
      const solids = g.collision.tileSegs.get('fuel:' + key);
      const hit = rec.solids.every(({x,z}) => g.collision.resolve(x, z, 1, g.terrain.heightAt(x,z)).hit);
      return { tris: mesh.verts / 3, hit, count: solids.length, old: g.world.buildings.some((b) => b.id === roof) };
    }, roof);
    assert.ok(data.tris > 0 && data.tris < 300 && data.hit && data.count >= 8 && !data.old, JSON.stringify(data));
  },
});
