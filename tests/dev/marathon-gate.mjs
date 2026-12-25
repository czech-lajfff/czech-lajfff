// Startovní brána maratonu ze stejných kamer v Ultra i střední: z obou stran, u paty a podél zábran.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/marathon-gate.mjs [výstup] [--quality=ultra,medium] [--views=start,cil,pata,zabrany,podoli]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { marathonWeather } from './lib/marathon-weather.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/maraton-brana';
mkdirSync(out, { recursive: true });
/** pohled: hodina, kamera a cíl v místních souřadnicích brány (napříč, výška, podél trati); čtvrtá hodnota = kilometr trati místo brány */
const VIEWS = {
  start: [8 + 6 / 60, [-1.6, 1.75, -11], [0, 2.9, 0]],
  cil: [11.5, [1.6, 1.75, 11], [0, 2.9, 0]],
  pata: [11.5, [-3.2, 1.6, 3.4], [-5.9, 1, 0]],
  zabrany: [11.5, [-3.5, 1.7, -8], [-7.5, 0.6, 1]],
  // Podolí s kolejemi (km 21,10015): chodidla běžců a patky zábran na vozovce, pásu trati a chodníku
  podoli: [10 + 23 / 60, [0, 1.3, -7], [1, 0.3, 1], 21.10015],
};
const browser = await launchBrowser(), errors = [];
try {
  for (const quality of arg('quality', 'ultra,medium').split(',')) {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(new URL(`?quality=${quality}&mode=god`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
    await checkRenderer(page);
    // ?mode=god spouští simulaci přímo. Tlačítko může zmizet ještě před dotazem.
    await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
    await page.evaluate(async () => {
      const g = window.game;
      g.hud.notify = () => {};
      document.querySelectorAll('#hud, #minimap, .hud, #stream-status, #god-panel-button').forEach((e) => { e.style.visibility = 'hidden'; });
      await g.roads.ready;
      await g.view.ready;
      g.time.setDate(2026, 5, 3);
      g.time.seconds = 8.1 * 3600;
      g.player.fallEmergencyProtected = true;
    });
    await page.evaluate(marathonWeather);
    await page.waitForFunction(() => window.game.attractions.marathon.positionAtKm(0), null, { timeout: 90_000 * T, polling: 250 });
    await page.evaluate(() => { const g = window.game, p = g.attractions.marathon.positionAtKm(0); g.player.mode = 'foot'; g.player.spawn(p.x, p.z, p.h); });
    await page.waitForFunction(() => window.game.scene.getObjectByName('marathon-gate-cloth'), null, { timeout: 180_000 * T, polling: 250 });
    await page.waitForFunction(() => !window.game.world.pendingApply, null, { timeout: 120_000 * T, polling: 500 }).catch(() => console.log('okolí se nedočetlo celé'));
    for (const name of arg('views', Object.keys(VIEWS).join()).split(',')) {
      const [hour, from, to, km] = VIEWS[name];
      await page.setViewportSize({ width: 320, height: 180 });
      if (km) {
        await page.evaluate(([km, hour]) => { const g = window.game, p = g.attractions.marathon.positionAtKm(km); g.time.seconds = hour * 3600; g.rig.clearRemoteView(); g.player.spawn(p.x, p.z, p.h); }, [km, hour]);
        await page.waitForFunction((km) => { const g = window.game, m = g.attractions.marathon, p = m.positionAtKm(km); return g.attractions.ready(p.x, p.z, 120) && !g.world.pendingApply && m.visibleSites > 0 && m.runnerCount > 0; }, km, { timeout: 180_000 * T, polling: 500 });
      }
      await page.evaluate(([hour, from, to, km]) => {
        const g = window.game, c = km ? null : g.scene.getObjectByName('marathon-start-finish'), { x, z, h } = c ? c.userData.courseCenter : g.attractions.marathon.positionAtKm(km);
        const ground = c ? c.position.y : g.collision.groundAt(x, z, g.terrain.heightAt(x, z)).y;
        const at = ([u, , w]) => [x + Math.cos(h) * u + Math.sin(h) * w, z - Math.sin(h) * u + Math.cos(h) * w];
        const [ex, ez] = at(from), [tx, tz] = at(to);
        g.time.seconds = hour * 3600;
        g.player.spawn(ex, ez, Math.atan2(tx - ex, tz - ez));
        g.player.avatar.root.visible = false;
        // kladný sklon míří dolů
        g.rig.setRemoteView({ x: ex, y: ground + from[1], z: ez, yaw: Math.atan2(tx - ex, tz - ez), pitch: Math.atan2(from[1] - to[1], Math.hypot(tx - ex, tz - ez)) });
      }, [hour, from, to, km]);
      await page.waitForTimeout(1500 * T);
      await page.evaluate(marathonWeather);
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.waitForTimeout(2500 * T);
      const info = await page.evaluate(() => {
        const g = window.game, gate = g.attractions.marathon.gate, i = g.renderer.info.render;
        let own = 0;
        g.scene.getObjectByName('marathon-start-finish')?.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && !o.isInstancedMesh) own += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
        return { quality: g.settings.quality, clock: gate?.shown ?? null, hour: g.time.hours, calls: i.calls, triangles: i.triangles, meshes: gate?.group.children.length ?? 0, own };
      });
      await page.screenshot({ path: `${out}/${quality}-${name}.jpg`, type: 'jpeg', quality: 90, timeout: 120_000 * T });
      if (!km) {
        const shown = info.clock.split(':').reduce((n, v) => n * 60 + +v, 0);
        assert.ok(Math.abs(shown - (info.hour - 8) * 3600) < 3, `${quality} ${name}: hodiny ukazují ${info.clock} v ${info.hour.toFixed(4)} h`);
        assert.equal(info.meshes, quality === 'ultra' ? 4 : 3);
      }
      // celý pohled ve srovnání s mainem měří marathon-budget.mjs, tady jen cena vlastních dílů
      if (quality !== 'ultra' && !km) assert.ok(info.own <= 2000, `${name}: brána a zábrany mají ${info.own} trojúhelníků`);
      console.log(`${quality} ${name}: ${info.quality}, hodiny ${info.clock}, ${info.calls} draw callů, ${Math.round(info.triangles / 1000)} tis. trojúhelníků, chyb ${errors.length}`);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('✔ konzole bez chyb');
} finally {
  await browser.close();
}
