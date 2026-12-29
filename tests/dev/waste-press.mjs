// Vysypání nádoby a lis svozového vozu: GAME_URL=http://localhost:5174/ node tests/dev/waste-press.mjs [složka] [--quality=ultra] [--hour=13] [--kind=paper|plastic|glass]
// Snímky celého cyklu; kontroluje, že obsah skončí v násypce, lis ho odveze a mimo Ultra změří draw cally
// a trojúhelníky téhož snímku s násypkou a bez ní (hlavní průchod nejvýš o čtyři cally víc).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { installDrawLayers } from '../lib/draw-layers.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setQuality } from './lib/quality.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/waste-press';
const quality = arg('quality', 'ultra'), hour = Number(arg('hour', 13)), kind = arg('kind', 'paper');
/** Dny s daným druhem odpadu podle modelového kalendáře (červen 2026). */
const day = { paper: 15, plastic: 16, glass: 4 }[kind];
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, day]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.addStyleTag({ content: '#toasts, #hud, #minimap, .hud, #prompt, #first-start, #first-start-night, #nav-panel, #stream-status { display: none !important }' });
  await setQuality(page, quality);
  await page.waitForFunction(() => window.game.roads.graph && window.game.canTravel, null, { timeout: 180000 });
  const drawn = await page.evaluate(async ([hour, kind]) => {
    const g = window.game;
    g.time.paused = true;
    const { collectionKind } = await import('/src/activities/wasteLogic.ts');
    g.time.seconds = hour * 3600;
    if (collectionKind(g.time.day) !== kind) throw Error(`V kalendáři je ${collectionKind(g.time.day)}, ne ${kind}`);
    if (g.paused) g.setPaused(false);
    g.player.spawn(-174.3, -10.1);
    if (!g.waste.start(false)) throw Error('Směna nezačala');
    const job = g.waste, s = job.shift, v = s.truck, stop = s.route[0], d = stop.drive, at = g.roads.graph.pointAt(d.edge, d.s);
    v.pos.set(d.x, g.collision.groundAt(d.x, d.z, Infinity).y, d.z); v.heading = at.h; v.speed = 0;
    // Stanoviště se otevře, až řidič zastaví a vystoupí.
    g.vehicles.enter(v);
    await g.waitSim(0.5);
    v.speed = 0; job.update(0.02);
    g.vehicles.tryExit();
    if (s.phase !== 'pickup') throw Error('Vůz nestojí u stanoviště: ' + s.phase);
    const local = (x, z) => ({ x: v.pos.x + Math.cos(v.heading) * x + Math.sin(v.heading) * z, z: v.pos.z - Math.sin(v.heading) * x + Math.cos(v.heading) * z });
    const use = () => { g.offers.length = 0; job.update(0.001); const o = g.offers.find(o => o.key === 'KeyE'); if (!o) throw Error('Chybí interakce: ' + s.phase); o.action(); };
    g.player.spawn(stop.x, stop.z); use();
    const p = local(1.1, -6.3);
    g.player.spawn(p.x, p.z, v.heading); use();
    // Kolega vystoupí a dojde k ovládání; nádoba zatím čeká na podržení E.
    for (let i = 0; i < 12 * 60; i++) job.update(1 / 60);
    // Dál řídí čas svozu skript, ostatní simulace běží.
    const update = job.update.bind(job);
    job.update = () => {};
    let time = 0;
    for (let i = 0; i < 40 && !g.world.travelReady(v.pos.x, v.pos.z, 150); i++) await g.waitSim(0.5);
    window.press = {
      /** Posune cyklus na čas od zavěšení; po deseti sekundách jede lis. */
      to(t) {
        g.input.setVirtual('KeyE', 1);
        for (; time < t; time += 1 / 60) { if (s.phase !== 'tip') g.input.setVirtual('KeyE', 0); update(1 / 60); }
        const poses = s.load.pieces.map(q => s.load.pose(q)).filter(Boolean);
        return { phase: s.phase, packing: s.load.packing, pieces: s.load.pieces.length, fallen: s.load.fallen, seen: poses.length, top: Math.max(0, ...poses.map(q => q.y)),
          mate: s.mate.out, spot: s.spot.visible, line: !!g.scene.getObjectByName('nav-line')?.visible };
      },
      look(view) {
        const views = { zada: [2.4, 2.5, -9.2, 0, 1.7, -4.6], nasypka: [0.75, 2.55, -7.1, 0, 1.45, -4.5], bok: [4.6, 1.9, -7.4, 0, 1.6, -4.3], kolega: [-4.1, 1.75, -6.4, -1.0, 1.35, -4.5] };
        // Prázdné místo nádoby s kruhem je mimo vůz, proto ve světových souřadnicích.
        if (view === 'misto') {
          // Pohled od vozu: na druhé straně ho zakrývají kontejnery.
          const dx = v.pos.x - stop.x, dz = v.pos.z - stop.z, d = Math.hypot(dx, dz), y = g.collision.groundAt(stop.x, stop.z).y;
          g.rig.update = () => { g.camera.position.set(stop.x + dx / d * 3.4, y + 1.9, stop.z + dz / d * 3.4); g.camera.lookAt(stop.x, y + 0.3, stop.z); };
          return;
        }
        const [x, y, z, tx, ty, tz] = views[view];
        g.rig.update = () => {
          const a = local(x, z), b = local(tx, tz);
          g.camera.position.set(a.x, v.pos.y + y, a.z);
          g.camera.lookAt(b.x, v.pos.y + ty, b.z);
        };
        g.player.setVisible?.(false);
      },
    };
    return { meshes: s.hopper.root.children.length };
  }, [hour, kind]);
  assert(drawn.meshes <= 3, 'Násypka má víc dílů, než má');
  if (quality !== 'ultra') await page.evaluate(installDrawLayers);
  const shots = [['1-zavesena', 0.02, 'zada'], ['2-zdvih', 2.6, 'bok'], ['3-sype-se', 4.35, 'zada'], ['4-sype-se-zblizka', 4.8, 'nasypka'], ['4b-kolega', 4.9, 'kolega'],
    ['5-v-nasypce', 9.9, 'nasypka'], ['6-lis-se-odklapi', 10 + 3, 'nasypka'], ['7-lis-dole', 10 + 7, 'nasypka'], ['7b-misto', 10 + 7.1, 'misto'], ['8-lis-hrne', 10 + 9.6, 'nasypka'],
    ['9-lis-vyvazi', 10 + 14.5, 'nasypka'], ['10-prazdna', 10 + 18.3, 'zada']];
  const seen = {};
  for (const [name, t, view] of shots) {
    seen[name] = await page.evaluate(([t, view]) => { window.press.look(view); return window.press.to(t); }, [t, view]);
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.screenshot({ path: `${dir}/${quality}-${kind}-${name}.jpg`, quality: 88, timeout: 120000 }); // softwarové Ultra kreslí snímek i přes půl minuty
    console.log(name, JSON.stringify(seen[name]));
    if (quality === 'ultra') continue;
    const cost = await page.evaluate(() => {
      const g = window.game, s = g.waste.shift, root = s.hopper.root, mates = g.scene.getObjectsByProperty('name', 'waste-crew').filter(o => o.visible), ring = s.spot.visible;
      const count = shown => {
        root.visible = shown;
        g.view.render(g.scene, g.camera);
        const sum = { calls: 0, tris: 0, shadowCalls: 0, shadowTris: 0 };
        for (const [k, [calls, tris]] of Object.entries(window.__drawLayers)) {
          const shadow = k.endsWith('[stín]');
          sum[shadow ? 'shadowCalls' : 'calls'] += calls; sum[shadow ? 'shadowTris' : 'tris'] += tris;
        }
        return sum;
      };
      const before = count(false), after = count(true);
      // Kolega a kruh zvlášť: o kolik levnější je snímek bez nich.
      for (const o of mates) o.visible = false;
      s.spot.visible = false;
      const alone = count(true);
      for (const o of mates) o.visible = true;
      s.spot.visible = ring;
      return { before, after, alone };
    });
    console.log('  bez násypky', JSON.stringify(cost.before), 's násypkou', JSON.stringify(cost.after), 'bez kolegy a kruhu', JSON.stringify(cost.alone));
    assert(cost.after.calls - cost.before.calls <= 4, 'Násypka přidala víc než čtyři draw cally');
  }
  const total = seen['1-zavesena'].pieces;
  assert(total > 30, 'Nádoba je skoro prázdná');
  assert.equal(seen['1-zavesena'].seen, 0, 'Obsah je vidět i pod zavřeným víkem');
  assert(seen['3-sype-se'].fallen > 0 && seen['3-sype-se'].fallen < total, 'Obsah se nesype postupně');
  assert.equal(seen['5-v-nasypce'].fallen, total, 'Část obsahu zůstala v nádobě');
  assert(seen['5-v-nasypce'].top < 1.55, 'Odpad přečnívá přes hranu násypky');
  assert(seen['9-lis-vyvazi'].packing > 14, 'Lis neběží');
  assert.deepEqual([seen['10-prazdna'].pieces, seen['10-prazdna'].packing, seen['10-prazdna'].phase], [0, null, 'return'], 'Lis násypku nevyprázdnil');
  for (const [name, at] of Object.entries(seen)) assert.equal(at.line, false, `Čára navigace překáží u vozu: ${name}`);
  assert(seen['4b-kolega'].mate, 'Kolega u vyklápěče chybí');
  assert(!seen['4b-kolega'].spot && seen['7b-misto'].spot, 'Kruh má být vidět jen u místa nádoby, když ji hráč veze zpět');
  assert.deepEqual(errors, []);
  console.log('Vysypání a lis bez chyb.');
} finally {
  await browser.close();
}
