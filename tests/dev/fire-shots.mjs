// Snímky hašení domu dvěma proudnicemi: GAME_URL=http://localhost:5174/ node tests/dev/fire-shots.mjs [složka] [--quality=ultra] [--hour=22] [--views=ulice,okna,rameno,hadice,hasic,strecha,uzavera,po]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/fire-shots';
const quality = arg('quality', 'ultra'), hour = Number(arg('hour', 22)), views = arg('views', 'ulice,okna,hadice,strecha,uzavera,po').split(',');
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.addStyleTag({ content: '#toasts, #hud, #minimap, .hud, #first-start, #first-start-night { display: none !important }' });
  await installFire(page);
  await setQuality(page, quality);
  await page.evaluate(async hour => {
    const g = window.game, render = g.view.render.bind(g.view);
    g.time.paused = true; g.time.seconds = hour * 3600;
    // Mezi snímky běží simulace po pevných krocích bez kreslení.
    g.view.render = () => {};
    const timer = setInterval(() => g.stepFrame(1000 / 30), 0);
    window.startFire('house');
    const m = g.fireCall, plan = m.housePlan;
    if (!plan) throw Error('Dům nehoří');
    const { x, z } = plan.approach;
    g.vehicles.enter(m.truck);
    await g.waitSim(0.2);
    // Vůz stojí podél ulice, aby se hadice rozvinuly vedle něj.
    m.truck.pos.set(x, g.terrain.heightAt(x, z), z); m.truck.speed = 0;
    m.truck.heading = Math.atan2(plan.tangent.x, plan.tangent.z);
    m.truck.pos.x += plan.tangent.x * 11; m.truck.pos.z += plan.tangent.z * 11;
    await g.waitSim(0.2);
    g.vehicles.tryExit();
    await g.waitSim(0.2);
    // Hasič stojí šikmo k průčelí tam, odkud do okna nic nebrání.
    const w = plan.windows[0], spot = [];
    for (const out of [1.5, 0, -1.5]) for (const along of [3, 4, -3, -4, -5]) {
      const at = { x: x + plan.normal.x * out + plan.tangent.x * along, z: z + plan.normal.z * out + plan.tangent.z * along };
      at.y = g.collision.groundAt(at.x, at.z).y;
      const far = Math.hypot(w.x - at.x, w.z - at.z);
      const clear = g.collision.cameraClearFraction({ x: at.x, y: at.y + 1.3, z: at.z }, w);
      if ((1 - clear) * far < 1 && !g.collision.resolve(at.x, at.z, 0.6, at.y).hit) spot.push(at);
    }
    if (!spot.length) throw Error('Odnikud není do okna volno');
    const p = spot[0];
    g.player.spawn(p.x, p.z, 0);
    m.stage = 'deploy';
    // Pevné místo uzávěru nemá; kužely se postaví na skutečném úseku.
    const edge = g.roads.graph.nearest(x, z, 'car', 60).edge;
    m.closedEdge = edge; m.site = { ...m.site, x, z, width: 6 }; m.closeStreet();
    g.player.pos.x = m.truck.pos.x + plan.normal.x * 2.5; g.player.pos.z = m.truck.pos.z + plan.normal.z * 2.5;
    await g.waitSim(0.2);
    g.input.press('KeyE');
    await g.waitSim(0.2);
    if (m.stage !== 'spray') throw Error('Hadice se nerozvinula: ' + m.stage);
    g.player.spawn(p.x, p.z, 0);
    window.aimFire(plan.windows[0], true);
    g.input.setVirtual('KeyJ', 1);
    // Oheň se rozhoří a proud doletí, intenzita se pro snímek drží.
    const hold = setInterval(() => { if (g.fires.light) g.fires.intensity = 1; }, 5);
    await g.waitSim(5);
    clearInterval(hold); clearInterval(timer);
    g.fires.intensity = 1; g.fires.fire.u.power.value = 1;
    g.view.render = render;
  }, hour);
  for (const view of views) {
    const info = await page.evaluate(async view => {
      const g = window.game, m = g.fireCall, plan = window.firePlan ??= m.housePlan;
      if (view === 'po' && m.truck) {
        // Uhašeno a odjeto: zůstávají ohořelá okna a mokrá zem.
        g.input.setVirtual('KeyJ', 0);
        m.reportHouse(); m.act('fire:finish');
        // Bez kreslení: fronta desítek snímků v Ultra by softwarovému vykreslovači snímek zablokovala.
        const render = g.view.render;
        g.view.render = () => {};
        for (let i = 0; i < 60; i++) g.stepFrame(33);
        g.view.render = render;
      }
      const { normal: n, tangent: t, anchor: a } = plan;
      const y = g.terrain.heightAt(plan.approach.x, plan.approach.z);
      let [out, along, h, lx, ly] = { ulice: [13, 9, 1.8, 0, 3.4], okna: [7, 2.5, 3.2, 0, 5.4], hadice: [5.5, 1, 2.4, 0, 0.6], strecha: [17, 6, 15, 0, 15], hasic: [0, 0, 0, 0, 0], rameno: [0, 0, 0, 0, 0], uzavera: [6, -3, 9, 0, 0], po: [9, 4, 1.8, 0, 3] }[view];
      const at = (o, s) => ({ x: a.x + n.x * o + t.x * s, z: a.z + n.z * o + t.z * s });
      const c = at(out, along), l = view === 'hadice' ? m.support.crewPosition : view === 'uzavera' ? at(8, 24) : at(0, lx);
      if (view === 'uzavera' && m.cones?.count) {
        const e = m.cones.instanceMatrix.array, k = m.cones.count - 2, dx = e[k * 16 + 12] - a.x, dz = e[k * 16 + 14] - a.z, d = Math.hypot(dx, dz);
        Object.assign(l, { x: e[k * 16 + 12], z: e[k * 16 + 14] });
        Object.assign(c, { x: l.x + dx / d * 7, z: l.z + dz / d * 7 });
        h = 2.6;
      }
      if (view === 'hasic') {
        // Z boku na proudnici a první metry proudu, z té strany, kde je volno.
        const o = m.nozzle, yaw = g.rig.forwardYaw, sx = Math.cos(yaw), sz = -Math.sin(yaw);
        Object.assign(l, { x: o.x + Math.sin(yaw) * 0.5, z: o.z + Math.cos(yaw) * 0.5 });
        const { truck } = m;
        const side = [1, -1].map(s => ({ s, d: g.collision.rayDistance(l.x, l.z, l.x + sx * 3.2 * s, l.z + sz * 3.2 * s, y + 1.4), t: Math.hypot(l.x + sx * 3.2 * s - truck.pos.x, l.z + sz * 3.2 * s - truck.pos.z) }))
          .sort((a, b) => Math.min(b.d, 3.2) + Math.min(b.t, 6) - Math.min(a.d, 3.2) - Math.min(a.t, 6))[0];
        const d = Math.min(3.2, side.d - 0.3) * side.s;
        Object.assign(c, { x: l.x + sx * d, z: l.z + sz * d });
        h = 1.5; ly = 1.25;
      }
      if (view === 'rameno') {
        // Přes rameno hasiče do hořícího okna jako v promo videu.
        const p = g.player.pos, yaw = g.rig.forwardYaw, w = plan.windows[0];
        Object.assign(c, { x: p.x - 3.4 * Math.sin(yaw) - 0.9 * Math.cos(yaw), z: p.z - 3.4 * Math.cos(yaw) + 0.9 * Math.sin(yaw) });
        Object.assign(l, { x: w.x, z: w.z });
        h = 1.75; ly = 3.6;
      }
      const free = g.collision.rayDistance(a.x + n.x, a.z + n.z, c.x, c.z, y + h);
      g.rig.update = () => { g.camera.position.set(c.x, y + h, c.z); g.camera.lookAt(l.x, y + ly, l.z); };
      for (let i = 0; i < 3; i++) g.stepFrame(33);
      const { calls, triangles } = g.renderer.info.render;
      const palm = m.support && m.hose ? g.player.avatar.palmPoint(0) : null, from = g.fires.spray.u.origin.value;
      const gap = palm && view !== 'po' ? Math.hypot(palm.x - from.x, palm.y - from.y, palm.z - from.z) : null;
      return { gap, free, cones: m.cones?.count ?? 0, wet: m.wet?.mesh.material.opacity ?? 0, quality: g.settings.quality, soot: g.buildings.fireFacadeUniforms.soot.value, peds: g.fireCall.openScene ? 1 : 0, intensity: g.fires.intensity, night: g.fires.fire.u.night.value, calls, triangles };
    }, view);
    await page.screenshot({ path: `${dir}/${quality}-${hour}-${view}.png` });
    console.log(view, JSON.stringify(info), 'chyby konzole:', errors.length ? errors.join(' | ') : 'žádné');
    if (info.gap !== null) assert.ok(info.gap < 0.24, 'Proud nezačíná u ústí proudnice: ' + info.gap);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
