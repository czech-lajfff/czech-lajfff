import { captureScreenshot } from './screenshot.mjs';
import { startGame } from './start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft, scenarioUrl } from './browser.mjs';
import { runInPage, waitForSim } from './sim-wait.mjs';
import { withoutRendering } from './without-rendering.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
const shotViewport = { width: 1280, height: 720 };
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const viewport = { width, height };
const page = await b.newPage({ viewport, locale: 'cs-CZ' }); // české texty (jazyk podle prohlížeče)
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await page.evaluate(() => localStorage.removeItem('prague-life-save'));
await startGame(page);
await page.evaluate(() => {
  const g = window.game; g.economy.money = 100000;
  const n = g.hud.notify.bind(g.hud); window.__notes = [];
  g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); };
});
const ev = (fn, arg) => page.evaluate(fn, arg);
const evAsync = (start, arg, timeout = 180_000 * T) => runInPage(page, start, arg, timeout);
const shot = async (n) => {
  const options = { path: `${out}/attr-${n}.png` };
  if (width === shotViewport.width && height === shotViewport.height) return captureScreenshot(page, options);
  // Noční běh šetří pixely při čekání, snímky pro prohlídku mají původní rozlišení.
  await page.setViewportSize(shotViewport);
  try {
    await page.waitForFunction(({ width, height }) => {
      const canvas = window.game.renderer.domElement;
      return canvas.clientWidth === width && canvas.clientHeight === height;
    }, shotViewport);
    return await captureScreenshot(page, options);
  } finally {
    await page.setViewportSize(viewport);
  }
};
const log = (...a) => console.log(...a);
const results = {};
const ok = (name, cond, info = '') => { results[name] = !!cond; log(cond ? '✔' : '✘', name, info); };
const T = soft ? 5 : 1;
/** čekání v simulovaném čase (SwiftShader má 3–8 FPS); stav se čte dotazováním, bez příslibu přes protokol */
const wait = (ms) => waitForSim(page, ms / 1000, Math.max(1000, ms * 3) * T);
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 200 }).then(() => true, () => false);
// Po přesunu se dostavuje okolí. Celá půlsekunda simulace patří do přípravy místa,
// na Mese může během načítání jednotlivý snímek zabrat několik sekund.
export const waitAtBooth = async (site, timeout) => {
  // čeká se jen na stav okolí; kreslení softwarového WebGL (stovky ms na snímek) by krok natáhlo
  await withoutRendering(page, () => evAsync(({ id, site }) => {
    window.__pageJob.run(id, async () => {
      const g = window.game, attraction = g.attractions[site];
      const ready = () => attraction.built && g.world.travelReady(attraction.booth.x, attraction.booth.z);
      // dokud se okolí dostavuje, jeden snímek může na Mese zabrat i přes 5 s, tedy víc než mez dalších kroků
      const settled = () => g.world.missingAround(attraction.booth.x, attraction.booth.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
      while (!ready() || !settled()) await g.waitSim(0.05);
      await g.waitSim(0.5);
      if (!ready()) throw new Error(`Pokladna ${site} po načtení zmizela`);
    });
  }, { site }, timeout));
  await waitForSim(page, 0.05, 60_000 * T);
};

/** teleport: datum, čas, pozice, natočení kamery */
const go = (o) => ev((o) => {
  const g = window.game;
  if (o.date) g.time.setDate(...o.date);
  if (o.h !== undefined) g.time.seconds = o.h * 3600;
  if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
  g.player.mode = 'foot';
  g.player.spawn(o.x, o.z, o.heading ?? 0);
  g.rig.firstPerson = false;
  if (o.yaw !== undefined) g.rig.yaw = o.yaw;
  if (o.pitch !== undefined) g.rig.pitch = o.pitch;
  g.rig.target.copy(g.player.pos); g.rig.snap();
}, o);
const press = async (code) => { await page.keyboard.press(code); await wait(150); };
const notes = () => ev(() => window.__notes.slice());
const clearNotes = () => ev(() => { window.__notes.length = 0; });
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);
let selected = 0;
const want = (k) => {
  if (ONLY.length && !ONLY.includes(k)) return false;
  selected++;
  return true;
};

export { page, ev, evAsync, shot, log, ok, T, wait, until, go, press, notes, clearNotes, want };

export async function finish() {
  if (!selected) errs.push(`Žádný scénář atrakcí neodpovídá ONLY=${ONLY.join(',')}`);
  const tele = await ev(() => window.game.telemetry.snapshot());
  log('telemetrie', JSON.stringify({ calls: tele.calls, triangles: tele.triangles }));
  log(errs.length ? `CHYBY (${errs.length}):\n` + errs.slice(0, 10).join('\n') : 'bez chyb v konzoli');
  const failed = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  log(failed.length ? `NEPROŠLO: ${failed.join(', ')}` : 'všechny kontroly prošly');
  await b.close();
  process.exit(failed.length || errs.length ? 1 : 0);
}
