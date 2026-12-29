// Placená služba složek v Real life: nástup na stanici, výjezd, návrat a výplata: GAME_URL=… node tests/dev/service-duty.mjs [složka] [--quality=medium] [--hour=13] [--station=id,id] [--only=fire|ambulance|police] [--stations=1]
// Složky na sobě nezávisí, s `--only` je lze pustit souběžně.
// Hodiny běží: služba podle nich počítá placený čas i příchod výjezdu.
// Výjezd hasičů je celý (příjezd, hadice, hašení, zpráva, návrat), jen přesun vozu a doba hašení jsou zkrácené; skutečnou délku ověřuje mission-fire-bin.mjs.
// U služeben, které službu nenabízejí, ověří zprávu o nejbližší jiné.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';
import { setQuality } from './lib/quality.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/service-duty';
const quality = arg('quality', 'medium'), hour = Number(arg('hour', 13)), only = arg('only', ''), limit = Number(arg('stations', Infinity));
/** Jen vyjmenované stanice, třeba node/776032742,way/1319916311. */
const picked = arg('station', '').split(',').filter(Boolean);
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
  await page.waitForFunction(() => window.game.roads.graph && window.game.duty.sites.length, null, { timeout: 120000 });
  await setQuality(page, quality);
  await page.addStyleTag({ content: '#first-start, #first-start-night { display: none !important }' });
  await page.evaluate(h => { const g = window.game; g.time.seconds = h * 3600; g.player.fallEmergencyProtected = true; }, hour);

  /** Pohled na bod z výšky; `turn` je úhel od severu. */
  const shot = async (name, at, dist, up, turn) => {
    await page.evaluate(async ({ at, dist, up, turn }) => {
      const g = window.game;
      window.rigUpdate ??= g.rig.update;
      g.rig.update = () => {
        g.camera.position.set(at.x + Math.sin(turn) * dist, at.y + up, at.z + Math.cos(turn) * dist);
        g.camera.lookAt(at.x, at.y + 1, at.z);
      };
      await g.waitSim(0.4);
    }, { at, dist, up, turn });
    await page.screenshot({ path: `${dir}/${quality}-${name}.jpg` });
    await page.evaluate(() => { window.game.rig.update = window.rigUpdate; });
  };
  const phone = async (app) => {
    await page.keyboard.press('p');
    await page.waitForFunction(() => window.game.phone.open);
    await page.click(`[data-a="${app}"]`);
  };

  const sites = async kind => only && only !== kind ? [] : (await page.evaluate(kind => window.game.duty.sites.filter(s => s.kind === kind && Math.hypot(s.drive.x - s.door[0], s.drive.z - s.door[1]) <= 60).map(s => s.id), kind)).filter(id => !picked.length || picked.includes(id)).slice(0, limit);
  const panel = () => page.evaluate(() => document.querySelector('#hud-mission').textContent.replace(/\u00a0/g, ' '));
  const stations = await sites('fire');
  assert.ok(only && only !== 'fire' || limit < 2 || stations.length >= 2);
  /** Pohled hráče hned po nástupu: kamera je celá za ním a postava stojí čelem od ní. */
  const view = async name => {
    const r = await page.evaluate(() => {
      const g = window.game, p = g.player.pos, c = g.camera.position, turn = g.player.heading - Math.atan2(p.x - c.x, p.z - c.z);
      const v = { fire: g.fireCall.post?.truck, ambulance: g.ambulance.post, police: g.police.patrolVehicle }[g.duty.kind], at = v.model.root.getWorldPosition(p.clone()).project(g.camera);
      const near = Math.hypot(v.pos.x - p.x, v.pos.z - p.z), eye = { x: p.x, y: p.y + 1.7, z: p.z }, k = 1 - 3 / near;
      const seen = at.z < 1 && Math.abs(at.x) < 1 && g.collision.cameraClearFraction(eye, { x: p.x + (v.pos.x - p.x) * k, y: eye.y, z: p.z + (v.pos.z - p.z) * k }) === 1;
      return { vehicle: Math.round(near), seen, away: Math.hypot(c.x - p.x, c.z - p.z), turn: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) };
    });
    await page.screenshot({ path: `${dir}/${quality}-${name}-pohled.jpg` });
    console.log('pohled', name, JSON.stringify(r));
    assert.ok(r.away > 4 && r.turn < 0.5, `Po nástupu není vidět celá postava: ${JSON.stringify(r)}`);
  };
  for (const [index, id] of stations.entries()) {
    const name = `stanice-${index + 1}`;
    await page.evaluate(id => {
      const g = window.game, s = g.duty.sites.find(x => x.id === id), [x, z] = s.door;
      g.player.spawn(x, z);
      window.station = s;
    }, id);
    await page.waitForFunction(() => { const [x, z] = window.station.door; return window.game.world.travelReady(x, z, 150); }, null, { timeout: 120000 });
    const start = await page.evaluate(async () => {
      const g = window.game, [x, z] = window.station.door;
      // Vchod může ležet v půdorysu domu: hráč stojí na nejbližším volném místě.
      for (let r = 0; r < 6; r += 0.5) for (let a = 0; a < 16; a++) {
        const px = x + Math.sin(a * Math.PI / 8) * r, pz = z + Math.cos(a * Math.PI / 8) * r, y = g.collision.streetAt(px, pz).y;
        if (g.collision.inside(px, pz, y + 0.5) || g.collision.resolve(px, pz, 0.4, y, 1.8).hit) continue;
        g.player.spawn(px, pz);
        await g.waitSim(1);
        return { r, offer: [...document.querySelectorAll('*')].some(e => !e.children.length && /Nastoupit|služb/i.test(e.textContent)), money: g.economy.money, slot: g.duty.deps.slot(window.station) };
      }
      return null;
    });
    console.log(name, id, JSON.stringify(start));
    assert.ok(start, 'U vchodu stanice není kde stát');
    assert.ok(start.slot, 'U stanice není místo pro cisternu');
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.game.duty.kind === 'fire', null, { timeout: 15000 });
    const on = await page.evaluate(async () => {
      const g = window.game, m = g.fireCall, t = m.post.truck, d = window.station.drive;
      await g.waitSim(2);
      const clear = [-3, -1.5, 0, 1.5, 3].every(k => {
        const x = t.pos.x + Math.sin(t.heading) * k, z = t.pos.z + Math.cos(t.heading) * k;
        return !g.collision.inside(x, z, t.pos.y + 0.5);
      });
      return { duty: g.player.avatar.duty, clear, onCall: m.onCall, beacons: t.beacons, siren: t.siren, dist: Math.hypot(t.pos.x - d.x, t.pos.z - d.z),
        near: g.vehicles.vehicles.filter(v => v !== t && Math.hypot(v.pos.x - t.pos.x, v.pos.z - t.pos.z) < 5).length, pos: { ...t.pos }, heading: t.heading };
    });
    console.log('nástup', JSON.stringify(on));
    assert.deepEqual([on.duty, on.clear, on.onCall, on.beacons, on.siren], ['firefighter', true, false, false, false]);
    await view(`fire-${name}`);
    await shot(`${name}-nastup`, on.pos, 13, 5, on.heading + 0.8);
    await shot(`${name}-nastup-shora`, on.pos, 22, 24, on.heading + 2.2);
    if (index) {
      // Další stanice: konec hned po nástupu.
      await page.evaluate(() => window.game.duty.finish());
      await page.waitForFunction(() => !window.game.duty.state, null, { timeout: 30000 });
      await page.evaluate(() => window.game.hud.closeDialog());
      assert.equal(await page.evaluate(() => window.game.fireCall.post), null);
      continue;
    }
    // Na snímku telefonu a panelu je služba po 42 minutách.
    await page.evaluate(() => { const g = window.game, d = g.duty.duty; window.fresh = [d.served, d.paid]; d.served += 2520; d.paid += 2520; });
    await waitForSim(page, 1, 30_000);
    assert.match(await panel(), /^Hasič ve službě · 0:42 · 23[78] Kč$/);
    await page.screenshot({ path: `${dir}/${quality}-panel.jpg` });
    await phone('fireCall');
    assert.equal(await page.locator('[data-a="fire:start"]').count(), 0, 'Během služby jde vybrat výjezd');
    await page.screenshot({ path: `${dir}/${quality}-telefon.jpg` });
    await page.evaluate(() => { const d = window.game.duty.duty; [d.served, d.paid] = window.fresh; });
    await page.evaluate(() => { window.game.togglePhone(false); window.game.duty.duty.nextCall = 0; });
    // Hoří vždy auto, ať je běh pokaždé stejný.
    await page.evaluate(() => { window.chance = Math.random; Math.random = () => 0.6; });
    // Hlášený výjezd bez vhodného místa se zkouší po 30 s znovu.
    await page.waitForFunction(() => window.game.fireCall.onCall || (window.game.duty.duty.nextCall > 1 && (window.game.duty.duty.nextCall = 0, false)), null, { timeout: 60000 });
    const call = await page.evaluate(async () => {
      const g = window.game, m = g.fireCall, t = m.truck;
      const before = { same: t === m.post.truck, beacons: t.beacons, siren: t.siren, street: m.site.street, meters: m.site.meters };
      await g.waitSim(1);
      g.vehicles.enter(t);
      await g.waitSim(1.5);
      return { ...before, stage: m.stage, sirenAboard: t.siren, burning: m.burning, camera: g.camera.position.distanceTo(g.player.pos) };
    });
    console.log('výjezd', JSON.stringify(call));
    assert.deepEqual([call.same, call.beacons, call.siren, call.stage, call.sirenAboard], [true, true, false, 'drive', true]);
    // Hráč nastupuje od zdi domu; kamera nesmí zůstat uvnitř cisterny.
    assert.ok(call.camera > 6, `Kamera je po nástupu ${call.camera.toFixed(1)} m od středu vozu`);
    await page.screenshot({ path: `${dir}/${quality}-vyjezd.jpg` });
    await installFire(page);
    const done = await page.evaluate(async () => {
      Math.random = window.chance;
      const g = window.game, m = g.fireCall, t = m.truck, s = m.site, money = g.economy.money, before = { ...g.duty.state }, from = g.simTime, home = { x: t.pos.x, z: t.pos.z };
      const back = 14, put = (x, z, h) => { t.pos.x = x; t.pos.z = z; t.heading = h; t.speed = 0; t.pos.y = g.collision.streetAt(x, z).y; };
      put(s.x - Math.sin(s.heading) * back, s.z - Math.cos(s.heading) * back, s.heading);
      for (let i = 0; i < 40 && !m.settled; i++) await g.waitSim(0.5);
      await g.waitSim(1);
      const stage = m.stage, burning = m.burning;
      g.vehicles.tryExit();
      await g.waitSim(0.5);
      // Hadice u cisterny, pak hašení ze 7 m.
      const side = [2.4, -2.4].map(k => ({ x: t.pos.x + Math.cos(t.heading) * k, z: t.pos.z - Math.sin(t.heading) * k }))
        .find(p => !g.collision.resolve(p.x, p.z, 0.4, g.collision.streetAt(p.x, p.z).y, 1.8).hit);
      g.player.spawn(side.x, side.z);
      await g.waitSim(0.3);
      g.input.press('KeyE');
      await g.waitSim(0.3);
      const spray = m.stage, fire = m.carRoot.position, away = Math.hypot(side.x - fire.x, side.z - fire.z);
      g.fires.knockdown = 1.5;
      g.player.spawn(fire.x + (side.x - fire.x) * 7 / away, fire.z + (side.z - fire.z) * 7 / away);
      window.aimFire(g.fires.fire.mesh.position);
      g.input.setVirtual('KeyJ', 1);
      // Po uhašení stojí hráč mimo vůz i stanici a neplatí se, proto se bere poslední stav za výjezdu.
      let during;
      for (let i = 0; i < 120 && m.onCall; i++) {
        during = { paid: g.duty.state?.paid - before.paid, served: g.duty.state?.served - before.served, sim: g.simTime - from };
        await g.waitSim(0.1);
      }
      g.input.setVirtual('KeyJ', 0);
      Object.assign(during, { fire: g.fires.intensity, water: m.waterUsed });
      await g.waitSim(1);
      const r = { settled: m.closedEdge >= 0, stage, burning, spray, during, onCall: m.onCall, calls: g.duty.state?.calls, paid: g.duty.state?.paid, earned: g.economy.money - money, kept: g.vehicles.vehicles.includes(t), duty: g.player.avatar.duty };
      g.vehicles.enter(t);
      await g.waitSim(0.3);
      put(home.x, home.z, 0);
      await g.waitSim(1);
      return r;
    });
    console.log('po zásahu', JSON.stringify(done));
    assert.deepEqual([done.burning, done.spray, done.during.fire], ['car', 'spray', 0]);
    // Čas i mzda během výjezdu běží dál a po něm se vrátí panel služby.
    assert.ok(done.during.paid > 0 && Math.abs(done.during.paid - done.during.served) < 0.01 && done.during.paid > done.during.sim * 0.7, JSON.stringify(done.during));
    assert.match(await panel(), /^Hasič ve službě · 0:0\d · \d+ Kč$/);
    assert.deepEqual([done.stage, done.onCall, done.calls, done.earned, done.kept, done.duty], ['deploy', false, 1, 0, true, 'firefighter']);
    // Odsloužené hodiny se jen připíšou; čekat je tu nemá smysl.
    const end = await page.evaluate(async () => {
      const g = window.game, d = g.duty.duty, money = g.economy.money;
      d.served += 7200; d.paid += 7200;
      g.duty.finish();
      await g.waitSim(1);
      const inside = !!g.duty.state;
      g.vehicles.tryExit();
      for (let i = 0; i < 20 && g.duty.state; i++) await g.waitSim(0.5);
      return { inside, over: !g.duty.state, earned: g.economy.money - money, truck: g.fireCall.post, duty: g.player.avatar.duty };
    });
    console.log('konec', JSON.stringify(end));
    assert.ok(end.inside && end.over, 'Služba skončila s hráčem ve voze, nebo neskončila vůbec');
    assert.ok(end.earned >= 678 && end.earned < 700, `Výplata za dvě hodiny je ${end.earned} Kč`);
    assert.deepEqual([end.truck, end.duty], [null, null]);
    await page.screenshot({ path: `${dir}/${quality}-vyplata.jpg` });
    await page.evaluate(() => window.game.hud.closeDialog());
  }
  /** Nástup u stanice dané složky; vrátí polohu vozu. */
  const signOn = async (kind, id) => {
    await page.evaluate(({ id }) => { const g = window.game, s = window.station = g.duty.sites.find(x => x.id === id); g.player.spawn(...s.door); }, { id });
    await page.waitForFunction(() => { const [x, z] = window.station.door; return window.game.world.travelReady(x, z, 150); }, null, { timeout: 120000 });
    const on = await page.evaluate(async kind => {
      const g = window.game;
      await g.waitSim(1);
      const started = g.duty.start(window.station), host = { ambulance: g.ambulance, police: g.police }[kind], v = host.post ?? host.patrolVehicle;
      await g.waitSim(1);
      return { started, kind: g.duty.kind, wear: g.player.avatar.duty, pos: v && { ...v.pos }, heading: v?.heading, inside: v && g.collision.inside(v.pos.x, v.pos.z, v.pos.y + 0.5) };
    }, kind);
    console.log(kind, id, JSON.stringify(on));
    assert.deepEqual([on.started, on.kind, on.inside], [true, kind, false]);
    await view(`${kind}-${id.replace(/\W/g, '')}`);
    await shot(`${kind}-${id.replace(/\W/g, '')}`, on.pos, 11, 4.5, on.heading + 0.8);
  };
  /** Hráč ve služebním oblečení vedle svého vozu. */
  const beside = async (kind) => {
    await page.evaluate(async kind => {
      const g = window.game, v = kind === 'police' ? g.police.patrolVehicle : g.ambulance.post, h = v.heading;
      for (const side of [2.2, -2.2]) {
        const x = v.pos.x + Math.cos(h) * side, z = v.pos.z - Math.sin(h) * side, y = g.collision.streetAt(x, z).y;
        if (g.collision.resolve(x, z, 0.4, y, 1.8).hit) continue;
        g.player.spawn(x, z);
        g.player.heading = h;
        window.side = side;
        break;
      }
      await g.waitSim(1);
    }, kind);
    const at = await page.evaluate(() => ({ ...window.game.player.pos })), turn = await page.evaluate(kind => {
      const g = window.game, v = kind === 'police' ? g.police.patrolVehicle : g.ambulance.post;
      return v.heading + (window.side > 0 ? 0.7 : -0.7);
    }, kind);
    await shot(`${kind}-u-vozu`, at, 5, 1.7, turn);
  };
  const signOff = async () => {
    const end = await page.evaluate(async () => {
      const g = window.game;
      if (g.vehicles.current) g.vehicles.tryExit();
      g.duty.finish();
      for (let i = 0; i < 20 && g.duty.state; i++) await g.waitSim(0.5);
      g.hud.closeDialog();
      return { over: !g.duty.state, wear: g.player.avatar.duty ?? null, left: !!(g.ambulance.post ?? g.police.patrolVehicle) };
    });
    assert.deepEqual([end.over, end.wear, end.left], [true, null, false]);
  };
  for (const [index, id] of (await sites('ambulance')).entries()) {
    await signOn('ambulance', id);
    if (index) { await signOff(); continue; }
    const call = await page.evaluate(async () => {
      const g = window.game, m = g.ambulance, van = m.post;
      for (let i = 0; i < 20 && !m.onCall; i++) { g.duty.duty.nextCall = 0; await g.waitSim(0.5); }
      const before = { onCall: m.onCall, mission: !!g.missions.current, beacons: van.beacons, to: g.maps.missionPoint?.label };
      g.vehicles.enter(van);
      for (let i = 0; i < 40 && !g.missions.current; i++) await g.waitSim(0.5);
      return { ...before, step: m.state?.step, street: m.state?.street, point: g.maps.missionPoint?.label };
    });
    console.log('výjezd záchranky', JSON.stringify(call));
    assert.deepEqual([call.onCall, call.mission, call.beacons, call.step, call.point], [true, false, true, 'drive', call.street]);
    await page.screenshot({ path: `${dir}/${quality}-ambulance-vyjezd.jpg` });
    // Zrušený výjezd službu ukončí, jakmile hráč vystoupí.
    const ended = await page.evaluate(async () => {
      const g = window.game;
      g.missions.interrupt();
      await g.waitSim(1);
      if (g.vehicles.current) g.vehicles.tryExit();
      for (let i = 0; i < 20 && g.duty.state; i++) await g.waitSim(0.5);
      g.hud.closeDialog();
      return { over: !g.duty.state, van: !!g.ambulance.post, wear: g.player.avatar.duty ?? null };
    });
    assert.deepEqual([ended.over, ended.van, ended.wear], [true, false, null]);
  }
  const closed = !only || only === 'police' ? await page.evaluate(() => window.game.duty.sites.filter(s => Math.hypot(s.drive.x - s.door[0], s.drive.z - s.door[1]) > 60).map(s => s.id)) : [];
  for (const id of picked.length ? [] : closed.slice(0, limit)) {
    await page.evaluate(id => { const g = window.game, s = window.station = g.duty.sites.find(x => x.id === id); g.player.spawn(...s.door); }, id);
    await page.waitForFunction(() => { const [x, z] = window.station.door; return window.game.world.travelReady(x, z, 150); }, null, { timeout: 120000 });
    const r = await page.evaluate(async () => {
      const g = window.game;
      // Zpráva po 9 s zmizí, což načítání okolí překročí: hráč proto ke vchodu přijde znovu.
      const [x, z] = window.station.door;
      g.player.spawn(x + 40, z);
      await g.waitSim(0.3);
      g.player.spawn(x, z);
      await g.waitSim(0.5);
      return { started: g.duty.start(window.station), offer: g.offers.map(o => o.label), text: document.body.innerText.match(/Tady se do služby[^\n]*/)?.[0] };
    });
    console.log('bez služby', id, JSON.stringify(r));
    assert.equal(r.started, false);
    assert.match(r.text ?? '', /Nejbližší stanice, kde to jde: .+, .+m\./);
    assert.ok(r.offer.includes('Navigovat na stanici') && !r.offer.some(l => l.startsWith('Nastoupit')), r.offer.join());
    await page.screenshot({ path: `${dir}/${quality}-bez-sluzby-${id.replace(/\W/g, '')}.jpg` });
  }
  const police = await sites('police');
  assert.ok(!picked.length || only !== 'police' || police.length === picked.length, 'Některá vyjmenovaná služebna chybí');
  for (const [index, id] of police.entries()) {
    await signOn('police', id);
    if (!index) await beside('police');
    await signOff();
  }
  assert.deepEqual(errors, []);
  console.log('Služba bez chyb.');
} finally {
  await browser.close();
}
