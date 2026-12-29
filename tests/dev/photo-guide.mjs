// Karta průvodce při focení orloje na telefonu na výšku (#1620): složí se do řádku, střed rámečku zůstane volný,
// klepnutí pokyn rozbalí a sbalí. Šířky 320, 360 a 390 px, česky i anglicky, i s větším písmem.
// Při focení (i na počítači) se hráč dívá z očí, jeho postava v záběru není a z údajů zůstane jen čas;
// po zavření se vrátí původní pohled. Orloj, Týnský chrám a Husův pomník se zapíšou do fotopasu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/photo-guide.mjs [složka snímků] [cs|en]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const [out = 'test-results/photo-guide', only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const timeout = 30_000 * T, notes = [];
/** místo před radnicí, odkud hráč fotí ciferník */
const FRAME = { c: [-42.28, 56.76], a: -0.4252 };

/** Kamera vůči hráči, viditelnost postavy a údajů. */
const look = page => page.evaluate(async () => {
  const g = window.game;
  await g.waitSim(0.3);
  const c = g.camera.position, p = g.player.viewPos;
  return { away: Math.hypot(c.x - p.x, c.z - p.z), up: c.y - p.y, pitch: g.rig.pitch, firstPerson: g.rig.firstPerson, body: g.player.avatar.root.visible,
    moneyIdle: document.querySelector('#hud-money').hidden, shown: [...document.querySelectorAll('#minimap, #hud-vitals, #hud-money, #hud-ticket, #hud-energy, #hud-mission, #hud-wanted, #nav-panel, #hud-place, #hud-help, #hud-date, #hud-weather, #hud-clock')].filter(el => el.checkVisibility() && el.getBoundingClientRect().height).map(el => el.id) };
});
const throughLens = (seen, id) => {
  assert.ok(seen.away < 0.2 && seen.up > 1.2 && seen.up < 2, `${id}: kamera je v očích (${JSON.stringify(seen)})`);
  assert.equal(seen.body, false, `${id}: vlastní postava v záběru není`);
  assert.deepEqual(seen.shown, ['hud-clock'], `${id}: z údajů zůstane jen čas`);
};
const restored = (seen, before, id) => {
  assert.ok(seen.away > 1.5, `${id}: po zavření se kamera vrátí za postavu (${JSON.stringify(seen)})`);
  assert.equal(seen.body, true, `${id}: postava je zase vidět`);
  assert.ok(Math.abs(seen.pitch - before.pitch) < 1e-6 && seen.firstPerson === before.firstPerson, `${id}: pohled je jako před focením`);
  assert.ok(seen.shown.includes('minimap') && (seen.moneyIdle || seen.shown.includes('hud-money')), `${id}: údaje se vrátí (${seen.shown})`);
};

