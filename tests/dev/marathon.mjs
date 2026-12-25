// Pražský maraton: kontrola trasy, bezpečných objektů, proudu běžců a výkonu na třech místech.
// Spouštění: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/marathon.mjs [adresář snímků]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.removeItem('prague-life-save'));
  await page.goto(new URL('?quality=medium&mode=god', process.env.GAME_URL ?? 'http://localhost:5190/').href);
  await checkRenderer(page);
  await page.waitForFunction(() => !!window.game, null, { timeout: 180_000 * T });
  const start = await page.$('#start-btn:not(.hidden)');
  if (start) await startGame(page);
  await page.evaluate(async () => { await window.game.roads.ready; });
  await page.waitForFunction(() => window.game.attractions.marathon.positionAtKm(1) !== null, null, { timeout: 90_000 * T });
  await page.evaluate(() => {
    document.querySelectorAll('#hud, #minimap, .hud').forEach(el => { el.style.visibility = 'hidden'; });
    const god = document.querySelector('#god-panel-button');
    if (god) god.style.display = 'none';
    const g = window.game;
    g.player.mode = 'foot';
    g.player.avatar.root.visible = false;
    g.rig.firstPerson = true;
    g.rig.pitch = 0.06;
    g.rig.targetDistance = g.rig.distance = 0.08;
  });

  const stages = [
    { name: 'První vlna', km: 0, time: 8 * 3600 + 30, shot: 'start.png' },
    { name: 'Staroměstské náměstí', km: 0.15, time: 8 * 3600 + 5 * 60, shot: 'staromestske.png' },
    { name: 'Libeňský most', km: 8, time: 8 * 3600 + 45 * 60, shot: 'libensky-most.png' },
    { name: 'Podolí', km: 21.1, time: 9 * 3600 + 15 * 60, shot: 'podoli.png' },
    { name: 'Podolí v obou směrech', km: 21.1, time: 10 * 3600 + 23 * 60, shot: 'podoli-oba.png' },
  ];
  const summaries = [];
  for (const stage of stages) {
    const setup = await page.evaluate(({ km, time }) => {
      const g = window.game, m = g.attractions.marathon, p = m.positionAtKm(km);
      if (!p) throw new Error('Trasa ještě není připravena.');
      g.time.setDate(2026, 5, 3);
      g.time.seconds = time;
      g.city.weather.force('clear', 18, true);
      g.player.mode = 'foot';
      g.player.spawn(p.x, p.z, p.h);
      g.player.avatar.root.visible = false;
      g.rig.firstPerson = true;
      g.rig.yaw = p.h;
      g.rig.pitch = 0.06;
      g.rig.targetDistance = g.rig.distance = 0.08;
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      return { x: p.x, z: p.z };
    }, stage);
    await page.waitForFunction(({ x, z }) => {
      const g = window.game, m = g.attractions.marathon;
      return g.attractions.ready(x, z, 120) && m.visibleSites > 0 && m.runnerCount > 0;
    }, setup, { timeout: 90_000 * T, polling: 250 });
    if (stage.km < 1) {
      await page.evaluate(() => {
        const g = window.game, arch = g.scene.getObjectByName('marathon-start-finish');
        if (!arch) return;
        const c = arch.userData.courseCenter;
        const x = c.x - Math.sin(c.h) * 16, z = c.z - Math.cos(c.h) * 16;
        g.player.spawn(x, z, c.h);
        g.player.avatar.root.visible = false;
        g.rig.firstPerson = true;
        g.rig.yaw = c.h;
        g.rig.pitch = 0.08;
        g.rig.targetDistance = g.rig.distance = 0.08;
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
      });
      await page.waitForTimeout(500 * T);
    }
    await page.waitForTimeout(1000 * T);

    // trať je zavřená i pro chodce: kdo na ní byl, odejde ke kraji, přechází se jen v mezeře
    await page.waitForFunction(() => {
      const { peds } = window.game;
      return peds.closures.size > 0 && peds.list.length > 0
        && peds.list.every(p => p.xing?.walking || peds.closures.open(p.x, p.z, p.path.bridge));
    }, null, { timeout: 90_000 * T, polling: 250 }).catch(() => assert.fail(`${stage.name}: na uzavřené trati zůstali chodci`));

    const before = await page.evaluate(() => {
      const g = window.game, m = g.attractions.marathon;
      return { runners: m.runnerPositions, sites: m.debugSites, courseKm: m.courseKm, officialKm: m.officialCourseKm,
        visibleSites: m.visibleSites, spectators: m.spectators, shown: m.shownSpectators, closures: g.roads.traffic.eventClosedCount,
        calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles,
        arch: g.scene.getObjectByName('marathon-start-finish')?.userData.courseCenter ?? null,
        onCourse: m.runnerPositions.every(r => {
          const graph = g.roads.graph, half = graph.d.ways.w[graph.wayOf(r.edge)] / 2;
          const near = graph.nearest(r.x, r.z, null, half, edge => edge === r.edge);
          return near && half - near.dist >= 0.55 - 1e-6;
        }),
        awayFromLamps: m.runnerPositions.every(r => !g.city.lamps.poleAt(r.x, r.z, r.y, 0.55)),
        runnersClear: m.runnerPositions.every(r => m.isRunnerClear(r.x, r.z, r.edge, r.y)) };
    });
    assert.ok(before.runners.length > 0, `${stage.name}: v dohledu musí běžet běžci`);
    if (stage.km === 0) {
      const c = before.arch;
      assert.ok(c, 'Chybí startovní brána');
      const wave = before.runners.filter(r => Math.hypot(r.x - c.x, r.z - c.z) < 20);
      assert.ok(wave.length >= 24, 'V první minutě mají být do 20 m od startu desítky běžců');
      for (const r of wave) {
        const side = (r.x - c.x) * Math.cos(c.h) - (r.z - c.z) * Math.sin(c.h);
        const along = (r.x - c.x) * Math.sin(c.h) + (r.z - c.z) * Math.cos(c.h);
        assert.ok(Math.abs(along) >= 1.1 || Math.abs(Math.abs(side) - 6) >= 1.1, 'Běžec zasahuje do sloupu brány');
      }
      const sides = wave.map(r => (r.x - c.x) * Math.cos(c.h) - (r.z - c.z) * Math.sin(c.h));
      assert.ok(Math.min(...sides) < -1 && Math.max(...sides) > 1, 'První vlna má využít obě poloviny brány');
    }
    if (stage.shot === 'podoli-oba.png') {
      assert.ok(before.runners.some(r => r.km > 23) && before.runners.some(r => r.km < 22), 'V Podolí chybí protisměr');
    }
    for (const [i, a] of before.runners.entries()) for (const b of before.runners.slice(i + 1)) {
      assert.ok(Math.abs(a.y - b.y) >= 2 || Math.hypot(a.x - b.x, a.z - b.z) >= 1,
        `${stage.name}: běžci ${a.rank} a ${b.rank} jsou od sebe méně než metr`);
    }
    for (const b of before.sites.flatMap(site => site.props).filter(p => p.kind === 'barrier')) {
      assert.ok(before.runners.every(r => Math.abs(r.y - b.y) >= 2 || Math.hypot(r.x - b.x, r.z - b.z) >= 1.8),
        `${stage.name}: běžec zasahuje do zábrany nebo její patky`);
    }
    assert.ok(before.onCourse, `${stage.name}: běžec zasahuje do obrubníku`);
    assert.ok(before.awayFromLamps, `${stage.name}: běžec zasahuje do lampy`);
    assert.ok(before.runnersClear, `${stage.name}: běžec zasahuje do oblouku, stánku, auta, domu nebo vody`);
    assert.ok(before.visibleSites > 0, `${stage.name}: chybí zábrany a diváci`);
    assert.ok(before.spectators > 0, `${stage.name}: nejsou vidět diváci`);
    assert.ok(before.shown >= 3, `${stage.name}: v záběru se kreslí jen ${before.shown} diváků z ${before.spectators}`);
    assert.ok(before.closures > 0, `${stage.name}: uzavírky nejsou aktivní`);
    if (stage.km < 1) assert.ok(before.arch, 'oblouk na Staroměstském náměstí chybí');
    assert.ok(Math.abs(before.courseKm - before.officialKm) < 0.5,
      `délka trasy ${before.courseKm.toFixed(3)} km se odchyluje od 42,195 km o více než 0,5 km`);
    assert.ok(before.calls <= 120 && before.triangles <= 400_000,
      `${stage.name}: běžci překročili rozpočet (${before.calls} draw callů, ${before.triangles} trojúhelníků)`);

    const unsafe = await page.evaluate((sites) => {
      const g = window.game, bad = [];
      for (const site of sites) for (const p of site.props) {
        const ground = g.collision.groundAt(p.x, p.z, p.bridge ? Infinity : g.terrain.heightAt(p.x, p.z));
        if (ground.water || ground.bridge !== p.bridge || g.collision.inside(p.x, p.z, ground.y + 0.55) ||
            g.collision.resolve(p.x, p.z, p.kind === 'barrier' ? 0.3 : 0.35, ground.y).hit) {
          bad.push({ site: site.name, kind: p.kind, x: p.x, z: p.z, water: ground.water, bridge: ground.bridge });
        }
      }
      return bad;
    }, before.sites);
    assert.deepEqual(unsafe, [], `${stage.name}: zábrana nebo divák v domě, vodě či pod mostem: ${JSON.stringify(unsafe.slice(0, 3))}`);

    await page.evaluate(() => { window.game.time.advance(0.1); });
    await page.waitForTimeout(350 * T);
    const after = await page.evaluate(() => {
      const g = window.game, m = g.attractions.marathon;
      return { runners: m.runnerPositions, calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
    });
    const next = new Map(after.runners.map(r => [r.rank, r]));
    const moved = before.runners.some(r => {
      const q = next.get(r.rank);
      return q && Math.hypot(q.x - r.x, q.z - r.z) > 0.5;
    });
    assert.ok(moved, `${stage.name}: běžci se nehýbou podle časového rozpisu`);
    assert.ok(after.calls <= 120 && after.triangles <= 400_000,
      `${stage.name} po minutě: ${after.calls} draw callů, ${after.triangles} trojúhelníků`);
    if (out) await page.screenshot({ path: `${out}/${stage.shot}` });
    summaries.push({ ...stage, runners: before.runners.length, sites: before.visibleSites, spectators: before.spectators, shown: before.shown,
      calls: before.calls, triangles: before.triangles, moved });
    console.log(`✔ ${stage.name}: ${before.runners.length} běžců, ${before.visibleSites} míst, ${before.calls} draw / ${before.triangles} tris`);
  }

  const final = await page.evaluate(() => {
    const g = window.game, m = g.attractions.marathon;
    return { courseKm: m.courseKm, officialKm: m.officialCourseKm, routePoints: m.routePoints,
      runners: m.runnerCount };
  });
  assert.ok(final.routePoints > 3000, 'trasa nemá dost opěrných bodů');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`✔ délka ${final.courseKm.toFixed(3)} km (pořadatel ${final.officialKm.toFixed(3)} km), běžci prošli kontrolou ve třech místech včetně startovní vlny a protisměru`);
  console.log(JSON.stringify(summaries));
} finally {
  await browser.close();
}
