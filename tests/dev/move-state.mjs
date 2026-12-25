// Stejný Player, Avatar a Collision jako ve městě; pevný krok, rovný terén a dvě známé střechy.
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
  const trace = await page.evaluate(async () => {
    const { nextMove } = await import('/src/player/moveState.ts');
    const air = { grounded: false, vy: -2, moving: true, running: false, actionPressed: false,
      gripHeld: false, sideways: false, finished: false, ledge: null };
    const grip = { gripHeld: true, ledge: { rise: 1, clearAbove: true, clearSide: true } };
    let state = 'walk';
    return [{}, grip, { ...grip, sideways: true }, {}, { grounded: true, vy: -8 },
      { grounded: true, finished: true }].map(input => state = nextMove(state, { ...air, ...input }));
  });
  assert.deepEqual(trace, ['fall', 'hang', 'shimmy', 'fall', 'roll', 'walk']);
  for (const hz of [30, 60, 120]) {
    const result = await page.evaluate(async hz => {
      const { Player } = await import('/src/player/Player.ts');
      const { Collision } = await import('/src/world/Collision.ts');
      const c = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
        heightAt: () => 0, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
      let jump = false, walk = false;
      const player = new Player({ axis: a => Number(walk && a === 'KeyS'), isDown: () => false,
        pressed: () => jump }, c);
      const tick = () => player.update(1 / hz, 0);
      const box = (id, x, h) => ({ rec: { id, h, p: [x,0,x+4,0,x+4,2,x,2] }, base: 0, top: h, flatTop: true });
      const lowWall = box(1,0,1.1);
      lowWall.rec.t = 'city_wall'; lowWall.flatTop = false;
      c.addTile('zkouska', [lowWall, box(2,8,2.4), box(3,16,6)]);
      player.spawn(2,-0.4);
      jump = true; tick(); jump = false;
      if (hz > 60) tick(); // první půlkrok stisk podrží, druhý jej zpracuje
      const climb = player.moveState;
      for (let k = 0; k < hz/2; k++) tick();
      const wall = player.pos.y;
      const drops = [];
      for (const [x,h] of [[10,2.4],[18,6]]) {
        player.spawn(x,1,0,h);
        walk = true;
        const states = new Set();
        for (let k = 0; k < 5*hz; k++) { tick(); states.add(player.moveState); }
        drops.push({ states: [...states], final: player.moveState });
      }
      walk = false;
      player.spawn(30, 0); jump = true; tick(); jump = false;
      const normal = new Set();
      for (let k = 0; k < hz; k++) { tick(); normal.add(player.moveState); }
      const canopy = box(4,30,2.4);
      canopy.rec.minH = 2.0; c.addTile('strop', [canopy]);
      player.spawn(32,1,0,0); tick(); tick();
      jump = true; tick(); jump = false;
      let peak = 0;
      for (let k = 0; k < hz; k++) { tick(); peak = Math.max(peak, player.pos.y); }
      if (peak > 0.20001 || peak < 0.19 || c.groundAt(32,1,2.4).y !== 2.4)
        throw Error('Skok pod nízkou deskou nebo opora shora: ' + peak);
      // Tentýž krátký stisk je na bruslích brzda, ani před nízkou zdí nesmí spustit výlez.
      player.spawn(2,-0.4); player.skating = true; player.vel.z = 1;
      jump = true; tick(); jump = false;
      if (hz > 60) tick();
      if (player.moveState === 'climb' || !player.onGround || player.vel.z >= 0.95)
        throw Error('Stisk na bruslích nezabrzdil');
      return { climb, wall, drops, normal: [...normal] };
    }, hz);
    assert.equal(result.climb, 'climb');
    assert.equal(result.wall, 1.1);
    assert(result.drops[0].states.includes('roll') && result.drops[1].states.includes('hardLand'));
    assert(result.drops.every(drop => drop.final === 'walk'));
    assert(!result.normal.includes('stagger') && result.normal.includes('fall'));
    console.log(hz, result);
  }
  assert.deepEqual(errors, []);
  console.log(trace.join(' → '));
} finally {
  await browser.close();
}
