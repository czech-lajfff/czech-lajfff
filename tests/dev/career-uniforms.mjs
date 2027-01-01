// Rank-gated tram-driver uniforms in the character editor.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/career-uniforms.mjs
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/career-uniforms';
mkdirSync(out, { recursive: true });
const T = soft ? 4 : 1;
const browser = await launchBrowser();
const context = await browser.newContext({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const ev = fn => page.evaluate(fn);
const wait = fn => page.waitForFunction(fn, null, { timeout: 300_000 * T, polling: 100 });
const shot = async name => {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`  snímek ${out}/${name}.png`);
};

try {
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await ev(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await page.click('#look-btn');
  await wait(() => window.game.lookMenu.open);
  await page.click('[data-tab="clothes"]');

  const initial = await ev(() => ({
    summerDisabled: document.querySelector('[data-uniform="tram-summer"]').disabled,
    winterDisabled: document.querySelector('[data-uniform="tram-winter"]').disabled,
    rank: window.game.missions.ratings.tram?.completed ?? 0,
  }));
  check(initial.summerDisabled && initial.winterDisabled && initial.rank === 0, 'new career: both uniforms are locked');
  await shot('uniform-rank-I-locked');
  await page.click('#look-menu [data-act="close"]');
  await startGame(page);
  await waitGameProgress(page, { timeout: 300_000 * T });
  await ev(() => { window.game.time.seconds = 12 * 3600; window.game.setPaused(true); });
  await wait(() => window.game.pauseMenu.open);
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.click('#pause [data-act="look"]');
  await wait(() => window.game.lookMenu.open);
  await page.click('[data-tab="clothes"]');

  await ev(() => { for (let i = 0; i < 5; i++) window.game.missions.record('tram', { stars: 5, pay: 200, tip: 0 }); });
  await ev(() => window.game.lookMenu.refresh());
  const rankTwo = await ev(() => ({
    summerDisabled: document.querySelector('[data-uniform="tram-summer"]').disabled,
    winterDisabled: document.querySelector('[data-uniform="tram-winter"]').disabled,
  }));
  check(!rankTwo.summerDisabled && rankTwo.winterDisabled, 'rank II unlocks the warm-weather outfit only');
  await page.click('[data-uniform="tram-summer"]');
  const summer = await ev(() => window.game.player.look);
  check(summer.uniform === 'tram-summer' && summer.top === 0xc4c7c5 && summer.bottom === 0x33363a,
    'warm-weather outfit changes the top and trousers');
  await page.click('[data-tab="body"]');
  await page.click('[data-k="body"][data-v="woman"]');
  await page.click('[data-tab="clothes"]');
  check(await ev(() => window.game.player.look.uniform === 'tram-summer'), 'body change preserves the selected uniform');

  await ev(() => { for (let i = 0; i < 10; i++) window.game.missions.record('tram', { stars: 5, pay: 200, tip: 0 }); window.game.lookMenu.refresh(); });
  const rankThree = await ev(() => ({
    completed: window.game.missions.ratings.tram.completed,
    summerDisabled: document.querySelector('[data-uniform="tram-summer"]').disabled,
    winterDisabled: document.querySelector('[data-uniform="tram-winter"]').disabled,
  }));
  check(rankThree.completed === 15 && !rankThree.summerDisabled && !rankThree.winterDisabled, 'rank III unlocks the winter outfit');
  await page.click('[data-uniform="tram-winter"]');
  const winter = await ev(() => window.game.player.look);
  check(winter.uniform === 'tram-winter' && winter.cut === 'jacket' && winter.sleeves === 'long',
    'winter outfit includes a jacket with long sleeves');
  await shot('uniform-rank-III-winter');
  await ev(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'en' }); });
  check(await ev(() => document.querySelector('.look-uniforms h3').textContent) === 'Uniforms', 'uniform controls are localised in English');
  await ev(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'cs' }); });

  await page.click('[data-tab="body"]');
  await page.click('[data-k="body"][data-v="man"]');
  await page.click('[data-tab="clothes"]');
  await page.click('[data-k="top"] >> nth=0');
  check(await ev(() => window.game.player.look.uniform === undefined), 'customising clothes clears the uniform preset');
  await page.click('[data-uniform="tram-winter"]');
  await page.click('.look-uniform-option[data-uniform="civilian"]');
  check(await ev(() => window.game.player.look.uniform === undefined), 'personal-clothes option clears the uniform preset');
  await page.click('[data-uniform="tram-winter"]');
  await page.evaluate(() => window.game.lookMenu.close());
  const saved = await ev(() => {
    window.game.save();
    return JSON.parse(localStorage.getItem('prague-life-save')).look;
  });
  check(saved.uniform === 'tram-winter' && saved.cut === 'coat', 'selected uniform is saved');
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await page.click('#look-btn');
  await wait(() => window.game.lookMenu.open);
  await page.click('[data-tab="clothes"]');
  check(await ev(() => !document.querySelector('[data-uniform="tram-winter"]').disabled), 'saved rank unlocks the outfit on the title screen');
  await page.click('#look-menu [data-act="close"]');
  await startGame(page);
  await waitGameProgress(page, { timeout: 300_000 * T });
  check(await ev(() => window.game.player.look.uniform === 'tram-winter'), 'winter uniform is restored after loading');
} catch (e) {
  check(false, `exception: ${e?.stack ?? e}`);
} finally {
  check(errors.length === 0, `console has no errors${errors.length ? `:\n  ${errors.join('\n  ')}` : ''}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
