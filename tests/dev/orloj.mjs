// Staroměstský orloj (F5 B2, #57): ověření v prohlížeči.
// - Provozní hodiny: hráč stojí před orlojem, herní čas se posune přes celou hodinu 7, 8, 9, 23 a 0 h v češtině
//   i angličtině; průvod (strikeHour), zvonek (audio.chime) a hláška `ui.orloj` v HUD jen v 8, 9 a 23 h, text hlášky
//   v jazyce hry.
// - Model: vlastní orloj stojí (landmarks.sites), OSM skříň a fiála jsou skryté, pohyblivé díly mají instance.
// - Snímky (simulace stojí, snímek se kreslí ručně): průčelí z náměstí, ciferník, kalendář, okénka při průvodu
//   (20 s po odbití), šikmo zboku (líc na stěně bez prolínání), z dálky a v noci.
// - Stropy scény (tests/e2e/sceneBudget.mjs, druh `center`): Staroměstské nám. (bod budget.mjs) a zblízka před
//   orlojem při průvodu; kamera dokola po 30°, maximum hlavního i stínového průchodu.
// - Žádné chyby v konzoli.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/orloj.mjs --out=test-results/orloj [--no-shots]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { capsFor, checkScene, formatCheck } from '../e2e/sceneBudget.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const out = arg('out') ?? 'test-results/orloj';
const shots = !process.argv.includes('--no-shots');
mkdirSync(out, { recursive: true });
/** rámec orloje (landmarkRules.TOWERS, klíč orloj): střed, natočení, líc skříně (orlojModel.ORLOJ.face) */
const FRAME = { c: [-42.28, 56.76], a: -0.4252, face: 1.0 };
const OLD_TOWN = [50.08745, 14.42095];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };

const waitArea = async () => {
  await page.waitForFunction(() => {
    const g = window.game, w = g.world, p = g.player.pos;
    return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && w.lodPending === 0;
  }, null, { timeout: 90_000 }).catch(() => {});
  await page.waitForTimeout(2500);
};
/** hráč pěšky na místě (x, z) čelem k orloji, kamera za ním */
const placeAt = async (x, z, face = true) => {
  await page.evaluate(({ x, z, face, F }) => {
    const g = window.game;
    if (g.vehicles.current) g.vehicles.tryExit();
    // čelem k orloji: směr −z rámce (ve světě (sin a, −cos a))
    const heading = face ? Math.atan2(Math.sin(F.a), -Math.cos(F.a)) : 0;
    g.player.spawn(x, z, heading); g.rig.pitch = 0.15; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z, face, F: FRAME });
  await waitArea();
};
const sample = (steps) => page.evaluate(async (steps) => {
  const g = window.game, P = window.__budget;
  let calls = 0, tris = 0, shadowCalls = 0, shadowTris = 0;
  for (let i = 0; i < steps; i++) {
    if (steps > 1) g.rig.yaw += (Math.PI * 2) / steps;
    for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 0));
    const ri = g.renderer.info.render;
    calls = Math.max(calls, ri.calls); tris = Math.max(tris, ri.triangles);
    shadowCalls = Math.max(shadowCalls, P.shadowCalls); shadowTris = Math.max(shadowTris, P.shadowTris);
  }
  return { calls, tris, shadowCalls, shadowTris };
}, steps);

