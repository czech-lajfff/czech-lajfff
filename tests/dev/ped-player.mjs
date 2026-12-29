// GAME_URL=... PW_GL=mesa xvfb-run -a node tests/dev/ped-player.mjs [--baseline] [--shots=directory]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game.started && window.game.peds.roads && window.game.peds.dress, null, { timeout: 30_000 * T });
  await clearWeather(page);

  const result = await page.evaluate(async (baseline) => {
    const g = window.game, sys = g.peds;
    const { generatePerson } = await import('/src/people/generator.ts');
    const { pedHazardMemory } = await import('/src/city/PedHazards.ts');
    const { STATE } = await import('/src/people/rig.ts');
    const x = 7, z = 5, y = g.collision.groundAt(x, z).y;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.roads.traffic.enabled = false; sys.rain = 0; sys.timer = Infinity;
    g.player.spawn(x, z, 0);
    const makePed = (px, pz) => {
      const seed = 78;
      const path = { pts: [px - 5, pz, px + 5, pz], cum: [0, 10], len: 10, bridge: false, loop: true, xs: [],
        src: { key: 'dev:ped-player', weight: 1 } };
      return {
        x: px, z: pz, y, h: 0, vx: 0, vz: 0, s: 5, dir: 1, speed: 1.25, pause: 99,
        state: STATE.STAND, lat: 0, side: 0, seed,
        look: generatePerson(seed, { temp: 24, month: 6 }), umbrella: false, umbrellaColor: 0,
        draw: null, hazard: pedHazardMemory(), hitCd: 0, lastX: null, lastXt: 0, xing: null, path,
      };
    };
    g.rig.update = () => {
      g.camera.position.set(x + 3.2, y + 2.1, z - 1.8);
      g.camera.lookAt(x + 0.2, y + 0.9, z + 0.45);
    };
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });

    const before = makePed(x, z + 0.65);
    sys.peds = [before];
    if (baseline) {
      // Na základní větvi: beze změny hry statický kontrolní záběr z téže pozice a se stejnou postavou.
      sys.update = () => {};
      sys.view.write([before], false, 1 / 60, g.camera.position);
      return { baseline: true, position: { x: before.x, z: before.z }, state: before.state };
    }

    // Předvídaný střet: chodec má volné místo na chodníku, proto uhne, neprojde hráčem.
    g.player.spawn(x, z, 0);
    g.input.setVirtual('KeyW', 1);
    const playerStart = { x: g.player.pos.x, z: g.player.pos.z };
    const dodge = makePed(x + 0.35, z + 3.5);
    sys.peds = [dodge];
    for (let i = 0; i < 80; i++) {
      g.player.update(1 / 60, 0, 100, false, 7);
      sys.update(1 / 60, null, false);
    }
    g.input.setVirtual('KeyW', 0);
    const dodgeResult = {
      finiteHeight: Number.isFinite(dodge.y),
      moved: Math.hypot(dodge.x - (x + 0.35), dodge.z - (z + 3.5)),
      active: dodge.hazard.playerDodgeActive,
      playerMoved: Math.hypot(g.player.pos.x - playerStart.x, g.player.pos.z - playerStart.z),
      clear: !g.collision.resolve(dodge.x, dodge.z, 0.35, dodge.y, 1.8).hit,
      distance: Math.hypot(dodge.x - x, dodge.z - z),
    };

    // Přímý dotyk při běhu vyvolá krátké strčení a klopýtnutí, nikoli zranění hráče.
    g.player.spawn(x, z, 0);
    g.player.vel.set(0, 0, 4);
    const contact = makePed(x, z + 0.65);
    sys.peds = [contact];
    sys.update(1 / 60, null, false);
    const contactResult = {
      finiteHeight: Number.isFinite(contact.y),
      state: contact.state,
      movedForward: contact.z - (z + 0.65),
      clear: !g.collision.resolve(contact.x, contact.z, 0.35, contact.y, 1.8).hit,
      playerState: g.player.moveState,
      impactUntil: contact.hazard.playerUntil,
    };

    // Impuls do zdi: vzorkování kolizí zastaví celou postavu před stěnou, nikoli za ní.
    const wallZ = z + 1.2;
    g.collision.addSegs('dev:ped-player-wall', [{ ax: x - 1.2, az: wallZ, bx: x + 1.2, bz: wallZ, base: y - 0.1, top: y + 2.5, id: -239 }]);
    g.player.spawn(x, z, 0); g.player.vel.set(0, 0, 4);
    const blocked = makePed(x, z + 0.65);
    sys.peds = [blocked];
    for (let i = 0; i < 20; i++) sys.update(1 / 60, null, false);
    const wallResult = {
      finiteHeight: Number.isFinite(blocked.y),
      state: blocked.state,
      z: blocked.z,
      beforeWall: blocked.z <= wallZ - 0.35 + 0.01,
      clear: !g.collision.resolve(blocked.x, blocked.z, 0.35, blocked.y, 1.8).hit,
    };
    g.collision.removeTile('dev:ped-player-wall');
    // Záběr stejného kontaktu: necháme doběhnout prolnutí pózy, simulace chodců zůstane zmrazená.
    sys.peds = [contact];
    sys.update = () => {};
    return { baseline: false, dodge: dodgeResult, contact: contactResult, wall: wallResult, stateValue: STATE.STUMBLE };
  }, baseline);

  if (!baseline) {
    assert(result.dodge.finiteHeight && result.contact.finiteHeight && result.wall.finiteHeight, `Výška chodců musí zůstat konečná: ${JSON.stringify(result)}`);
    assert(result.dodge.active, JSON.stringify(result.dodge));
    assert(result.dodge.moved > 0.5, JSON.stringify(result.dodge));
    assert(result.dodge.playerMoved > 0.1, JSON.stringify(result.dodge));
    assert(result.dodge.clear, JSON.stringify(result.dodge));
    assert(result.dodge.distance < 15, JSON.stringify(result.dodge));
    assert.equal(result.contact.state, result.stateValue, JSON.stringify(result.contact));
    assert(result.contact.movedForward > 0, JSON.stringify(result.contact));
    assert(result.contact.clear, JSON.stringify(result.contact));
    assert.equal(result.contact.playerState, 'idle', JSON.stringify(result.contact));
    assert(result.contact.impactUntil > 0, JSON.stringify(result.contact));
    assert.equal(result.wall.state, result.stateValue, JSON.stringify(result.wall));
    assert(result.wall.beforeWall && result.wall.clear, JSON.stringify(result.wall));
    console.log('Úhyb, strčení a zeď:', { dodge: result.dodge, contact: result.contact, wall: result.wall });
    await waitForSim(page, 0.4, Math.max(30_000, (0.4) * 6000));
  }
  if (shots) await page.screenshot({ path: `${shots}/${baseline ? 'main' : 'vysledek'}.png`, timeout: 30_000 * T });
  assert.deepEqual(errors, []);
  await browser.close();
} catch (error) {
  await browser.close();
  throw error;
}
