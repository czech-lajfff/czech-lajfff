// Davy (attractions/crowd.ts) v Ultra: Silvestr na Staroměstském náměstí, soukromá show u fontány a diváci u bungee. Lidé do 45 m
// v záběru musí mít tvar postavy, do 25 m bližší model a v davu do 12 lidí nesmí mít dva stejné oblečení, i když tentýž snímek kreslí ještě odraz ve Vltavě z jiné kamery.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/crowd-ultra.mjs [výstup] [--quality=medium|ultra] [--only=silvestr,fontana,bungee]
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const args = process.argv.slice(2), value = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = args.find((a) => !a.startsWith('--')) ?? 'test-results/crowd-ultra', quality = value('quality', 'ultra'), only = value('only', 'silvestr,fontana,bungee').split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = []; let failed = false;
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const check = (label, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${info ? ` – ${info}` : ''}`); failed ||= !ok; };
const until = (fn, arg = null) => page.waitForFunction(fn, arg, { timeout: 180_000 * T, polling: 200 });
const url = gameUrl();
url.searchParams.set('lang', 'cs'); url.searchParams.set('quality', quality);
console.log(`prohlížeč: ${describe(browser)}, kvalita ${quality}`);
/** bungee stojí jen v režimu Sports, ostatní davy jsou v běžném */
async function open(sports) {
  if (sports) url.searchParams.set('mode', 'sports'); else url.searchParams.delete('mode');
  await page.goto(url.href);
  await checkRenderer(page);
  if (!sports) await startGame(page);
  await until(() => window.game?.started);
  await page.addStyleTag({ content: '#hud, #hud *, #dialog, #minimap { visibility: hidden !important }' });
}
let sports = null;

const PLACES = {
  silvestr: { date: [2026, 12, 31], hour: 23.5, at: () => { const t = window.game.landmarks.market?.tree ?? { x: 0, z: 0 }; return [t.x - 14, t.z + 12]; }, crowd: () => window.game.attractions.newYear.crowd },
  fontana: { date: [2026, 8, 14], hour: 21.5, at: () => { const b = window.game.attractions.fountain.booth; return [b.x, b.z]; }, crowd: () => window.game.attractions.fountain.crowd, show: true },
  bungee: { date: [2026, 7, 4], hour: 13, at: () => { const c = window.game.attractions.bungee.controlPoint; return [c.x, c.z + 1.2]; }, crowd: () => window.game.scene.getObjectByName('bungee-spectators'), sports: true },
};
for (const name of only) {
  const P = PLACES[name];
  if (sports !== !!P.sports) await open(sports = !!P.sports);
  const [x, z] = await page.evaluate(P.at);
  await page.evaluate(([date, hour, x, z]) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = hour * 3600; g.economy.money = 100_000; g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [P.date, P.hour, x, z]);
  await until(([x, z]) => window.game.world.isAreaLoaded(x, z, 100), [x, z]);
  await page.evaluate((src) => { window.testCrowd = new Function(`return (${src})()`); }, P.crowd.toString());
  await until(() => window.testCrowd());
  if (P.show) {
    await page.evaluate(() => window.game.attractions.fountain.rent());
    await page.waitForTimeout(1500); await page.keyboard.press('Digit1');
    await until(() => window.game.attractions.fountain.running);
  }
  // kamera ve výšce očí 9 m od diváka, který má v okolí hráče kolem sebe nejvíc lidí
  await page.evaluate(() => {
    const g = window.game, c = window.testCrowd(), p = c.pos, n = p.length / 3, me = g.player.pos, near = [];
    for (let i = 0; i < n; i++) if (Math.hypot(p[i * 3] - me.x, p[i * 3 + 2] - me.z) < 40) near.push(i);
    let best = near[0] ?? 0, most = -1;
    for (const i of near) { let k = 0; for (const j of near) if (Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 2] - p[j * 3 + 2]) < 8) k++; if (k > most) { most = k; best = i; } }
    const bx = p[best * 3], by = p[best * 3 + 1], bz = p[best * 3 + 2], a = Math.atan2(me.x - bx, me.z - bz);
    if (!g.rig.testUpdate) { g.rig.testUpdate = g.rig.update.bind(g.rig); g.rig.update = (...q) => { const v = g.rig.testUpdate(...q), s = window.shotCam; g.camera.position.set(...s[0]); g.camera.lookAt(...s[1]); g.camera.updateMatrixWorld(true); return v; }; }
    window.shotCam = [[bx + Math.sin(a) * 9, by + 2.2, bz + Math.cos(a) * 9], [bx, by + 1.2, bz]];
  });
  await page.waitForTimeout(3000);
  await until(() => { const s = document.querySelector('#stream-status'); return !s || !s.textContent; });
  // softwarové Ultra kreslí snímek i přes sekundu: dav dožene pečení i výběr úrovní hned
  for (let k = 0; k < 2; k++) {
    await page.evaluate(async () => { const g = window.game, c = window.testCrowd(); for (let i = 0; i < 5000 && (i < 2 || c.queue.length); i++) c.update(g.camera, 0.25); await g.people.settle(g.camera, 60_000); });
    await page.waitForTimeout(1500);
  }
  // a vymění se postavy, které se právě objevují nebo mizí
  await until(() => { const c = window.testCrowd(), g = window.game; c.update(g.camera, 0.25); return !c.leaving.size && [...c.live].every((i) => c.covered[i]); });
  const boxes = await page.evaluate(() => {
    const c = window.testCrowd(), g = window.game, cam = g.camera.position, f = g.camera.getWorldDirection(cam.clone()), p = c.pos;
    let near = 0, plain = 0, close = 0, boxy = 0;
    for (let i = 0; i < c.liveId.length; i++) {
      const x = p[i * 3] - cam.x, y = p[i * 3 + 1] + 1 - cam.y, z = p[i * 3 + 2] - cam.z, d = Math.hypot(x, y, z);
      if (d > 40 || x * f.x + y * f.y + z * f.z < d * 0.9) continue;
      near++; if (c.liveId[i] < 0 && !c.mid[i]) plain++;
      if (d < 25) { close++; if (c.liveId[i] < 0 && c.mid[i] !== 2) boxy++; }
    }
    const worn = p.length / 3 <= 12 ? [...c.lookOf].map((k) => { const l = c.looks[k]; return `${l.cut}:${l.palette.slice(0, 4)}`; }) : [], info = g.renderer.info.render;
    return { seen: near, plain, close, boxy, same: worn.length - new Set(worn).size, frame: { tris: info.triangles, calls: info.calls }, ...c.stats() };
  });
  // mezistupeň má strop 150 postav, v hustém davu na Silvestra jsou nejvzdálenější jednoduché
  check(`${name}: lidé v záběru do 40 m mají tvar postavy`, boxes.seen > 0 && (boxes.plain === 0 || boxes.mid === 150), JSON.stringify(boxes));
  // bližších modelů je nejvýš 100, v hustém davu dostanou přednost nejbližší
  if (quality === 'ultra') check(`${name}: do 25 m v záběru nikdo hranatý`, boxes.boxy === 0 || boxes.near === 100, `${boxes.boxy} z ${boxes.close}`);
  check(`${name}: malý dav bez stejného oblečení`, boxes.same === 0);
  await page.screenshot({ path: `${out}/${name}-${quality}.png` });
}
check('bez chyb v konzoli', errors.length === 0, errors.join(' | '));
await browser.close();
if (failed) process.exit(1);
