// Jedna pevná vycházka 15. 6. v 7 ráno. DOG_BASE=1 pořídí stejný pohled bez psa na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.clock.setFixedTime(new Date('2026-06-15T05:00:00Z'));
  await page.goto(new URL(`?quality=medium${process.env.DOG_ULTRA ? '&postavy=ultra' : ''}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 7 * 3600;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(10.2, 15);
  });
  await page.waitForFunction(
    () => window.game.peds.list.some((p) => !p.group) && !window.game.world.missingAround(10, 8).missing,
    null,
    { timeout: 120000 },
  );
  await page.evaluate(async (base) => {
    const g = window.game,
      p = g.peds.list.find((q) => !q.group);
    const x = 10.2,
      z = 8;
    p.path = { ...p.path, pts: [x, z - 5, x, z + 5], cum: [0, 10], len: 10, loop: true, dead: false, xs: [] };
    Object.assign(p, { x, z, s: 5, dir: 1, xing: null, lat: 0, pause: 120, side: 0 });
    if (!base) {
      const { dogProfile } = await import('/src/city/dogLogic.ts');
      p.dog = dogProfile(11, 1);
      p.dog.timer = 120;
    }
    const y = g.terrain.heightAt(x, z);
    g.rig.update = () => {
      g.camera.position.set(x + 2.6, y + 1.25, z + 2.8);
      g.camera.lookAt(x + 0.4, y + 0.75, z + 0.3);
    };
    g.player.avatar.root.visible = false;
    await g.waitSim(0.5);
    window.testOwner = p;
  }, !!process.env.DOG_BASE);
  // hodiny Playwrightu se umí o zlomek ms vrátit; past ukáže, odkud by přišla neplatná poloha
  await page.evaluate(() => {
    const D = window.game.peds.dogs, update = D.update;
    window.invalidDogs = [];
    D.update = function (peds, ...rest) {
      for (const p of peds) if (p.dog && !Number.isFinite(p.x + p.z + p.h + (p.dog.sniff ? p.dog.targetX + p.dog.targetZ : 0)) && window.invalidDogs.length < 3)
        window.invalidDogs.push(JSON.stringify({ own: p === window.testOwner, x: `${p.x}`, z: `${p.z}`, h: `${p.h}`, target: `${p.dog.targetX}`, s: `${p.s}`, lat: `${p.lat}`, state: p.state, xing: !!p.xing, group: !!p.group, clean: !!p.dog.clean, dt: `${rest[0]}` }));
      return update.call(this, peds, ...rest);
    };
  });
  if (process.env.DOG_SHOT) await page.screenshot({ path: process.env.DOG_SHOT });
  if (!process.env.DOG_BASE) {
    // Tentýž snímek bez simulace mezi oběma průchody: izoluje dávku od kolísání počtu lidí a aut.
    const delta = await page.evaluate(() => {
      const g = window.game, mesh = g.peds.dogs.batch.mesh;
      const render = () => {
        g.renderer.info.reset();
        g.renderer.render(g.scene, g.camera);
        const { calls, triangles } = g.renderer.info.render;
        return { calls, triangles };
      };
      mesh.visible = false;
      const before = render();
      mesh.visible = true;
      const after = render();
      return { calls: after.calls - before.calls, tris: after.triangles - before.triangles };
    });
    // v Ultra psa před kamerou kreslí podrobná podoba a dávka může být prázdná
    assert.ok(process.env.DOG_ULTRA ? delta.calls <= 1 : delta.calls === 1);
    assert.ok((process.env.DOG_ULTRA || delta.tris > 0) && delta.tris < 15000);
    console.log(`Samotná dávka: +${delta.calls} draw call / +${delta.tris} trojúhelníků.`);
    await page.evaluate(() => {
      const g = window.game,
        p = window.testOwner;
      g.player.spawn(p.dog.x, p.dog.z + 0.6);
      p.dog.targetX = p.dog.x;
      p.dog.targetZ = p.dog.z;
      p.dog.sniff = 10;
    });
    await page.getByText('Pohladit psa', { exact: false }).first().waitFor();
    await page.keyboard.press('e');
    await page.getByText('Páníček:', { exact: false }).first().waitFor();
    const money = await page.evaluate(() => {
      const g = window.game,
        { x, y, z } = g.player.pos;
      g.peds.dogs.mark(x, y, z, false);
      return g.economy.money;
    });
    await page.getByText('Chtělo to koukat', { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => window.game.economy.money), money);
    // úklid: majitel přistoupí, předkloní se (póza jen v Ultra) a odnese sáček; z trasy vykročí nejvýš o půl metru
    const cleanup = await page.evaluate(async () => {
      const g = window.game, p = window.testOwner, d = p.dog;
      g.player.spawn(p.x + 6, p.z);
      // majitel se před hráčem uhnul stranou, měří se až ze srovnané trasy
      Object.assign(d, { timer: 120, sniff: 0 });
      await g.waitSim(3);
      const s = { x: p.x, z: p.z, far: 0, bent: false };
      Object.assign(d, { timer: 0, sniff: 0, stops: 3, bag: false, rnd: () => 0 });
      window.cleanupState = s;
      return new Promise((resolve, reject) => {
        const from = performance.now(), look = () => {
          s.far = Math.max(s.far, Math.hypot(p.x - s.x, p.z - s.z));
          if (p.state === 19) { s.bent = true; if (p.posePhase > 0.4 && p.posePhase < 0.6) s.low = true; }
          if (d.clean?.t > 1.75 || d.bag) resolve({ ...s }); else if (performance.now() - from > 120000) reject(Error('úklid nezačal')); else requestAnimationFrame(look);
        };
        look();
      });
    });
    if (process.env.DOG_CLEAN_SHOT) await page.screenshot({ path: process.env.DOG_CLEAN_SHOT });
    await waitForSim(page, 3.5, Math.max(30_000, (3.5) * 6000));
    const after = await page.evaluate(() => { const p = window.testOwner; return { bag: p.dog.bag, clean: !!p.dog.clean, state: p.state, back: Math.hypot(p.x - window.cleanupState.x, p.z - window.cleanupState.z) }; });
    console.log('Úklid:', JSON.stringify({ cleanup, after }));
    assert.equal(cleanup.bent, !!process.env.DOG_ULTRA, 'předklon je jen v Ultra');
    assert.ok(cleanup.far < 0.5 && after.back < 0.1, 'majitel se vrátil na trasu');
    assert.ok(after.bag && !after.clean && after.state !== 19, 'sáček v ruce, konec předklonu');
    await page.evaluate(() => {
      const g = window.game, dogs = g.peds.dogs, p = window.testOwner;
      g.time.setDate(2026,12,31); g.time.seconds = 23.5*3600;
      for (const [x,z] of [[74,0],[-710,115]]) {
        g.camera.position.set(x,p.y+2,z);
        Object.assign(p,{ x:x+1,z });
        dogs.update([p],.016,0,1);
        if (!p.dog || dogs.batch.mesh.visible || dogs.batch.mesh.count) throw Error('Viditelná dávka v davu');
      }
    });
  }
  assert.deepEqual(await page.evaluate(() => window.invalidDogs), [], 'neplatná poloha majitele nebo cíle psa');
  assert.deepEqual(errors, []);
  console.log('✓ Stejný pohled, pohlazení a šlápnutí bez postihu; bez chyb v konzoli.');
} finally {
  await b.close();
}
