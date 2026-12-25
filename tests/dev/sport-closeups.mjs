// Sporty zblízka v jednom načtení: node tests/dev/sport-closeups.mjs <složka> <kvalita> <část> [<část> …]
// Část je soubor v tests/dev/closeups/ (seskok, tenis, lezeni, bmx, bezky). Série čte obraz přímo z plátna.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/closeups', quality = 'medium', ...parts] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), failed = [];
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, locale: 'cs-CZ' }), errors = [], log = [];
  page.on('console', (m) => log.push(`${m.type()}: ${m.text()}`)); page.on('requestfailed', (r) => log.push(`nenačteno: ${r.url()}`)); page.on('response', (r) => { if (r.status() >= 400) log.push(`${r.status()}: ${r.url()}`); });
  page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(/api\.open-meteo\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, o) { return get.call(this, kind, String(kind).startsWith('webgl') ? { ...o, preserveDrawingBuffer: true } : o); };
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', quality); url.searchParams.set('weather', 'climate'); url.searchParams.set('mode', 'sports');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game, null, { timeout: 90_000 }).catch((e) => { console.log('stránka se nenačetla, konzole:\n' + log.join('\n')); throw e; }); // chyba sestavení se pozná hned
  await page.waitForFunction(() => window.game?.started, null, { timeout: 600_000 });
  if (quality === 'ultra') await page.waitForFunction(() => window.game.view.ultra && window.game.player.avatar.ultra, null, { timeout: 600_000 });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => {
    const g = window.game;
    g.hud.notify = () => {};
    /** kamera `dist` m od hráče pod úhlem `turn` od směru `yaw`, ve výšce `up`; míří do výšky `look` nad chodidly */
    window.aim = (yaw, turn, dist, up, look) => { g.rig.update = () => { const p = g.player.pos, a = yaw() + turn; g.camera.position.set(p.x + Math.sin(a) * dist, p.y + up, p.z + Math.cos(a) * dist); g.camera.lookAt(p.x, p.y + look, p.z); }; };
    window.grab = async (count, gap) => { const frames = []; for (let i = 0; i < count; i++) { await g.waitSim(gap - 1e-4); frames.push(g.renderer.domElement.toDataURL('image/jpeg', 0.92)); } return frames; };
  });
  const save = (name, frames) => {
    frames.forEach((data, i) => writeFileSync(`${out}/${name}${frames.length > 1 ? `-${i + 1}` : ''}-${quality}.jpg`, Buffer.from(data.split(',')[1], 'base64')));
    console.log('snímky', name, frames.length, 'chyby', JSON.stringify(errors));
  };
  const series = async (name, count = 1, gap = 0.1) => save(name, await ev(([c, d]) => window.grab(c, d), [count, gap]));
  const settle = (s) => ev((n) => window.game.waitSim(n), s);
  const goTo = async (x, z, yaw = 0) => {
    await ev(([x, z, yaw]) => { const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z, yaw]);
    await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 150) && !window.game.world.pendingApply, [x, z], { timeout: 180_000 * T });
  };
  /** letní poledne bez deště, nebo zimní se sněhem */
  const day = (winter = false) => ev((winter) => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(2026, winter ? 1 : 6, 15); g.time.seconds = 12 * 3600;
    w.force('clear', 48, true); w.snowCover = winter ? 0.99 : 0; w.wet = 0;
  }, winter);
  for (const part of parts) {
    try {
      const { default: run } = await import(`./closeups/${part}.mjs`);
      await run({ page, ev, series, save, settle, goTo, day, quality });
      console.log('hotovo', part);
    } catch (e) { failed.push(part); console.log('SELHALO', part, e?.stack ?? e); }
    await ev(() => { delete window.game.rig.update; });
  }
  assert.deepEqual([...failed, ...errors], []);
  console.log('✓', parts.join(', '), quality);
} finally { await browser.close(); }
