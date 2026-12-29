// FIRE_REF=1: pouze kontrolní záběr z téže kamery na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

async function startHouseCall(hour) {
  const g = window.game;
  g.time.setDate(2026, 6, 15);
  g.time.seconds = hour * 3600;
  if (!g.fireCall.truck) window.startFire('house');
  const m = g.fireCall, plan = m.housePlan;
  if (!m.truck || !plan || m.burning !== 'house') throw Error('Výjezd k domu nezačal: ' + JSON.stringify({ stage: m.stage, plan, tiles: [...g.buildings['tiles'].keys()] }));
  const approachGround = g.collision.groundAt(plan.approach.x, plan.approach.z);
  if (approachGround.water || g.collision.inside(plan.approach.x, plan.approach.z, approachGround.y + 0.5) ||
      g.collision.resolve(plan.approach.x, plan.approach.z, 1.2, approachGround.y, 2.6).hit) {
    throw Error('Cisterna nebo postava by stály uvnitř budovy místo na ulici');
  }

  g.vehicles.enter(m.truck);
  await g.waitSim(0.15);
  if (m.stage !== 'drive') throw Error('Dům nemá cíl jízdy');
  m.truck.pos.set(plan.approach.x, g.terrain.heightAt(plan.approach.x, plan.approach.z), plan.approach.z);
  m.truck.speed = 0;
  m.truck.heading = Math.atan2(plan.anchor.x - plan.approach.x, plan.anchor.z - plan.approach.z);
  await g.waitSim(0.2);
  if (m.stage !== 'deploy') throw Error('Příjezd k domu nezaznamenán: ' + m.stage);
  g.vehicles.tryExit();
  await g.waitSim(0.15);
  if (g.vehicles.current === m.truck || g.player.mode !== 'foot') throw Error('Od domu nelze vystoupit');

  g.player.spawn(plan.approach.x, plan.approach.z, 0);
  await g.waitSim(0.15);
  const offer = g.offers.find(o => o.key === 'KeyE' && o.dist === 0);
  if (!offer) throw Error('U domu chybí interakce s hadicí: ' + JSON.stringify({ player: g.player.pos, truck: m.truck.pos, offers: g.offers.map(o => o.label) }));
  g.input.press('KeyE');
  await g.waitSim(0.15);
  if (m.stage !== 'spray' || !m.hose) throw Error('U domu se hadice nerozvinula');

  g.player.avatar.root.visible = false;
  document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
  await g.waitSim(1.2);
  if (g.fires.intensity !== 1 || !g.fires.fire.mesh.visible) throw Error('Okna domu nehoří');
  return plan.buildingId;
}

async function setStreetView(view) {
  const g = window.game, plan = g.fireCall.housePlan;
  if (!plan || !['opposite', 'side'].includes(view)) throw Error('Neplatný záběr z ulice');
  const graph = await g.roads.ready;
  const fireWindow = plan.windows[Math.floor(plan.windows.length / 2)];
  const offsets = view === 'opposite'
    ? [[12, 5], [12, -5], [10, 6], [12, 0], [16, 5], [8, 5]]
    : [[10, 12], [10, -12], [12, 16], [12, -16], [8, 12], [15, 12], [15, -12]];
  let position;
  for (const [outward, along] of offsets) {
    const candidate = {
      x: fireWindow.x + plan.normal.x * outward + plan.tangent.x * along,
      z: fireWindow.z + plan.normal.z * outward + plan.tangent.z * along,
    };
    const ground = g.collision.groundAt(candidate.x, candidate.z);
    const length = Math.hypot(plan.anchor.x - candidate.x, plan.anchor.z - candidate.z);
    const road = graph?.nearest(candidate.x, candidate.z, null, 20);
    if (!ground.water && !g.collision.inside(candidate.x, candidate.z, ground.y + 1.65) &&
        !g.collision.resolve(candidate.x, candidate.z, 0.5, ground.y, 1.8).hit &&
        g.collision.rayDistance(candidate.x, candidate.z, plan.anchor.x, plan.anchor.z, plan.anchor.y) >= length - 0.75 &&
        (!graph || (road && road.dist <= 8))) {
      position = candidate;
      break;
    }
  }
  if (!position) throw Error('Pro fasádu se nenašel volný výhled z veřejné ulice');
  const eyeY = g.collision.groundAt(position.x, position.z).y + 1.65;
  g.rig.update = () => {
    g.camera.position.set(position.x, eyeY, position.z);
    g.camera.lookAt(plan.anchor.x, plan.anchor.y, plan.anchor.z);
  };
  await g.waitSim(0.25);
}

