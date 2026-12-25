// Titulky v nastavení a v HUD. Volitelně pevný srovnávací záběr u orloje: --shot=soubor.png [--baseline].
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { EDGE } from '../../src/data/roadCodec.mjs';

const shot = process.argv.find(arg => arg.startsWith('--shot='))?.slice(7);
const baseline = process.argv.includes('--baseline');
assert.ok(!baseline || shot, '--baseline patří ke srovnávacímu snímku');
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();

try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await checkRenderer(page);

  const checkbox = page.locator('#settings [data-toggle="soundCaptions"]');
  const settings = () => page.locator('#settings-btn').click();
  const close = () => page.locator('#settings [data-act="close"]').click();
  await settings();
  if (!baseline) {
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(), false);
    // Nepřesouvat fokus programově: ovládací prvek musí být v pořadí klávesy Tab.
    for (let i = 0; i < 80 && !await checkbox.evaluate(el => el === document.activeElement); i++) {
      await page.keyboard.press('Tab');
    }
    assert.ok(await checkbox.evaluate(el => el === document.activeElement), 'Volba musí být dosažitelná tabulátorem.');
    await page.keyboard.press('Space');
    assert.ok(await checkbox.isChecked());
  }
  await page.locator('#settings [data-toggle="muted"]').check();
  await close();

  if (!shot) {
    await page.reload();
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
    await settings();
    assert.ok(await page.getByRole('checkbox', { name: 'Titulky důležitých zvuků' }).isChecked());
    assert.ok(await page.locator('#settings [data-toggle="muted"]').isChecked());
    await close();
  }
  await startGame(page);
  await clearWeather(page);
  const caption = text => page.locator('#hud-captions > div:visible').filter({ hasText: text });
  const hide = text => caption(text).waitFor({ state: 'hidden', timeout: 15_000 * T });
  const show = async text => {
    await caption(text).waitFor({ timeout: 10_000 * T }).catch(async error => {
      const current = await page.evaluate(() => {
        const g = window.game, el = document.getElementById('hud-captions');
        return { text: el.textContent, hidden: el.hidden, captions: g.settings.soundCaptions, izs: g.roads.traffic.izsCar?.izs };
      });
      throw new Error(`Chybí titulek „${text}“. Stav HUD: ${JSON.stringify(current)}`, { cause: error });
    });
    console.log(`✓ ${text}`);
  };

  if (shot) {
    await page.evaluate(() => {
      const g = window.game, p = g.landmarks.orlojPos;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.climateTemp = () => 23;
      // Stejný čelní směr jako v orloj.mjs: kladná místní osa z míří od líce na náměstí.
      const a = -0.4252;
      g.player.spawn(p.x - 20 * Math.sin(a), p.z + 20 * Math.cos(a));
      g.player.avatar.root.visible = false;
      const eye = g.player.pos.clone().add({ x: 0, y: 1.7, z: 0 });
      g.rig.update = () => {
        g.camera.position.copy(eye);
        g.camera.lookAt(p.x, eye.y + 4, p.z);
      };
      g.roads.traffic.emergencyAt = Infinity;
      g.city.ambience.bellCooldown = Infinity;
      document.querySelector('#hud-notify').style.visibility = 'hidden';
    });
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.isAreaLoaded(p.x, p.z, 450) && g.world.pendingApply === 0;
    }, null, { timeout: 60_000 * T });
    await page.evaluate(() => window.game.onHour(13));
    if (!baseline) await show('Odbíjí orloj · vpředu');
    await page.screenshot({ path: shot });
  } else {
    await page.waitForFunction(() => !!window.game.roads.traffic.graph, null, { timeout: 60_000 * T });
    const siren = await page.evaluate(carForward => {
      const g = window.game, tr = g.roads.traffic;
      tr.emergencyAt = Infinity;
      g.city.ambience.bellCooldown = Infinity;
      const graph = tr.graph, p = g.player.pos, { len, flags } = graph.d.edges;
      const edge = graph.edgesNear(p.x, p.z, 260, e => {
        if (!tr.aiEdge(graph, e) || len[e] < 24) return false;
        const mid = graph.pointAt(e, len[e] / 2);
        return Math.hypot(mid.x - p.x, mid.z - p.z) < 280 && tr.tileLoaded(mid.x, mid.z);
      })[0];
      if (edge === undefined) return false;
      const car = tr.spawnEmergency('ambulance', { edge, forward: (flags[edge] & carForward) !== 0, s: len[edge] / 2, v: 4 });
      if (!car) return false;
      const update = () => {
        g.camera.position.set(car.x - 15, car.y + 3, car.z);
        g.camera.lookAt(car.x - 15, car.y + 3, car.z - 10);
      };
      g.rig.update = update;
      return true;
    }, EDGE.CAR_F);
    assert.ok(siren, 'Scénář nezaložil sanitku.');
    await show('Siréna sanitky · vpravo');
    assert.equal(await page.evaluate(() => window.game.audio.sirenLevel), 0);
    assert.equal(await caption('Siréna sanitky').locator('[aria-hidden]').textContent(), '→');
    const live = page.locator('#hud-captions-live');
    assert.equal(await live.getAttribute('aria-live'), 'polite');
    assert.ok((await live.ariaSnapshot()).includes('Siréna sanitky · vpravo'));
    const style = await caption('Siréna sanitky').evaluate(el => {
      const row = getComputedStyle(el);
      return { fg: row.color, bg: row.backgroundColor, px: parseFloat(row.fontSize) };
    });
    assert.deepEqual(style, { fg: 'rgb(247, 244, 238)', bg: 'rgb(20, 24, 30)', px: 16 });

    // Dvakrát tentýž snímek bez kroku simulace: proměnlivý provoz jinak rozhýbe maxima budget.mjs.
    const draw = await page.evaluate(() => {
      const g = window.game;
      const render = () => {
        g.renderer.render(g.scene, g.camera);
        const { calls, triangles } = g.renderer.info.render;
        return { calls, triangles };
      };
      document.querySelector('#hud-captions').hidden = true;
      const before = render();
      g.soundCaptionHud.update(g.camera, g.outdoors, performance.now());
      const shown = !document.querySelector('#hud-captions').hidden;
      return { before, after: render(), shown };
    });
    assert.ok(draw.shown);
    assert.deepEqual(draw.after, draw.before, 'Vykreslení titulků nesmí přidat geometrii.');
    console.log('✓ skrytý vs. viditelný HUD při stejné scéně: 0 draw callů a 0 trojúhelníků navíc');
    await page.evaluate(() => {
      const g = window.game, tr = g.roads.traffic, car = tr.izsCar;
      g.rig.update = () => {
        g.camera.position.set(car.x - 15, car.y + 3, car.z);
        g.camera.lookAt(car.x - 15, car.y + 3, car.z + 10);
      };
    });
    await show('Siréna sanitky · vlevo');
    assert.equal(await live.textContent(), 'Siréna sanitky · vpravo', 'Otočení kamery nesmí zopakovat hlášku čtečky.');
    await page.evaluate(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, largeText: true });
    });
    assert.equal(await caption('Siréna sanitky').evaluate(el => getComputedStyle(el).fontSize), '20px');

    await page.evaluate(() => {
      const g = window.game;
      const tr = g.roads.traffic;
      const i = tr.cars.indexOf(tr.izsCar);
      if (i !== -1) tr.removeCar(i);
      delete g.rig.update;
    });
    await hide('Siréna sanitky');

    const sources = await page.evaluate(() => {
      const g = window.game, a = g.city.ambience, p = g.player.pos;
      const tram = { x: p.x + 15, z: p.z, speed: 5 };
      const random = Math.random;
      const source = inside => {
        a.probeTimer = a.bellCooldown = 0;
        a.update(0, inside, { hour: 13, month: 6, daylight: 1, rain: 0, snow: 0, wind: 0 },
          p.x, p.z, [tram]);
        const cue = g.audio.captions.current(performance.now(), !inside).find(c => c.kind === 'tram');
        return { shown: !!cue, samePosition: cue?.source?.x === tram.x && cue?.source?.z === tram.z, directional: !!cue?.source };
      };
      Math.random = () => 0;
      try { return [source(false), source(true)]; }
      finally { Math.random = random; a.bellCooldown = Infinity; }
    });
    assert.deepEqual(sources, [
      { shown: true, samePosition: true, directional: true },
      { shown: true, samePosition: false, directional: false },
    ]);

    // Titulek svítí jen 2,5–4,6 s skutečného času. Tři zároveň by na pomalém stroji mohly zhasnout dřív, než na ně
    // dojde řada; proto se viditelné řádky zapisují při každém překreslení HUD.
    await page.evaluate(() => {
      const el = document.getElementById('hud-captions'), seen = (window.__captionsSeen = new Set());
      new MutationObserver(() => {
        for (const row of el.children) if (row.checkVisibility()) seen.add(row.textContent);
      }).observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
      const g = window.game;
      g.onHour(13);
      // Skutečný háček při odjezdu cestujícího a při hlášení zastávky; nečeká se na náhodnou linku.
      g.transitSys.departed({ kind: 'tram' });
      g.transitSys.announce({ kind: 'tram', stoppedAt: 0, line: { variant: { stops: [{ name: 'Újezd' }] } } });
    });
    for (const text of ['Odbíjí orloj', 'Zvonek tramvaje', 'Zastávka Újezd']) {
      await page.waitForFunction(t => [...window.__captionsSeen].some(s => s.includes(t)), text, { timeout: 10_000 * T })
        .catch(async error => {
          throw new Error(`Chybí titulek „${text}“, viděné: ${JSON.stringify(await page.evaluate(() => [...window.__captionsSeen]))}`, { cause: error });
        });
      console.log(`✓ ${text}`);
    }
    await page.evaluate(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, language: 'en' });
    });
    await show('Stop: Újezd');

    const beforeHearing = await page.evaluate(() => {
      const g = window.game;
      const north = () => {
        const p = g.player.pos;
        g.camera.position.set(p.x, p.y + 3, p.z);
        g.camera.lookAt(p.x, p.y + 3, p.z - 10);
      };
      g.rig.update = north;
      north();
      g.city.weather.strike({ dist: 600, az: 0, seed: 0.5 });
      return document.querySelector('#hud-captions').textContent.includes('Thunder');
    });
    assert.equal(beforeHearing, false, 'Hrom se nesmí ukázat s bleskem.');
    await show('Thunder · to the right');
    await hide('Thunder');

    await page.evaluate(() => window.game.setPaused(true));
    await page.locator('#pause [data-act="settings"]').click();
    const en = page.getByRole('checkbox', { name: 'Captions for important sounds' });
    await en.uncheck();
    await close();
    await page.locator('#pause [data-act="resume"]').click();
    await page.evaluate(() => window.game.onHour(13));
    assert.equal(await page.locator('#hud-captions').isVisible(), false);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage['prague-life-settings']).soundCaptions), false);
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ titulky zvuků, bez chyb v konzoli');
} finally {
  await browser.close();
}