try {
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await waitGameProgress(page, { timeout: 60_000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    const P = (window.__budget = { shadowCalls: 0, shadowTris: 0, strikes: 0, chimes: 0 });
    const sm = g.renderer.shadowMap, smRender = sm.render.bind(sm), info = g.renderer.info;
    sm.render = function (...a) {
      const c0 = info.render.calls, t0 = info.render.triangles;
      smRender(...a);
      P.shadowCalls = info.render.calls - c0; P.shadowTris = info.render.triangles - t0;
    };
    const strike = g.landmarks.strikeHour.bind(g.landmarks);
    g.landmarks.strikeHour = () => { P.strikes++; strike(); };
    const chime = g.audio.chime.bind(g.audio);
    g.audio.chime = (...a) => { P.chimes++; return chime(...a); };
  });
  const pos = await page.evaluate(() => { const p = window.game.landmarks.orlojPos; return [p.x, p.z]; });
  await placeAt(pos[0], pos[1]);
  await page.waitForFunction(() => window.game.landmarks.sites.find((s) => s.name === 'Staroměstský orloj')?.placed === true, null, { timeout: 30_000 }).catch(() => {});

  // --- model -------------------------------------------------------------------------------------------------------
  const model = await page.evaluate(async () => {
    const g = window.game, b = g.landmarks.batches;
    const { isHiddenBuilding, TOWERS } = await import('/src/world/landmarkRules.ts');
    const t = TOWERS.find((x) => x.key === 'orloj');
    const site = g.landmarks.sites.find((s) => s.name === 'Staroměstský orloj');
    const all = g.buildings.infosNear(t.c[0], t.c[1], 30);
    const found = t.ids.filter((id) => all.some((i) => i.rec.id === id));
    const visible = all.filter((i) => t.ids.includes(i.rec.id) && !isHiddenBuilding(i.rec)).map((i) => i.rec.id);
    // pohyblivé díly: instance v dávkách (každý díl má vlastní instanci)
    const instances = b.all.reduce((n, x) => n + x.mesh.instanceCount, 0);
    return { placed: site?.placed, found: found.length, ids: t.ids.length, visible, instances, dist: g.player.pos.distanceTo(g.landmarks.orlojPos) };
  });
  check(model.placed === true, `vlastní model orloje stojí (sites: ${model.placed})`);
  check(model.found === model.ids && model.visible.length === 0, `OSM skříň a fiála skryté (${model.found}/${model.ids} nalezeno, viditelné: ${model.visible.join(', ') || 'žádná'}), instancí v dávkách ${model.instances}`);
  check(model.dist < 3, `hráč před orlojem (${model.dist.toFixed(1)} m od orlojPos)`);

  // --- provozní hodiny, HUD v cs a en -------------------------------------------------------------------------------
  for (const lang of ['cs', 'en']) {
    await page.evaluate((lang) => { const g = window.game; g.setSettings({ ...g.settings, language: lang }); }, lang);
    for (const h of [7, 8, 9, 23, 0]) {
      const r = await page.evaluate((h) => {
        const g = window.game, P = window.__budget, box = document.getElementById('hud-notify');
        // předchozí hodina: přechod do ní se nepočítá
        g.time.seconds = (h === 0 ? 24 : h) * 3600 - 30;
        g.time.advance(1);
        box.replaceChildren();
        const s0 = P.strikes, c0 = P.chimes;
        g.time.advance(60);
        return { hour: g.time.hour, strikes: P.strikes - s0, chimes: P.chimes - c0, texts: [...box.children].map((d) => d.textContent), t: g.landmarks.orlojT };
      }, h);
      const want = h >= 8 && h <= 23;
      const text = r.texts.find((x) => x.includes('🔔')) ?? '';
      const phrase = lang === 'cs' ? 'orloj odbíjí' : 'astronomical clock strikes';
      const okText = want ? text.includes(phrase) && text.includes(`${h}:00`) : text === '';
      check(r.hour === h && r.strikes === (want ? 1 : 0) && r.chimes === (want ? 1 : 0) && okText,
        `${lang} ${h}:00 → průvod ${r.strikes}, zvonek ${r.chimes}, HUD „${text}“${want ? '' : ' (mimo provozní hodiny)'}`);
    }
  }
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'cs' }); g.time.seconds = 12 * 3600; });

  // --- stropy scény ------------------------------------------------------------------------------------------------
  const [ox, oz] = toLocal(...OLD_TOWN);
  await placeAt(ox, oz, false);
  let m = await sample(12);
  let res = checkScene(m, capsFor('center', 'center:old-town'));
  check(res.ok, `Staroměstské nám. (bod budget.mjs): ${formatCheck(res)}`);
  await placeAt(pos[0], pos[1]);
  await page.evaluate(() => { const g = window.game; g.time.seconds = 14 * 3600 - 2; g.time.advance(3); });
  await page.waitForTimeout(12_000);
  const tProc = await page.evaluate(() => window.game.landmarks.orlojT);
  m = await sample(12);
  res = checkScene(m, capsFor('center', 'orloj:procession'));
  check(res.ok && tProc > 5, `zblízka před orlojem při průvodu (t = ${tProc.toFixed(1)} s): ${formatCheck(res)}`);
  // vlastní pohled na orloj zblízka (bez otáčení), během průvodu
  await page.evaluate(() => { const g = window.game; g.rig.yaw = g.player.heading; });
  m = await sample(1);
  res = checkScene(m, capsFor('center', 'orloj:procession-front'));
  check(res.ok, `pohled na orloj při průvodu: ${formatCheck(res)}`);

  // --- snímky ------------------------------------------------------------------------------------------------------
  if (shots) {
    await page.evaluate(() => {
      document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
      const w = window.game.city.weather; w.snowCover = 0; w.wet = 0;
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.game.renderer.setAnimationLoop(null));
    // [jméno, kamera (x, y, z) a cíl v rámci orloje, čas, průvod v s od odbití (−1 = klid)]
    const SHOTS = [
      ['orloj-front', [0, 6, 20], [0, 8, 1], 12.25, -1],
      ['orloj-dial', [0, 8.6, 6.5], [0, 8.6, 1], 12.25, -1],
      ['orloj-calendar', [0, 4.4, 5.6], [0, 4.7, 1], 12.25, -1],
      ['orloj-procession', [0, 10.4, 4.5], [0, 11, 1], 12.25, 20],
      ['orloj-procession-wide', [1, 4, 12], [0, 9.5, 1], 12.25, 12],
      ['orloj-side', [9, 7, 7], [0, 8, 0.5], 12.25, -1],
      ['orloj-west', [-10, 9, 6], [0, 9, 0.5], 12.25, -1],
      ['orloj-square', [22, 9, 30], [0, 13, 0], 12.25, -1],
      ['orloj-evening', [0, 6, 16], [0, 8.5, 1], 21.5, -1],
    ];
    for (const [name, cam, tgt, hours, t] of SHOTS) {
      await page.evaluate(({ cam, tgt, hours, t, F }) => {
        const g = window.game, L = g.landmarks;
        const c = Math.cos(F.a), s = Math.sin(F.a);
        const base = g.collision.groundAt(F.c[0], F.c[1]).y;
        const w = ([x, y, z]) => [F.c[0] + x * c - z * s, base + y, F.c[1] + x * s + z * c];
        g.time.seconds = hours * 3600;
        // průvod v čase t od odbití; t < 0: průvod (i nedoběhlý z měření) skončí, díly v klidu
        L.strikeHour(); L.update(t >= 0 ? t : 1e3, hours, g.time.date, g.player.pos);
        g.city.weather.force('clear', 48, true);
        for (let i = 0; i < 3; i++) g.frame(performance.now() + i * 16);
        g.renderer.setAnimationLoop(null);
        g.camera.position.set(...w(cam)); g.camera.lookAt(...w(tgt)); g.camera.updateMatrixWorld();
        g.renderer.render(g.scene, g.camera);
      }, { cam, tgt, hours, t, F: FRAME });
      await page.screenshot({ path: `${out}/${name}.png` });
      console.log(`  snímek ${out}/${name}.png`);
    }
  }
  check(errors.length === 0, `bez chyb v konzoli${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