async function evacuateHouse(page, dir, prefix) {
  await page.evaluate(async (hour) => {
    const g = window.game, m = g.fireCall, crew = m.support, plan = m.housePlan;
    g.time.seconds = hour * 3600;
    if (!crew?.root.visible || crew.residents.length !== 3 || !crew.jet.mesh.visible || !crew.exposure)
      throw Error('Chybí čekající obyvatelé nebo druhý proud na sousední fasádu.');
    const before = m.waterUsed;
    const origin = crew.colleague.root.position, target = crew.exposure;
    const x = origin.x - plan.tangent.x * 4 + plan.normal.x * 2;
    const z = origin.z - plan.tangent.z * 4 + plan.normal.z * 2;
    g.rig.update = () => {
      g.camera.position.set(x, g.collision.groundAt(x, z).y + 1.65, z);
      g.camera.lookAt((origin.x + target.x) / 2, (origin.y + target.y + 1) / 2, (origin.z + target.z) / 2);
    };
    await g.waitSim(0.35);
    if (m.waterUsed <= before) throw Error('Druhá hadice nečerpá ze společné zásoby.');
  }, prefix === 'noc' ? 23 : 13);
  await page.screenshot({ path: `${dir}/${prefix}-druhy-proud.jpg` });
  await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, crew = m.support;
    g.player.spawn(crew.entry.x, crew.entry.z, Math.atan2(-m.housePlan.normal.x, -m.housePlan.normal.z));
    g.player.avatar.root.visible = true;
    await g.waitSim(0.15);
    const offer = g.offers.find(o => o.key === 'KeyE' && o.label.match(/dýchací techniku|breathing gear/));
    if (!offer) throw Error('U vstupu chybí vyhledání obyvatele.');
    g.input.press('KeyE');
    await g.waitSim(0.2);
    if (!crew.smoke.mesh.visible || crew.evacuee || m.hose) throw Error('Hledání nemá kouřovou fázi nebo hráč nepustil hadici.');
    await g.waitSim(3);
    if (!crew.evacuee || crew.evacuated) throw Error('Obyvatel nevyšel ze vstupu.');
    const plan = m.housePlan;
    g.rig.update = () => {
      const person = crew.evacuee.root.position;
      const along = Math.hypot(person.x - crew.entry.x, person.z - crew.entry.z);
      const px = person.x + plan.normal.x * 3.8 - plan.tangent.x * (along < 2 ? 0.4 : 1.1);
      const pz = person.z + plan.normal.z * 3.8 - plan.tangent.z * (along < 2 ? 0.4 : 1.1);
      const ground = g.collision.groundAt(px, pz).y;
      g.camera.position.set(px, ground + 1.65, pz);
      g.camera.lookAt(person.x + plan.tangent.x * 0.8, person.y + 0.95, person.z + plan.tangent.z * 0.8);
    };
  });
  const advance = async () => page.evaluate(async () => {
    const g = window.game, crew = g.fireCall.support, p = g.player.pos;
    const dx = crew.meeting.x - p.x, dz = crew.meeting.z - p.z;
    g.rig.yaw = Math.atan2(dx, dz);
    const near = Math.hypot(p.x - crew.meeting.x, p.z - crew.meeting.z) < 1;
    g.input.setVirtual('KeyW', near ? 0 : 1);
    await g.waitSim(0.5);
    g.input.setVirtual('KeyW', 0);
    return crew.complete;
  });
  let complete = false;
  for (let i = 0; i < 32 && !complete; i++) {
    complete = await advance();
    if (i < 8) await page.screenshot({ path: `${dir}/${prefix}-vyvedeni-${i + 1}.jpg` });
  }
  assert.equal(complete, true, 'Obyvatel došel po povrchu za hráčem ke skupině.');
  await page.evaluate(async () => {
    const g = window.game, m = g.fireCall, { approach } = m.housePlan;
    g.player.spawn(approach.x, approach.z, 0);
    g.player.avatar.root.visible = false;
    await g.waitSim(0.15);
    g.input.press('KeyE');
    await g.waitSim(0.15);
    if (m.stage !== 'spray' || !m.hose) throw Error('Po vyvedení nelze znovu rozvinout hadici.');
  });
}

