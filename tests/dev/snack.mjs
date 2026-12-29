// Jídlo a pití z trhu v ruce: drží se, ubývá po soustech, běh a telefon ho odloží, koš ho vezme a uložení vrátí.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/snack.mjs [složka snímků] [medium|ultra] [jen-snimky] [část názvu snímku]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const [out, quality = 'medium', only, only2] = process.argv.slice(2), ultra = quality === 'ultra';
if (out) mkdirSync(out, { recursive: true });
const b = await launchBrowser();
try {
  const errors = [], p = await b.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  p.setDefaultTimeout(120_000 * T);
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(p, [2026, 12, 22]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', ultra ? 'medium' : quality);
  await p.goto(url.href); await startGame(p); await checkRenderer(p); await clearWeather(p);
  const held = () => p.evaluate(() => { const s = window.game.snack; return { key: s.current?.key ?? null, eaten: s.current?.eaten ?? 0, shown: s.group.visible, text: document.querySelector('#hud-prompt.show')?.innerText ?? '' }; });
  const sim = (s) => waitForSim(p, s, Math.max(30_000, (s) * 6000));

  if (only !== 'jen-snimky') {
    // skutečné tempo: první sousto do deseti sekund, energie se přičte po soustech
    const since = await p.evaluate(() => { const g = window.game, t = g.landmarks.market.tree; g.player.spawn(t.x + 12, t.z + 16, 0); g.energy.level = 50; const { at } = g.energy; g.snack.take('item.trdelnik'); return at; });
    await waitForSim(p, 1.5, 30_000);
    const first = await held(); assert.ok(first.shown && first.eaten === 0, 'trdelník je v ruce');
    await sim(8);
    const bite = await held(), energy = await p.evaluate(() => ({ ...window.game.energy }));
    // energie stojící postavy ubývá podle skutečných hodin (100/16 za hodinu), pomalý stroj proto mezitím spotřebuje víc
    const wait = (energy.at - since) / 3600000, want = 50 + 5 / 14 - wait * 100 / 16;
    console.log('po prvním soustu:', bite, energy.level, 'čekáno', want, 'po', Math.round(wait * 3600), 's');
    assert.equal(bite.eaten, 1); assert.ok(wait > 0 && Math.abs(energy.level - want) < 0.01, 'energie přibyla jen za sousto');
    // běh věc odloží, po zastavení je zpátky
    await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); await sim(1.5);
    const running = await held();
    await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft'); await sim(3);
    const back = await held(); console.log('běh:', running.shown, 'potom:', back.shown);
    assert.ok(!running.shown && running.key && back.shown, 'běh jídlo odloží');
    await p.evaluate(() => { window.game.togglePhone(true); }); await sim(1.5);
    const phone = await held();
    await p.evaluate(() => { window.game.togglePhone(false); }); await sim(2.5);
    const after = await held(); console.log('telefon:', phone.shown, 'potom:', after.shown);
    assert.ok(!phone.shown && after.shown, 'telefon jídlo odloží');
    // taška kurýra a jídlo nejsou v ruce zároveň; s taškou stánek nic neprodá
    const bag = await p.evaluate(async () => {
      const g = window.game, a = g.player.avatar, seen = [], tick = async (n) => { for (let i = 0; i < n; i++) { await new Promise(requestAnimationFrame); seen.push(a.holding && g.snack.group.visible); } };
      a.setCarry('side'); await g.waitSim(0.2); await tick(4); await g.waitSim(1.5);
      const withBag = { holding: a.holding, shown: g.snack.group.visible, refused: g.marketSale.refuse('item.trdelnik') };
      a.setCarry(null); await tick(6); await g.waitSim(3);
      return { ...withBag, both: seen.some(Boolean), back: g.snack.group.visible, later: g.marketSale.refuse('item.trdelnik') };
    });
    console.log('taška:', bag);
    assert.deepEqual(bag, { holding: true, shown: false, refused: 'snack.handsFull', both: false, back: true, later: 'snack.finishFirst' }, 'taška a jídlo zároveň');
    // uložení a načtení
    await p.evaluate(() => window.game.save()); await p.reload(); await startGame(p); await clearWeather(p); await sim(1.5);
    const loaded = await held(); console.log('po načtení:', loaded);
    assert.ok(loaded.key === 'item.trdelnik' && loaded.eaten >= 1 && loaded.shown, 'jídlo se načte do ruky');
    // koš
    const bin = await p.evaluate(() => {
      const g = window.game, { x, z } = g.player.pos; let best = null, d = 1e9;
      g.furniture.forEachNear(x, z, 250, (k, bx, bz) => { const q = Math.hypot(bx - x, bz - z); if (k === 'waste_basket' && q < d) { d = q; best = [bx, bz]; } });
      if (!best) return null;
      g.player.spawn(best[0] + 1.2, best[1], 0); return best;
    });
    if (bin) await waitForSim(p, 1.5, 30_000);
    assert.ok(bin, 'v okolí stojí koš');
    const rest = await held(); assert.match(rest.text, /Vyhodit i se zbytkem/);
    await p.evaluate(() => { const m = window.game.snack.current; m.eaten = 14; m.shown = 0; });
    await waitForSim(p, 1, Math.max(30_000, (1) * 6000));
    const empty = await held(); console.log('u koše:', rest.text, '|', empty.text);
    assert.match(empty.text, /Vyhodit obal/); assert.ok(empty.shown, 'prázdný obal zůstává v ruce');
    await p.keyboard.press('KeyE', { delay: 150 }); await sim(1);
    const gone = await held(); assert.ok(!gone.key && !gone.shown, 'obal je v koši');
  }

  if (out) {
    await p.evaluate(async (ultra) => {
      const g = window.game, t = g.landmarks.market.tree;
      window.raster = true;
      if (ultra) {
        // softwarově se kreslí až hotový záběr
        const gl = g.renderer.getContext();
        for (const o of [gl, gl.getExtension('WEBGL_multi_draw')]) if (o) for (const n in o) if (/^(multiD|d)raw(Elements|Arrays|RangeElements)/.test(n)) { const f = o[n]; o[n] = function (...a) { if (window.raster) return f.apply(this, a); }; }
        window.raster = false; window.stop = true;
        g.setSettings({ ...g.settings, quality: 'ultra', ultraEffects: true });
      }
      g.hud.notify = () => {}; g.time.setDate(2026, 12, 22); g.time.seconds = 12.5 * 3600;
      g.player.spawn(t.x + 9, t.z + 15, 0.5);
      // kamera zepředu a trochu ze strany
      const own = g.rig.update;
      g.rig.update = function (...args) {
        if (window.behind) return own.apply(this, args); // běžný pohled hráče
        const { pos, heading } = g.player, a = heading + (window.side ?? 0.5), d = window.dist ?? 1.25;
        g.camera.position.set(pos.x + Math.sin(a) * d, pos.y + (window.high ?? 1.5), pos.z + Math.cos(a) * d); g.camera.lookAt(pos.x, pos.y + (window.aim ?? 1.3), pos.z);
      };
    }, ultra);
    await p.waitForFunction((ultra) => { const g = window.game, t = g.landmarks.market.tree; return g.world.isAreaLoaded(t.x, t.z, 200) && !g.world.pendingApply && (!ultra || (g.landmarks.market.ultra && g.player.avatar.ultra)); }, ultra);
    if (ultra) await p.waitForTimeout(6000);
    // [název, položka, snědeno, fáze (0 klid, 1 u úst), hodina]
    const SHOTS = [
      ['svarak-klid', 'item.mulledWine', 0, 0, 12.5], ['svarak-usta', 'item.mulledWine', 8, 1, 12.5], ['limonada-klid', 'item.lemonade', 0, 0, 12.5], ['trdelnik-klid', 'item.trdelnik', 0, 0, 12.5],
      ['trdelnik-usta', 'item.trdelnik', 5, 1, 12.5], ['klobasa-klid', 'item.sausage', 4, 0, 12.5], ['klobasa-sousto', 'item.sausage', 4, 0.55, 12.5], ['trdelnik-prazdny', 'item.trdelnik', 14, 0, 12.5], ['svarak-noc', 'item.mulledWine', 2, 0, 18.5],
      ['caj-klid', 'item.tea', 0, 0, 12.5], ['klobasa-pulka', 'item.sausage', 8, 0, 12.5], ['klobasa-u-ust', 'item.sausage', 8, 1, 12.5], ['chuze-zezadu', 'item.mulledWine', 2, 0, 12.5],
    ];
    for (const [name, key, eaten, phase, hour] of SHOTS) {
      const walk = name === 'chuze-zezadu';
      if (only2 && !name.includes(only2)) continue;
      if (walk) { await p.evaluate(() => { window.behind = true; }); await p.keyboard.down('KeyW'); }
      await p.evaluate(async ([key, eaten, phase, hour]) => {
        const g = window.game; window.raster = !window.stop;
        g.time.seconds = hour * 3600; g.snack.discard(); g.snack.take(key, eaten);
        // zastavené v dané fázi, aby snímek nezávisel na rychlosti kreslení
        const m = g.snack.current; m.update = () => 0; m.pause = () => {}; m.t = phase ? m.period - 2.8 + 0.95 * phase : 0;
        await g.waitSim(2.5);
        for (let i = 0; i < 300 && g.city.lamps.pending; i++) { g.city.lamps.pump(5000); await new Promise((ok) => setTimeout(ok, 10)); }
        window.raster = true;
        for (let i = 0; i < 4; i++) g.city.lamps.updateLight(g.renderer, g.camera.position, true, 1e9);
      }, [key, eaten, phase, hour]);
      await p.setViewportSize({ width: 960, height: 720 });
      await p.evaluate(() => new Promise((ok) => { let n = 3; const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); }));
      await p.screenshot({ path: `${out}/${quality}-${name}.jpg`, type: 'jpeg', quality: 92, timeout: 240_000 });
      const s = await held(); console.log(`${quality} ${name}: v ruce ${s.shown}`);
      assert.ok(s.shown, `${name}: věc je v ruce`);
      if (walk) { await p.keyboard.up('KeyW'); await p.evaluate(() => { window.behind = false; }); }
      await p.setViewportSize({ width: 320, height: 180 });
    }
  }
  assert.deepEqual(errors, []);
  console.log('OK');
} finally { await b.close(); }
