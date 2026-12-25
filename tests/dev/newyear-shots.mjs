// Kontrolní snímky Silvestra pro A/B (main vs. větev, #115): dav na Staroměstském náměstí zblízka, přehled
// a z dálky, vánoční strom se světýlky, Karlův most a vstup metra zblízka a z ~350 m. Herní čas stojí
// (31. 12. 2026 23:30, jasno), kamera je pevná; vypíše draw cally a trojúhelníky hlavního průchodu u každého snímku.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/newyear-shots.mjs --out=test-results/newyear-shots [--quality=medium]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/newyear-shots';
mkdirSync(out, { recursive: true });
const OLD_TOWN = [50.08745, 14.42095];
const TREE = [50.08752, 14.42112];
const CHARLES_BRIDGE = [50.08648, 14.41135];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await waitGameProgress(page, { timeout: 60_000 });
await ev(() => {
  const g = window.game;
  g.time.setDate(2026, 12, 31); g.time.seconds = 23.5 * 3600; g.time.paused = true;
  g.city.weather.force('clear', 48, true);
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  window.__cam = (at, look) => {
    if (!at) { delete g.rig.update; return; }
    g.rig.update = function () { this.camera.position.set(...at); this.camera.lookAt(...look); };
  };
});

/** hráč pěšky na místě (kamera za ním), počká na dlaždice a dav */
const place = async (lat, lon, yaw, pitch = 0.15) => {
  const [x, z] = toLocal(lat, lon);
  await ev(({ x, z, yaw, pitch }) => {
    const g = window.game;
    window.__cam(null);
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z, yaw, pitch });
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600) && g.world.lodPending === 0; }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForFunction(() => window.game.attractions.newYear.crowdsBuilt, null, { timeout: 30_000 }).catch(() => console.log('dav se nepostavil'));
};
const shot = async (name) => {
  // úrovně davu (živí, mezistupeň) se přepočítají po 0,2 s, počasí bez sněhu a mokra (A/B)
  await page.waitForTimeout(1500);
  await ev(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}.png` });
  const info = await ev(() => { const r = window.game.renderer.info.render; return { calls: r.calls, tris: r.triangles }; });
  console.log(`${name}: draw ${info.calls}, tris ${(info.tris / 1000).toFixed(0)}k`);
};

await place(...OLD_TOWN, 0);
for (const [k, yaw] of [[0, 0], [1, 2.09], [2, 4.19], [3, 7.16]]) {
  await ev((yaw) => { const g = window.game; g.rig.yaw = yaw; g.rig.snap(); }, yaw);
  await shot(`square-${k}`);
}
// dav zblízka (5 m od nejbližšího diváka) a přehled náměstí 35 m šikmo shora
const near = await ev(() => {
  const g = window.game, c = g.attractions.newYear.crowd, p = g.player.pos, pos = c.pos;
  let bi = 0, bd = Infinity;
  for (let i = 0; i < c.persons; i++) {
    const d = Math.hypot(pos[i * 3] - p.x, pos[i * 3 + 2] - p.z);
    if (d < bd) { bd = d; bi = i; }
  }
  return [pos[bi * 3], pos[bi * 3 + 1], pos[bi * 3 + 2]];
});
const [nx, ny, nz] = near;
await ev(({ at, look }) => window.__cam(at, look), { at: [nx + 5, ny + 1.8, nz + 5], look: [nx, ny + 1, nz] });
await shot('crowd-close');
await ev(({ at, look }) => window.__cam(at, look), { at: [nx - 5, ny + 1.7, nz + 2], look: [nx + 30, ny + 1, nz - 10] });
await shot('crowd-side');
await ev(({ at, look }) => window.__cam(at, look), { at: [nx + 25, ny + 14, nz + 25], look: [nx, ny, nz] });
await shot('crowd-overview');
// strom se světýlky zblízka
const [tx, tz] = toLocal(...TREE);
const ty = await ev(({ tx, tz }) => window.game.collision.groundAt(tx, tz).y, { tx, tz });
await ev(({ at, look }) => window.__cam(at, look), { at: [tx + 9, ty + 3, tz + 6], look: [tx, ty + 9, tz] });
await shot('tree-close');
await ev(({ at, look }) => window.__cam(at, look), { at: [nx + 260, 180, nz + 260], look: [nx, ny, nz] });
await shot('square-far');
// vstup metra nejblíž náměstí: zblízka a z 350 m
const m = await ev(({ x, z }) => {
  let best = null;
  for (const st of window.game.transit.metroStations) for (const e of st.entrances) {
    const d = Math.hypot(e.x - x, e.z - z);
    if (!best || d < best.d) best = { d, x: e.x, z: e.z, y: window.game.collision.groundAt(e.x, e.z).y };
  }
  return best;
}, { x: nx, z: nz });
await ev(({ at, look }) => window.__cam(at, look), { at: [m.x + 10, m.y + 2.5, m.z + 6], look: [m.x, m.y + 2.5, m.z] });
await shot('metro-close');
await ev(({ at, look }) => window.__cam(at, look), { at: [m.x + 300, m.y + 180, m.z + 0], look: [m.x, m.y + 2.5, m.z] });
await shot('metro-350');
await place(...CHARLES_BRIDGE, -Math.PI / 2);
await shot('bridge');
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 10).join('\n  '));
await browser.close();
