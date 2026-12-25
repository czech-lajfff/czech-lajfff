// Šplh po okapech, žebřících a lešení: místa v centru i mimo ně, výlez na střechu, pád po puštění, podlahy lešení, kamera.
// GAME_URL=… node tests/dev/ladders.mjs [--out=složka]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, soft, T } from '../lib/browser.mjs';

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? process.env.DRONE_SHOT_DIR ?? 'test-results/ladders';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: soft ? { width: 960, height: 540 } : { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await startGame(page);
  const ev = (fn, a) => page.evaluate(fn, a);
  const until = (fn, a, ms = 60_000) => page.waitForFunction(fn, a ?? null, { timeout: ms * T, polling: 100 });
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  await ev(() => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600;
    w.force('clear', 999, true); w.temp = 21; w.snowCover = 0; w.wet = 0;
    /** celý šplh pevnými vstupy; čas je simulovaný, na FPS nezáleží */
    window.climbTest = async (c, { hold = 'KeyW', until: done, limit = 90, from = 0 } = {}) => {
      const p = g.player, gap = c.kind === 'scaffold' ? 0.7 : 0.6;
      g.player.spawn(c.x + c.nx * gap, c.z + c.nz * gap, Math.atan2(-c.nx, -c.nz));
      // Nejhorší začátek: hráč ke zdi couvá, kamera je mezi ním a domem.
      g.rig.yaw = Math.atan2(c.nx, c.nz);
      await g.waitSim(0.3);
      const before = { mode: p.mode, y: p.pos.y - c.ground };
      g.input.press('KeyE');
      await g.waitSim(0.7);
      const grabbed = g.ladders.active;
      // Softwarové WebGL běží v jednotkách snímků za sekundu: celý svod se leze jednou, u dalších jen konec.
      if (from && grabbed) g.ladders.session.state.y = Math.max(g.ladders.session.state.y, c.top - from);
      g.input.setVirtual(hold, 1);
      let cam = 1e9, t = 0, noWall = 0;
      while (g.ladders.active && t < limit && !(done && p.pos.y - c.ground >= done)) {
        await g.waitSim(0.25); t += 0.25;
        const q = g.camera.position;
        if (!g.collision.inside(q.x, q.z, q.y)) continue;
        // Stěny proťaté pěší cestou a vysuté části domů v kolizích chybějí (Collision.addBuildings): tam kamera zeď nepozná, jen se vypíše.
        if (g.collision.rayDistance3d(p.pos.x, p.pos.y + g.rig.height, p.pos.z, q.x, q.y, q.z) === null) noWall++;
        else cam = Math.min(cam, p.pos.y - c.ground);
      }
      g.input.setVirtual(hold, 0);
      return { before, grabbed, seconds: t, y: p.pos.y, over: p.pos.y - c.top, mode: p.mode, cameraInside: cam < 1e9 ? cam : null, noWall };
    };
  });
  const go = async (x, z) => {
    await ev(([px, pz]) => { const g = window.game; g.player.spawn(px, pz, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z]);
    await until(([px, pz]) => { const g = window.game; return g.world.isAreaLoaded(px, pz, 120) && !g.world.pendingApply; }, [x, z], 120_000);
    await until(() => window.game.ladders.nearby.length > 0 && window.game.ladders.queue.length === 0);
    await ev(() => window.game.waitSim(0.5));
  };
  const sites = (kind) => ev((k) => window.game.ladders.nearby.filter((c) => c.kind === k).sort((a, b) => a.x - b.x || a.z - b.z), kind);
  const look = (c) => ev((s) => { const g = window.game; g.rig.yaw = Math.atan2(-s.nx, -s.nz) + 0.7; g.rig.snap(); return g.waitSim(0.2); }, c);

  // okapy v centru (Vinohradská strana Žitné) i mimo ně (Holešovice)
  for (const [place, x, z] of [['centrum', 420, 1150], ['holesovice', 1500, -1700]]) {
    await go(x, z);
    const all = await ev(() => window.game.ladders.nearby.map((c) => c.kind));
    const count = all.reduce((o, k) => ({ ...o, [k]: (o[k] ?? 0) + 1 }), {});
    console.log(place, count, 'draw cally', await ev(() => window.game.renderer.info.render.calls), 'trojúhelníky mobiliáře', await ev(() => window.game.furniture.stats.tris));
    const pipes = (await sites('pipe')).slice(0, soft ? 3 : 10);
    assert.ok(pipes.length >= 3, `${place}: málo okapů (${pipes.length})`);
    let good = 0;
    // Geometrie všech svodů v okolí: za hranou musí být střecha, na které se dá stát.
    const lands = await ev(() => { const g = window.game; return g.ladders.nearby.map((c) => { const p = g.ladders.landing(c, c.top), roof = g.collision.buildingSurfaceAt(p.x, p.z); return roof !== undefined && Math.abs(roof - c.top) < 1.6; }); });
    console.log('  střecha za hranou', lands.filter(Boolean).length, 'z', lands.length);
    assert.ok(lands.filter(Boolean).length >= lands.length * 0.97);
    for (const [i, c] of pipes.entries()) {
      const r = await ev(([s, from]) => window.climbTest(s, { from }), [c, soft && (i || place !== 'centrum') ? 2.5 : 0]);
      await ev(() => window.game.waitSim(0.8));
      const after = await ev(() => ({ y: window.game.player.pos.y, ground: window.game.player.onGround, mode: window.game.player.mode }));
      const ok = r.grabbed && !r.cameraInside && after.mode === 'foot' && after.ground && Math.abs(after.y - c.top) < 2;
      console.log(ok ? '  ✓' : '  ✗', c.kind, (c.top - c.ground).toFixed(1), 'm', JSON.stringify({ ...r, after: +(after.y - c.top).toFixed(2) }));
      if (ok) good++;
    }
    assert.ok(good >= pipes.length * 0.75, `${place}: na střechu vylezl jen z ${good} z ${pipes.length} okapů`);
    // snímek v půli cesty a pád po puštění
    const c = pipes[0];
    const half = await ev((s) => window.climbTest(s, { until: 2.6 }), c);
    assert.equal(half.mode, 'climbing');
    await look(c);
    await shot(`11-okap-${place}`);
    await ev(() => window.game.input.press('KeyF'));
    await ev(() => window.game.waitSim(2));
    const fell = await ev(() => ({ y: window.game.player.pos.y, mode: window.game.player.mode }));
    assert.ok(fell.mode === 'foot' && Math.abs(fell.y - c.ground) < 1, `po puštění spadne na zem: ${JSON.stringify(fell)}`);
  }

  // Žebřík a lešení: nejbližší v načtených dlaždicích.
  const find = (kind, x, z) => ev(([k, px, pz]) => {
    const g = window.game;
    let best = null, d = 1e9;
    for (const info of g.buildings.infosNear(px, pz, 700)) {
      let s = g.ladders.planned.get(info);
      if (!s) { s = g.ladders.plan(info); g.ladders.planned.set(info, s); }
      for (const { c } of s) if (c.kind === k && Math.hypot(c.x - px, c.z - pz) < d) { d = Math.hypot(c.x - px, c.z - pz); best = c; }
    }
    return best;
  }, [kind, x, z]);
  for (const kind of ['ladder', 'scaffold']) {
    const c = await find(kind, 1500, -1700);
    assert.ok(c, `v Holešovicích má být ${kind}`);
    await go(c.x + c.nx * 2, c.z + c.nz * 2);
    const r = await ev((s) => window.climbTest(s, { until: Math.min(4.5, s.top - s.ground - 1.5) }), c);
    assert.ok(r.grabbed && r.mode === 'climbing', `${kind}: ${JSON.stringify(r)}`);
    await look(c);
    await shot(kind === 'ladder' ? '12-zebrik' : '13-leseni');
    await ev(() => window.game.input.press('KeyF'));
    await ev(() => window.game.waitSim(2.5));
    const top = await ev(([s, from]) => window.climbTest(s, { from }), [c, soft ? 2.5 : 0]);
    await ev(() => window.game.waitSim(0.6));
    const y = await ev(() => window.game.player.pos.y);
    console.log(kind, (c.top - c.ground).toFixed(1), JSON.stringify(top), 'nahoře', (y - c.top).toFixed(2));
    assert.ok(Math.abs(y - c.top) < 1.5, `${kind}: nahoře má stát, je ${y - c.top} m od hrany`);
    await shot(kind === 'ladder' ? '12-zebrik-nahore' : '13-leseni-nahore');
    if (kind === 'scaffold') {
      // Po podlaze se projde podél zdi a zábradlí nepustí ven.
      await ev((s) => { const g = window.game; g.rig.yaw = Math.atan2(s.nz, -s.nx); g.input.setVirtual('KeyW', 1); }, c);
      await ev(() => window.game.waitSim(1.5));
      await ev(() => window.game.input.setVirtual('KeyW', 0));
      const p = await ev(() => { const q = window.game.player.pos; return [q.x, q.y, q.z]; });
      const along = (p[0] - c.x) * c.nz - (p[2] - c.z) * c.nx;
      console.log('chůze po lešení', along.toFixed(1), 'm');
      assert.ok(along > 1.5 && Math.abs(p[1] - c.top) < 0.3, `po lešení se má dát jít: ${along}, ${p[1] - c.top}`);
    }
  }
  assert.deepEqual(errors, []);
  console.log('šplh v pořádku');
} finally { await browser.close(); }