const browser = await launchBrowser({ longRun: true });
try {
  for (const lang of only ? [only] : ['cs', 'en']) {
    const context = await browser.newContext({ locale: lang === 'cs' ? 'cs-CZ' : 'en-GB', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage(), diagnostics = [];
    collectDiagnostics(page, diagnostics);
    await fixClock(page, [2026, 6, 15, 12]);
    const url = gameUrl();
    url.searchParams.set('quality', 'medium');
    url.searchParams.set('touch', '1');
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
    await page.evaluate(F => {
      const g = window.game, d = 18, heading = Math.atan2(Math.sin(F.a), -Math.cos(F.a));
      g.player.spawn(F.c[0] - Math.sin(F.a) * d, F.c[1] + Math.cos(F.a) * d, heading);
      g.rig.yaw = heading; g.rig.pitch = -0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, FRAME);
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 300); }, null, { timeout: 90_000 * T });
    const card = page.locator('#first-start'), fold = page.locator('#first-start-fold'), text = page.locator('#first-start p').first();
    await page.evaluate(() => { const o = window.game.onboarding; o.state = { ...o.state, done: ['controls', 'phone', 'trip', 'ticket'], skipped: false }; o.render(); });
    await expect(card).toHaveAttribute('data-step', 'photo', { timeout });
    await expect(fold).toBeHidden();
    await expect(text).toBeVisible();
    for (const large of [false, true]) {
      await page.evaluate(largeText => { const g = window.game; g.setSettings({ ...g.settings, largeText }); }, large);
      for (const [width, height] of [[320, 568], [360, 740], [390, 844], [844, 390]]) {
        const wide = width > height;
        const id = `${lang}-${width}${large ? '-pismo' : ''}`;
        await page.setViewportSize({ width, height });
        const before = await look(page);
        await page.locator('[data-touch="camera"]').tap();
        await expect(page.locator('#hud.camera')).toBeAttached({ timeout });
        await expect(page.locator('#touch.shooting')).toBeAttached({ timeout });
        const buttons = () => page.evaluate(() => [...document.querySelectorAll('#touch button')].filter(b => b.checkVisibility()).map(b => b.dataset.touch).sort().join());
        assert.equal(await buttons(), 'pause,shutter', `${id}: při focení zůstává jen spoušť a zavření`);
        const shutter = await page.locator('[data-touch="shutter"]').boundingBox();
        const close = await page.locator('[data-touch="pause"]').boundingBox();
        assert.ok(close.x + close.width > width - 40 && close.y < 40, `${id}: zavření je v rohu vpravo nahoře`);
        assert.ok(shutter.width >= 60 && shutter.x > width / 2 && shutter.y + shutter.height > height - 40, `${id}: spoušť je vpravo dole`);
        throughLens(await look(page), id);
        assert.doesNotMatch(await page.locator('#hud-notify').innerText(), /Foťák:|Camera:/, `${id}: hláška neopakuje úkol průvodce`);
        if (wide) {
          // na šířku se karta neskládá
          await expect(fold).toBeHidden();
          await page.waitForTimeout(700);
          await page.screenshot({ path: `${out}/${id}.png` });
          const hints = await page.locator('#hud-notify > *').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
          const guide = await card.boundingBox();
          for (const note of hints) assert.ok(note.right < width * 0.42 && note.top >= guide.y + guide.height, `${id}: hláška je vlevo pod kartou (${JSON.stringify({ note, guide })})`);
          await page.locator('[data-touch="pause"]').tap();
          await expect(page.locator('#touch.shooting')).toHaveCount(0, { timeout });
          assert.match(await buttons(), /camera.*jump.*run/, `${id}: po zavření se tlačítka vrátí`);
          restored(await look(page), before, id);
          continue;
        }
        await expect(fold).toBeVisible({ timeout });
        await expect(text).toBeHidden();
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${out}/${id}-slozena.png` });
        const seen = await page.evaluate(() => {
          const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
          const hit = (a, b) => a.width && b.width && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
          const card = box(document.querySelector('#first-start')), fold = document.querySelector('#first-start-fold');
          // karta nesmí do střední třetiny rámečku, kde je ciferník; krátká hláška nesmí do prostřední pětiny výšky
          const w = innerWidth - 80, h = innerHeight - 80, middle = part => ({ left: 40 + w / 3, right: 40 + 2 * w / 3, top: 40 + h * (1 - part) / 2, bottom: 40 + h * (1 + part) / 2, width: w / 3 });
          const over = [...document.querySelectorAll('#first-start, #hud-notify > *, #hud-prompt, #hud-mission')].filter(el => hit(box(el), middle(el.matches('#hud-notify > *') ? 1 / 5 : 1 / 3))).map(el => el.id || el.className);
          const covered = [...document.querySelectorAll('#touch button, #hud-now, #minimap, #hud-notify > *, #hud-vitals, #hud-money')].filter(el => hit(box(el), card)).map(el => el.id || el.dataset.touch || el.className);
          return { card, over, covered, lines: Math.round((fold.scrollHeight - 12) / parseFloat(getComputedStyle(fold).lineHeight)), wide: document.documentElement.scrollWidth > innerWidth, notify: [...document.querySelectorAll('#hud-notify > *')].map(box), quality: window.game.settings.quality };
        });
        notes.push({ id, ...seen });
        assert.deepEqual(seen.over, [], `${id}: střed rámečku zakrývá panel`);
        assert.deepEqual(seen.covered, [], `${id}: karta se kryje s ovládáním`);
        assert.ok(seen.card.height >= 44 && seen.card.height <= 56, `${id}: karta je jeden řádek (${seen.card.height} px)`);
        assert.equal(seen.wide, false, `${id}: stránka je širší než displej`);
        assert.equal(seen.quality, 'medium');
        // pravý okraj řádku leží nad plochou pro rozhlížení, klepnutí tam musí dojít taky
        const box = await fold.boundingBox();
        await page.touchscreen.tap(box.x + box.width - 8, box.y + box.height / 2);
        await expect(fold).toHaveAttribute('aria-expanded', 'true', { timeout });
        await expect(text).toBeVisible();
        await page.screenshot({ path: `${out}/${id}-rozbalena.png` });
        await fold.tap();
        await expect(text).toBeHidden({ timeout });
        await fold.tap();
        await expect(text).toBeVisible({ timeout });
        // zavřený fotoaparát vrátí celou kartu a příště začne zase složená
        await page.evaluate(() => window.game.photo.toggle());
        await expect(fold).toBeHidden({ timeout });
        await expect(text).toBeVisible();
        await expect(fold).toHaveAttribute('aria-expanded', 'false', { timeout });
        restored(await look(page), before, id);
      }
    }
    // Po fotce orloje ještě v hledáčku není ikona telefonu.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => {
      const g = window.game;
      g.onboarding.state = { ...g.onboarding.state, done: ['controls'] };
      g.photo.toggle(null);
      g.photo.taken.add('orloj');
    });
    await expect(card).toHaveAttribute('data-step', 'phone', { timeout });
    await expect(fold).toHaveText(lang === 'cs' ? 'Zavři foťák' : 'Close the camera', { timeout });
    await expect(page.locator('[data-touch=phone]')).toBeHidden();
    await fold.tap();
    await expect(text).toContainText('✕');
    await page.locator('[data-touch=pause]').tap();
    await expect(page.locator('[data-touch=phone]')).toBeVisible({ timeout });
    await expect(text).toContainText(lang === 'cs' ? 'Výlet' : 'Trip', { timeout });
    assert.deepEqual(diagnostics, [], `${lang}: chyby nebo varování v konzoli`);
    console.log(`✓ ${lang}: 320, 360 a 390 px, i větší písmo, konzole bez chyb`);
    await context.close();

    const desk = await browser.newContext({ locale: lang === 'cs' ? 'cs-CZ' : 'en-GB', viewport: { width: 1280, height: 720 } });
    const pc = await desk.newPage(), problems = [];
    collectDiagnostics(pc, problems);
    await fixClock(pc, [2026, 6, 15, 12]);
    const home = gameUrl();
    home.searchParams.set('quality', 'medium');
    await pc.goto(home.href);
    await startGame(pc, { buttonTimeout: 300_000 * T });
    await pc.evaluate(F => { const g = window.game, d = 18; g.player.spawn(F.c[0] - Math.sin(F.a) * d, F.c[1] + Math.cos(F.a) * d, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, FRAME);
    await pc.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 300); }, null, { timeout: 90_000 * T });
    // spodní lišta kláves drží na jednom řádku; po chvíli hry se schovává, změří se proto i skrytá
    const help = await pc.evaluate(() => {
      const el = document.getElementById('hud-help'), was = el.hidden, map = document.getElementById('minimap').getBoundingClientRect();
      el.hidden = false;
      const text = document.createRange();
      text.selectNodeContents(el);
      const lines = new Set([...text.getClientRects()].map(r => Math.round(r.top))).size, { left, width } = el.getBoundingClientRect();
      el.hidden = was;
      return { lines, width, gap: left - map.right };
    });
    assert.ok(help.width > 0 && help.lines === 1 && help.gap >= 0, `${lang}: lišta kláves je na jednom řádku vedle minimapy (${JSON.stringify(help)})`);
    // při úkolu vyfotit orloj hláška foťáku mlčí (kontroluje telefon výš); tady průvodce skončil a hláška přijde
    await pc.evaluate(() => { const o = window.game.onboarding; o.state = { ...o.state, skipped: true }; o.render(); });
    const before = await look(pc);
    assert.equal(before.body, true);
    await pc.keyboard.press('KeyC');
    await expect(pc.locator('#hud.camera')).toBeAttached({ timeout });
    await expect(pc.locator('#hud-notify')).toContainText(lang === 'cs' ? 'Foťák:' : 'Camera:');
    throughLens(await look(pc), `${lang}-pc`);
    // klávesa V pohled během focení nepřepíná, jinak by se po zavření vrátil jiný
    await pc.keyboard.press('KeyV');
    assert.equal((await look(pc)).firstPerson, false, `${lang}-pc: V při focení nic nemění`);
    for (const id of ['orloj', 'tyn', 'hus']) {
      await pc.evaluate(async id => {
        const { LANDMARKS } = await import('/src/data/landmarks.ts'), { toLocal } = await import('/src/geo/proj.ts');
        const g = window.game, lm = LANDMARKS.find(l => l.id === id), [x, z] = toLocal(lm.lat, lm.lon), c = g.camera.position;
        g.rig.yaw = Math.atan2(x - c.x, z - c.z);
        g.rig.pitch = Math.max(-0.9, -Math.atan2(g.collision.groundAt(x, z).y + (lm.photoHeight ?? 12) - c.y, Math.hypot(x - c.x, z - c.z)));
        await g.waitSim(0.3);
      }, id);
      await pc.screenshot({ path: `${out}/${lang}-pc-${id}.png` });
      await pc.keyboard.press('KeyC');
      await pc.waitForFunction(id => window.game.photo.taken.has(id), id, { timeout });
    }
    await pc.keyboard.press('Escape');
    await expect(pc.locator('#hud.camera')).toHaveCount(0, { timeout });
    restored(await look(pc), before, `${lang}-pc`);
    await pc.screenshot({ path: `${out}/${lang}-pc-po-zavreni.png` });
    assert.deepEqual(problems, [], `${lang}-pc: chyby nebo varování v konzoli`);
    console.log(`✓ ${lang}: počítač, tři památky z očí ve fotopasu`);
    await desk.close();
  }
} finally {
  writeFileSync(`${out}/mereni.json`, JSON.stringify(notes, null, 1));
  await browser.close();
}