async function aimAtHouseFire() {
  const g = window.game, m = g.fireCall, plan = m.housePlan;
  if (!plan || m.stage !== 'spray') throw Error('Chybí připravená hadice u domu');
  const fireWindow = plan.windows[Math.floor(plan.windows.length / 2)];
  window.aimFire(fireWindow, true);
  g.input.setVirtual('KeyJ', 1);
  await g.waitSim(4);
  g.input.setVirtual('KeyJ', 0);
  await g.waitSim(0.1);
  const state = g.buildings.fireFacadeUniforms;
  if (m.stage !== 'report' || g.fires.intensity !== 0 || g.fires.fire.mesh.visible || g.fires.light ||
      state.active.value !== 0 || state.soot.value < 0.99 || m.waterL >= 4000) {
    throw Error('Hašení domu nepřešlo do očazení nebo nespotřebovalo vodu: ' + JSON.stringify({ stage: m.stage, intensity: g.fires.intensity, soot: state.soot.value, water: m.waterL }));
  }
}

async function testHouseWaterAndHydrant() {
  const g = window.game, m = g.fireCall, plan = m.housePlan;
  if (!plan || m.stage !== 'spray' || !m.hose) throw Error('Chybí připravená hadice u domu');
  const fireWindow = plan.windows[Math.floor(plan.windows.length / 2)];
  window.aimFire(fireWindow, true);
  m.waterL = 0.05;
  m.emptyNotified = false;
  g.input.setVirtual('KeyJ', 1);
  await g.waitSim(0.25);
  g.input.setVirtual('KeyJ', 0);
  await g.waitSim(0.5);
  if (m.waterL !== 0 || g.fires.intensity <= 0.98 || g.fires.spray.u.stream.value !== 0) {
    throw Error('Prázdná cisterna musí zastavit proud, nikoli uhasit dům: ' + JSON.stringify({ water: m.waterL, intensity: g.fires.intensity, stream: g.fires.spray.u.stream.value }));
  }

  const hydrant = m.hydrant.position;
  g.vehicles.enter(m.truck);
  await g.waitSim(0.2);
  if (m.stage !== 'deploy' || m.hose) throw Error('Při odjezdu k hydrantu se hadice nesbalila');
  m.truck.pos.set(hydrant.x, g.terrain.heightAt(hydrant.x, hydrant.z), hydrant.z);
  await g.waitSim(0.2);
  if (m.stage !== 'drive') throw Error('Cisterna nemůže dojet k hydrantu z výjezdu k domu');
  g.vehicles.tryExit();
  await g.waitSim(0.15);
  if (g.player.mode !== 'foot') throw Error('U hydrantu nelze vystoupit z cisterny');
  g.player.spawn(hydrant.x, hydrant.z, 0);
  await g.waitSim(0.15);
  m.update(0.01);
  if (!g.offers.some(o => o.key === 'KeyE' && o.dist === 0)) throw Error('Požár domu nenabízí doplnění u hydrantu');
  g.input.press('KeyE');
  await g.waitSim(0.2);
  if (!m.refilling || !m.supplyHose) throw Error('U požáru domu se doplňovací vedení nepřipojilo');
  const before = m.waterL;
  await g.waitSim(1);
  if (!(m.waterL > before)) throw Error('U požáru domu se cisterna z hydrantu nedoplňuje');

  g.vehicles.enter(m.truck);
  await g.waitSim(0.15);
  m.truck.pos.set(plan.approach.x, g.terrain.heightAt(plan.approach.x, plan.approach.z), plan.approach.z);
  await g.waitSim(0.2);
  if (m.stage !== 'deploy') throw Error('Cisterna se z hydrantu nevrátila k domu');
  g.vehicles.tryExit();
  await g.waitSim(0.15);
  g.player.spawn(plan.approach.x, plan.approach.z, 0);
  await g.waitSim(0.15);
  if (m.refilling || m.supplyHose || m.stage !== 'deploy' || m.hose) {
    throw Error('Po návratu k domu se vedení neodpojilo nebo hadice nebyla sbalená');
  }
  const hoseOffer = g.offers.find(o => o.key === 'KeyE' && o.dist === 0);
  if (!hoseOffer) throw Error('Po doplnění chybí opakované rozvinutí hadice');
  g.input.press('KeyE');
  await g.waitSim(0.15);
  if (m.stage !== 'spray' || !m.hose) throw Error('Po doplnění se hadice znovu nerozvinula');
}

