// Hospoda, restaurace, kavárna, obchody a pokoje (`flat`, `lodging:hotel:4`, `lodging:hostel`) uvnitř hry (interiors/ultra): stejné kamery ve dne a večer, počty hlavního průchodu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/room-shots.mjs [výstup] [druhy]
//   (`museum@mapy` = druh a název podniku, u muzea název určí sbírku: přírodní, technické, mapy, Anežský klášter)
//   [--quality=ultra|high] [--views=vchod,stul,vycep,stena] [--states=den,vecer] [--before=1] (snímky před úpravou: podrobná místnost se nevyžaduje)
//   doba může mít datum a sníh: `den:5-1`, `den:12-10+snih` (rajský dvůr kláštera); pohled `karta-en` přepne na chvíli jazyk
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/mistnosti/${quality}`, types = (pos[1] ?? 'pub,restaurant,cafe').split(',');
const views = arg('views', 'vchod,stul,vycep,stena').split(','), states = arg('states', 'den,vecer').split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const metrics = [], errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const requests = [];
  page.on('request', (r) => { if (/interiors\/ultra\/(ultraRoom|roomHome|roomShell|roomFurniture|roomMaterial)\.ts/.test(r.url())) requests.push(r.url()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  await startGame(page, { buttonTimeout: 120000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await page.evaluate(async () => { const g = window.game; g.hud.notify = () => {}; Object.defineProperty(g, 'homeKey', { get: () => true }); /* pokoje i bez nájmu */ document.querySelectorAll('#hud, #minimap, .hud, #stream-status').forEach((e) => { e.style.visibility = 'hidden'; }); await g.view.ready; });
  console.log('hra běží venku');
  assert.equal(requests.length, 0, 'zařízení místností se smí stáhnout až při vstupu');
  for (const type of types) for (const state of states) {
    console.log(`${type} ${state}: vstup`); // při ztrátě kontextu je z logu vidět, kde se to stalo
    await page.setViewportSize({ width: 320, height: 180 });
    await page.evaluate(([id, state]) => {
      const [type, name = 'Podnik'] = id.split('@');
      const g = window.game, p = g.player.pos;
      const [, part, month, day] = /^([a-z]+)(?::(\d+)-(\d+))?(\+snih)?$/.exec(state);
      g.time.setDate(2026, month ? +month : 11, day ? +day : 10); // měsíc od 1; bez data 10. listopad
      g.time.seconds = (part === 'den' ? 12.5 : 19.5) * 3600;
      g.city.weather.force('clear', 48, true); // světlo oken závisí na oblačnosti
      g.interiors.enter(type, name, p.x, p.z, 216);
    }, [type, state]);
    await page.waitForFunction(() => window.game.interiors.scene && !window.game.fading, null, { timeout: 240000 });
    await page.evaluate(() => window.game.interiors.warming);
    console.log(`${type} ${state}: místnost připravena`);
    // sníh až po skoku v čase, jinak by do prvního snímku roztál
    const snow = state.endsWith('+snih') ? 0.8 : 0;
    for (const view of views) {
      await page.setViewportSize({ width: 320, height: 180 });
      await page.evaluate(([view, id]) => {
        const type = id.split('@')[0], g = window.game, c = g.interiors.scene, room = g.player.collision.room ?? g.player.collision, W = room.x1 - room.x0, D = room.z1 - room.z0;
        const table = type === 'cafe' ? [2.6, -D / 2 + 5] : [W * 0.257, -D / 2 + 5.2];
        const cams = {
          vchod: [[0.9, 1.75, D / 2 - 0.7], [-0.5, 1.25, -D / 2]], stul: [[table[0] - 1.75, 1.5, table[1] + 1.7], [table[0], 0.8, table[1]]],
          vycep: [[1.1, 1.62, -D / 2 + 3.5], [-0.35, 1.35, -D / 2 + 1]], stena: [[-W * 0.02, 1.65, 1.2], [W / 2, 1.5, -1.4]],
        };
        // byt a pokoje: od dveří, k posteli, z rohu a zpět ke dveřím
        const bed = type === 'flat' ? 1 : -1;
        if (type === 'flat' || type.startsWith('lodging:')) Object.assign(cams, {
          vchod: [[0.35, 1.65, D / 2 - 0.45], [-0.15, 1.05, -D / 2]], stul: [[-bed * W * 0.12, 1.5, D * 0.12], [bed * (W / 2 - 1), 0.5, -D / 2 + 1.2]],
          vycep: [[-W / 2 + 1.1, 1.65, D / 2 - 1.5], [W / 2 - 0.4, 0.95, -D / 2 + 0.9]], stena: [[0.3, 1.6, -0.5], [-0.7, 0.95, D / 2]],
        });
        // kostel: loď od varhan, vitráže za lavicemi, oltář a pohled zpět na varhany
        if (type === 'church') Object.assign(cams, {
          vchod: [[1.1, 1.75, D / 2 - 4.2], [-0.4, 6.2, -D / 2]], stul: [[1.2, 1.65, 3], [-W / 2, 4.6, -5]],
          vycep: [[1.5, 1.65, -D / 2 + 9.5], [-0.2, 3.9, -D / 2]], stena: [[-0.6, 1.7, -5], [0.4, 6.4, D / 2]],
        });
        // muzeum: sál od pokladny, vitrína zblízka, zavěšený kus zespodu a pokladna s dveřmi
        if (type === 'museum') Object.assign(cams, {
          vchod: [[2.6, 1.75, D / 2 - 6], [-1, 3.1, -D / 2]], stul: [[-W * 0.3 + 1.75, 1.72, -D / 2 + 6.5], [-W * 0.3, 1.3, -D / 2 + 5]],
          vycep: [[1.6, 1.7, D / 2 - 1.2], [-0.8, 1.2, D / 2 - 5]], stena: [[W * 0.16, 1.7, -D * 0.12], [-W / 2, 4.2, D * 0.12]],
        });
        // divadlo: hlediště od pokladny, křesla zblízka, jeviště a pohled zpět na lóže
        if (type === 'theatre') Object.assign(cams, {
          vchod: [[1.4, 1.75, D / 2 - 5.6], [-0.4, 3.4, -D / 2]], stul: [[-W * 0.4, 1.6, -D / 2 + 8.4], [-1, 0.7, -D / 2 + 13]],
          vycep: [[2.2, 1.7, -D / 2 + 9], [-0.6, 3.1, -D / 2]], stena: [[-2.4, 1.7, -D / 2 + 7.2], [2, 3.9, D / 2]],
        });
        // Klementinum: pohled od šňůry do sálu, skříně zblízka, klenba a zpět ke dveřím
        if (type === 'klementinum-library') Object.assign(cams, {
          vchod: [[0.3, 1.75, 16.2], [-0.1, 3.4, -8]], stul: [[0.9, 1.7, 15.6], [-3.6, 2.4, 11.4]],
          vycep: [[-0.4, 1.7, 15.4], [0.3, 8.6, 5]], stena: [[0.6, 1.7, 15.5], [-0.8, 2.6, 19.4]],
        });
        // katedrála: loď od vchodu, boční loď s kaplí, oltář a pohled zpět na růžici
        if (type === 'vit-cathedral') Object.assign(cams, {
          vchod: [[1.0, 1.75, 23.5], [-0.3, 7.4, -20]], stul: [[6.9, 1.7, 1.5], [11.4, 2.3, -9]],
          vycep: [[1.3, 1.75, -15.4], [-0.1, 4.6, -26]], stena: [[-0.8, 1.7, -4.4], [0.6, 11, 28]],
        });
        // Obecní dům: síň od zadních řad, světlík, varhany a kruhový sál
        if (type === 'municipal-house') Object.assign(cams, {
          vchod: [[0.7, 1.75, 7.9], [-0.3, 5.4, -17]], stul: [[-0.4, 1.7, -9.2], [3.2, 8.4, 6]],
          vycep: [[0.5, 1.7, 23.6], [-0.4, 2.7, 15]], stena: [[-1.6, 1.7, 17.4], [1.6, 3.9, 25]],
        });
        // Fantova hala: vitráž nad vchodem, kavárna, kopule a ochoz z východní strany
        if (type === 'fanta-hall') Object.assign(cams, {
          vchod: [[0.4, 1.75, 7.2], [-0.2, 5.6, -11]], stul: [[-5.6, 1.7, 7.2], [-9.4, 1.5, 1.4]],
          vycep: [[0.6, 1.75, -9.6], [-0.3, 7.6, 8.5]], stena: [[5.4, 1.7, 6.6], [-3, 13, -8]],
        });
        // Anežský klášter (`anezsky`): předsálí se dvorem, východní rameno ambitu, dlouhá zeď kostela a galerie s řezbou
        if (type === 'anezsky') Object.assign(cams, {
          vchod: [[0.6, 1.75, 17], [0, 2.7, 6]], stul: [[8.6, 1.7, 5], [8.2, 1.9, -9]],
          vycep: [[-11.6, 1.7, 1], [-19, 4.6, -1.5]], stena: [[11.6, 1.7, 1], [19, 2.8, 1.5]],
          // jen na vyžádání (--views=socha,deska,dvur…): Kunhuta a deska Smrt Panny Marie zblízka, rajský dvůr z ambitu, z galerie a zevnitř, kartička obrazu
          socha: [[13.6, 1.75, 0.4], [15.15, 1.9, 0]], deska: [[18.4, 1.75, -11.3], [19.6, 1.95, -11.4]], dvur: [[-7.6, 1.7, 0.6], [0, 1.6, -0.6]], zahrada: [[-5.2, 2, 3.6], [3, 2.6, -3]], stin: [[4.7, 2.2, -4.5], [0.6, 0, -0.6]], listky: [[-2.2, 1.7, 1.6], [1.6, 0.2, -1.4]], pata: [[-17.4, 1.5, -6.5], [-19.6, 0, -9.5]], 'strom-2': [[-0.3, 1.7, 0.7], [1.4, 1.6, -1]], 'strom-8': [[-5.2, 2, 4.1], [1.15, 1.9, -0.75]], kmen: [[-0.1, 1.3, 0.4], [0.62, 0.7, -0.6]], kvet: [[-0.6, 1.6, 0.6], [0.4, 1.5, -0.1]], 'strom-3': [[-1.2, 1.7, 1.6], [1.15, 1.9, -0.75]],
          pruhled: [[13.4, 1.7, 0.25], [-4, 1.2, 0]], ambit: [[8.6, 1.7, 5.2], [7.6, 2.3, -8]], karta: [[18.8, 1.52, -10.75], [19.66, 1.5, -10.8]], 'karta-en': [[18.8, 1.52, -10.75], [19.66, 1.5, -10.8]], nahrobek: [[-15.265, 1.7, -4.2], [-15.265, 1.5, -13]], napis: [[-16.7, 1.5, -7.6], [-15.25, 0, -7.6]], 'kostel-lod': [[-15.265, 1.7, -12.4], [-15.265, 3.6, 13]],
        });
        const [eye, target] = cams[view];
        g.player.avatar.root.visible = false;
        g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
        void c;
      }, [view, type]);
      if (view.endsWith('-en')) await page.evaluate(async () => { const { ensureLanguage, setLanguage } = await import('/src/i18n/index.ts'); await ensureLanguage('en'); setLanguage('en'); });
      // i nulu: sníh z předchozí doby by jinak ležel i v květnu
      await page.evaluate((v) => { window.game.city.weather.snowCover = v; }, snow);
      await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
      // softwarové kreslení: simulace běží v malém okně, jen snímek je v plném
      await page.setViewportSize({ width: 1280, height: 720 });
      await waitForSim(page, 0.05, Math.max(30_000, (0.05) * 6000));
      await page.screenshot({ path: `${out}/${type.replaceAll(/[:@ ]/g, '_')}-${view}-${state.replaceAll(/[:+]/g, '_')}.jpg`, type: 'jpeg', quality: 94, timeout: 300000 });
      if (view.endsWith('-en')) await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('cs'));
      const info = await page.evaluate(() => {
        const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate, scene = g.interiors.scene;
        r.shadowMap.autoUpdate = false; r.info.autoReset = true; r.render(scene, g.camera); r.shadowMap.autoUpdate = auto;
        return { calls: r.info.render.calls, triangles: r.info.render.triangles, dressed: !!g.interiors.ultraRooms?.dressed, snow: g.city.weather.snowCover, date: `${g.time.today.d}. ${g.time.today.m}.`, quality: g.settings.quality };
      });
      assert.ok(snow ? info.snow > 0.6 : info.snow < 0.05, `sníh na snímku neodpovídá zadání, pokrývka je ${info.snow}`);
      const wanted = /:(\d+)-(\d+)/.exec(state); if (wanted) assert.equal(info.date, `${wanted[2]}. ${wanted[1]}.`, 'snímek je z jiného dne');
      assert.equal(info.quality, quality, 'snímek vznikl v jiné kvalitě, než je v zadání');
      if (arg('before', '')) { /* starší verze podrobnou místnost nemá */ } else if (quality === 'ultra') assert.ok(info.dressed, `${type}: v Ultra chybí podrobná místnost`); else assert.ok(!info.dressed);
      metrics.push({ type, view, state, ...info });
      console.log(`${type} ${view} ${state}: ${info.calls} draw callů, ${(info.triangles / 1000).toFixed(1)}k trojúhelníků`);
    }
    if (quality === 'ultra' && !arg('before', '')) {
      // čas samotné stavby geometrie na hlavním vlákně: místnost se postaví ještě jednou
      const ms = await page.evaluate(() => { const u = window.game.interiors.ultraRooms; u.undress(); const t = performance.now(); u.dress(); return performance.now() - t; });
      console.log(`${type} ${state}: stavba podrobné místnosti ${ms.toFixed(0)} ms`);
    }
    await page.evaluate(() => { const g = window.game; delete g.rig.update; g.player.avatar.root.visible = true; return g.interiors.exit(); });
    await page.waitForFunction(() => !window.game.interiors.scene && !window.game.fading, null, { timeout: 120000 });
  }
  if (quality !== 'ultra') assert.equal(requests.length, 0, 'mimo Ultra se zařízení místností nesmí stahovat');
  writeFileSync(`${out}/mereni.json`, JSON.stringify(metrics, null, 2) + '\n');
  assert.deepEqual(errors, []);
  console.log('✓ bez chyb v konzoli');
} finally { if (errors.length) console.log(errors.slice(0, 8).join('\n')); await browser.close(); }
