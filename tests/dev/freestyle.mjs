// Triky kdekoli ve městě: volný běh přes skutečné hrany, prkno a freestyle koloběžka, kombo, rekord a stránka v telefonu.
// GAME_URL=… node tests/dev/freestyle.mjs [--out=složka]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, soft, T } from '../lib/browser.mjs';

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? process.env.DRONE_SHOT_DIR ?? 'test-results/freestyle';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: soft ? { width: 960, height: 540 } : { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  if (!url.searchParams.has('quality')) url.searchParams.set('quality', 'medium'); // bez grafické karty by začalo v nízké
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page);
  const ev = (fn, a) => page.evaluate(fn, a);
  const shot = async (name) => {
    await page.screenshot({ path: `${out}/${name}.png`, timeout: 300_000 });
    console.log('snímek', name, await ev(() => window.game.settings.quality), 'chyby', JSON.stringify(errors));
  };
  await ev(() => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600;
    w.force('clear', 999, true); w.temp = 21; w.snowCover = 0; w.wet = 0;
    /** Pohyb se krokuje pevně, aby výsledek nezávisel na FPS softwarového vykreslování. */
    window.steps = (n, each) => {
      for (let i = 0; i < n; i++) {
        each?.(i);
        const riding = g.skateboard.update(1 / 60);
        if (!riding) g.player.update(1 / 60, g.rig.yaw);
        g.freestyle.update(1 / 60, !riding);
        g.input.endFrame();
      }
    };
  });

  await ev(() => { const g = window.game; g.player.spawn(-560, 330, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); });
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 120) && !g.world.pendingApply; }, null, { timeout: 120_000 * T });

  // Volný běh: první hrana v okolí, na kterou jde v běhu vyskočit a za kterou je kam seskočit.
  const run = await ev(() => {
    const g = window.game, p = g.player, from = { ...p.pos }, seen = [];
    const segs = g.collision.segmentsNear(p.pos.x, p.pos.z, 90).filter((s) => Math.hypot(s.bx - s.ax, s.bz - s.az) > 1.5);
    for (const s of segs) for (const side of [1, -1]) {
      const h = Math.atan2(s.bz - s.az, s.ax - s.bx) + (side > 0 ? 0 : Math.PI);
      const x = (s.ax + s.bx) / 2 - Math.sin(h) * 3, z = (s.az + s.bz) / 2 - Math.cos(h) * 3;
      if (g.collision.resolve(x, z, 0.4, g.collision.groundAt(x, z).y + 0.1).hit) continue;
      g.freestyle.combo.drop();
      p.spawn(x, z, h); g.rig.yaw = h;
      g.input.setVirtual('KeyW', 1); g.input.setVirtual('ShiftLeft', 1);
      const got = [];
      window.steps(150, () => {
        if (p.onGround && (g.collision.climbTarget(p.pos.x, p.pos.z, p.pos.y, p.heading) || g.collision.vaultTarget(p.pos.x, p.pos.z, p.pos.y, p.heading, 0.9))) g.input.press('Space');
        const c = g.freestyle.combo;
        if (c.tricks > got.length) got.push(c.last);
      });
      g.input.setVirtual('KeyW', 0); g.input.setVirtual('ShiftLeft', 0);
      if (got.length) seen.push(got);
      if (got.includes('vault')) return { got, tried: seen.length, segs: segs.length, combo: g.freestyle.combo.total };
    }
    p.spawn(from.x, from.z, 0);
    return { got: [], seen: seen.slice(0, 8), segs: segs.length };
  });
  console.log('volný běh', run);
  assert.ok(run.got.includes('vault'), 'v běhu jde přeskočit skutečná hrana ve městě');

  // Prkno a koloběžka na rovině náměstí: skok, trik, čistý dopad, kombo a rekord.
  await ev(() => { const g = window.game; g.player.spawn(0, 12, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); });
  // Volná rovná dráha 45 m bez obrubníku a překážek.
  const findLane = (x0, z0) => ev(([x0, z0]) => {
    const c = window.game.collision;
    for (let r = 0; r < 60; r += 4) for (let a = 0; a < 6.2; a += 0.6) for (let h = 0; h < 6.2; h += 0.4) {
      const x = x0 + Math.sin(a) * r, z = z0 + Math.cos(a) * r;
      let last = c.groundAt(x, z).y, ok = true;
      for (let d = 0; ok && d <= 45; d += 0.25) {
        const px = x + Math.sin(h) * d, pz = z + Math.cos(h) * d, y = c.groundAt(px, pz, last + 0.2).y;
        ok = Math.abs(y - last) < 0.04 && !c.resolve(px, pz, 0.5, y + 0.02).hit;
        last = y;
      }
      if (ok) return [x, z, h];
    }
    return null;
  }, [x0, z0]);
  const lane = await findLane(0, 0);
  console.log('dráha', lane);
  assert.ok(lane, 'na Staroměstském náměstí je volná rovina');
  // Snímky na náměstí Jana Palacha: na Staroměstském stojí v zimě trh a stánky by zakryly jezdce.
  const PALACH = [-380, -245];
  const go = async (x, z) => {
    await ev(([x, z]) => { const g = window.game; g.skateboard.stop(); g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z]);
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 120) && !g.world.pendingApply; }, null, { timeout: 120_000 * T });
  };
  await go(...PALACH);
  const photo = await findLane(...PALACH) ?? lane;
  console.log('dráha pro snímky', photo);
  for (const kind of ['skateboard', 'scooter']) {
    await go(lane[0], lane[1]);
    const ride = await ev(([k, x, z, h]) => {
      const g = window.game, p = g.player, b = g.skateboard;
      b.stop(); p.spawn(x, z, h); p.onGround = true;
      g.freestyle.combo.drop();
      window.steps(1, () => g.input.press('KeyB'));
      if (b.kind !== k) window.steps(1, () => g.input.press('KeyR'));
      if (b.kind !== k || !b.motion) return { kind: b.kind, riding: !!b.motion };
      const got = [];
      const trick = (key) => {
        g.input.setVirtual('KeyW', 1); window.steps(70); g.input.setVirtual('KeyW', 0);
        window.steps(60, (i) => { if (i === 0) g.input.press('Space'); if (i === 3) g.input.press(key); if (b.motion?.spin && got.at(-1) !== b.motion.spin.type) got.push(b.motion.spin.type); });
      };
      trick('KeyX'); trick('KeyQ');
      return { kind: b.kind, riding: !!b.motion, got, tricks: g.freestyle.combo.tricks, n: g.freestyle.combo.multiplier, total: g.freestyle.combo.total };
    }, [kind, ...lane]);
    console.log(kind, ride);
    assert.equal(ride.kind, kind);
    assert.deepEqual(ride.got, kind === 'scooter' ? ['barspin', 'tailwhip'] : ['kickflip', 'shuvit']);
    assert.ok(ride.riding && ride.tricks === 4 && ride.n === 3, 'dva skoky a dva různé triky');

    const best = await ev((k) => {
      const g = window.game;
      window.steps(420);
      return { active: g.freestyle.combo.active, saved: g.sport.serialize().disciplineScores[k] };
    }, kind);
    console.log('rekord', best);
    assert.ok(!best.active && best.saved >= ride.total, 'po dojezdu se kombo připíše a uloží');

    // Snímek uprostřed triku: simulace stojí, aby vykreslený snímek odpovídal.
    await go(photo[0], photo[1]);
    await ev(([k, x, z, h]) => {
      const g = window.game, b = g.skateboard;
      g.player.spawn(x, z, h); g.player.onGround = true;
      window.steps(1, () => g.input.press('KeyB'));
      if (b.kind !== k) window.steps(1, () => g.input.press('KeyR'));
      g.input.setVirtual('KeyW', 1); window.steps(40); g.input.setVirtual('KeyW', 0);
      window.steps(16, (i) => { if (i === 0) g.input.press('Space'); if (i === 2) g.input.press('KeyQ'); });
      b.update = () => true; g.freestyle.update = () => {};
      const p = g.player.pos, side = g.player.heading + 1.9;
      window.rigUpdate = g.rig.update;
      g.rig.update = () => { g.camera.position.set(p.x + Math.sin(side) * 3.2, p.y + 1.1, p.z + Math.cos(side) * 3.2); g.camera.lookAt(p.x, p.y + 0.75, p.z); };
      return g.waitSim(0.2);
    }, [kind, ...photo]);
    await shot(`trik-${kind}`);
    await ev(() => { const g = window.game; delete g.skateboard.update; delete g.freestyle.update; delete g.rig.update; });
  }

  await go(lane[0], lane[1]);
  // Trik začatý těsně nad zemí skončí pádem a kombo propadne.
  const bail = await ev(([x, z, h]) => {
    const g = window.game, b = g.skateboard;
    b.stop(); g.player.spawn(x, z, h); g.player.onGround = true;
    window.steps(1, () => g.input.press('KeyB'));
    g.input.setVirtual('KeyW', 1); window.steps(70); g.input.setVirtual('KeyW', 0);
    window.steps(50, (i) => { if (i === 0) g.input.press('Space'); if (i === 32) g.input.press('KeyX'); });
    return { riding: !!b.motion, active: g.freestyle.combo.active };
  }, lane);
  assert.deepEqual(bail, { riding: false, active: false }, 'nedotočený trik je pád');

  // Na rovné trávě na Letné se kolečka zastaví a odrazit se nejde.
  await go(-900, -760);
  await page.waitForFunction(() => window.game.world.isAreaLoaded(-900, -760, 250), null, { timeout: 120_000 });
  const grass = await ev(() => {
    const g = window.game, p = g.player, b = g.skateboard;
    b.stop(); b.kind = 'skateboard'; p.onGround = true;
    window.steps(1, () => g.input.press('KeyB'));
    b.motion.speed = 4;
    const from = { ...p.pos };
    window.steps(150, (i) => { if (i === 90) g.input.press('Space'); });
    const m = b.motion, end = { soft: m?.soft, phase: m?.phase, speed: m?.speed, distance: Math.hypot(p.pos.x - from.x, p.pos.z - from.z) };
    const at = p.pos, side = p.heading + 1.9;
    b.update = () => true;
    g.rig.update = () => { g.camera.position.set(at.x + Math.sin(side) * 3.2, at.y + 1.1, at.z + Math.cos(side) * 3.2); g.camera.lookAt(at.x, at.y + 0.75, at.z); };
    return g.waitSim(0.3).then(() => end);
  });
  console.log('tráva', grass);
  await shot('trava-skateboard');
  await ev(() => { const g = window.game; delete g.skateboard.update; delete g.rig.update; g.skateboard.stop(); });
  assert.ok(grass.soft && grass.phase === 'roll' && grass.speed === 0 && grass.distance < 4, 'na trávě se prkno zastaví a neskočí');

  await page.keyboard.press('KeyP');
  await page.locator('#phone [data-a="parkour"]').first().click();
  const text = await page.locator('#phone').innerText();
  assert.match(text, /Triky a volný běh/);
  assert.match(text, /Freestyle koloběžka\s*[\d\s]+bodů/);
  await page.locator('#phone').getByText('Freestyle koloběžka').scrollIntoViewIfNeeded();
  await shot('telefon');
  assert.deepEqual(errors, []);
  console.log('triky: volný běh, prkno, koloběžka, kombo, rekord, pád, telefon');
} finally { await browser.close(); }
