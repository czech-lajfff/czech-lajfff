// Šikmá střecha používá přesnou triangulaci LOD0 jako oporu při pádu; vstupní krok je pevný.
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL('/zkouska-strechy', process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }));
  await page.goto(url.href);
  await checkRenderer(page);

  const results = await page.evaluate(async () => {
    const { Player } = await import('/src/player/Player.ts');
    const { Collision } = await import('/src/world/Collision.ts');
    const { packWalkableRoofFaces } = await import('/src/world/buildingGeometry.ts');
    const info = { rec: { id: 71, h: 16, roof: 'gabled', t: 'house', p: [-10,-8, 10,-8, 10,8, -10,8] }, base: 0, top: 16 };
    const faces = packWalkableRoofFaces([info]);
    if (!faces?.length) throw new Error('Sedlová střecha nedostala kolizní trojúhelníky');
    const results = [];
    for (const hz of [30, 60, 120]) {
      const collision = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
        heightAt: () => 0, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
      collision.addTile('sedlova', [info], [], faces);
      const player = new Player({ axis: () => 0, isDown: () => false, pressed: () => false }, collision);
      player.spawn(0, -5.5);
      player.pos.y = 20; player.vel.y = 0; player.onGround = false; player.moveState = 'fall';
      const tick = () => player.update(1 / hz, 0);
      for (let frame = 0; frame < hz * 2 && !player.onGround; frame++) tick();
      const support = collision.groundAt(0, -5.5, 20).y;
      results.push({ hz, landed: player.onGround, state: player.moveState, y: player.pos.y, support });
    }
    return results;
  });
  console.log(results);
  assert.equal(results.length, 3);
  assert(results.every(r => r.landed && r.state === 'hardLand'));
  assert(results.every(r => Math.abs(r.y - r.support) < 0.01));
  assert(Math.max(...results.map(r => r.support)) - Math.min(...results.map(r => r.support)) < 0.01);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
