// Lednové krmiště na Letné, stejná kamera a počasí i pro --baseline na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const baseline = process.argv.includes('--baseline'), dir = 'test-results/corvids';
mkdirSync(dir, {recursive:true});
const browser = await launchBrowser();
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}}), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-01-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium',process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', {timeout:180000});
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async ([x,z]) => {
    const g = window.game;
    g.time.setDate(2026,1,15); g.time.seconds = 12*3600; g.time.paused = true;
    g.city.weather.force('clear',48,true); g.city.weather.snowCover = 0; g.city.weather.wet = 0;
    g.player.spawn(x,z+14);
    await g.waitSim(1);
    g.rig.update = () => {
      const y = g.terrain.heightAt(x,z);
      g.camera.position.set(x+1,y+2.6,z+9);
      g.camera.lookAt(x,y+.12,z);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
  }, toLocal(50.0968,14.4171));
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x,p.z).missing === 0;
  },null,{timeout:120000});
  await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  // Bez posunu simulace porovnáme obraz se stejnou kamerou a změříme
  // skutečný příspěvek dávky, nikoli odhad podle počtu ostatních objektů.
  const scene = await page.evaluate(() => {
    const g = window.game, sys = g.city.pigeons, r = g.renderer, gl = r.getContext();
    const capture = () => {
      r.render(g.scene,g.camera);
      const n = r.info.render, calls = n.calls, tris = n.triangles;
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return {pixels,calls,tris};
    };
    const visible = sys.mesh.visible, withBirds = capture(); sys.mesh.visible = false;
    const without = capture(); sys.mesh.visible = visible;
    let changed = 0;
    for (let i=0; i<without.pixels.length; i+=4) if (Math.abs(withBirds.pixels[i]-without.pixels[i]) > 8) changed++;
    return {calls:withBirds.calls, tris:withBirds.tris, extra:withBirds.tris-without.tris,
      extraCalls:withBirds.calls-without.calls, changed};
  });
  console.log(scene);
  if (!baseline) assert.ok(scene.changed > 30 && scene.extraCalls === 1 && scene.extra <= 16*136);
  await page.screenshot({path:dir+(baseline ? '/main.jpg':'/hejno.jpg')});
  if (!baseline) {
    const noon = await page.evaluate(() => {
      const g = window.game, sys = g.city.pigeons, m = sys.mesh;
      const kinds = Array.from({length:m.count},(_,i)=>m.geometry.attributes.aPose.getZ(i));
      return {havrani:kinds.filter(k=>k===4).length,kavky:kinds.filter(k=>k===5).length,
        level:sys.corvidLevel, triangles:m.geometry.attributes.position.count/3};
    });
    console.log(noon);
    assert.ok(noon.havrani && noon.kavky && noon.level > .5);
    await page.evaluate(() => {window.game.time.seconds = 16.15*3600;});
    await page.waitForFunction(() => {
      const c = window.game.city;
      return !c.pigeons.corvidLevel && c.waterfowl.wings.count > 0;
    }, null, {timeout:120000});
    const flight = await page.evaluate(() => {
      const w = window.game.city.waterfowl.wings, a = w.instanceMatrix.array;
      // Kladná místní osa z míří po dráze; z Letné do Dejvic na severozápad.
      return { birds:w.count, triangles:w.geometry.attributes.position.count/3,
        west:a[8] < 0, north:a[10] < 0 };
    });
    console.log(flight);
    assert.ok(flight.west && flight.north && flight.triangles === 2);
    const summer = await page.evaluate(async () => {
      const g = window.game;
      g.time.setDate(2026,6,15); g.time.seconds=12*3600;
      await g.waitSim(.3);
      return [g.city.pigeons.corvidLevel,g.city.waterfowl.wings.count];
    });
    assert.deepEqual(summer,[0,0]);
    for (const [lat,lon] of [[50.1074,14.4120],[50.1278,14.3650]]) {
      await page.evaluate(([x,z]) => {
        const g = window.game;
        g.time.setDate(2026,1,15); g.player.spawn(x,z+14);
        g.rig.update = () => g.camera.position.set(x,g.terrain.heightAt(x,z)+3,z+9);
      },toLocal(lat,lon));
      await page.waitForFunction(() => window.game.city.pigeons.corvidLevel > .5,null,{timeout:120000});
    }
    await page.evaluate(async () => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.y = g.player.pos.y+180; };
      await g.waitSim(.3);
    });
    assert.equal(await page.evaluate(() => window.game.city.pigeons.corvidLevel),0);
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
