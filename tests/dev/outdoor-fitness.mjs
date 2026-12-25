// OSM workouty: čtyři strany a nástup ze 2 m, bezpečné uvolnění, únava, virtuální dotyk a pózové snímky.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';

const reference = process.argv.includes('--reference');
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5190/');
url.searchParams.set('quality', 'low');
url.searchParams.set('lang', 'cs');
const outDir = process.env.G26_SCREENSHOT_DIR ?? `test-results/outdoor-fitness/${reference ? 'before' : 'after'}`;
mkdirSync(outDir, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game.started, null, { timeout: 240_000 * T });
  await clearWeather(page);
  await page.evaluate(() => { window.game.time.seconds = 12 * 3600; });

  if (reference || !await page.evaluate(() => !!window.game.outdoorFitness)) {
    await page.evaluate(() => {
      const g = window.game;
      g.player.spawn(-141.1, -2431.5, 0);
      g.rig.yaw = 0; g.rig.target.copy(g.player.pos); g.rig.snap();
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(outDir, 'before.png') });
    assert.deepEqual(errors, []);
    console.log('Referenční snímek před změnou pořízen.');
  } else {
    await page.evaluate(() => window.game.outdoorFitness.ready);
    const data = await page.evaluate(() => {
      const g = window.game, items = g.outdoorFitness.equipment;
      const bar = items.find(e => e.kind === 'pullupBars' && e.barHeight === 2.22);
      const parallel = items.find(e => e.kind === 'parallelBars' && e.siteId === 'relation/7455148');
      const bench = items.find(e => e.kind === 'fitnessBench' && e.siteId === 'way/817125755');
      return { items: items.map(e => ({ id: e.id, siteId: e.siteId, kind: e.kind, x: e.x, z: e.z, heading: e.heading, barHeight: e.barHeight })), bar, parallel, bench };
    });
    assert.ok(data.bar, 'chybí vysoká hrazda');
    assert.ok(data.parallel, 'chybí bradla v Riegrových sadech');
    assert.ok(data.bench, 'chybí lavice U Podjezdu');
    assert.deepEqual([...new Set(data.items.map(e => e.kind))].sort(), ['fitnessBench', 'parallelBars', 'pullupBars']);
    assert.ok(data.items.some(e => e.siteId === 'way/926207414'), 'chybí workout u Pražačky');

    await page.evaluate(() => {
      const g = window.game;
      g.__fitnessTrace = [];
      if (g.__fitnessTraceRunning) return;
      g.__fitnessTraceRunning = true;
      const record = () => {
        const p = g.player, pose = p.exercisePose;
        if (pose) g.__fitnessTrace.push({ stage: pose.stage ?? 'working', x: p.pos.x, y: p.pos.y, z: p.pos.z });
        if (g.__fitnessTrace.length > 5000) g.__fitnessTrace.splice(0, 1000);
        requestAnimationFrame(record);
      };
      requestAnimationFrame(record);
    });

    const waitFor = (fn, timeout = 30_000) => page.waitForFunction(fn, null, { timeout: timeout * T, polling: 100 });
    const setStart = async ({ x, z, heading = 0, virtual = false }) => page.evaluate(({ x, z, heading, virtual }) => {
      const g = window.game;
      g.player.spawn(x, z, heading);
      g.player.godMode = false;
      g.player.skills = { fitness: 0, strength: 0, boxing: 0 };
      g.energy.level = 100;
      g.rig.yaw = heading; g.rig.target.copy(g.player.pos); g.rig.snap();
      g.input.touchMode = virtual;
      if (virtual) g.input.setVirtual('KeyE', 1);
    }, { x, z, heading, virtual });

    const releaseInput = async (virtual = false) => {
      if (virtual) await page.evaluate(() => window.game.input.setVirtual('KeyE', 0));
      else await page.keyboard.up('e');
    };

    const verifyFreeExit = async (site, beforeTrace) => {
      const result = await page.evaluate(({ x, z, beforeTrace }) => {
        const g = window.game, p = g.player, ground = g.collision.groundAt(p.pos.x, p.pos.z).y;
        const resolved = g.collision.resolve(p.pos.x, p.pos.z, 0.35, ground, 1.8);
        const trace = g.__fitnessTrace.slice(beforeTrace).filter(q => q.stage !== 'working');
        const checked = trace.map(q => {
          const y = g.collision.groundAt(q.x, q.z).y;
          const r = g.collision.resolve(q.x, q.z, 0.32, y, 1.8);
          return { x: q.x, z: q.z, hit: r.hit, correction: Math.hypot(r.x - q.x, r.z - q.z), stage: q.stage };
        });
        return {
          pos: p.pos.toArray(), ground, onGround: p.onGround, pose: p.exercisePose,
          distance: Math.hypot(p.pos.x - x, p.pos.z - z),
          exitDistance: Math.hypot(p.pos.x - x, p.pos.z - z),
          finalCollision: resolved.hit,
          checked,
          hudCount: document.getElementById('hud-exercise').textContent,
        };
      }, { x: site.x, z: site.z, beforeTrace });
      assert.equal(result.pose, null, 'póza po uvolnění zůstala aktivní');
      assert.equal(result.onGround, true, 'postava po uvolnění nedošlápla na zem');
      assert.ok(Math.abs(result.pos[1] - result.ground) < 0.12, `výška po uvolnění: ${JSON.stringify(result)}`);
      assert.ok(result.exitDistance > 1.05, `postava neslezla na volné místo: ${JSON.stringify(result)}`);
      assert.equal(result.finalCollision, false, `hráč končí uvnitř rámu: ${JSON.stringify(result)}`);
      assert.ok(result.checked.length > 0, 'nebyly zaznamenány přechodové snímky');
      assert.ok(result.checked.every(q => !q.hit && q.correction < 0.03), `trasa se dotkla sloupku: ${JSON.stringify(result.checked.filter(q => q.hit || q.correction >= 0.03).slice(0, 5))}`);
      return result;
    };

    // Stejný úchop z každé strany a při počáteční vzdálenosti přesně 2 m.
    const site = data.parallel;
    for (const [name, dx, dz] of [['sever', 0, -2], ['jih', 0, 2], ['východ', 2, 0], ['západ', -2, 0]]) {
      await page.evaluate(() => { window.game.__fitnessTrace = []; });
      const beforeTrace = await page.evaluate(() => window.game.__fitnessTrace.length);
      await setStart({ x: site.x + dx, z: site.z + dz, heading: site.heading });
      await page.keyboard.down('e');
      await waitFor(() => window.game.player.exercisePose?.stage === 'working');
      const mounted = await page.evaluate(() => ({ pose: window.game.player.exercisePose?.kind, onGround: window.game.player.onGround }));
      assert.equal(mounted.pose, 'dip', `${name}: špatná póza`);
      await page.waitForTimeout(250);
      await releaseInput(false);
      await waitFor(() => window.game.player.exercisePose === null, 25_000);
      await verifyFreeExit(site, beforeTrace);
      console.log(`✓ kliky na bradlech: nástup ze strany ${name}, vzdálenost 2 m, uvolnění a volná cesta`);
    }

    // Virtuální klávesa je stejný zdroj, kterým TouchControls předává dlouhý dotyk tlačítka E.
    await page.evaluate(() => { window.game.__fitnessTrace = []; });
    const touchTrace = await page.evaluate(() => window.game.__fitnessTrace.length);
    await setStart({ x: site.x, z: site.z + 2, heading: site.heading, virtual: true });
    await waitFor(() => window.game.player.exercisePose?.stage === 'working');
    await releaseInput(true);
    await waitFor(() => window.game.player.exercisePose === null, 25_000);
    await verifyFreeExit(site, touchTrace);
    console.log('✓ dotykový/virtuální vstup E spustí cvik i bezpečné uvolnění');

    const verifyTraining = async (equipment, pose) => {
      await page.evaluate(() => { window.game.__fitnessTrace = []; });
      const traceStart = await page.evaluate(() => window.game.__fitnessTrace.length);
      await setStart({ x: equipment.x, z: equipment.z + 1.8, heading: equipment.heading });
      const before = await page.evaluate(() => ({ fitness: window.game.player.skills.fitness,
        strength: window.game.player.skills.strength, energy: window.game.energy.level }));
      await page.keyboard.down('e');
      await waitFor(() => window.game.player.exercisePose?.stage === 'working');
      assert.equal(await page.evaluate(() => window.game.player.exercisePose?.kind), pose);
      await page.waitForTimeout(1500);
      await releaseInput(false);
      await waitFor(() => window.game.player.exercisePose === null, 25_000);
      const after = await page.evaluate(() => ({ fitness: window.game.player.skills.fitness,
        strength: window.game.player.skills.strength, energy: window.game.energy.level }));
      assert.ok(after.fitness > before.fitness && after.strength > before.strength,
        `${pose}: dovednosti se nezvýšily: ${JSON.stringify({ before, after })}`);
      assert.ok(after.energy < before.energy, `${pose}: energie se nespotřebovala: ${JSON.stringify({ before, after })}`);
      await verifyFreeExit(equipment, traceStart);
    };
    await verifyTraining(data.bar, 'pullup');
    await verifyTraining(data.bench, 'bench');
    console.log('✓ shyby a lavice předávají trénink do dovedností i energie');

    // Unavený hráč má kratší sérii; po jejím posledním, zpomaleném opakování pustí madla.
    await page.evaluate(() => { window.game.__fitnessTrace = []; });
    await setStart({ x: site.x, z: site.z + 2, heading: site.heading });
    await page.evaluate(() => { window.game.energy.level = 20; });
    await page.keyboard.down('e');
    await waitFor(() => window.game.player.exercisePose?.stage === 'working');
    const hud = await page.locator('#hud-exercise').textContent();
    assert.match(hud ?? '', /0\s*\/\s*1/, `energie neomezila sérii na jedno opakování: ${hud}`);
    await waitFor(() => window.game.player.exercisePose?.stage === 'dismount', 90_000);
    const completed = await page.locator('#hud-notify').textContent();
    assert.match(completed ?? '', /1 opakování/, `chybí výsledek série: ${completed}`);
    await waitFor(() => window.game.player.exercisePose === null, 25_000);
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => window.game.player.exercisePose), null, 'držení E spustilo další sérii po vyčerpání');
    await releaseInput(false);
    await verifyFreeExit(site, 0);
    console.log('✓ vyčerpání samo ukončí sérii, zpomalí poslední opakování a ukáže počet');

    // Záběry dolní/vrchní polohy z boku a zepředu; pracovní pózu nastavíme v aktuálním herním riggu.
    await page.evaluate(() => {
      const g = window.game;
      g.outdoorFitness.update = () => {};
      g.hud.setExercise(null);
      document.getElementById('hud-notify')?.replaceChildren();
    });

    const shots = await page.evaluate(() => {
      const g = window.game, equipment = g.outdoorFitness.equipment;
      const bar = equipment.find(e => e.kind === 'pullupBars' && e.barHeight === 2.22);
      const dip = equipment.find(e => e.kind === 'parallelBars' && e.siteId === 'relation/7455148');
      const bench = equipment.find(e => e.kind === 'fitnessBench' && e.siteId === 'way/817125755');
      if (!bar || !dip || !bench) throw new Error('Chybí vybavení pro snímky.');
      return [
        { id: 'pullup', kind: 'pullup', e: bar },
        { id: 'dip', kind: 'dip', e: dip },
        { id: 'bench', kind: 'bench', e: bench },
      ].map(item => {
        const p = g.player, d = p.avatar.dims, e = item.e;
        const ground = g.terrain.heightAt(e.x, e.z);
        const pullup = item.kind === 'pullup', dipKind = item.kind === 'dip';
        const lift = pullup
          ? Math.max(0, e.barHeight - (d.shoulderY + d.upperArm + d.forearm + d.handLen * 0.5) + 0.02)
          : dipKind ? 0.1 : 0;
        const x = e.x, z = e.z + (pullup ? 0.18 : 0), heading = e.heading;
        const rig = {
          barY: (pullup ? e.barHeight : 1.12) - lift,
          gripHalfWidth: pullup ? Math.max(0.2, d.shoulderY * 0.15) : dipKind ? 0.5 : undefined,
          gripZ: pullup ? -0.18 : 0,
          groundY: -lift,
          surfaceY: item.kind === 'bench' ? 0.5625 : undefined,
        };
        return { id: item.id, kind: item.kind, x, z, y: ground + lift, heading, rig };
      });
    });

    for (const shot of shots) {
      await page.evaluate(({ x, y, z, heading, kind, rig }) => {
        const g = window.game, p = g.player;
        p.pos.set(x, y, z); p.heading = heading; p.vel.set(0, 0, 0);
        p.onGround = kind === 'bench'; p.speed = 0; p.sync();
        p.exercisePose = { kind, phase: 0, stage: 'working', rig };
        g.rig.yaw = heading; g.rig.pitch = 0.18; g.rig.distance = g.rig.targetDistance = 4.2;
        g.rig.target.copy(p.pos); g.rig.snap();
        p.avatar.animate(1, 0, kind, undefined, 0, rig);
      }, shot);
      await page.waitForTimeout(700);
      for (const [phaseName, phase] of [['lower', 0], ['upper', 0.5]]) {
        for (const [view, turn] of [['side', Math.PI / 2], ['front', Math.PI]]) {
          await page.evaluate(({ heading, phase, turn }) => {
            const g = window.game, p = g.player, pose = p.exercisePose;
            if (!pose) throw new Error('Snímek bez aktivní pózy.');
            pose.phase = phase;
            g.rig.yaw = heading + turn;
            p.avatar.animate(1 / 60, 0, pose.kind, undefined, phase, pose.rig);
          }, { heading: shot.heading, phase, turn });
          await page.waitForTimeout(180);
          await page.screenshot({ path: join(outDir, `${shot.id}-${phaseName}-${view}.png`) });
        }
      }
    }
    await page.evaluate(() => { window.game.player.exercisePose = null; });
    assert.deepEqual(errors, []);
    console.log('Snímky dolní/horní polohy z boku i zepředu pořízeny pro shyby, bradla a lavici.');
  }
} finally {
  await browser.close();
}
