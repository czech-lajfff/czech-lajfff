// #1129 – skutečná interakce v pasáži a u hlavního vstupu obchodního centra.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.env.OUT ?? 'artifacts/doors';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let site = null;
  const wait = async (phase, fn, arg) => {
    try {
      return await page.waitForFunction(fn, arg, { timeout: 120_000 * T });
    } catch (error) {
      if (site) {
        const state = await page.evaluate(({ x, z }) => {
          const g = window.game, p = g.player.pos;
          return {
            areaLoaded420: g.world.isAreaLoaded(x, z, 420),
            pendingApply: g.world.pendingApply,
            pendingDoorChecks: g.places.pendingDoorChecks,
            localReady: g.world.travelReady(x, z),
            returnReady: g.world.travelReady(p.x, p.z),
            position: p.toArray(),
            interior: g.interiors.current?.type,
            fading: g.fading,
            prompt: document.querySelector('#hud-prompt.show')?.textContent,
          };
        }, site).catch(error => ({ unavailable: error.message }));
        console.error(site.name, phase, JSON.stringify(state));
      }
      throw new Error([site?.name, phase].filter(Boolean).join(' · '), { cause: error });
    }
  };
  const move = (x,z,heading) => page.evaluate(([x,z,heading]) => {
    const g = window.game;
    g.player.spawn(x,z,heading);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x,z,heading]);
  const date = [2026, 6, 10];
  await fixClock(page, date);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 90_000 * T });
  await wait('spuštění', () => window.game?.started);
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
  }, date);
  for (const [name, x, z, heading, type] of [
    ['pasaz', -1798.81, -1347.70, .89, 'shop'],
    ['centrum', ...toLocal(50.072114, 14.4026545), Math.PI, 'shopping-centre'],
  ]) {
    site = { name, x, z };
    await move(x,z,heading);
    await wait('okolí před vstupem', ([x,z]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x,z,420) && g.world.travelReady(x,z);
    }, [x,z]);
    if (name === 'pasaz') {
      const readyDoor = await wait('dveře v pasáži', () => {
        const { places } = window.game;
        const d = places.doors.find(d => d.poi === 1493287867);
        return d && !places.placement.get(d)?.queued && [d.x,d.z,d.name];
      });
      const door = await readyDoor.jsonValue();
      await readyDoor.dispose();
      assert.ok(!door[2] && Math.hypot(door[0]-x,door[1]-z) < .1, JSON.stringify(door));
      await move(door[0],door[1],heading);
    }
    await wait('nabídka vstupu', () => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
    await page.keyboard.press('e');
    await wait('vstup', type => window.game.interiors.current?.type === type && !window.game.fading, type);
    if (name === 'centrum') {
      await move(0,12.1,0);
      await wait('nabídka odchodu', () => document.querySelector('#hud-prompt.show')?.textContent.includes('ven'));
      await page.keyboard.press('e');
    } else await page.evaluate(() => window.game.interiors.exit());
    await wait('odchod', () => window.game.canTravel && !window.game.interiors.scene && !window.game.fading);
    const [px,,pz] = await page.evaluate(async () => {
      await window.game.waitSim(.5);
      return window.game.player.pos.toArray();
    });
    assert.ok(Math.hypot(px-x,pz-z) <= 3, name);
    await wait('okolí po odchodu', ([x,z]) => window.game.world.travelReady(x,z), [px,pz]);
    console.log(name, px, pz);
    await page.screenshot({ path: out + '/' + name + '.png' });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
