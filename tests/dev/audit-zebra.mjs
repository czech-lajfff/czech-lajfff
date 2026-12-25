import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
const date = [2026, 12, 22];
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 618 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, date);
  await page.goto(process.env.GAME_URL + '?quality=medium');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 * T });
  const [x, z] = toLocal(50.092600, 14.451901);
  await page.evaluate(([x, z, date]) => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.paused = true;
    g.time.setDate(...date);
    g.city.realWeather = false;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z);
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, [x, z, date]);
  await page.waitForFunction(([x,z]) => !window.game.world.missingAround(x,z).missing, [x,z], { timeout: 60000 * T });
  const crossing = await page.evaluate(([x,z]) => {
    const roads = window.game.scene.getObjectByName('roads');
    let best;
    roads.traverse(obj => {
      const g = obj.geometry;
      if (!g?.attributes.aRoad) return;
      const road = g.attributes.aRoad, pos = g.attributes.position;
      for (let i=0; i<pos.count; i++) {
        if ((Math.round(road.getW(i)) >> 8) !== 4) continue;
        const px=pos.getX(i), pz=pos.getZ(i), d=Math.hypot(px-x-19,pz-z);
        if (!best || d < best.d) best={ x:px, y:pos.getY(i), z:pz, d };
      }
    });
    return best;
  }, [x,z]);
  assert(crossing && crossing.d < 45, JSON.stringify(crossing));
  writeFileSync(out + '/camera.json', JSON.stringify(crossing));
  for (const [label,hour] of [['den',12],['noc',22]]) {
    await page.evaluate(async hour => {
      const g = window.game;
      g.time.seconds = hour * 3600;
      await g.waitSim(0.35);
    }, hour);
    for (let i=0; i<=15; i++) {
      const d = 98 - i * 5;
      await page.evaluate(([p,d,i]) => {
        const g = window.game;
        g.rig.update = () => {
          g.camera.position.set(p.x - d, p.y + 2.45, p.z + 7.8 - i * 0.25);
          g.camera.lookAt(p.x + 2, p.y + 0.05, p.z);
        };
        g.rig.update();
        if (g.time.seconds >= 22 * 3600) {
          const lamps = g.city.lamps;
          lamps.light.invalidate();
          for (let j=0;j<2;j++) lamps.updateLight(g.renderer,g.camera.position,true,Infinity,g.fires.light);
        }
      }, [crossing,d,i]);
      await page.screenshot({path:out+'/'+label+'-'+String(i).padStart(2,'0')+'.jpg',type:'jpeg',quality:90});
    }
  }
  assert.deepEqual(errors, []);
  console.log('32 snímků při pohybu, den a noc, vzdálenost 23–98 m');
} finally {
  await browser.close();
}
