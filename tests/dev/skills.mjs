// Krátký běh přes hranici úrovně: skutečný pohyb, hláška, účinek na výdrž, telefon a save.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started);
  const result = await page.evaluate(() => {
    const { player, input, rig } = window.game;
    input.setVirtual('KeyW', 1);
    input.setVirtual('ShiftLeft', 1);
    const step = () => player.update(1 / 60, rig.yaw);
    player.skills.fitness = 4999;
    player.godMode = true;
    const before = player.stamina;
    step();
    const baseDrain = before - player.stamina, frozen = player.skills.fitness;
    player.godMode = false;
    for (let i = 0; i < 50; i++) step();
    const note = Array.from(document.querySelectorAll('.notify')).some(el => el.textContent.includes('2'));
    player.train('run', 5000); // celkem přes 10 km, bez zrychlení produkčních hodnot
    const trained = player.stamina;
    step();
    input.setVirtual('KeyW', 0);
    input.setVirtual('ShiftLeft', 0);
    window.game.save();
    window.game.phone.toggle(true);
    return { frozen, note, points: player.skills.fitness, baseDrain, trainedDrain: trained - player.stamina };
  });
  assert.equal(result.frozen, 4999);
  assert.ok(result.points > 10000 && result.note && result.trainedDrain < result.baseDrain, JSON.stringify(result));
  await page.locator('#phone [data-a=skills]').click();
  assert.match(await page.locator('#phone').innerText(), /Kondice: úroveň 2 z 10/);
  assert.equal(await page.evaluate(() => window.game.constructor.loadSave().skills.fitness), result.points);
  const activity = await page.evaluate(() => {
    const g = window.game, p = g.player;
    g.phone.toggle(false);
    const bike = g.vehicles.vehicles.find(v => v.kind === 'ebike');
    g.vehicles.enter(bike);
    const start = p.skills.fitness;
    g.input.setVirtual('KeyW', 1);
    for (let i = 0; i < 30; i++) g.vehicles.update(1 / 60);
    const pedalling = p.skills.fitness;
    g.input.setVirtual('KeyW', 0);
    g.vehicles.update(1 / 60);
    const coasting = p.skills.fitness;
    g.vehicles.tryExit();
    const [x, z] = g.terrain.water.pools.find(pool => pool.id === 'troja').seeds[0];
    p.spawn(x, z);
    p.pos.y = g.terrain.water.levelAt(x, z) - 1.15;
    g.input.setVirtual('KeyW', 1);
    for (let i = 0; i < 30; i++) p.update(1 / 60, 0);
    g.input.setVirtual('KeyW', 0);
    return { start, pedalling, coasting, swimming: p.swimming, end: p.skills.fitness };
  });
  assert.ok(activity.pedalling > activity.start && activity.coasting === activity.pedalling
    && activity.swimming && activity.end > activity.coasting, JSON.stringify(activity));
  assert.deepEqual(errors, []);
  console.log('Běh, zákaz tréninku, hláška, delší sprint, Postava a uložená kondice: v pořádku.');
} finally { await browser.close(); }
