// Stejná ulice ze stejné kamery v lednu, dubnu, červenci a říjnu: oblečení chodců podle období v Ultra i ve vysoké úrovni.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-seasons.mjs [--shots=složka] [--only=leden,…] [--quality=medium,ultra] [--weather=rain]
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality } from '../lib/quality.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-seasons', only = arg('only')?.split(','), sky = arg('weather') ?? 'clear';
mkdirSync(out, { recursive: true });
const SEASONS = { leden: [2026, 1, 14], duben: [2026, 4, 15], cervenec: [2026, 7, 15], rijen: [2026, 10, 14], prosinec: [2026, 12, 9] };
// rušné ulice na Královské cestě a u Můstku; první běh vybere tu, kde je v záběru nejvíc chodců
const PLACES = [[50.0872, 14.4250], [50.0860, 14.4175], [50.0853, 14.4250], [50.0858, 14.4212], [50.0845, 14.4238]].map((p) => toLocal(...p));
const browser = await launchBrowser();
// simulace běží v malém okně, plné rozlišení má jen snímek
const SMALL = { width: 480, height: 270 }, FULL = { width: 1440, height: 810 };
const page = await browser.newPage({ viewport: SMALL });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 800)); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await checkQuality(page, 'high');
// --cam=x,z,dx,dz použije kameru z dřívějšího běhu (vypisuje se), období pak jdou pustit zvlášť
const given = arg('cam')?.split(',').map(Number);
let cam = given ? { x: given[0], z: given[1], dx: given[2], dz: given[3] } : null;
/** přesune hráče a počká na dlaždice a chodce */
const go = async (date, x, z, sim) => {
  await page.setViewportSize(SMALL);
  await page.evaluate(async ({ date, x, z, sky }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    // při čekání se nekreslí, softwarové WebGL by simulaci mnohonásobně zdrželo
    g.view.render = () => {};
    g.setSettings({ ...g.settings, quality: 'high', ultraEffects: false }); await g.view.ready;
    g.time.setDate(...date); g.time.seconds = 14 * 3600; g.city.weather.force(sky, 48, true);
    g.city.weather.snowCover = 0; if (sky === 'clear') g.city.weather.wet = 0; // sníh z data načtení po skoku nezůstává
    g.player.spawn(x + 1500, z + 900, 0); g.rig.snap(); await g.waitSim(1);
    g.player.spawn(x, z, 0); g.rig.snap();
  }, { date, x, z, sky });
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 180_000 * T });
  await waitForSim(page, sim, Math.max(30_000, (sim) * 6000));
};
await page.evaluate(() => {
  // chodci v záběru: 4 až 14 m před kamerou, nikdo těsně před objektivem
  window.seen = (c) => {
    const S = window.game.people.slots; let n = 0;
    for (let i = 0; i < S.n; i++) {
      const id = S.ids[i], dx = S.x[id] - c.x, dz = S.z[id] - c.z, d = Math.hypot(dx, dz), f = (dx * c.dx + dz * c.dz) / d;
      if (d < 3 && f > 0) n -= 3; else if (d < 14 && f > 0.93 && S.state[id] !== 4) n += 0.5 + 4 / d;
    }
    return n;
  };
});
if (!cam) for (const [x, z] of PLACES) {
  await go(SEASONS.cervenec, x, z, 8);
  const c = await page.evaluate(async () => {
    const g = window.game, p = g.player.pos, spots = [];
    for (let dx = -16; dx <= 16; dx += 4) for (let dz = -16; dz <= 16; dz += 4) for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6, c = { x: p.x + dx, z: p.z + dz, dx: Math.sin(a), dz: Math.cos(a), n: 0 };
      if (g.collision.resolve(c.x, c.z, 0.5, p.y).hit || g.collision.inside(c.x, c.z, p.y + 0.5)) continue;
      if ([2, 4, 6, 9, 12].every((d) => !g.collision.resolve(c.x + c.dx * d, c.z + c.dz * d, 0.7, p.y).hit)) spots.push(c);
    }
    // průměr z několika chvil: místo, kudy lidé chodí pořád
    for (let i = 0; i < 8; i++) { for (const c of spots) c.n += Math.max(0, window.seen(c)) / 8; await g.waitSim(2); }
    return spots.length ? spots.reduce((a, c) => c.n > a.n ? c : a) : null;
  });
  console.log('místo', x.toFixed(), z.toFixed(), c?.n.toFixed(1));
  if (c && (!cam || c.n > cam.n)) cam = c;
}
console.log('kamera', [cam.x, cam.z, cam.dx, cam.dz].map((v) => v.toFixed(3)).join());
for (const [name, date] of Object.entries(SEASONS)) {
  if (only ? !only.includes(name) : name === 'prosinec') continue;
  await go(date, cam.x - cam.dx * 6, cam.z - cam.dz * 6, 12);
  const r = await page.evaluate(async (cam) => {
    const g = window.game;
    const p = g.player.pos, seen = window.seen;
    // počká na chvíli, kdy je v záběru dost lidí
    let best = 0;
    for (let i = 0; i < 70 && seen(cam) < best * 0.95 || i < 16; i++) { if (i < 16) best = Math.max(best, seen(cam)); else best *= 0.985; await g.waitSim(0.5); }
    g.renderer.setAnimationLoop(null);
    delete g.view.render;
    const y = g.collision.groundAt(cam.x, cam.z, p.y + 1).y;
    g.camera.position.set(cam.x, y + 1.65, cam.z); g.camera.lookAt(cam.x + cam.dx * 10, y + 1.05, cam.z + cam.dz * 10);
    g.camera.updateMatrixWorld(true);
    g.player.avatar.root.visible = false;
    return { cam, people: +seen(cam).toFixed(1), temp: g.city.weather.temp };
  }, cam);
  await page.setViewportSize(FULL);
  await page.evaluate(() => { const g = window.game; dispatchEvent(new Event('resize')); g.camera.aspect = innerWidth / innerHeight; g.camera.fov = 32; g.camera.updateProjectionMatrix(); });
  for (const q of arg('quality')?.split(',') ?? ['high', 'ultra']) {
    const shot = await page.evaluate(async (q) => {
      const g = window.game;
      g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready;
      for (let i = 0, calm = 0; i < 900 && calm < 12; i++) {
        const c = g.people.crowd, before = c?.size ?? 0;
        g.people.update(1e-4, g.camera);
        for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
        calm = q !== 'ultra' || c && c.building === 0 && c.size === before ? calm + 1 : 0;
        await new Promise((r) => setTimeout(r, 30));
      }
      // dotaz na viditelnost řeky odpoví až o snímek později, zrcadlo a vlny by jinak chyběly
    for (let i = 0; i < 5; i++) { g.view.render(g.scene, g.camera); await new Promise((r) => setTimeout(r, 50)); }
    g.view.render(g.scene, g.camera);
      return { png: g.renderer.domElement.toDataURL('image/png'), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, detailed: g.people.crowd?.size ?? 0 };
    }, q);
    await checkQuality(page, q);
    writeFileSync(`${out}/ulice-${name}${sky === 'clear' ? '' : `-${sky}`}-${q}.png`, Buffer.from(shot.png.split(',')[1], 'base64'));
    console.log(name, q, JSON.stringify({ people: r.people, temp: r.temp, calls: shot.calls, tris: shot.tris, detailed: shot.detailed }));
  }
}
console.log(errors.length ? `✗ ${errors.join(' | ')}` : '✓ bez chyb');
await browser.close();
process.exit(errors.length ? 1 : 0);
