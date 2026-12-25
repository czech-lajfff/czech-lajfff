// Video konce jízdy metrem v Ultra (z tunelu do stanice) po pevných krocích, nezávisle na rychlosti vykreslovače.
// Hlídá, že po zatmavené obrazovce není žádný cestující rozpitý mezi dvěma úrovněmi.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/metro-video.mjs [výstup.webm] [stanice:linka]
//   [--seconds=10] [--fps=15] [--date=2026-12-23]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/metro/jizda.webm', [name, line] = (pos[1] ?? 'Muzeum:A').split(':'), seconds = +arg('seconds', '10'), fps = +arg('fps', '15');
mkdirSync(dirname(out), { recursive: true });
const browser = await launchBrowser({ longRun: true }), errors = [], frames = [], calls = [];
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const [year, month, day] = arg('date', '2026-12-23').split('-').map(Number);
  await fixClock(page, [year, month, day, 10]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'ultra');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  await startGame(page, { buttonTimeout: 120000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await page.evaluate(async ({ name, line }) => {
    const g = window.game, m = g.metro;
    g.hud.notify = () => {}; g.hud.setPrompt = () => {}; g.economy.buyTicket('24h');
    document.querySelectorAll('#hud, #minimap, .hud, #stream-status').forEach((e) => { e.style.visibility = 'hidden'; });
    await g.view.ready;
    await m.fetchKit();
    const move = m.updateRide.bind(m);
    m.updateRide = () => {};
    window.__step = move;
    const all = g.transit.metroStations, st = all.find((s) => s.name === name), near = all.filter((s) => s.lines.includes(line) && Math.abs(s.order[line] - st.order[line]) === 1).sort((a, b) => a.lines.length - b.lines.length)[0];
    m.start(near, st, { minutes: 2, stops: [st.name] });
  }, { name, line });
  await page.waitForFunction(() => !!window.game.metro.scene && !window.game.fading, null, { timeout: 60000 });
  const half = () => page.evaluate(() => { window.__step(0.001); return [...(window.game.metro.passengerPeople.crowd?.people.values() ?? [])].map((p) => p.fade); });
  const ready = await half();
  console.log(JSON.stringify({ podrobnych: ready.length, rozpitych: ready.filter((f) => f > 0 && f < 1).length, nenactenych: ready.filter((f) => f === 0).length }));
  await page.setViewportSize({ width: 960, height: 540 });
  await page.evaluate((seconds) => { const m = window.game.metro; m.camera.aspect = 960 / 540; m.camera.updateProjectionMatrix(); m.ride.t = Math.max(0, m.ride.dur * 0.995 - seconds); }, seconds);
  for (let i = 0; i < seconds * fps; i++) {
    const n = await page.evaluate((dt) => new Promise((done) => {
      const g = window.game;
      if (g.metro.ride && g.metro.ride.t + dt < g.metro.ride.dur) window.__step(dt);
      requestAnimationFrame(() => requestAnimationFrame(() => done([...g.metro.passengerPeople.crowd.people.values()].filter((p) => p.fade > 0 && p.fade < 1).length)));
    }), 1 / fps);
    calls.push(n);
    frames.push(await page.screenshot({ type: 'jpeg', quality: 88 }));
  }
  console.log(JSON.stringify({ snimku: frames.length, snimkuSRozpitym: calls.filter(Boolean).length }));
  assert.equal(calls.slice(Math.ceil(fps / 2)).filter(Boolean).length, 0, 'cestující ve voze zůstávají rozpití');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? `${homedir()}/.cache/ms-playwright`, dir = readdirSync(cache).find((d) => d.startsWith('ffmpeg'));
const r = spawnSync(`${cache}/${dir}/ffmpeg-linux`, ['-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0', '-c:v', 'vp8', '-b:v', '4M', '-y', out], { input: Buffer.concat(frames), maxBuffer: 1 << 28 });
if (r.status !== 0) { writeFileSync(`${out}.log`, r.stderr ?? ''); throw new Error(`video se nepodařilo složit: ${r.stderr}`); }
console.log('HOTOVO');
