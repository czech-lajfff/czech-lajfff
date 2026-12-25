// BUS_SHOT=/tmp/pred.jpg na main, BUS_SHOT=/tmp/po.jpg na větvi. Stejná kamera a stejný nástupní označník.
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}, locale:'cs-CZ'});
  await fixClock(page,[2026,6,15]);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout:180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.seconds = 13*3600; g.time.paused = true;
    const line = g.transitSys.lines.find(l => l.route.short === '112' && l.variant.dir === 0);
    const [x,z,h] = line.track.sample(line.stopS[0]);
    g.player.spawn(x,z);
    if (g.busDriver) {
      g.busDriver.start(g.busDriver.runs.find(r => r.line === line), false);
      if (g.busDriver.shift?.car.line !== line) throw Error('Řízená 112 se u označníku nevystavila');
    }
    g.rig.update = () => {
      const along = 9, side = 7, height = 5;
      const y = g.collision.groundAt(x,z).y;
      g.camera.position.set(x+Math.sin(h)*along-Math.cos(h)*side, y+height, z+Math.cos(h)*along+Math.sin(h)*side);
      g.camera.lookAt(x,y+1.6,z);
    };
    await g.waitSim(2);
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return !g.world.missingAround(g.player.pos.x,g.player.pos.z).missing && !g.world.lodPending;
  },null,{timeout:120000});
  await page.screenshot({path:process.env.BUS_SHOT ?? 'test-results/bus-driver.jpg', quality:90});
} finally { await browser.close(); }