const ref = !!process.env.FIRE_REF,
  dir = process.env.FIRE_SHOT_DIR ?? 'test-results/mission-fire';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5190/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph, null, { timeout: 120000 * T });
  await installFire(page);
  if (!ref) {
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026,12,31); g.time.seconds = 23.5 * 3600;
      window.startFire('car');
      if (g.fireCall.truck || g.fireCall.carRoot.parent) throw Error('Výjezd vznikl v davu');
      g.time.setDate(2026,6,15); g.time.seconds = 13 * 3600;
    });
    // Výběr výjezdu v telefonu mají režimy bez placené služby; službu ověřuje service-duty.mjs.
    await page.evaluate(() => { window.game.fireCall.duty = null; });
    await page.keyboard.press('p');
    await page.click('[data-a="fireCall"]');
    // Běžná nabídka: vůz poblíž a místo v pojmenované ulici na dojezd; hoří až po příjezdu.
    const streets = new Set();
    for (let i = 0; i < 3; i++) {
      await page.click('[data-a="fire:start"]');
      streets.add(await page.evaluate(() => {
        const m = window.game.fireCall;
        if (!m.truck || !m.site.street || m.site.meters < 500 || m.site.meters > 3000) throw Error('Dispečink nevybral místo: ' + JSON.stringify(m.site));
        return m.site.street;
      }));
      await page.click('[data-a="fire:cancel"]');
    }
    console.log('Místa výjezdů:', [...streets].join(', '));
    assert.ok(streets.size >= 2, 'Výjezdy vedou na stejné místo');
    await page.evaluate(() => window.startFire('car'));
    await page.keyboard.press('p');
    await page.waitForSelector('#phone', { state: 'hidden' });
    const anchor = await page.evaluate(async () => {
      const g = window.game;
      const [{ engineAnchor }, { BODY_SPECS }] = await Promise.all([
        import('/src/vehicles/carGeometry.ts'), import('/src/vehicles/carSpecs.ts'),
      ]);
      const a = engineAnchor(BODY_SPECS.sedan);
      const root = g.fireCall.carRoot;
      root.updateMatrixWorld();
      return root.localToWorld(root.position.clone().set(a.x, a.y, a.z)).distanceTo(g.fires.fire.mesh.position);
    });
    assert.ok(anchor < 0.001, `Plamen musí začínat u motoru pod kapotou (odchylka ${anchor} m)`);
  }
  await page.evaluate(async (ref) => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    if (!ref) {
      const m = g.fireCall;
      if (m.stage !== 'pickup' || !m.truck) throw Error('Chybí nabídnutý vůz');
      if (m.truck.payloadKg !== m.waterL) throw Error('Tank mass does not match its initial water volume');
      g.vehicles.enter(m.truck);
      await g.waitSim(0.2);
      if (m.stage !== 'drive') throw Error('Chybí cíl jízdy');
      m.truck.pos.set(-7, g.terrain.heightAt(-7, 21), 21);
      m.truck.heading = 0.3;
      await g.waitSim(0.2);
      if (m.stage !== 'deploy') throw Error('Příjezd nezaznamenán');
      g.vehicles.tryExit();
      await g.waitSim(0.2);
      const offer = g.offers.find((o) => o.key === 'KeyE' && o.dist === 0);
      if (!offer || g.input.uiOpen)
        throw Error(
          'Chybí interakce: ' +
            JSON.stringify({
              player: g.player.pos,
              truck: m.truck.pos,
              mode: g.player.mode,
              ui: g.input.uiOpen,
              offers: g.offers.map((o) => o.label),
            }),
        );
      g.input.press('KeyE');
      await g.waitSim(0.15);
      if (!m.hose) throw Error('Hadice se nerozvinula: ' + m.stage + ' / ' + g.offers.map((o) => o.label));
    }
    g.player.spawn(-12, 13, 0);
    g.rig.update = () => {
      g.camera.position.set(-27, g.terrain.heightAt(-8, 8) + 5.2, 26);
      g.camera.lookAt(-8, g.terrain.heightAt(-8, 8) + 2, 13);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
    await g.waitSim(1);
  }, ref);
  if (!ref)
    await page.evaluate(async () => {
      const g = window.game;
      g.rig.yaw = Math.PI;
      g.rig.pitch = 1;
      g.input.setVirtual('KeyJ', 1);
      await g.waitSim(1);
      if (g.fires.intensity !== 1) throw Error('Minutí ubralo intenzitu');
      const m = g.fireCall, afterMiss = m.waterL;
      if (!(afterMiss < 4000 && afterMiss > 0)) throw Error('Minutí nespotřebovalo vodu');
      m.waterL = 0.05;
      await g.waitSim(0.2);
      if (m.waterL !== 0) throw Error('Proud nevyprázdnil zbytek nádrže');
      if (m.truck.payloadKg !== 0) throw Error('An empty tank still has payload mass');
      await g.waitSim(0.2);
      if (g.fires.spray.u.stream.value !== 0) throw Error('Proud pokračuje s prázdnou nádrží');

      const hydrant = m.hydrant.position;
      g.player.spawn(hydrant.x, hydrant.z, 0);
      m.update(0.01);
      const connect = g.offers.find((o) => o.key === 'KeyE' && o.dist === 0);
      if (!connect) throw Error('U hydrantu chybí interakce');
      g.input.press('KeyE');
      await g.waitSim(0.2);
      if (!m.refilling || !m.supplyHose) throw Error('Doplňovací vedení se nepřipojilo');
      const connectedWater = m.waterL;
      g.player.spawn(-12, 13, 0);
      await g.waitSim(1);
      if (!(m.waterL > connectedWater)) throw Error('Připojená cisterna vodu nedoplňuje');
      if (m.truck.payloadKg !== m.waterL) throw Error('Refilling did not update tank payload mass');
      if (!m.supplyHose) throw Error('Doplňovací vedení zmizelo při obsluze proudnice');
      g.input.setVirtual('KeyJ', 0);
      m.waterL = 3999.9;
      m.update(0.1);
      if (m.refilling || m.supplyHose || m.waterL !== 4000 || m.truck.payloadKg !== 4000)
        throw Error('A full tank did not disconnect the refill hose or restore its payload mass');
      m.waterL = 0;
      const hydrantAgain = m.hydrant.position;
      g.player.spawn(hydrantAgain.x, hydrantAgain.z, 0);
      m.update(0.01);
      if (!g.offers.some((o) => o.key === 'KeyE' && o.dist === 0)) throw Error('Chybí opakované připojení hydrantu');
      g.input.press('KeyE');
      await g.waitSim(0.2);
      if (!m.refilling || !m.supplyHose) throw Error('Opakované doplňovací vedení se nepřipojilo');
      g.player.spawn(-12, 13, 0);
      await g.waitSim(1);
      if (!m.supplyHose || m.waterL <= 0) throw Error('Opakované doplňování nepokračuje');
      g.input.setVirtual('KeyJ', 1);

      window.aimFire(g.fires.fire.mesh.position);
      await g.waitSim(0.75);
      if (!(g.fires.intensity < 1 && g.fires.intensity > 0)) throw Error('Zásah nemění intenzitu');
    });
  const counts = await page.evaluate(() => {
    const { renderer, scene, camera } = window.game;
    renderer.info.reset();
    renderer.render(scene, camera);
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  });
  console.log('Pevná kamera (hlavní průchod):', JSON.stringify(counts));
  await page.screenshot({ path: `${dir}/${ref ? 'main' : 'vlastni'}.jpg` });
  if (!ref) {
    const carDraw = await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(3);
      if (g.fireCall.truck || g.fireCall.hose || g.fireCall.supplyHose || g.fires.light || g.fires.intensity) throw Error('Nedokončený požár auta');
      if (!g.fireCall.carBurnt || g.fireCall.carRoot.parent !== g.scene || g.fires.fire.mesh.visible)
        throw Error('Po uhašení nezůstalo viditelné ohořelé auto bez plamene');
      const r = g.renderer, root = g.fireCall.carRoot, shadow = r.shadowMap.autoUpdate, visible = root.visible;
      r.shadowMap.autoUpdate = false;
      const sample = () => {
        r.info.reset(); r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, triangles: r.info.render.triangles };
      };
      const on = sample();
      root.visible = false;
      const off = sample();
      root.visible = visible;
      r.shadowMap.autoUpdate = shadow;
      r.info.reset();
      const result = { calls: on.calls - off.calls, triangles: on.triangles - off.triangles, batchTriangles: g.fireCall.carBatch.tris };
      if (result.calls !== 1 || result.triangles !== result.batchTriangles || result.batchTriangles > 600)
        throw Error('Poškozená karoserie přidala kreslení navíc: ' + JSON.stringify({ on, off, ...result }));
      g.time.seconds = 13 * 3600;
      await g.waitSim(0.5);
      g.input.setVirtual('KeyJ', 0);
      return result;
    });
    console.log('Ohořelá CarBatch: +' + carDraw.calls + ' draw call, +' + carDraw.triangles + '/' + carDraw.batchTriangles + ' trojúhelníků.');
    await page.screenshot({ path: dir + '/vlastni-po-den.jpg' });
    await page.evaluate(async () => {
      const g = window.game;
      g.time.seconds = 23 * 3600;
      await g.waitSim(1);
      if (!g.fireCall.carBurnt || g.fires.intensity || g.fires.light) throw Error('Ohořelé auto se v noci znovu rozhořelo');
    });
    await page.screenshot({ path: dir + '/vlastni-po-noc.jpg' });

    await page.keyboard.press('p');
    await page.waitForFunction(() => window.game.phone.open);
    await page.click('[data-a="fireCall"]');
    await page.waitForSelector('[data-a="fire:house"]');
    const houseLabel = await page.locator('[data-a="fire:house"]').innerText();
    if (!['Požár domu', 'House fire'].includes(houseLabel)) throw Error('Chybí lokalizovaná volba požáru domu');
    await page.click('[data-a="fire:house"]');
    await page.click('[data-a="fire:cancel"]');
    const houses = await page.evaluate(() => { const h = window.houseStreets(); return { total: h.total, ok: h.found.length }; });
    console.log(`Ulice s vhodným domem: ${houses.ok} z ${houses.total}`);
    await page.evaluate(() => window.startFire('house'));
    await page.keyboard.press('p');
    await page.waitForSelector('#phone', { state: 'hidden' });

    console.log('Dům ve dne: příjezd a rozvinutí hadice.');
    await page.evaluate(startHouseCall, 13);
    await page.evaluate(setStreetView, 'opposite');
    await page.screenshot({ path: dir + '/dum-den-protější-chodník-plameny.jpg' });
    await page.evaluate(setStreetView, 'side');
    await page.screenshot({ path: dir + '/dum-den-vedlejší-ulice-plameny.jpg' });

    await page.evaluate(async () => {
      const g = window.game;
      g.time.seconds = 23 * 3600;
      await g.waitSim(1);
      if (g.fires.intensity !== 1 || !g.fires.fire.mesh.visible) throw Error('Požár domu nezůstal aktivní po setmění');
    });
    await page.evaluate(setStreetView, 'opposite');
    await page.screenshot({ path: dir + '/dum-noc-protější-chodník-plameny.jpg' });
    await page.evaluate(setStreetView, 'side');
    await page.screenshot({ path: dir + '/dum-noc-vedlejší-ulice-plameny.jpg' });

    await evacuateHouse(page, dir, 'den');
    await page.evaluate(testHouseWaterAndHydrant);
    await page.evaluate(aimAtHouseFire);
    assert.match(await page.evaluate(() => window.game.fireCall.open()[1]), /(?:vyvedeno|evacuated) 1/);
    console.log('Dům: proud spotřebovává vodu; prázdnou cisternu lze doplnit u hydrantu; zasažená fasáda zůstává očazená.');
    await page.evaluate(async () => {
      const g = window.game;
      g.time.seconds = 13 * 3600;
      await g.waitSim(1);
    });
    await page.evaluate(setStreetView, 'opposite');
    await page.screenshot({ path: dir + '/dum-den-protější-chodník-očazení.jpg' });
    await page.evaluate(setStreetView, 'side');
    await page.screenshot({ path: dir + '/dum-den-vedlejší-ulice-očazení.jpg' });
    await page.evaluate(async () => {
      const g = window.game;
      g.time.seconds = 23 * 3600;
      await g.waitSim(1);
    });
    await page.evaluate(setStreetView, 'opposite');
    await page.screenshot({ path: dir + '/dum-noc-protější-chodník-očazení.jpg' });
    await page.evaluate(setStreetView, 'side');
    await page.screenshot({ path: dir + '/dum-noc-vedlejší-ulice-očazení.jpg' });
    // Dům po odjezdu už nemá plán, kamera se proto nastaví předem.
    await page.evaluate(setStreetView, 'opposite');
    await page.evaluate(() => {
      const g = window.game, m = g.fireCall;
      if (m.stage !== 'report' || !m.truck || m.housePlan == null || g.buildings.fireFacadeUniforms.soot.value < 0.99)
        throw Error('Očazení nezůstalo až do uzavření výjezdu');
      m.act('fire:finish');
      if (m.truck || m.housePlan || g.fires.light || g.fires.work) throw Error('Uzavření výjezdu nechalo zásah běžet');
      if (g.buildings.fireFacadeUniforms.soot.value < 0.99 || !m.wet?.mesh.visible) throw Error('Po zásahu nezůstala ohořelá okna a mokrá zem');
    });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    await page.screenshot({ path: dir + '/dum-noc-po-odjezdu.jpg' });

    console.log('Dům v noci: druhý výjezd.');
    await page.evaluate(startHouseCall, 23);
    await page.evaluate(setStreetView, 'opposite');
    await page.screenshot({ path: dir + '/dum-noc-opakovani-protější-chodník.jpg' });
    await evacuateHouse(page, dir, 'noc');
    await page.evaluate(aimAtHouseFire);
    await page.evaluate(() => window.game.fireCall.act('fire:finish'));
    await page.evaluate(() => {
      const g = window.game, m = g.fireCall;
      window.startFire('house');
      if (!m.truck || !g.fires.light) throw Error('Požár domu nešel opakovat po setmění');
      m.act('fire:cancel');
      if (m.truck || m.housePlan || m.support || g.fires.light || g.fires.intensity ||
          g.buildings.fireFacadeUniforms.active.value || g.buildings.fireFacadeUniforms.soot.value) {
        throw Error('Zrušený požár domu zanechal efekt nebo očazení');
      }
    });
    await page.evaluate(async () => {
      const g = window.game, m = g.fireCall;
      g.time.seconds = 23 * 3600;
      window.startFire('car');
      if (!m.truck || !g.fires.light) throw Error('Opakovaný noční výjezd nezačal');
      g.time.setDate(2026, 12, 31);
      m.update();
      if (m.truck || g.fires.light || m.carRoot.parent || m.hydrant) throw Error('Zrušený výjezd zůstal ve scéně');
    });
  }
  assert.deepEqual(errors, []);
  console.log('Záběr uložen;', ref ? 'kontrolní scéna.' : 'požár auta i domu, hašení oken a očazení fasády ve dne i v noci ověřeny.');
} finally {
  await browser.close();
}
