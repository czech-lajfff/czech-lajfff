// Požár kontejneru od výzvy po dohašení se skutečnými délkami: GAME_URL=… node tests/dev/mission-fire-bin.mjs [složka] [--quality=medium] [--hour=13] [--seed=1] [--bridge]
// --bridge: zásah v Oldřichově ulici pod Nuselským mostem místo losovaného místa.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/mission-fire-bin';
const quality = arg('quality', 'medium'), hour = Number(arg('hour', 13));
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph, null, { timeout: 120000 });
  await installFire(page);
  await setQuality(page, quality);
  await page.addStyleTag({ content: '#toasts, #stream-status, #hud, #minimap, .hud, #first-start, #first-start-night { display: none !important }' });
  const site = await page.evaluate(async ({ hour, seed, bridge }) => {
    const g = window.game, m = g.fireCall, render = g.view.render.bind(g.view);
    g.time.paused = true; g.time.seconds = hour * 3600;
    g.player.fallEmergencyProtected = true;
    // Dlouhé úseky běží po pevných krocích bez kreslení.
    window.run = async seconds => {
      g.view.render = () => {};
      const timer = setInterval(() => g.stepFrame(1000 / 30), 0);
      await g.waitSim(seconds);
      clearInterval(timer);
      g.view.render = render;
    };
    /** Kamera u kontejneru: `out` do vozovky, `along` podél ulice, výšky nad zemí; `shift` posune střed záběru podél ulice. */
    window.look = (out, along, up, aim = 0.6, shift = 0) => {
      const c = m.carRoot.position, h = m.carRoot.rotation.y, fx = Math.cos(h), fz = -Math.sin(h), sx = Math.sin(h), sz = Math.cos(h);
      g.rig.update = () => {
        g.camera.position.set(c.x + fx * out + sx * along, c.y + up, c.z + fz * out + sz * along);
        g.camera.lookAt(c.x + fx * 0.3 + sx * shift, c.y + aim, c.z + fz * 0.3 + sz * shift);
      };
      for (let i = 0; i < 3; i++) g.stepFrame(33);
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles, melt: m.bin?.melt, intensity: g.fires.intensity };
    };
    if (bridge) {
      const { graph } = g.roads, { edges, ways } = graph.d;
      let site = null;
      for (let e = 0; e < edges.len.length && !site; e++) if (graph.nameOf(e) === 'Oldřichova') for (let s = 14; s < edges.len[e] - 14 && !site; s += 2) {
        const p = graph.pointAt(e, s);
        if (g.collision.groundAt(p.x, p.z).y > g.terrain.heightAt(p.x, p.z) + 30) site = { x: p.x, z: p.z, heading: p.h, edge: e, street: 'Oldřichova', width: ways.w[edges.way[e]], meters: 900 };
      }
      if (!site || !m.street.close(site.edge)) throw Error('Pod mostem není volné místo');
      m.closedEdge = site.edge;
      m.startAt('bin', site, g.vehicles.deliverySpot() ?? { x: 20, z: 20, h: 0 });
    } else {
      m.seedNext(seed);
      m.act('fire:bin');
    }
    if (!m.truck || !(m.closedEdge >= 0)) throw Error('Výjezd ke kontejneru nezačal');
    if (!/kontejner/i.test(m.open()[1]) && m.stage !== 'pickup') throw Error('Telefon neukazuje kontejner');
    const { x, z, street, meters } = m.site;
    let { heading } = m.site;
    g.vehicles.enter(m.truck);
    await window.run(0.3);
    const t = m.truck;
    // Kontejner vznikne, když je vůz ještě na dohled; teprve pak se zastaví devět metrů za ním.
    const park = (at, back) => {
      const px = at.x - Math.sin(heading) * back, pz = at.z - Math.cos(heading) * back;
      t.pos.set(px, g.terrain.heightAt(px, pz), pz); t.heading = heading; t.speed = 0;
    };
    park({ x, z }, 30);
    // Vůz se přesunul hned; čas dojezdu odpovídá trase průměrnou rychlostí 25 km/h.
    m.elapsed = m.driveTime = meters / (25 / 3.6);
    for (let i = 0; i < 120 && !m.settled; i++) await window.run(0.5);
    if (!m.bin || m.burning !== 'bin') throw Error('Kontejner se v ulici neobjevil');
    const { parkedLook } = await import('/src/vehicles/StreetParking.ts'), { BODY_SPECS } = await import('/src/vehicles/carSpecs.ts');
    const { bodyGap } = await import('/src/missions/incidentSites.ts'), { BIN_SIZE } = await import('/src/missions/binModel.ts'), at = m.carRoot.position;
    heading = m.site.heading;
    const gap = Math.min(...g.parking.slotsNear(at.x, at.z, 20).map(s => {
      const { length, width } = BODY_SPECS[parkedLook(s.x, s.z).body];
      return bodyGap({ x: at.x, z: at.z, heading, ...BIN_SIZE }, { ...s, length, width });
    }), 20);
    if (gap < 3) throw Error('Kontejner hoří moc blízko zaparkovaného auta: ' + gap.toFixed(2) + ' m');
    if (Math.hypot(at.x - x, at.z - z) > 60) throw Error('Kontejner se vzdálil od hlášeného místa');
    // Vůz stojí v jízdním pruhu, tedy blíž středu ulice než kontejner.
    park({ x: at.x + Math.cos(heading) * 1.6, z: at.z - Math.sin(heading) * 1.6 }, 9);
    await window.run(0.3);
    for (let i = 0; i < 60 && !g.world.travelReady(at.x, at.z, 150); i++) await window.run(1);
    await window.run(3);
    const c = m.carRoot.position;
    // Spodek každého kolečka proti nakreslené dlažbě (m): kladné číslo = nad ní.
    const wheels = [[-0.36, -0.5], [-0.36, 0.5], [0.36, -0.5], [0.36, 0.5]].map(([x, z]) => {
      m.bin.mesh.updateWorldMatrix(true, false);
      const p = c.clone().set(x, 0, z).applyMatrix4(m.bin.mesh.matrixWorld);
      return +(p.y - g.roads.meshes.surface.at(p.x, p.z, g.collision.streetAt(p.x, p.z).y)).toFixed(4);
    });
    if (wheels.some(y => Math.abs(y) > 0.01)) throw Error('Kolečka kontejneru nestojí na dlažbě: ' + wheels);
    const above = g.collision.groundAt(c.x, c.z).y - c.y;
    if (bridge && above < 20) throw Error('Kontejner nestojí pod mostem');
    return { street, wheels, above: +above.toFixed(1), meters: Math.round(meters), gap: +gap.toFixed(1), melt: m.bin.melt, triangles: m.bin.model.geometry.index.count / 3 };
  }, { hour, seed: Number(arg('seed', 1)), bridge: process.argv.includes('--bridge') });
  console.log(JSON.stringify(site));
  const shot = async (name, ...view) => {
    const info = await page.evaluate(v => ({ ...window.look(...v), quality: window.game.settings.quality }), view);
    console.log(name, JSON.stringify(info), 'chyby konzole:', errors.length ? errors.join(' | ') : 'žádné');
    assert.equal(info.quality, quality);
    await page.screenshot({ path: `${dir}/${quality}-${hour}-${name}.png` });
  };
  await shot('hori', 5.4, -4.2, 1.7, 2);
  const spray = await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, c = m.carRoot.position, h = m.carRoot.rotation.y;
    if (m.stage !== 'deploy') throw Error('Příjezd nezaznamenán: ' + m.stage);
    g.vehicles.tryExit();
    await window.run(0.3);
    if (g.player.mode !== 'foot') throw Error('Z cisterny nelze vystoupit');
    g.player.spawn(m.truck.pos.x + Math.cos(h) * 2.4, m.truck.pos.z - Math.sin(h) * 2.4, h, c.y);
    await window.run(0.3);
    g.input.press('KeyE');
    await window.run(0.3);
    if (m.stage !== 'spray') throw Error('Hadice se nerozvinula: ' + m.stage);
    g.player.spawn(c.x + Math.cos(h) * 2.6 - Math.sin(h) * 4.5, c.z - Math.sin(h) * 2.6 - Math.cos(h) * 4.5, h, c.y);
    delete g.rig.update;
    window.aimFire(c, null, true);
    g.input.setVirtual('KeyJ', 1);
    await window.run(4);
    return { intensity: g.fires.intensity, steam: g.fires.fire.u.steam.value };
  });
  assert.ok(spray.intensity > 0.4 && spray.intensity < 0.45, `Po čtyřech sekundách má oheň sotva slábnout: ${spray.intensity}`);
  assert.equal(spray.steam, 1, 'Voda nedopadá do ohně, nejde z něj pára');
  const phase = [5.6, 2.5, 1.8, 1.2, -1.2];
  await shot('haseni-1', ...phase);
  /** Hasí dál, dokud síla ohně neklesne na daný podíl plného. */
  const until = share => page.evaluate(async share => {
    const g = window.game, m = g.fireCall;
    delete g.rig.update;
    window.aimFire(m.carRoot.position, null, true);
    let seconds = 0;
    while (g.fires.intensity > 0.45 * share && seconds < 200) { await window.run(1); seconds++; }
    return seconds;
  }, share);
  let sprayed = 4 + await until(0.5);
  await shot('haseni-2', ...phase);
  sprayed += await until(0.12);
  await shot('haseni-3', ...phase);
  const out = await page.evaluate(async sprayed => {
    const g = window.game, m = g.fireCall;
    delete g.rig.update;
    window.aimFire(m.carRoot.position, null, true);
    let seconds = sprayed;
    while (m.stage === 'spray' && seconds < 260) { await window.run(1); seconds++; }
    g.input.setVirtual('KeyJ', 0);
    if (m.stage !== 'rake') throw Error('Po uhašení nezačalo dohašování: ' + m.stage);
    if (m.hose || g.fires.light) throw Error('Po uhašení zůstala hadice nebo světlo ohně');
    return { seconds, water: Math.round(m.waterUsed), melt: m.bin.melt };
  }, sprayed);
  console.log('uhašeno', JSON.stringify(out));
  assert.ok(out.seconds >= 110 && out.seconds <= 180, `Hašení trvalo ${out.seconds} s`);
  await shot('uhaseno', 3.2, -2.2, 1.7, 0.4);
  await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, c = m.carRoot.position, h = m.carRoot.rotation.y;
    g.player.spawn(c.x + Math.cos(h) * 1.9, c.z - Math.sin(h) * 1.9, h - Math.PI / 2, c.y);
    await window.run(0.3);
    if (!g.offers.some(o => o.key === 'KeyE')) throw Error('U kontejneru chybí rozhrabání');
    g.input.press('KeyE');
    await window.run(110);
    if (!m.raking || !m.hook) throw Error('Hasič nerozhrabuje obsah');
  });
  await shot('rozhrabani', 2.6, -3.4, 1.7, 0.8);
  await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, edge = m.closedEdge;
    for (let i = 0; i < 120 && m.truck; i++) await window.run(1);
    if (m.truck || m.hook || m.smoulder || g.player.workPose || g.fires.work) throw Error('Po dohašení zůstala rekvizita nebo póza');
    if (!m.bin || g.roads.traffic.closedEdge !== edge) throw Error('Zbytek kontejneru má zůstat v uzavřené ulici');
    if (!m.jobs.ratings.fire?.completed) throw Error('Výjezd se nezapsal do kariéry');
    await window.run(1);
    if (g.player.avatar.duty !== 'firefighter') throw Error('Hasič se u místa zásahu převlékl');
  });
  await shot('po', 3.4, -2.6, 1.8, 0.3);
  await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, p = g.player.pos;
    delete g.rig.update;
    g.player.spawn(p.x + 160, p.z, 0, p.y);
    await window.run(0.5);
    if (g.player.avatar.duty) throw Error('Po odchodu od místa zůstal zásahový oblek');
    if (m.bin || m.carRoot.parent || g.roads.traffic.closedEdge !== -1) throw Error('Po odchodu se zbytek neuklidil nebo ulice zůstala zavřená');
    m.act('fire:bin');
    m.act('fire:cancel');
    if (m.truck || m.bin || g.roads.traffic.closedEdge !== -1) throw Error('Zrušený výjezd po sobě neuklidil');
  });
  assert.deepEqual(errors, []);
  console.log('Požár kontejneru: dojezd, hašení, rozhrabání i úklid v pořádku.');
} finally { await browser.close(); }
