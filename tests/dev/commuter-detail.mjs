// Pevný spoj na skutečné trati, 15. června ve 13 hodin, bez pohybu při srovnání.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results/commuter-detail';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL).href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  for (const short of ['136', 'S1', 'S7']) {
    await page.evaluate(async short => {
      const kind = short === '136' ? 'bus' : 'train';
      const g = window.game, sys = g.transitSys;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      // Na souběžné koleji v Libni může náhodně stát rychlík mezi kamerou a jednotkou.
      // Vyčistíme pouze provoz v této testovací relaci, aby byl v obou záběrech srovnatelný vůz.
      for (const other of sys.cars.splice(0)) sys.hide(other);
      const mode = kind === 'train' ? 'rail' : kind;
      const line = sys.lines.find(l => l.route.mode === mode && l.route.short === short && l.variant.dir === 0);
      const i = kind === 'bus' ? line.variant.stops.findIndex(s => s.name === 'Bohdalec') : 1;
      const s = kind === 'train' ? line.stopS[0] + 90 : line.stopS[i] - 27;
      const car = { ...sys.makeMesh(kind, line), line, kind, s, temp: true, speed: 0, dwell: 9999, stoppedAt: i, next: i + 1, y: 0 };
      sys.cars.push(car);
      const [x,z,h] = line.track.sample(s - (kind === 'train' ? 7 : 5));
      g.player.spawn(x,z); g.player.setVisible(false);
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
      g.rig.update = () => {
        const y = car.mesh.position.y, along = kind === 'train' ? 18 : 10, across = kind === 'train' ? 13 : 8;
        g.camera.position.set(x + along*Math.sin(h) - across*Math.cos(h), y + 3.2, z + along*Math.cos(h) + across*Math.sin(h));
        g.camera.lookAt(x, y + 1.5, z);
      };
      await g.waitSim(2);
      if (!car.mesh.visible || !car.mesh.children[0]?.visible) throw Error('Vůz nebo tabule není vidět');
    }, short);
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.world.missingAround(g.player.pos.x, g.player.pos.z).missing && !g.world.lodPending;
    }, null, {timeout: 120000});
    await page.screenshot({path: out + '/' + short + '.jpg', quality: 92});
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await browser.close(); }
