// Odtah v Chromiu na Mese. --baseline pouze pevný záběr z main, TOW_SHOT=… pro zápis JPEG.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const depot = toLocal(50.115384248986906, 14.447886399681433);
depot[1] -= 8; // Herní pozice uvnitř plochy (viz towLogic.ts).
const baseline = process.argv.includes('--baseline');
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 40000 });
const sim = s => ev(s => window.game.waitSim(s), s);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await fixClock(page, [2026, 6, 15]);
const start = async () => {
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 120000 * T });
  await wait(() => window.game.started && window.game.roads.graph);
  await checkRenderer(page);
  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = 0;
  });
};
const settled = () => wait(() => {
  const g = window.game, p = g.player.pos;
  return g.world.isAreaLoaded(p.x, p.z, 450) && g.world.pendingApply === 0 && g.world.lodPending === 0 && g.world.stats.farMs > 0;
});
const prompt = (key, text) => page.locator('#hud-prompt').filter({ hasText: text }).waitFor({ timeout: 15000 })
  .then(() => page.keyboard.press(key));

try {
  await start();
  await ev(([x, z]) => {
    const g = window.game;
    g.player.spawn(x + 0.6, z - 2.6, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, depot);
  await settled();
  if (!baseline) await wait(() => window.game.tow.batch?.count === 2);
  if (process.env.TOW_SHOT) {
    await ev(([x, z]) => {
      const g = window.game;
      g.rig.update = () => {
        const y = g.terrain.heightAt(x, z);
        g.camera.position.set(x - 6, y + 3.3, z + 8.6);
        g.camera.lookAt(x + 0.1, y + 1.0, z + 0.1);
      };
      g.player.setVisible(false);
      for (const e of document.querySelectorAll('#hud, #minimap, .hud')) e.style.visibility = 'hidden';
    }, depot);
    await sim(0.7);
    await page.screenshot({ path: process.env.TOW_SHOT, type: 'jpeg', quality: 90 });
    const ri = await ev(() => ({ calls: window.game.renderer.info.render.calls, tris: window.game.renderer.info.render.triangles }));
    console.log('Pátkova (hlavní průchod):', ri);
    await ev(() => { delete window.game.rig.update; window.game.player.setVisible(true); for (const e of document.querySelectorAll('#hud, #minimap, .hud')) e.style.visibility = ''; });
  }
  if (!baseline) {
    const depotTruck = await ev(() => {
      const g = window.game, v = g.tow.truck;
      const ag = g.collision.groundAt(v.pos.x, v.pos.z);
      return { water: ag.water, inside: g.collision.inside(v.pos.x, v.pos.z, ag.y + 0.5) };
    });
    assert.deepEqual(depotTruck, { inside: false, water: false });
    await ev(() => {
      const g = window.game, v = g.tow.truck;
      g.player.spawn(v.pos.x, v.pos.z - 1.9, v.heading, v.pos.y);
    });
    await sim(0.25);
    await prompt('f', /odtahový vůz/i);
    await wait(() => window.game.vehicles.current === window.game.tow.truck);
    await prompt('e', 'Přijmout zakázku');
    await wait(() => window.game.tow.mission?.step === 0 && !!window.game.maps.missionPoint);
    await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
    const target = await ev(() => {
      const g = window.game, s = g.tow.target;
      const found = g.parking.slotsNear(s.x, s.z, 0.2).length === 1;
      const road = g.roads.graph.routeXZ(g.vehicles.current.pos.x, g.vehicles.current.pos.z, s.approach.x, s.approach.z, 'car', 18);
      return { found, distance: road?.length };
    });
    assert.ok(target.found && target.distance > 0);
    console.log('Dispečink: skutečný slot StreetParking, trasa', Math.round(target.distance), 'm');

    // Přeskočíme dlouhou trasu; v koncových bodech používáme skutečnou kolizi, zastavení a klávesu E.
    const warp = p => ev(p => {
      const g = window.game, v = g.vehicles.current;
      v.pos.set(p.x, g.collision.groundAt(p.x, p.z).y, p.z);
      v.heading = p.heading; v.speed = 0; g.player.pos.copy(v.pos); g.rig.target.copy(v.pos); g.rig.snap();
    }, p);
    const approach = await ev(() => ({ ...window.game.tow.target.approach, heading: window.game.tow.target.heading }));
    await warp({ ...approach, heading: approach.heading + Math.PI });
    await page.locator('#hud-prompt').filter({ hasText: 'Jak se postavit k naložení?' }).waitFor();
    assert.equal(await ev(() => window.game.tow.animation), null);
    await warp(approach);
    await settled();
    await prompt('e', 'Naložit auto na plošinu');
    await sim(0.65);
    const loading = await ev(() => {
      const t = window.game.tow, v = t.truck;
      const pos = v.pos.toArray(), probe = t.ctx.collision.groundAt(t.target.x, t.target.z, v.pos.y);
      return { loading: t.animation !== null, progress: t.mission?.progress, locked: v.controlsLocked, count: t.batch.count,
        hidden: t.parking.hidden.has(t.targetKey), target: t.target, pos, ground: probe.y, water: probe.water,
        notices: document.querySelector('#hud')?.innerText };
    });
    assert.ok(loading.loading && loading.progress > 0 && loading.locked && loading.count === 3 && loading.hidden, JSON.stringify(loading));
    const drawCost = await ev(() => {
      const g = window.game, r = g.renderer, b = g.tow.batch.mesh;
      const render = () => {
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, tris: r.info.render.triangles };
      };
      const auto = r.shadowMap.autoUpdate;
      try {
        r.shadowMap.autoUpdate = false;
        const withTow = render();
        b.visible = false;
        const without = render();
        return { calls: withTow.calls - without.calls, tris: withTow.tris - without.tris };
      } finally {
        b.visible = true;
        r.shadowMap.autoUpdate = auto;
      }
    });
    assert.ok(drawCost.calls > 0 && drawCost.calls <= 6 && drawCost.tris > 0 && drawCost.tris <= 20000,
      `Rozpočet naložení: ${JSON.stringify(drawCost)}`);
    console.log('Samotný odtah včetně nakládaného auta:', drawCost);
    await page.keyboard.press('f');
    await page.keyboard.down('w');
    await sim(0.35);
    assert.ok(await ev(() => window.game.vehicles.current === window.game.tow.truck), 'Při nakládání zůstává řidič v kabině');
    await page.keyboard.up('w');
    assert.ok(await ev(p => window.game.tow.truck.pos.distanceToSquared({ x: p.x, z: p.z, y: window.game.tow.truck.pos.y }) < 0.01, approach));
    await wait(() => window.game.tow.mission?.step === 1);
    console.log('Naložení: průběh, zámek řízení a zmizení slotu v dávce');

    const before = await ev(() => window.game.vehicles.current.pos.clone().toArray());
    await page.keyboard.down('w');
    await sim(0.6);
    await page.keyboard.up('w');
    const followed = await ev(([x, , z]) => {
      const t = window.game.tow, v = t.truck;
      // Podvozek i náklad se na svahu naklánějí společně. Měř v souřadnicích podvozku.
      const chassis = t.matrix.clone();
      t.batch.mesh.getMatrixAt(0, chassis);
      const offset = v.pos.clone().setFromMatrixPosition(chassis).sub(v.pos);
      offset.y -= v.tilt.dy;
      if (offset.length() >= 0.02) throw Error(`Podvozek je mimo polohu vozu o ${offset.length()} m`);
      t.batch.mesh.getMatrixAt(2, t.matrix);
      const m = chassis.invert().multiply(t.matrix).elements;
      const wheel = t.batch.wheelData.image.data;
      if (Math.abs(wheel[0]) < 0.001 || wheel[8] !== 0 || wheel[9] !== 1 || wheel[10] !== 0 || wheel[11] !== 1)
        throw Error('Kola plošiny se mají otáčet, náklad je nehybný');
      if (!t.lamps.mesh.visible) throw Error('Jedoucí odtah má vlastní světla');
      return { moved: Math.hypot(v.pos.x - x, v.pos.z - z), cargo: m.slice(12, 15) };
    }, before);
    assert.ok(followed.moved > 0.35, `Plošina má po naložení vyjet, ujela ${followed.moved} m`);
    const [cx, cy, cz] = followed.cargo;
    assert.ok(Math.hypot(cx, cy - 0.94, cz + 2.52) < 0.02, `Náklad na plošině má chybnou polohu ${followed.cargo}`);
    const money = await ev(() => { const g = window.game; if (!g.save(true)) throw new Error('uložení selhalo'); return g.economy.money;
    });
    await start();
    await wait(() => window.game.tow.batch?.count === 3);
    await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
    assert.ok(await ev(() => window.game.maps.waypoint === window.game.tow.marker && !!window.game.tow.marker));
    await prompt('f', /odtahový vůz/i);
    await wait(() => window.game.vehicles.current === window.game.tow.truck && window.game.tow.mission?.step === 1);
    assert.ok(await ev(() => !!window.game.maps.missionPoint && !window.game.tow.marker));
    console.log('Přeprava: jízda, obnova nákladu a přepnutí cíle navigace po nastoupení');

    const delivery = await ev(([x, z]) => ({ x, z, heading: -1.55 }), depot);
    await warp(delivery);
    await settled();
    await prompt('e', 'Složit auto na odstavné parkoviště');
    await wait(() => window.game.tow.mission?.progress > 0.5);
    await wait(() => window.game.tow.completed === 1 && window.game.tow.batch.count === 2 && !window.game.maps.missionPoint);
    await page.waitForFunction(() => window.game.player.avatar.duty === null);
    assert.equal(await ev(() => window.game.economy.money), money + 3800);
    await page.keyboard.press('e');
    await sim(0.25);
    assert.equal(await ev(() => window.game.economy.money), money + 3800);
    await page.keyboard.press('f');
    await wait(() => !window.game.vehicles.current && window.game.player.mode === 'foot');
    assert.ok(await ev(() => window.game.save(true)));
    await start();
    assert.equal(await ev(() => window.game.tow.completed), 1);
    assert.equal(await ev(() => window.game.economy.money), money + 3800);
    console.log('Předání: animace složení, jednorázová sazba 3 800 Kč, statistiky po načtení');
  }
  assert.deepEqual(errors, []);
  console.log('✓ Bez chyb v konzoli');
} finally {
  await browser.close();
}
