// ZZS/police career grades, translated career cards and visible rank marks on the player uniform.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/career-services.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.env.CAREER_SHOT_DIR ?? 'test-results/career-services';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, timeout: 180_000 });
  await page.evaluate(() => window.game.setPaused(true));
  await page.waitForSelector('#pause:not(.hidden)', { timeout: 30_000 });
  await checkRenderer(page);
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.click('#pause [data-act="look"]');
  await page.waitForSelector('#look-menu:not(.hidden)');
  await page.click('[data-tab="clothes"]');
  assert.equal(await page.locator('[data-uniform="ems-duty"]').isDisabled(), false);
  assert.equal(await page.locator('[data-uniform="police-duty"]').isDisabled(), false);
  await page.click('[data-uniform="ems-duty"]');
  const rankOne = await page.evaluate(() => {
    const preview = window.game.lookMenu.preview.avatar.root.getObjectByName('career-rank-insignia');
    const player = window.game.player.avatar.root.getObjectByName('career-rank-insignia');
    return { uniform: window.game.player.look.uniform, bars: preview?.geometry.attributes.position.count,
      playerBars: player?.geometry.attributes.position.count };
  });
  assert.deepEqual(rankOne, { uniform: 'ems-duty', bars: 24, playerBars: 24 }, 'rank I must show one generic chest bar');
  assert.match(await page.locator('.look-uniforms').innerText(), /Záchranná služba · výjezdová uniforma/);
  await page.screenshot({ path: `${out}/ambulance-rank-I.png` });

  await page.evaluate(() => {
    const g = window.game;
    for (let i = 0; i < 5; i++) g.missions.record('ambulance', { stars: 4, pay: 0, tip: 0 });
    g.lookMenu.refresh();
  });
  const rankTwo = await page.evaluate(() => ({
    rank: window.game.missions.ratings.ambulance.career ? window.game.missions.ratings.ambulance.completed >= 5 : false,
    bars: window.game.lookMenu.preview.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
    playerBars: window.game.player.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
  }));
  assert.deepEqual(rankTwo, { rank: true, bars: 48, playerBars: 48 }, 'rank II must change the visible insignia');
  await page.screenshot({ path: `${out}/ambulance-rank-II.png` });

  await page.evaluate(() => {
    const g = window.game;
    for (let i = 0; i < 10; i++) g.missions.record('ambulance', { stars: 4, pay: 0, tip: 0 });
    for (let i = 0; i < 15; i++) g.missions.record('police', { stars: 4, pay: 0, tip: 0 });
    g.lookMenu.refresh();
  });
  const rankThree = await page.evaluate(() => ({
    ambulance: window.game.missions.ratings.ambulance.completed,
    police: window.game.missions.ratings.police.completed,
    ambulanceBars: window.game.lookMenu.preview.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
    playerBars: window.game.player.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
  }));
  assert.deepEqual(rankThree, { ambulance: 15, police: 15, ambulanceBars: 72, playerBars: 72 }, 'rank III must show three bars');
  const sceneBudget = await page.evaluate(() => {
    const { renderer: r, scene, camera } = window.game, shadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.render(scene, camera);
    const counts = { calls: r.info.render.calls, triangles: r.info.render.triangles };
    r.shadowMap.autoUpdate = shadow;
    return counts;
  });
  assert.ok(sceneBudget.calls <= 150 && sceneBudget.triangles <= 400_000, `rank marker scene budget: ${JSON.stringify(sceneBudget)}`);
  await page.screenshot({ path: `${out}/ambulance-rank-III.png` });
  await page.click('[data-uniform="police-duty"]');
  assert.deepEqual(await page.evaluate(() => [
    window.game.lookMenu.preview.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
    window.game.player.avatar.root.getObjectByName('career-rank-insignia')?.geometry.attributes.position.count,
  ]), [72, 72],
    'police rank III must also show three bars');
  await page.screenshot({ path: `${out}/police-rank-III.png` });

  await page.click('#look-menu [data-act="close"]');
  await page.click('#pause [data-act="resume"]');
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.click('#phone [data-a="career"]');
  const careerCs = await page.locator('#phone').innerText();
  assert.match(careerCs, /Zdravotnický záchranář pro urgentní medicínu/);
  assert.match(careerCs, /Podpraporčík/);
  assert.match(careerCs, /naléhavější výjezdy/);
  await page.screenshot({ path: `${out}/career-phone-cs.png` });
  await page.locator('#phone').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.screenshot({ path: `${out}/career-phone-police-cs.png` });

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  const careerEn = await page.locator('#phone').innerText();
  assert.match(careerEn, /Paramedic specialising in emergency medicine/);
  assert.match(careerEn, /Podpraporčík/);
  assert.match(careerEn, /time-critical calls/);
  await page.evaluate(() => { window.game.phone.toggle(false); window.game.setPaused(true); });
  await page.waitForSelector('#pause:not(.hidden)', { timeout: 30_000 });
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.click('#pause [data-act="look"]');
  await page.click('[data-tab="clothes"]');
  assert.match(await page.locator('.look-uniforms').innerText(), /Ambulance service · duty uniform/);
  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`);
  console.log('ZZS i policie: samostatná kariéra, stupně, odemykání a viditelný hodnostní znak I/II/III; cs/en bez konzolových chyb.');
} finally {
  await browser.close();
}
