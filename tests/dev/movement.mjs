// Řízená překážková dráha: vstupy běží v reálné hře, čekání používá simulační čas.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game?.started);

  const results = await page.evaluate(async () => {
    const g = window.game, p = g.player, input = g.input;
    const wait = seconds => g.waitSim(seconds);
    const key = (name, value) => input.setVirtual(name, value);
    const states = async (seconds, interval = 0.05) => {
      const seen = new Set();
      for (let t = 0; t < seconds; t += interval) { await wait(interval); seen.add(p.moveState); }
      return [...seen];
    };
    // Umělá překážka využívá stejné kolize a Player jako město.
    const x = p.pos.x + 30, z = p.pos.z + 30;
    const y = g.collision.groundAt(x, z).y;
    const tile = 'movement-test';
    g.collision.addTile(tile, [{ rec: { id: -998, h: 2.4, p: [x,z,x+4,z,x+4,z+4,x,z+4] },
      base: y, top: y + 2.4, flatTop: true }]);
    const captures = {};
    const capture = async label => {
      captures[label] = [];
      for (let i = 0; i < 8; i++) {
        await wait(0.15);
        g.renderer.render(g.scene, g.camera);
        captures[label].push(g.renderer.domElement.toDataURL('image/jpeg', 0.8).split(',')[1]);
      }
    };
    const release = () => { for (const k of ['Space', 'KeyW', 'KeyA']) key(k, 0); };
    try {
      p.spawn(x + 2, z - 0.4, 0); await wait(0.2);
      key('Space', 1); input.press('Space');
      const hangStates = await states(0.5);
      const hang = p.moveState;
      key('KeyA', 1); const beforeX = p.pos.x; const shimmyStates = await states(0.5);
      const shimmyDistance = Math.abs(p.pos.x - beforeX);
      key('KeyA', 0); key('KeyW', 1); const climbStates = await states(0.8);
      const roof = p.pos.y - y;
      release(); await wait(0.2);
      // Přeskok na volné rovné části a zaznamenání celé fáze letu.
      p.spawn(x - 5, z - 5, 0); await wait(0.2);
      key('Space', 1); input.press('Space'); const jumpStates = await states(0.5); key('Space', 0); await wait(1);
      const jumpLanded = p.onGround;
      const drops = [];
      for (const height of [2, 5]) {
        p.spawn(x - 5, z - 5, 0); p.pos.y += height; p.vel.set(0, 0, 0); p.onGround = false; p.moveState = 'fall';
        const capturedStates = [];
        const snapshots = [];
        for (let i = 0; i < 8; i++) {
          await wait(0.15); capturedStates.push(p.moveState);
          g.renderer.render(g.scene, g.camera);
          snapshots.push(g.renderer.domElement.toDataURL('image/jpeg', 0.8).split(',')[1]);
        }
        captures[height === 2 ? 'kotoul' : 'dopad'] = snapshots;
        drops.push(capturedStates);
        await wait(2);
      }
      // Skutečný okraj Karlova mostu a hladina řeky pod ním.
      const { toLocal } = await import('/src/geo/proj.ts');
      const [bx, center] = toLocal(50.08648, 14.41135);
      let bz = center;
      while (bz < center + 40 && g.collision.groundAt(bx, bz).bridge) bz += 0.1;
      if (!g.collision.groundAt(bx, bz - 0.1).bridge) throw new Error('Chybí mostovka');
      p.spawn(bx, bz - 0.1); p.vel.z = 4;
      g.rig.setRemoteView({ x: bx - 9, y: p.pos.y + 3, z: bz + 1, yaw: Math.PI / 2, pitch: 0.3 });
      await capture('voda');
      g.rig.clearRemoteView();
      const waterStates = await states(8);
      return { captures, hangStates, hang, shimmyStates, shimmyDistance, climbStates, roof, jumpStates, jumpLanded,
        drops, waterStates, swimming: p.swimming };
    } finally { release(); g.collision.removeTile(tile); }
  });
  const { captures, ...summary } = results;
  const out = process.env.MOVEMENT_OUT ?? 'test-results/movement';
  mkdirSync(out, { recursive: true });
  for (const [label, images] of Object.entries(captures)) images.forEach((image, i) =>
    writeFileSync(`${out}/${label}-${String(i + 1).padStart(2, '0')}.jpg`, Buffer.from(image, 'base64')));
  console.log(JSON.stringify(summary, null, 2));
  assert.ok(results.hangStates.includes('hang') || results.hang === 'hang', 'vis');
  assert.ok(results.shimmyStates.includes('shimmy') && results.shimmyDistance > 0.1, 'ručkování');
  assert.ok(results.climbStates.includes('climb') && results.roof > 2.2, 'výlez na překážku');
  assert.ok(results.jumpStates.some(s => s === 'jump' || s === 'air' || s === 'fall') && results.jumpLanded, 'přeskok');
  assert.ok(results.drops[0].includes('roll'), 'pád s kotoulem');
  assert.ok(results.drops[1].includes('hardLand'), 'tvrdý dopad');
  assert.ok(results.swimming, 'pád do vody');
  const emergency = await page.evaluate(async () => {
    const g = window.game, p = g.player;
    const { nearestEmsHospital } = await import('/src/missions/emsDispatch.ts');
    const x = -25, z = 5;
    const drop = () => { p.spawn(x, z, 0); p.pos.y += 10.5; p.vel.set(0, 0, 0); p.onGround = false; p.moveState = 'fall'; };
    p.setHeroTrial(true); drop(); await g.waitSim(6);
    const heroStayed = Math.hypot(p.pos.x - x, p.pos.z - z) < 20;
    p.setHeroTrial(false); drop();
    const target = nearestEmsHospital(x, z), money = g.economy.money;
    let distance = Infinity;
    for (let i = 0; i < 100; i++) {
      await g.waitSim(0.25);
      distance = Math.hypot(p.pos.x - target.x, p.pos.z - target.z);
      if (distance < 100 && !g.fading) break;
    }
    const after = g.economy.money, before = p.pos.clone();
    g.input.setVirtual('KeyW', 1); await g.waitSim(1); g.input.setVirtual('KeyW', 0);
    return { heroStayed, distance, money, after, walked: p.pos.distanceTo(before) };
  });
  console.log('Převoz a Pérák:', emergency);
  assert.ok(emergency.heroStayed, 'Pérák bez převozu');
  assert.ok(emergency.distance < 100, 'převoz k nemocnici');
  assert.equal(emergency.after, emergency.money, 'převoz bez platby');
  assert.ok(emergency.walked > 0.2, 'po převozu funguje chůze');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
