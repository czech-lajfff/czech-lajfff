// Prohlídky u sv. Víta a v Josefově; --reference pořídí jen stejné venkovní záběry na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality, fixClock } from '../lib/fixed-scene.mjs';

const west = toLocal(50.090674, 14.399698);
const tower = toLocal(50.090555, 14.400585);
const oldNew = toLocal(50.0899517, 14.4184802);
const spanish = toLocal(50.090203, 14.421129);
const cemetery = toLocal(50.0891425, 14.4171151);
const shot = process.env.CATALOG_SHOTS;
const reference = process.argv.includes('--reference');
if (shot) mkdirSync(shot, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await fixClock(page, [2026, 6, 15]);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await checkQuality(page, 'medium');
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 30_000 * T });
  const time = (m, d, h) => ev(([m, d, h]) => {
    game.time.setDate(2026, m, d);
    game.time.seconds = h * 3600;
    game.time.paused = true;
  }, [m, d, h]);
  const move = async ([x, z], yaw = 0, pitch = 0.02) => {
    await ev(([x, z, yaw, pitch]) => {
      game.player.spawn(x, z, yaw);
      game.rig.target.copy(game.player.pos);
      game.rig.yaw = yaw;
      game.rig.pitch = pitch;
      game.rig.firstPerson = true;
      game.rig.snap();
    }, [x, z, yaw, pitch]);
    await wait(() => game.world.isAreaLoaded(game.player.pos.x, game.player.pos.z, 60) && !game.world.pendingApply);
  };
  const arrive = async (venue, point) => {
    await move(point);
    const ready = await wait(venue => game.attractions.doors.some(d => d.venue === venue && d.resolved), venue);
    await ready.dispose();
    const stand = await ev(venue => {
      const { x, z } = game.attractions.doors.find(d => d.venue === venue);
      return game.collision.freeSpot(x, z, 0.4, 0) ? [x, z] : null;
    }, venue);
    assert.ok(stand && Math.hypot(stand[0] - point[0], stand[1] - point[1]) <= 8.01, `Vstup není přístupný: ${venue}`);
    await move(stand);
  };
  const still = () => ev(() => game.waitSim(0.35));
  const screenshot = async name => {
    if (!shot) return;
    await still();
    await page.screenshot({ path: join(shot, name + '.jpg'), quality: 87 });
  };
  const key = async code => {
    await page.keyboard.down(code); await ev(() => game.waitSim(0.12)); await page.keyboard.up(code);
  };
  const dialog = page.locator('#dialog:not(.hidden)');
  const choice = dialog.locator('button:not(.secondary)');
  const close = () => dialog.locator('button.secondary').click();
  const open = async name => {
    await wait(name => game.offers.some(o => o.label.includes(name)), name);
    await key('KeyE');
    await dialog.waitFor();
    assert.match(await dialog.locator('h2').innerText(), new RegExp(name));
  };
  const enter = async type => {
    await choice.click();
    await wait(type => game.interiors.current?.type === type && !game.fading, type);
  };
  const leave = async (x, z) => {
    await ev(([x, z]) => { game.player.pos.set(x, 0, z); game.player.sync(); }, [x, z]);
    await key('KeyE');
    await wait(() => game.outdoors && !game.fading);
  };
  const money = () => ev(() => game.economy.money);
  const frameStats = () => ev(() => {
    const { calls, triangles } = game.renderer.info.render;
    return { calls, triangles };
  });

  await ev(() => { game.city.weather.force('clear', 999, true); game.city.weather.wet = 0; game.city.weather.snowCover = 0; });
  await time(6, 15, 13);
  if (shot) {
    await move([west[0] - 8, west[1] + 4], Math.atan2(8, -4), -0.13);
    await screenshot('katedrala-vstup');
    await move([-209, -274.8], Math.atan2(oldNew[0] + 209, oldNew[1] + 274.8), -0.06);
    await screenshot('josefov-vstup');
  }

  if (!reference) {
    await arrive('cathedral', west);
    const startMoney = await money();
    await time(6, 14, 11.5);
    await open('Katedrála sv. Víta');
    assert.match(await dialog.innerText(), /12:00/);
    assert.equal(await choice.count(), 0);
    await close();
    await time(6, 15, 16.5);
    await open('Katedrála sv. Víta');
    assert.match(await dialog.innerText(), /16:40/);
    await time(6, 15, 17);
    await choice.click();
    await dialog.waitFor();
    assert.equal(await choice.count(), 0);
    assert.equal(await money(), startMoney);
    await close();
    await time(6, 15, 13);
    await open('Katedrála sv. Víta');
    await enter('vit-cathedral');
    assert.equal(await money(), startMoney - 450);
    assert.equal(await ev(() => game.attractions.serialize().tickets.hrad), 20260616);
    await ev(() => game.setSettings({ ...game.settings, language: 'en' }));
    await leave(0, await ev(() => game.interiors.spots[0].z));
    await open('St Vitus Cathedral');
    assert.match(await dialog.innerText(), /valid ticket/);
    await close();
    await ev(() => game.setSettings({ ...game.settings, language: 'cs' }));

    await arrive('southTower', tower);
    await time(12, 10, 16.5);
    await open('Velká jižní věž');
    assert.match(await dialog.innerText(), /16:30/);
    assert.equal(await choice.count(), 0);
    await close();
    await time(12, 10, 17);
    await open('Velká jižní věž');
    assert.match(await dialog.innerText(), /17:00/);
    assert.equal(await choice.count(), 0);
    await close();
    await time(6, 15, 13);
    await open('Velká jižní věž');
    assert.match(await dialog.innerText(), /17:30/);
    await choice.click();
    await wait(() => game.interiors.current?.type === 'vit-tower' && !game.fading);
    assert.equal(await money(), startMoney - 650);
    await screenshot('vez-schody-pata');
    await ev(() => { game.player.pos.set(-2.8, 0, 0); game.player.sync(); });
    await key('KeyE');
    await wait(() => game.outdoors && !game.fading);

    await arrive('oldNew', oldNew);
    await time(6, 20, 13);
    await open('Staronová synagoga');
    assert.equal(await choice.count(), 0);
    await close();
    await time(6, 19, 13);
    await open('Staronová synagoga');
    await enter('josefov-old-new');
    assert.equal(await money(), startMoney - 1250);
    assert.equal(await ev(() => game.attractions.serialize().tickets.josefov), 20260622);
    await screenshot('staronova');
    console.log('Staronová synagoga:', await frameStats());
    await ev(() => { game.player.pos.set(1.7, 0, 0); game.player.sync(); });
    await wait(() => game.offers.some(o => o.label === 'Přečíst si o památce'));
    await key('KeyE');
    assert.match(await dialog.innerText(), /dvě lodi/);
    await close();
    await leave(0, 6.9);

    await arrive('spanish', spanish);
    await time(6, 22, 13);
    await open('Španělská synagoga');
    await enter('josefov-spanish');
    assert.equal(await money(), startMoney - 1250);
    await screenshot('spanelska');
    console.log('Španělská synagoga:', await frameStats());
    await leave(0, 6.9);

    await arrive('jewishCemetery', cemetery);
    await open('Starý židovský hřbitov');
    await enter('josefov-cemetery');
    assert.equal(await money(), startMoney - 1250);
    await screenshot('hrbitov');
    console.log('Starý židovský hřbitov:', await frameStats());
    await leave(0, 7.7);
    await time(6, 23, 13);
    await open('Starý židovský hřbitov');
    assert.match(await choice.innerText(), /600/);
    await close();

    // Fotopas z ulice: namířit na fasádu Španělské synagogy a použít stejné C jako hráč.
    const [tx, tz] = toLocal(50.09024, 14.42093);
    const x = spanish[0] + 8, z = spanish[1] + 4;
    await move([x, z], Math.atan2(tx - x, tz - z), -0.34);
    await key('KeyC');
    await key('KeyC');
    assert.equal(await ev(() => game.photo.taken.has('spanelska-synagoga')), true);
  }
  assert.deepEqual(errors, []);
  console.log('Katedrála a Josefov: ověřeno bez chyb v konzoli.');
} finally {
  await browser.close();
}
