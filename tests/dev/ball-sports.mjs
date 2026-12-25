// Malá kopaná v Letenských sadech a nohejbal: nabídka, zápas 3 na 3 s míčem v Rapieru, hráči ve sdílené dávce, gól, konec.
// GAME_URL=… node tests/dev/ball-sports.mjs [--out=složka]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, soft, T } from '../lib/browser.mjs';

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? process.env.DRONE_SHOT_DIR ?? 'test-results/ball-sports';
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
  const shot = async (name) => {
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('snímek', name, await page.evaluate(() => window.game.settings.quality), 'chyby', JSON.stringify(errors));
  };
  await checkRenderer(page);
  await startGame(page);
  const ev = (fn, a) => page.evaluate(fn, a);
  const until = (fn, a, ms = 60_000) => page.waitForFunction(fn, a ?? null, { timeout: ms * T, polling: 100 });
  await ev(() => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600;
    w.force('clear', 999, true); w.temp = 21; w.snowCover = 0; w.wet = 0;
    Object.defineProperty(w, 'windNow', { get: () => 2, set() {}, configurable: true });
  });
  assert.equal(await ev(() => performance.getEntriesByType('resource').some((r) => /BallMatch/.test(r.name))), false, 'zápas se nesmí stahovat při startu');

  const go = async (id, x, z) => {
    await ev(([px, pz]) => { const g = window.game; g.player.spawn(px, pz, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z]);
    await until(([px, pz]) => { const g = window.game; return g.world.isAreaLoaded(px, pz, 120) && !g.world.pendingApply; }, [x, z], 120_000);
    const p = await until((n) => window.game.ballSports.pitches.all().find((q) => q.id === n)?.rec ?? false, id, 60_000);
    const rec = await p.jsonValue();
    await ev((r) => { const g = window.game; g.player.spawn(r.x, r.z, r.h); g.rig.yaw = r.h; g.rig.target.copy(g.player.pos); g.rig.snap(); }, rec);
    return rec;
  };
  const begin = async (prompt, option) => {
    await until((text) => document.getElementById('hud-prompt')?.textContent?.includes(text), prompt);
    await page.keyboard.press('KeyE');
    await page.locator('#dialog .opts button', { hasText: option }).first().click({ timeout: 60_000 * T });
    await until(() => window.game.ballSports.active);
  };
  const calls = () => ev(() => window.game.renderer.info.render.calls);

  const rec = await go(486583409, 573, -1078);
  await ev(() => window.game.waitSim(1));
  const before = await calls(), crowd = await ev(() => window.game.people.count);
  await begin('Zahrát si malou kopanou', '3 na 3');
  await ev(() => window.game.waitSim(1.5));
  const snap = await ev(() => window.game.ballSports.match.snapshot());
  assert.equal(snap.people, 5, 'pět počítačových hráčů doplní 3 na 3');
  assert.ok(await ev((n) => window.game.people.count >= n, 5), 'hráči jsou ve sdílené dávce postav');
  console.log('kreslení před zápasem a v něm', before, await calls(), 'postav', crowd, await ev(() => window.game.people.count));
  assert.equal(await page.locator('#hud-basketball').isVisible(), true, 'panel zápasu');
  await shot('5-kopana-vykop');

  // Míč je opravdu těleso Rapieru: padá a odrazí se od země.
  await ev(() => { const m = window.game.ballSports.match; m.sim.phase = 'play'; m.sim.owner = null; const s = m.state; for (const a of m.sim.athletes) if (!a.human) { a.x = 6; a.z = -9; } s.p = { x: -4, y: 2.2, z: 4 }; s.v = { x: 0, y: 0, z: 0 }; m.push(0); });
  let low = 9, bounced = 0;
  for (let i = 0; i < 14; i++) { await ev(() => window.game.waitSim(0.08)); const b = await ev(() => window.game.ballSports.match.snapshot().ball); if (low < 0.8 && b.y > low + 0.1) bounced = Math.max(bounced, b.y); low = Math.min(low, b.y); }
  console.log('odraz', { low, bounced });
  assert.ok(low < 0.9 && low > 0 && bounced > low, `míč padá a odráží se: ${low} → ${bounced}`);

  // Člověk dostane míč před bránu a vystřelí podržením F.
  await ev((r) => {
    const g = window.game, m = g.ballSports.match, s = m.sim, me = s.human;
    s.phase = 'play';
    for (const a of s.athletes) if (!a.human) { a.x = (a.slot - 1) * 3; a.z = a.side ? -5 : -8; }
    const z = r.length / 2 - 6, c = Math.cos(r.h), sn = Math.sin(r.h);
    g.player.pos.x = r.x + sn * z; g.player.pos.z = r.z + c * z; g.player.heading = r.h; g.player.sync();
    g.rig.yaw = r.h; me.x = 0; me.z = z;
    m.state.p = { x: 0, y: 0.11, z: z + 0.5 }; m.state.v = { x: 0, y: 0, z: 0 }; m.push(0); s.owner = me; s.lastSide = 0;
  }, rec);
  await page.keyboard.down('KeyF');
  await until(() => window.game.ballSports.match.snapshot().charge > 0.35);
  assert.equal(await ev(() => window.game.player.sportMove?.state), 'kick', 'při nabíjení střely se postava napřahuje');
  await shot('6-kopana-strela');
  // totéž zboku, ať je vidět i míč
  await ev((h) => {
    const g = window.game, p = g.player.pos, c = { x: p.x + Math.sin(h) * 0.4, z: p.z + Math.cos(h) * 0.4 };
    g.rig.update = () => { g.camera.position.set(c.x + Math.cos(h) * 3.4, p.y + 1.1, c.z - Math.sin(h) * 3.4); g.camera.lookAt(c.x, p.y + 0.7, c.z); };
    return g.waitSim(0.1);
  }, rec.h);
  await shot('6b-kopana-strela-bok');
  await ev(() => { delete window.game.rig.update; });
  await page.keyboard.up('KeyF');
  await until(() => window.game.ballSports.match.snapshot().score[0] === 1);
  await ev(() => window.game.waitSim(0.4));
  const net = await ev(() => window.game.ballSports.match.snapshot().ball);
  console.log('míč po gólu', net);
  await shot('7-kopana-gol');

  // Počítačoví hráči hrají sami; nikdo nezůstane stát v chumlu.
  await ev(() => window.game.waitSim(12));
  const live = await ev(() => window.game.ballSports.match.snapshot());
  assert.ok(live.athletes.every((a) => Math.abs(a.x) < rec.width / 2 + 2 && Math.abs(a.z) < rec.length / 2 + 2), 'hráči jsou na hřišti');
  await shot('8-kopana-hra');
  await ev(() => { window.game.ballSports.match.sim.score[0] = 4; const m = window.game.ballSports.match, L = m.pitch.rec.length / 2; m.sim.phase = 'play'; m.sim.owner = null; m.sim.athletes.forEach((a) => { if (!a.human) { a.x = 5; a.z = -6; } }); m.state.p = { x: 0, y: 0.4, z: L - 2 }; m.state.v = { x: 0, y: 1, z: 16 }; m.sim.prev = { x: 0, y: 0.4, z: L - 2 }; m.push(0); });
  await until(() => window.game.ballSports.match?.finished);
  assert.ok(JSON.stringify(await ev(() => window.game.sport.serialize())).includes('football_3v3'), 'výsledek je v záznamech');
  await until(() => !window.game.ballSports.active);
  assert.equal(await ev(() => window.game.scene.getObjectByName('match-ball') === undefined), true, 'míč po zápase zmizí');

  // Penalty: dva kopy se střední silou, postava stojí hned za míčem.
  await ev((r) => { const g = window.game; g.player.spawn(r.x, r.z, r.h); }, rec);
  await begin('Zahrát si malou kopanou', 'Penalty');
  for (let kick = 1; kick <= 2; kick++) {
    await until(() => window.game.ballSports.match.sim.canShoot);
    await page.keyboard.down('KeyF');
    await until(() => window.game.ballSports.match.snapshot().charge > 0.4);
    if (kick === 1) await shot('14-penalta');
    await page.keyboard.up('KeyF');
    // Zákrok: snímek ze strany brankáře, jakmile vyrazí po míči.
    if (kick === 2 && await until(() => window.game.ballSports.match?.sim.athletes.some((a) => a.gesture === 'save'), null, 4000).catch(() => null)) await shot('16-zakrok');
    await until((n) => window.game.ballSports.match.sim.taken === n, kick);
  }
  const series = await ev(() => window.game.ballSports.match.snapshot());
  console.log('penalty', series.discipline, series.score, 'postav', series.people);
  assert.equal(series.people, 1, 'proti hráči stojí jen brankář');
  await ev(() => window.game.ballSports.stop(true));

  // Žonglování: test hraje míč přesně, jakmile je v pásmu, a postavu drží pod ním.
  await ev((r) => { const g = window.game; g.player.spawn(r.x, r.z, r.h); }, rec);
  await begin('Zahrát si malou kopanou', 'Žonglování');
  await page.keyboard.press('KeyF', { delay: 400 });
  await until(() => window.game.ballSports.match.sim.score[0] === 1);
  await shot('15-zonglovani');
  await until(() => window.game.ballSports.match.sim.phase === 'over', null, 60_000);
  const juggling = await ev(() => window.game.ballSports.match.snapshot());
  console.log('žonglování', juggling.discipline, juggling.score);
  assert.equal(juggling.discipline, 'football_juggling');
  await ev(() => window.game.ballSports.stop(true));

  await go(935447232, 3811, -528);
  await begin('Zahrát si nohejbal', 'Trojice');
  await ev(() => window.game.waitSim(1.4));
  await shot('9-nohejbal-podani');
  // Člověk stojí za čárou a podá; dál se hraje bez něj.
  await ev(() => { const g = window.game, m = g.ballSports.match, r = m.pitch.rec, z = -r.length / 2 - 0.6; g.player.pos.x = r.x + Math.sin(r.h) * z; g.player.pos.z = r.z + Math.cos(r.h) * z; g.player.heading = r.h; g.player.sync(); g.rig.yaw = r.h; });
  await ev(() => window.game.waitSim(0.3));
  // Hlídá se po krocích simulace: krátkou výměnu by dotaz zvenku při pomalém vykreslování propásl a čekal by na další podání člověka.
  const served = await ev(async () => {
    const g = window.game, log = [];
    for (let i = 0; i < 150; i++) {
      const s = g.ballSports.match.sim;
      if (log.at(-1) !== s.phase) log.push(s.phase);
      if (s.phase === 'rally') return { ok: true, log };
      g.input.setVirtual('KeyF', s.humanServes && i % 10 < 3 ? 1 : 0);
      await g.waitSim(0.1);
    }
    return { ok: false, log, serves: g.ballSports.match.sim.humanServes, stats: g.ballSports.match.sim.stats };
  });
  await ev(() => window.game.input.setVirtual('KeyF', 0));
  console.log('podání', JSON.stringify(served));
  assert.ok(served.ok, 'po podání začne výměna');
  await ev(() => window.game.waitSim(1.1));
  await shot('10-nohejbal-hra');
  await until(() => window.game.ballSports.match.sim.stats.rallies >= 3 || window.game.ballSports.match.sim.humanServes, null, 180_000);
  const fut = await ev(() => { const s = window.game.ballSports.match.sim; return { points: s.points, stats: s.stats }; });
  console.log('nohejbal', JSON.stringify(fut));
  assert.ok(fut.points[0] + fut.points[1] >= 1 && fut.stats.touches > 2, 'výměny probíhají');

  // Odchod ze hřiště zápas ukončí.
  await ev(() => { const g = window.game, r = g.ballSports.match.pitch.rec; g.player.pos.x = r.x + 30; g.player.sync(); });
  await until(() => !window.game.ballSports.active);
  assert.deepEqual(errors, []);
  console.log('míčové hry: nabídka, míč v Rapieru, gól, konec zápasu, nohejbal, odchod');
} finally { await browser.close(); }
