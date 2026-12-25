// Staré vydané dlaždice výběhy neobsahují: podstrčíme malý manifest, ne produkční data.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  await page.route('**/world/index.json', async route => {
    const response = await route.fetch(), manifest = await response.json();
    manifest.dogPlaces = { parks: [{ p: [5.6,-1,6.4,-1,6.4,1,5.6,1] }], parkNodes: [], bags: [] };
    await route.fulfill({ json: manifest });
  });
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game.peds.count > 0, null, { timeout: 120000 });
  const result = await page.evaluate(() => {
    const pop = window.game.peds, p = pop.peds[0];
    const saved = { ...p };
    try {
      Object.assign(p, { path: { ...p.path, pts: [0,0,40,0], cum: [0,40], len: 40, bridge: false, loop: false },
        xing: null, dir: 1, s: 30, dog: { bag: false }, pause: 0 });
      pop.spawnTick();
      const direction = p.dir;
      p.dir = 1; p.dog.bag = true; pop.spawnTick();
      const binDirection = p.dir;
      p.s = p.x = 4.5; p.z = 0; p.dog.bag = false; pop.spawnTick();
      const outside = p.pause;
      p.s = p.x = 6; pop.spawnTick();
      return [direction, binDirection, outside, p.pause];
    } finally { Object.assign(p,saved); if (!saved.dog) delete p.dog; }
  });
  assert.deepEqual(result, [-1,1,0,4]);
  // Po integraci #353 projdi i skutečný cyklus úklidu u nejbližšího mapovaného koše.
  const disposal = await page.evaluate(async () => {
    const g = window.game, pop = g.peds;
    if (!pop.dogs) return 'čeká na #353';
    const { dogProfile } = await import('/src/city/dogLogic.ts');
    const { FURN_KINDS } = await import('/src/data/worldCodec.mjs');
    const bin = FURN_KINDS.indexOf('waste_basket');
    let best = Infinity, x, z;
    for (const tile of g.world.tiles.values()) {
      const f = tile.data.furn ?? [];
      for (let i = 0; i < f.length; i += 4) {
        const d = Math.hypot(f[i]-g.player.pos.x,f[i+1]-g.player.pos.z);
        if (f[i+2] === bin && d < best) { best = d; x = f[i]; z = f[i+1]; }
      }
    }
    if (!Number.isFinite(best)) throw Error('Chybí mapovaný koš');
    const p = { ...pop.peds[0], x: x-4, z, y: g.terrain.heightAt(x,z), s: 0, dir: -1,
      xing: null, dog: dogProfile(11,1) };
    p.path = { ...p.path, pts: [p.x,z,x,z], cum: [0,4], len: 4, bridge: false, loop: false };
    const camera = g.camera.position.clone(), d = p.dog, dogs = pop.dogs;
    try {
      g.camera.position.set(p.x,p.y+2,z);
      d.stops = 3; d.timer = 0; d.rnd = () => 0;
      dogs.update([p],0.01,0,15);
      if (!d.pickup) throw Error('Chybí hromádka k úklidu');
      d.sniff = 0; dogs.update([p],0.01,0,15);
      if (!d.bag) throw Error('Chybí sebraný sáček');
      d.timer = 0; dogs.update([p],0.01,0,15);
      if (!d.bin || p.dir !== 1) throw Error('Pár nedostal cíl u koše');
      p.x = d.bin.x; p.z = d.bin.z;
      dogs.update([p],0.01,0,15);
      if (d.bag || d.bin) throw Error('Sáček nebyl odložen');
      return 'ověřeno s #353';
    } finally { g.camera.position.copy(camera); }
  });
  console.log('Úklid:', disposal);
  assert.deepEqual(errors, []);
  console.log('Pár míří do výběhu a zastaví se; s plným sáčkem nezmění směr. Bez chyb konzole.');
} finally { await browser.close(); }
