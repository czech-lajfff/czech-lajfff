// SHOT=/tmp/detail.jpg uloží místo; REF_SITE='{"x":…,"z":…,"h":…}' pořídí stejný pohled na main.
import { startGame } from '../../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../../lib/browser.mjs';
import { assertQuality } from './quality.mjs';
import { fixClock } from '../../lib/fixed-scene.mjs';
import { waitForSim } from '../../lib/sim-wait.mjs';

/** `check(page, step)` ověří scénu po dokončení kroku; `side` posune kameru napříč ulicí (m). */
export async function technicalCall(id, weather, distance = 8, { side = 0, check } = {}) {
  const b = await launchBrowser({ longRun: true });
  try {
    const page = await b.newPage({ viewport: { width: 900, height: 560 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    // SHOT_DATE=rok,měsíc,den: strom má listí podle dne v roce
    await fixClock(page, process.env.SHOT_DATE?.split(',').map(Number));
    // Výchozí úroveň závisí na GPU, na Mese je nízká.
    const url = new URL(process.env.GAME_URL);
    url.searchParams.set('quality', 'medium');
    await page.goto(url.href);
    await startGame(page, { buttonTimeout: 180000 });
    await checkRenderer(page);
    await assertQuality(page, 'medium');
    await page.waitForFunction(() => window.game.started && window.game.roads.graph, null, { timeout: 120000 });
    const site = await page.evaluate(({ id, weather, ref }) => {
      const g = window.game;
      g.city.realWeather = false;
      g.time.paused = true;
      g.time.seconds = 12 * 3600;
      g.city.weather.force(weather, 48, true);
      if (ref) return JSON.parse(ref);
      const personal = { x: 1200, z: 1200, label: 'A', keep: true };
      g.maps.waypoint = personal;
      g.player.spawn(-160, -245, 0);
      g.technical.seedNext(1);
      g.technical.act('technical:' + id);
      if (g.maps.waypoint !== g.technical.call?.target) throw Error('Chybí služební cíl.');
      g.technical.act('technical:cancel');
      if (g.roads.traffic.closedEdge !== -1) throw Error('Zrušený výjezd stále uzavírá silnici.');
      if (g.maps.waypoint !== personal) throw Error('Ztracen osobní cíl.');
      g.technical.act('technical:' + id);
      g.maps.waypoint = { ...personal, label: 'B' };
      if (g.maps.waypoint !== g.technical.call?.target) throw Error('Osobní cíl přepsal služební.');
      const a = g.technical.call;
      if (!a) throw Error('Výjezd nebyl přijat.');
      if (a.job.blocksRoad) {
        const ai = g.roads.traffic, graph = g.roads.graph, closed = ai.closedEdge;
        if (closed < 0 || ai.aiEdge(graph, closed)) throw Error('Chybí uzávěra.');
        if (ai.spawnAt(closed, true, 10) !== null || ai.spawnEmergency('ambulance', { edge: closed, forward: true, s: 10 }) !== null)
          throw Error('Auto vzniklo v uzávěře.');
        // Zkusit další krok běžné AI ze všech příjezdových hran obou konců uzávěry.
        let alternatives = 0;
        for (const n of [graph.d.edges.a[closed], graph.d.edges.b[closed]]) {
          for (let k = graph.adjStart[n]; k < graph.adjStart[n + 1]; k++) {
            const e = graph.adjEdge[k], fwd = graph.d.edges.b[e] === n;
            if (e === closed || !ai.aiEdge(graph, e) || !graph.allowed(e, fwd, 'car')) continue;
            const next = ai.pickStep(graph, e, fwd);
            if (next?.edge === closed) throw Error('Auto míří do uzávěry.');
            if (next) alternatives++;
          }
        }
        if (!alternatives) throw Error('Nenalezena objížďka.');
      }
      return { x: a.target.x, z: a.target.z, h: a.prop.rotation.y };
    }, { id, weather, ref: process.env.REF_SITE });
    console.log('SITE', JSON.stringify(site));
    await page.evaluate(({ x, z, h, distance, side }) => {
      const g = window.game;
      g.player.spawn(x, z, h);

      g.rig.update = () => {
        const y = g.terrain.heightAt(x,z);
        g.camera.position.set(x + distance*Math.sin(h) + side*Math.cos(h), y + 3.2, z + distance*Math.cos(h) - side*Math.sin(h));
        g.camera.lookAt(x,y + 0.35,z);
      };
      g.player.avatar.root.visible = false;
    }, { ...site, distance, side });
    await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
    if (process.env.SHOT) {
      const jpg = await page.evaluate(() => {
        const g = window.game;
        g.rig.update(); g.renderer.render(g.scene,g.camera);
        return g.renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1];
      });
      writeFileSync(process.env.SHOT,Buffer.from(jpg,'base64'));
    }
    if (!process.env.REF_SITE) {
      const money = await page.evaluate(() => window.game.economy.money);
      const press = async () => { await page.evaluate(() => { window.game.input.press('KeyE'); }); await waitForSim(page, 0.5, 30_000); };
      const work = () => page.evaluate(() => { const { mission, job } = window.game.technical.call; return { progress: mission.progress, seconds: job.steps[mission.step].seconds }; });
      // Práce běží bez držení klávesy, přerušení ji zastaví a hotový díl zůstane.
      await press();
      assert.ok((await work()).progress > 0, 'Práce nezačala');
      assert.equal(await page.evaluate(() => window.game.player.avatar.duty), 'firefighter', 'Při práci chybí zásahový oděv');
      await press();
      const paused = (await work()).progress;
      await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
      assert.ok(paused > 0 && (await work()).progress === paused, 'Přerušená práce běží dál nebo se ztratila');
      const steps = await page.evaluate(() => window.game.technical.call.job.steps.length);
      for (let step = 0; step < steps; step++) {
        await press();
        assert.ok((await work()).seconds >= 120, 'Práce je zkrácená');
        // Dlouhou práci odpočítá krok po sekundě, bez čekání ve skutečném čase.
        const left = await page.evaluate(n => {
          const m = window.game.technical;
          let s = 0;
          while (m.call?.mission.step === n && s < 900) { m.update(1); s++; }
          return s;
        }, step);
        assert.ok(left > 100 && left < 900, 'Práce netrvala skutečnou dobu: ' + left);
        await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
        await check?.(page, step);
        const shot = process.env.STEP_SHOTS ? `${process.env.STEP_SHOTS}-${step + 1}.jpg` : step === 0 && process.env.SECOND_SHOT;
        if (shot && step < steps - 1) {
          const jpg = await page.evaluate(() => {
            const g = window.game;
            g.rig.update(); g.renderer.render(g.scene, g.camera);
            return g.renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1];
          });
          writeFileSync(shot, Buffer.from(jpg, 'base64'));
        }
      }
      assert.equal(await page.evaluate(() => window.game.player.avatar.duty), null, 'Po výjezdu zůstal zásahový oděv');
      assert.ok(await page.evaluate(m => !window.game.technical.active && window.game.roads.traffic.closedEdge === -1 &&
        window.game.economy.money > m && window.game.maps.waypoint?.label === 'B', money));
    }
    assert.deepEqual(errors, []);
    console.log('Technická pomoc: konzole bez chyb.');
  } finally { await b.close(); }
}
