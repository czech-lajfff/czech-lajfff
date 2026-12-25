// Pevné čelo linky 136 na Bohdalci a vůz na volné trati pod Nebozízkem.
// GAME_URL určuje checkout, první argument adresář pro JPG.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results/bus-detail';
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
  for (const kind of ['bus', 'funicular', 'train']) {
    await page.evaluate(async kind => {
      const g = window.game, sys = g.transitSys;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      const mode = kind === 'train' ? 'rail' : kind;
      const short = kind === 'train' ? 'S1' : kind === 'bus' ? '136' : null;
      const line = sys.lines.find(l => l.route.mode === mode && (!short || l.route.short === short) && l.variant.dir === 0);
      const i = kind === 'bus' ? line.variant.stops.findIndex(s => s.name === 'Bohdalec') : 1;
      const s = kind === 'train' ? line.stopS[0] + 90 : line.stopS[i] - (kind === 'bus' ? 27 : 55);
      const car = { ...sys.makeMesh(kind, line), line, kind, s, temp: true, speed: 0, dwell: 9999, stoppedAt: i, next: i + 1, y: 0 };
      sys.cars.push(car);
      if (kind === 'bus' && sys.signs) {
        const tabule = car.mesh.children;
        if (tabule.length !== 1 || tabule[0].geometry.attributes.uv.count !== 8 ||
            sys.signs.key(line) !== line.route.short + ' ' + line.variant.headsign) {
          throw Error('Čelní a boční tabule musí sdílet mesh i buňku atlasu s cílem GTFS');
        }
      }
      const [x,z,h] = line.track.sample(s - 5);
      g.player.spawn(x,z); g.player.setVisible(false);
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
      g.rig.update = () => {
        const y = car.mesh.position.y, along = 8, across = 8;
        g.camera.position.set(x + along*Math.sin(h) - across*Math.cos(h), y + 3.2, z + along*Math.cos(h) + across*Math.sin(h));
        g.camera.lookAt(x, y + 1.5, z);
      };
      await g.waitSim(2);
      if (!car.mesh.visible || !car.mesh.children[0]?.visible) throw Error('Vůz nebo tabule není vidět');
    }, kind);
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.world.missingAround(g.player.pos.x, g.player.pos.z).missing && !g.world.lodPending;
    }, null, {timeout: 120000});
    await page.screenshot({path: out + '/' + kind + '.jpg', quality: 92});
    if (kind !== 'funicular') {
      await page.evaluate(async () => {
        const g = window.game;
        g.time.seconds = 23 * 3600;
        await g.waitSim(2);
      });
      await page.screenshot({path: out + '/' + kind + '-noc.jpg', quality: 92});
    }
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await browser.close(); }
