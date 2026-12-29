// Doklad cestujícího ve směně revizora (#199): na počítači i telefonu, česky i anglicky ho nic nepřekrývá a vejde se celý.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/inspector-hud', quality = process.env.QUALITY ?? 'medium';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const phone of [false, true]) {
    const context = await browser.newContext({ locale: 'cs-CZ', ...phone ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true } : { viewport: { width: 1000, height: 600 } } });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await fixClock(page, [2026, 6, 15, 6]);
    const url = new URL(`?quality=${quality}${phone ? '&touch=1' : ''}`, process.env.GAME_URL ?? 'http://localhost:5174/').href;
    await page.goto(url);
    await startGame(page, { buttonTimeout: 240000, input: phone ? 'touch' : 'keyboard' });
    await checkRenderer(page);
    await page.evaluate(async () => {
      const g = window.game, sys = g.transitSys;
      g.city.weather.force('clear', 999, true);
      if (!g.inspector.start()) throw Error('Směna nezačala');
      const car = sys.cars.find(c => c.kind === 'tram' && !c.historic && c.line.route.short === '22');
      const i = Math.floor(car.line.stopS.length / 3);
      Object.assign(car, { s: car.line.stopS[i], speed: 0, stoppedAt: i, next: i + 1, dwell: 9999 });
      const [x, z] = car.line.track.sample(car.s - car.partLen / 2);
      g.player.spawn(x, z);
      sys.place(car, g.player.pos);
      sys.board(car);
    });
    await page.waitForFunction(() => window.game.inspector.left.length > 0, null, { timeout: 120000 });
    if (phone) await page.locator('[data-touch=f]').tap({ timeout: 60000 });
    else await page.keyboard.press('KeyF');
    await page.waitForFunction(() => window.game.inspector.check?.state === 'show', null, { timeout: 60000 });
    const day = 86400000;
    for (const lang of ['cs', 'en']) {
      await page.evaluate((language) => { const g = window.game; g.setSettings({ ...g.settings, language }); }, lang);
      for (const kind of ['age', 'coupon', 'noProof']) {
        await page.evaluate(async ([kind, day]) => {
          const g = window.game, c = g.inspector.check, now = Date.UTC(2026, 5, 15), { generatePerson } = await import('/src/people/generator.ts');
          // doklad patří postavě: školáka i dospělého si test do vozu posadí
          const group = kind === 'coupon' ? 'adult' : 'child', fits = p => group === 'adult' || p.height >= 1.36;
          let look, seed = 1;
          do look = generatePerson(seed++, { temp: 18 }, group); while (!fits(look));
          g.people.setLook(c.who.id, look);
          c.group = kind === 'coupon' ? 'adult' : 'teen';
          c.doc = kind === 'age' ? { kind, born: now - 4000 * day } : kind === 'coupon' ? { kind, from: now - 20 * day, to: now + 10 * day } : { kind };
        }, [kind, day]);
        await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
        const name = `${phone ? 'telefon' : 'pc'}-${lang}-${kind}`;
        const seen = await page.evaluate(() => {
          const box = e => e.getBoundingClientRect(), prompt = document.getElementById('hud-prompt'), a = box(prompt), note = prompt.querySelector('.prompt-note');
          return { note: note?.textContent, first: !document.getElementById('first-start').hidden,
            inside: a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight, cut: note && note.scrollWidth > note.clientWidth + 1,
            ticket: document.getElementById('hud-ticket').textContent,
            buttons: ['e', 'f'].map(id => document.querySelector(`[data-touch=${id}]`)?.textContent) };
        });
        await page.screenshot({ path: `${out}/${name}.jpg`, quality: 92 });
        console.log(name, JSON.stringify(seen));
        assert.ok(seen.note && !seen.first && seen.inside && !seen.cut, name);
        assert.deepEqual(await hudOverlaps(page), [], `${name}: panely se překrývají`);
        if (phone) assert.deepEqual(seen.buttons, lang === 'cs' ? ['V pořádku', 'Nemá platný doklad'] : ['All in order', 'No valid ticket']);
        assert.match(seen.ticket, lang === 'cs' ? /služební průkaz/ : /staff pass/);
      }
    }
    // rozhodnutí jde provést i dotykem
    await page.evaluate(() => { const c = window.game.inspector.check; c.doc = { kind: 'none' }; c.valid = false; });
    if (phone) await page.locator('[data-touch=f]').tap(); else await page.keyboard.press('KeyF');
    await page.waitForFunction(() => window.game.inspector.check?.state === 'surcharge', null, { timeout: 60000 });
    if (phone) await page.locator('[data-touch=e]').tap(); else await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.inspector.shift?.fined === 1, null, { timeout: 60000 });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Doklad cestujícího: čitelný na počítači i telefonu, česky i anglicky.');
} finally { await browser.close(); }
