// Kde u stanic složek stojí služební vůz: GAME_URL=… node tests/dev/station-spots.mjs [složka] [--quality=medium] [--only=fire|ambulance|police]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setQuality } from './lib/quality.mjs';
import { runInPage } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/station-spots';
const quality = arg('quality', 'medium'), only = arg('only', '');
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph && window.game.duty.sites.length, null, { timeout: 120000 });
  await setQuality(page, quality);
  await page.addStyleTag({ content: '#first-start, #first-start-night { display: none !important }' });
  await page.evaluate(() => { const g = window.game; g.time.paused = true; g.time.seconds = 13 * 3600; g.player.fallEmergencyProtected = true; });
  const sites = await page.evaluate(only => window.game.duty.sites.filter(s => (!only || s.kind === only) && Math.hypot(s.drive.x - s.door[0], s.drive.z - s.door[1]) <= 60).map(s => s.id), only), bad = [];
  for (const id of sites) {
    await page.evaluate(id => { const g = window.game, s = window.station = g.duty.sites.find(x => x.id === id); g.player.spawn(...s.door); }, id);
    await page.waitForFunction(() => { const [x, z] = window.station.door; return window.game.world.travelReady(x, z, 150); }, null, { timeout: 120000 });
    const r = await page.evaluate(async () => {
      const g = window.game, s = window.station, kind = s.kind;
      await g.waitSim(0.5);
      const from = performance.now(), slot = g.duty.deps.slot(s), ms = performance.now() - from;
      const started = g.duty.start(s);
      await g.waitSim(1);
      const v = { fire: g.fireCall.post?.truck, ambulance: g.ambulance.post, police: g.police.patrolVehicle }[kind];
      if (!v) return { kind, started };
      const p = v.pos, road = g.roads.graph.nearest(p.x, p.z, 'car', 60), h = v.heading;
      window.rigUpdate ??= g.rig.update;
      g.rig.update = () => { g.camera.position.set(p.x + Math.sin(h + 0.9) * 17, p.y + 13, p.z + Math.cos(h + 0.9) * 17); g.camera.lookAt(p.x, p.y, p.z); };
      await g.waitSim(0.4);
      return { kind, started, ms: Math.round(ms), door: Math.hypot(p.x - s.door[0], p.z - s.door[1]), road: road && Math.hypot(road.x - p.x, road.z - p.z), moved: slot && Math.hypot(p.x - slot.x, p.z - slot.z), wear: g.player.avatar.duty, panel: g.duty.panel() };
    });
    console.log(id, JSON.stringify(r, (_, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v));
    await page.screenshot({ path: `${dir}/${quality}-${r.kind}-${id.replace(/\W/g, '')}.jpg` });
    if (!r.started || !(r.moved < 1)) bad.push(id);
    await runInPage(page, ({ id }) => {
      window.__pageJob.start(id);
      (async () => {
        try {
          const g = window.game; g.rig.update = window.rigUpdate ?? g.rig.update; g.duty.finish();
          for (let i = 0; i < 20 && g.duty.state; i++) await g.waitSim(0.5);
          g.hud.closeDialog();
          window.__pageJob.ok(id, true);
        } catch (error) { window.__pageJob.fail(id, error); }
      })();
    });
  }
  assert.deepEqual(bad, [], 'Vůz se u stanice nepřistavil na vybrané místo');
} finally {
  await browser.close();
}
