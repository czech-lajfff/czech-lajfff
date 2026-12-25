// Prosinec pod Karlovým mostem. --baseline pouze pořídí stejný pohled na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const baseline = process.argv.includes('--baseline'), out = process.env.SHOT_DIR ?? 'test-results/waterfowl';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-15T11:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 12, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(-706, 114);
    const y = g.terrain.waterLevelAt(-706, 78);
    g.rig.update = () => {
      g.camera.position.set(-706, y + 2.4, 66);
      g.camera.lookAt(-706, y + .9, 80);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(-706, 114).missing === 0, null, { timeout: 120000 });
  await page.screenshot({path: out + (baseline ? '/main.jpg' : '/prosinec.jpg')});
  if (!baseline) {
    const result = await page.evaluate(async () => {
      const g = window.game, sys = g.city.waterfowl;
      const winter = {...sys.counts}, r = g.renderer, gl = r.getContext();
      const pixels = () => {
        r.render(g.scene, g.camera);
        const p = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);
        return p;
      };
      const a = pixels();
      sys.mesh.visible = sys.wings.visible = false;
      const b = pixels(); sys.mesh.visible = sys.wings.visible = true;
      let changed = 0;
      for(let i=0;i<a.length;i+=4) if(Math.abs(a[i]-b[i])>12) changed++;
      g.time.setDate(2026, 6, 15);
      // Kalendář fauny se počítá po 0,2 s a hejna si ho drží 1 s; hned po skoku data proto ještě platí zimní počty.
      await g.waitSim(1.3);
      const summer = {...sys.counts};
      // Nad Šítkovským jezem není výška hladiny nulová. První instance je trup labutě.
      g.rig.update = () => g.camera.position.set(-544, 5, 2090);
      await g.waitSim(.35);
      const m = sys.mesh.instanceMatrix.array, [x, y, z] = m.slice(12, 15);
      const level = g.terrain.waterLevelAt(x,z);
      const hull = g.vehicles.vehicles.find(v => v.kind === 'paddle');
      hull.pos.set(x,level,z);
      await g.waitSim(.7);
      const gap = Math.hypot(m[12]-hull.pos.x,m[14]-hull.pos.z);
      return {winter, summer, changed, level, height: y-level, gap};
    });
    console.log(result);
    for(const k of ['swan','mallard','coot']) {
      assert.ok(result.summer[k]>0 && result.summer[k]<result.winter[k], k);
    }
    for(const k of ['gull','cormorant']) {
      assert.ok(result.winter[k]>0 && !result.summer[k], k);
    }
    assert.ok(result.level>1 && Math.abs(result.height-.16)<.03, 'Trup sedí na místní hladině');
    assert.ok(result.gap>=8.99, 'Labutě musí nechat místo šlapadlu');
    assert.ok(result.changed>100,'Hejno musí být vidět nad hladinou');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
