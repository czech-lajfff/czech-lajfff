// Stejný Player, Avatar a Collision jako ve městě; pevný krok, rovný terén a známá hrana.
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL('/zkouska-pohybu', process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }));
  await page.goto(url.href);
  await checkRenderer(page);

  const result = await page.evaluate(async () => {
    const { Player } = await import('/src/player/Player.ts');
    const { Collision } = await import('/src/world/Collision.ts');
    const { probeGrip } = await import('/src/player/ledges.ts');
    const c = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
      heightAt: () => 0, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
    c.addTile('garaz', [{ rec: { id: 1, h: 2.4, p: [0,0,4,0,4,4,0,4] }, base: 0, top: 2.4, flatTop: true }]);
    let jump = true, held = true, side = 0, forward = 0;
    const p = new Player({ axis: a => a === 'KeyS' ? forward : side, isDown: k => held && k === 'Space',
      pressed: () => jump }, c);
    const tick = () => p.update(1/60, 0);
    p.spawn(2,-0.4);
    tick(); jump = false;
    for (let k=0; k<30; k++) tick();
    const hang = p.moveState;
    side = 1;
    for (let k=0; k<30; k++) tick();
    const shimmy = p.moveState, x = p.pos.x;
    side = 0; forward = 1; tick();
    const climb = p.moveState;
    for (let k=0; k<30; k++) tick();
    const roof = p.pos.y;

    // Pád k hraně, dobrovolné puštění a odstranění dlaždice během visu.
    const fall = () => {
      p.spawn(2,-0.4); p.pos.y = 1; p.vel.y = -4; p.onGround = false;
      p.moveState = 'fall'; forward = 0; held = true; tick();
      return p.moveState;
    };
    const caught = fall(); held = false; tick(); const release = p.moveState;
    fall();
    // Mřížka husté ulice plus vzdálené dlaždice; měří se dotaz, ne doba snímku.
    for (let i=0; i<10000; i++) {
      const x = i<24 ? 6+i/10 : 100+2*i;
      c.addSeg({ ax: x, az: 0, bx: x, bz: 2, base: 0, top: 3, id: -1 });
    }
    const local = c.gripSegmentsNear(2,-0.4,0.75).length;
    const count = 20000, start = performance.now();
    for (let i=0; i<count; i++) probeGrip(c, 1+i%3, 0.7, -0.4, 0);
    const us = (performance.now()-start)*1000/count;
    c.removeTile('garaz'); tick();
    return { hang, shimmy, x, climb, roof, caught, release, unload: p.moveState, local, us };
  });
  console.log(result);
  assert.deepEqual([result.hang,result.shimmy,result.climb,result.caught,result.release,result.unload],
    ['hang','shimmy','climb','hang','fall','fall']);
  assert(Math.abs(result.x-2.5)<1e-5);
  assert(result.local < 40);
  assert.equal(result.roof, 2.4);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
