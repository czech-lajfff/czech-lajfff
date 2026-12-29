// Kolize vánočního trhu na Staroměstském náměstí: uložená poloha uvnitř stánku, cesta k pultu, stěny a kmen,
// fronta a chodci, v režimu God zmizí kolize se stánky mimo sezónu a vrátí se s nimi.
// Střední úroveň: hráč projde podél pultů celou řadou, chodci stánky obcházejí a neuváznou.
// Úroveň Ultra: stánky v uličkách mají kolizi, chodci je obcházejí a po přepnutí na vysokou zůstanou na místě.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/market-collision.mjs [zaklad,ulicky,ultra]; bez GPU PW_GL=mesa pod xvfb-run
import assert from 'node:assert/strict';
import { checkRenderer, describe, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const parts = (process.argv[2] ?? 'zaklad,ulicky,ultra').split(',');
const b = await launchBrowser();
try {
  console.log(describe(b));
  const p = await b.newPage({ viewport: { width: 800, height: 500 }, locale: 'cs-CZ' }), errors = [];
  p.setDefaultTimeout(180_000 * T);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(p, [2026, 12, 22]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'low');
  const open = async (mode) => {
    if (mode) url.searchParams.set('mode', mode);
    await p.goto(url.href);
    // božský režim z adresy začne hned, bez tlačítka
    if (mode) await waitGameProgress(p); else await startGame(p, { buttonTimeout: 180_000 * T });
    await clearWeather(p);
  };
  /** chodci mezi stánky po `seconds` s: vzorky uvnitř stánku a podíl těch, kdo se za 10 s nehnuli */
  const crowdAround = (stalls, seconds) => p.evaluate(async ([stalls, seconds]) => {
    const g = window.game, inside = (q) => stalls.some((s) => { const dx = q.x - s.x, dz = q.z - s.z, sn = Math.sin(s.heading), cs = Math.cos(s.heading); return Math.abs(cs * dx - sn * dz) < 1.5 && Math.abs(sn * dx + cs * dz) < 1; });
    const near = (q) => stalls.some((s) => Math.hypot(q.x - s.x, q.z - s.z) < 15);
    let seen = 0, hits = 0, walks = 0, stuck = 0, from = new Map();
    for (let k = 0; k < seconds; k++) {
      if (k % 10 === 0) from = new Map(g.peds.list.filter(near).map((q) => [q, [q.x, q.z]]));
      await g.waitSim(1);
      for (const q of g.peds.list) if (near(q)) { seen++; if (inside(q)) hits++; }
      if (k % 10 === 9) for (const [q, [x, z]] of from) if (g.peds.list.includes(q)) { walks++; if (Math.hypot(q.x - x, q.z - z) < 0.5) stuck++; }
    }
    return { seen, hits, walks, stuck };
  }, [stalls, seconds]);
  if (parts.includes('ulicky')) {
    url.searchParams.set('quality', 'medium');
    await p.setViewportSize({ width: 320, height: 180 });
    await open(); await checkRenderer(p);
    await p.evaluate(() => { const g = window.game, t = g.landmarks.market.tree; g.time.setDate(2026, 12, 22); g.time.seconds = 14 * 3600; g.player.spawn(t.x + 6, t.z + 14, 0); });
    await p.waitForFunction(() => { const g = window.game, t = g.landmarks.market.tree; return g.world.isAreaLoaded(t.x, t.z, 150) && !g.world.pendingApply; });
    await waitForSim(p, 1, Math.max(30_000, (1) * 6000));
    const full = await p.evaluate(() => window.game.landmarks.cameraStalls().map(({ x, y, z, heading }) => ({ x, y, z, heading })));
    // krok po kroku přes kolize města: před pultem jednoho stánku k pultu dalšího v téže řadě
    const rows = await p.evaluate((stalls) => {
      const g = window.game, out = [], spot = (s) => [s.x + Math.sin(s.heading) * 2.1, s.z + Math.cos(s.heading) * 2.1];
      for (let i = 0; i + 1 < stalls.length; i++) {
        const a = stalls[i], b = stalls[i + 1], gap = Math.hypot(a.x - b.x, a.z - b.z);
        if (Math.abs(Math.sin(a.heading - b.heading)) > 0.01 || Math.cos(a.heading - b.heading) < 0 || gap > 16) continue;
        let [x, z] = spot(a); const [tx, tz] = spot(b);
        for (let n = 0; n < gap / 0.05 * 2.5 && Math.hypot(tx - x, tz - z) > 0.3; n++) {
          const d = Math.hypot(tx - x, tz - z), nx = x + (tx - x) / d * 0.05, nz = z + (tz - z) / d * 0.05;
          const r = g.collision.resolve(nx, nz, 0.35, g.collision.groundAt(nx, nz).y); x = r.x; z = r.z;
        }
        out.push({ i, left: Math.hypot(tx - x, tz - z), x: +x.toFixed(1), z: +z.toFixed(1) });
      }
      return out;
    }, full);
    console.log(`střední: stánků ${full.length}, úseků podél pultů ${rows.length}, neprůchozí:`, rows.filter((r) => r.left > 0.3));
    assert.ok(full.length > 60 && rows.length > 40, 'uličky stojí');
    assert.deepEqual(rows.filter((r) => r.left > 0.3), [], 'hráč projde podél všech pultů');
    const peds = await crowdAround(full, 40);
    console.log('střední, chodci mezi stánky (vzorky po 1 s):', peds);
    assert.ok(peds.seen > 0 && peds.hits <= peds.seen * 0.05, 'chodci stánky obcházejí');
    assert.ok(peds.walks > 0 && peds.stuck <= peds.walks * 0.5, 'chodci mezi stánky neuvízli');
    // nízká má jen boudy kolem stromu, i po přepnutí za hry
    const counts = await p.evaluate(async () => {
      const g = window.game, out = [];
      for (const quality of ['low', 'medium']) { g.setSettings({ ...g.settings, quality }); await g.waitSim(0.5); out.push(g.landmarks.cameraStalls().length); }
      return out;
    });
    assert.deepEqual(counts, [15, full.length], 'přepnutí kvality vymění stánky');
    // lidé u pultů ubírají z chodců na náměstí, jen dokud tam opravdu stojí
    const reserved = await p.evaluate(async () => {
      const g = window.game, t = g.landmarks.market.tree, out = {}, set = (quality) => g.setSettings({ ...g.settings, quality });
      const at = async (name) => { await g.waitSim(2); out[name] = g.peds.reserved; };
      g.player.spawn(t.x + 6, t.z + 14, 0); g.time.seconds = 14 * 3600; await at('trh');
      set('low'); await at('nizka'); set('medium'); await at('zpet');
      g.time.seconds = 3 * 3600; await at('zavreno'); g.time.seconds = 14 * 3600; await at('otevreno');
      g.player.spawn(t.x + 400, t.z + 400, 0); await at('jinde');
      return out;
    });
    console.log('lidé u pultů místo chodců:', reserved);
    assert.ok(reserved.trh > 20 && reserved.zpet > 20 && reserved.otevreno > 20, 'u pultů stojí lidé');
    assert.deepEqual([reserved.nizka, reserved.zavreno, reserved.jinde], [0, 0, 0], 'jinde chodci nechybějí');
    url.searchParams.set('quality', 'low'); await p.setViewportSize({ width: 800, height: 500 });
  }
  /** stánky, ke kterým se chodí: nízká úroveň má jen 15 bud kolem stromu, část „ultra“ přidá uličky */
  const stalls = [];
  const stallsNow = () => p.evaluate(() => window.game.landmarks.cameraStalls().map(({ x, y, z, heading }) => ({ x, y, z, heading })));
  /** poloha hráče vůči stánku: do strany, před pult */
  const local = (i) => p.evaluate((s) => {
    const { x, z } = window.game.player.pos, dx = x - s.x, dz = z - s.z, sn = Math.sin(s.heading), cs = Math.cos(s.heading);
    return { side: cs * dx - sn * dz, front: sn * dx + cs * dz };
  }, stalls[i]);
  /** chůze klávesou W z místa [do strany, před pult] směrem ke středu stánku */
  const walk = async (i, side, front, seconds = 4) => {
    await p.evaluate(([s, side, front]) => {
      const g = window.game, sn = Math.sin(s.heading), cs = Math.cos(s.heading), x = s.x + cs * side + sn * front, z = s.z - sn * side + cs * front;
      g.player.spawn(x, z, 0); g.rig.yaw = Math.atan2(s.x - x, s.z - z); g.rig.pitch = 0.1;
    }, [stalls[i], side, front]);
    await p.keyboard.down('KeyW');
    await waitForSim(p, seconds, Math.max(30_000, (seconds) * 6000));
    await p.keyboard.up('KeyW');
    return local(i);
  };
  if (parts.includes('zaklad')) {
  await open(); await checkRenderer(p);
  stalls.push(...await stallsNow());
  assert.equal(stalls.length, 15);

  // hra uložená uprostřed stánku před zavedením kolizí
  await p.addInitScript((pos) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('prague-life-save', JSON.stringify({ v: 5, pos, money: 500 }));
  }, [stalls[1].x, stalls[1].z]);
  await open();
  const loaded = await local(1);
  console.log('po načtení:', loaded);
  assert.ok(loaded.front > 1.4 && loaded.front < 3 && Math.abs(loaded.side) < 1.6, 'hráč se dostal před pult');

  const front = await walk(4, 0, 4), back = await walk(4, 0, -4), side = await walk(4, 4, 0);
  console.log('k pultu:', front, 'zezadu:', back, 'z boku:', side);
  assert.ok(front.front > 1.1 && front.front < 1.7, 'hráč dojde na dosah pultu a zastaví se');
  assert.ok(back.front < -1.1 && back.front > -1.8, 'zadní stěna drží');
  assert.ok(side.side > 1.6 && side.side < 2.3, 'boční stěna drží');
  const trunk = await p.evaluate(async () => {
    const g = window.game, t = g.landmarks.market.tree;
    g.player.spawn(t.x + 4, t.z, 0); g.rig.yaw = -Math.PI / 2;
    return { x: t.x, z: t.z };
  });
  await p.keyboard.down('KeyW'); await waitForSim(p, 4, Math.max(30_000, (4) * 6000)); await p.keyboard.up('KeyW');
  const reach = await p.evaluate((t) => Math.hypot(window.game.player.pos.x - t.x, window.game.player.pos.z - t.z), trunk);
  console.log('ke kmeni:', reach);
  assert.ok(reach > 0.4 && reach < 1.2, 'kmen drží');

  // fronta stojí před pultem mimo stánek a chodci kolem trhu se dál hýbou
  await p.evaluate((s) => { const g = window.game; g.time.setDate(2026, 12, 22); g.time.seconds = 14 * 3600; g.player.spawn(s.x - 8, s.z + 3, 0); }, stalls[0]);
  await p.waitForFunction(() => window.game.queues.members.length > 0);
  await waitForSim(p, 10, Math.max(30_000, (10) * 6000));
  const life = await p.evaluate(async (stalls) => {
    const g = window.game, near = (x, z) => stalls.some((s) => Math.hypot(x - s.x, z - s.z) < 25);
    const queue = g.queues.members.map((m) => ({ x: m.x, z: m.z }));
    const before = new Map(g.peds.list.map((q) => [q, [q.x, q.z]]));
    await g.waitSim(12);
    const moved = g.peds.list.filter((q) => before.has(q) && near(q.x, q.z)).map((q) => Math.hypot(q.x - before.get(q)[0], q.z - before.get(q)[1]));
    const inside = queue.filter((q) => stalls.some((s) => { const dx = q.x - s.x, dz = q.z - s.z, sn = Math.sin(s.heading), cs = Math.cos(s.heading); return Math.abs(cs * dx - sn * dz) < 1.6 && Math.abs(sn * dx + cs * dz) < 1.1; }));
    return { queue: queue.length, inside: inside.length, peds: moved.length, moving: moved.filter((d) => d > 1).length };
  }, stalls);
  console.log('fronta a chodci:', life);
  assert.ok(life.queue > 0 && life.inside === 0, 'fronta stojí mimo stánek');
  assert.ok(life.peds > 0 && life.moving >= life.peds / 2, 'chodci kolem trhu neuvízli');

  // God: v červnu stánky zmizí i s kolizí, v prosinci se vrátí a hráč uvnitř se ocitne venku
  await open('god');
  const season = async (month) => {
    await p.evaluate((m) => { const g = window.game; g.time.setDate(2026, m, 21); g.time.seconds = 12 * 3600; }, month);
    await p.waitForFunction((on) => window.game.landmarks.market.shown() === on, month === 12);
    await waitForSim(p, 0.5, Math.max(30_000, (0.5) * 6000));
  };
  await season(6);
  const summer = await walk(4, 0, 2.5, 1.2);
  console.log('červen:', summer);
  assert.ok(summer.front < 0.9, 'v létě na místě stánku nic není');
  await p.evaluate((s) => window.game.player.spawn(s.x, s.z, 0), stalls[4]);
  await season(12);
  const winter = await local(4);
  console.log('prosinec:', winter);
  assert.ok(winter.front > 1.1, 'hráč z místa stánku se ocitl před pultem');
  const again = await walk(4, 0, 4);
  assert.ok(again.front > 1.1 && again.front < 1.7, 'kolize se vrátila');

  }
  if (parts.includes('ultra')) {
  // Ultra: stejné stánky, k nim pódium, občerstvení a betlém
  url.searchParams.delete('mode'); url.searchParams.set('quality', 'low');
  await p.setViewportSize({ width: 320, height: 180 });
  await open(); await checkRenderer(p);
  await p.evaluate(async () => {
    const g = window.game, t = g.landmarks.market.tree, gl = g.renderer.getContext(), multi = gl.getExtension('WEBGL_multi_draw');
    // kontroluje se jen poloha hráče a chodců: nic se nerasterizuje a z Ultra stačí část s trhem, jinak by softwarové kreslení trvalo desítky minut
    for (const o of [gl, multi]) if (o) for (const n in o) if (/^(multiD|d)raw(Elements|Arrays|RangeElements)/.test(n)) o[n] = () => {};
    g.time.setDate(2026, 12, 22); g.time.seconds = 18 * 3600; g.player.spawn(t.x, t.z + 5, 0);
    const { PART_IDS } = await import('/src/settings/graphicsParts.ts');
    g.setSettings({ ...g.settings, quality: 'ultra', ultraEffects: true, ultraOff: PART_IDS.filter((id) => id !== 'street') });
  });
  console.log('Ultra zapnutá, čeká se na podrobný trh');
  await p.waitForFunction(() => !!window.game.landmarks.market.ultra);
  const all = await stallsNow();
  assert.ok(all.length > 60, 'uličky stojí');
  stalls.push(...all.slice(stalls.length));
  const alley = await walk(17, 0, 3.4, 5);
  console.log('ulička, k pultu:', alley);
  assert.ok(alley.front > 1.1 && alley.front < 1.7, 'stánek v uličce má kolizi');
  const crowd = await crowdAround(all, 30);
  console.log('chodci mezi stánky (vzorky po 1 s):', crowd);
  assert.ok(crowd.seen > 0 && crowd.hits <= crowd.seen * 0.05, 'chodci stánky obcházejí');
  await p.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, quality: 'high', ultraEffects: false }); });
  await p.waitForFunction(() => window.game.landmarks.market.ultra === null);
  await waitForSim(p, 0.5, Math.max(30_000, (0.5) * 6000));
  const gone = await walk(17, 0, 3.4, 2);
  console.log('vysoká, stánek v uličce:', gone);
  assert.ok(gone.front > 1.1 && gone.front < 1.7, 'ulička stojí i mimo Ultra');
  }
  assert.deepEqual(errors, []);
  console.log('OK');
} finally { await b.close(); }
