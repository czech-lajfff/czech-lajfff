// Rental, snow gate, ski techniques, poles, mapped Ladronka tracks, save and return,
// skis on the drawn path surface with side close-ups in medium and Ultra (SKI_NO_ULTRA=1 skips Ultra,
// SKI_CLOSEUPS=medium,ultra takes only the close-ups and a skier in the groomed Ladronka track, SKI_KIND=footway one path, SKI_KIND=stopa only the groomed track).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/cross-country-skiing';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, locale: 'cs-CZ', hasTouch: true });
  const errors = [], weatherRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(/api\.open-meteo\.com/, route => { weatherRequests.push(route.request().url()); return route.abort(); });
  // série kroku čte obraz přímo z plátna, aby mezi snímky neuběhl čas navíc
  if (process.env.SKI_CLOSEUPS) await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, o) { return get.call(this, kind, String(kind).startsWith('webgl') ? { ...o, preserveDrawingBuffer: true } : o); };
  });
  await fixClock(page, [2026, 1, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('weather', 'climate');
  url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000, timeout: 30_000 * T });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  /** snímek i se skutečnou kvalitou a dosavadními chybami konzole v logu */
  const shot = async (path) => {
    await page.screenshot({ path, type: 'jpeg', quality: 92, timeout: 300_000 });
    console.log('snímek', path, await ev(() => window.game.settings.quality), 'chyby', JSON.stringify(errors));
  };
  const settle = (n = 0.2) => ev(n => window.game.waitSim(n), n);
  const prompt = () => page.locator('#hud-prompt.show').allTextContents();
  /** Změří výšku lyží nad skutečnými trojúhelníky cest a vyfotí je zblízka z boku. */
  const problems = []; // hlásí se najednou, až jsou hotové všechny snímky
  async function closeups(quality) {
    url.searchParams.set('quality', quality);
    await page.goto(url.href);
    await startGame(page, { buttonTimeout: 600_000, timeout: 60_000 * T });
    for (const [kind, x, z, yaw] of [['footway', -1027.4, -2024, -2.5], ['pedestrian', -100.6, -2372, -1.22]].filter(([k]) => !process.env.SKI_KIND || process.env.SKI_KIND === k)) {
      await ev(({ x, z, yaw }) => {
        const g = window.game, w = g.city.weather;
        g.time.setDate(2026, 1, 15); g.time.seconds = 12 * 3600;
        w.force('clear', 48, true); w.snowCover = 0.99; w.wet = 0;
        g.setSettings({ ...g.settings, weather: 'climate' }); // se skutečným počasím bez měření sníh neplatí a běžky se nestáhnou
        g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap();
      }, { x, z, yaw });
      await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 60) && !!window.game.skiing, { x, z }, { timeout: 120_000 * T });
      if (quality === 'ultra') await page.waitForFunction(() => window.game.view.ultra && !!window.game.groundPrints.map, null, { timeout: 600_000 });
      await ev(() => { const g = window.game; g.skiing.load(g.time.abs + 86400); });
      await settle();
      assert.match((await prompt()).join(), /ski|běžk/i, `${quality} ${kind}`);
      await page.keyboard.press('KeyE');
      await settle();
      const result = await ev(async () => {
        const g = window.game, m = g.skiing.motion, roads = g.scene.getObjectByName('roads'), samples = [];
        const surface = (x, z) => {
          // kreslený terén: buňka rozdělená úhlopříčkou (0, 0)–(1, 1)
          const d = g.terrain.data, fx = (x - d.x0) / d.cell, fz = (z - d.z0) / d.cell, ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
          const h = (i, k) => d.heights[(iz + k) * d.nx + ix + i];
          let top = u >= v ? h(0, 0) + (h(1, 0) - h(0, 0)) * u + (h(1, 1) - h(1, 0)) * v : h(0, 0) + (h(0, 1) - h(0, 0)) * v + (h(1, 1) - h(0, 1)) * u;
          const ground = top;
          for (const mesh of roads.children) {
            const b = mesh.geometry.boundingBox;
            if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue;
            const p = mesh.geometry.attributes.position.array, q = mesh.geometry.index.array;
            for (let i = 0; i < q.length; i += 3) {
              const a = q[i] * 3, c = q[i + 1] * 3, d = q[i + 2] * 3;
              const ux = p[c] - p[a], uz = p[c + 2] - p[a + 2], vx = p[d] - p[a], vz = p[d + 2] - p[a + 2], det = ux * vz - uz * vx;
              if (Math.abs(det) < 1e-6) continue;
              const s = ((x - p[a]) * vz - (z - p[a + 2]) * vx) / det, t = (ux * (z - p[a + 2]) - uz * (x - p[a])) / det;
              if (s < 0 || t < 0 || s + t > 1) continue;
              const y = p[a + 1] + s * (p[c + 1] - p[a + 1]) + t * (p[d + 1] - p[a + 1]);
              if (y < ground + 0.35) top = Math.max(top, y);
            }
          }
          return { top, lift: top - ground };
        };
        g.input.setVirtual('KeyW', 1);
        for (let i = 0; i < 12; i++) {
          await g.waitSim(0.2);
          for (const side of ['left', 'right']) {
            const p = g.scene.getObjectByName(`cross-country-ski-${side}`).position, at = surface(p.x, p.z);
            samples.push({ gap: p.y - at.top, lift: at.lift });
          }
        }
        g.input.setVirtual('KeyW', 0); m.speed = 0;
        await g.waitSim(0.2);
        // stojící bota je na své lyži i na kraji cesty, kde je jedna lyže níž; vstoje jsou obě paty dole
        const onSki = ['left', 'right'].map((side, i) => {
          const avatar = g.player.avatar, at = avatar.bones[i ? 13 : 10].getWorldPosition(g.player.pos.clone());
          return at.y - g.scene.getObjectByName(`cross-country-ski-${side}`).position.y - 0.03 - avatar.dims.ankleY * avatar.root.scale.y;
        });
        const gaps = samples.map(s => s.gap);
        return { active: !!m, moved: m.distance, min: Math.min(...gaps), max: Math.max(...gaps), lift: Math.max(...samples.map(s => s.lift)), boots: g.groundPrints.log.walkers.has('player'), onSki };
      });
      console.log(`${quality} ${kind}: ${JSON.stringify(result)}`);
      const check = (ok, what) => { if (!ok) problems.push(`${quality} ${kind}: ${what} ${JSON.stringify(result)}`); };
      check(result.moved > 2, 'does not glide');
      check(result.lift > 0.03, 'the path is not drawn above the terrain');
      check(result.min > 0.005 && result.max < 0.12, 'skis do not rest on the path');
      check(!result.boots, 'boot prints under skis');
      check(result.onSki.every(h => h > -0.03 && h < 0.075), 'boots do not stand on the skis');
      await ev(() => {
        const g = window.game, p = g.player.pos, h = g.skiing.motion.yaw, side = h - Math.PI / 2;
        g.__rigUpdate = g.rig.update;
        g.rig.update = () => {
          const x = p.x + Math.sin(side) * 1.9 - Math.sin(h) * 0.5, z = p.z + Math.cos(side) * 1.9 - Math.cos(h) * 0.5;
          g.camera.position.set(x, Math.max(p.y, g.terrain.heightAt(x, z)) + 0.42, z); g.camera.lookAt(p.x, p.y + 0.18, p.z);
        };
      });
      await settle(0.3);
      await shot(`${out}/zblizka-${kind}-${quality}.jpg`);
      // Dlaň drží madlo: osa hole prochází středem dlaně a madlo je u ní.
      const hold = await ev(() => {
        const g = window.game, a = g.player.avatar;
        a.root.updateMatrixWorld(true);
        return ['left', 'right'].map((name, side) => {
          const pole = g.scene.getObjectByName(`cross-country-pole-${name}`), grip = pole.position.clone();
          pole.updateMatrixWorld(true);
          return pole.localToWorld(grip.set(0, 0.44, 0)).distanceTo(a.palmAt(side, pole.position.clone()));
        });
      });
      check(Math.max(...hold) < 0.02, `hands do not hold the poles ${hold}`);
      await ev(() => {
        const g = window.game, p = g.player.pos, h = g.skiing.motion.yaw;
        g.rig.update = () => { g.camera.position.set(p.x + Math.sin(h + 0.5) * 1.15, p.y + 1.15, p.z + Math.cos(h + 0.5) * 1.15); g.camera.lookAt(p.x + Math.sin(h) * 0.3, p.y + 0.95, p.z + Math.cos(h) * 0.3); };
      });
      await settle(0.3);
      await shot(`${out}/ruce-${kind}-${quality}.jpg`);
      // Bez zatáčení sjede z vyšlapané cesty do sněhu vedle ní a stopa vznikne až tam.
      const beside = await ev(async () => {
        const g = window.game, s = g.skiing, m = s.motion;
        g.rig.update = g.__rigUpdate;
        g.input.setVirtual('KeyW', 1);
        const from = m.distance, kinds = (ring, kind) => { let n = 0; for (let i = 0; i < ring.size; i++) if (ring.data[i * 10 + 5] === kind) n++; return n; };
        for (let i = 0; i < 60 && s.motion && m.distance - from < 14; i++) await g.waitSim(0.25);
        g.input.setVirtual('KeyW', 0);
        return { riding: !!s.motion, distance: m.distance - from, bare: s.bareAt(m.x, m.z), trail: s.trailLength, onPath: s.tracePoints.filter(p => s.bareAt(p.x, p.z)).length,
          grooves: kinds(g.groundPrints.log.tyres, 4), holes: kinds(g.groundPrints.log.boots, 5) };
      });
      console.log(`${quality} ${kind} vedle cesty: ${JSON.stringify(beside)}`);
      check(beside.riding && beside.distance > 6 && !beside.bare && beside.trail > 5 && !beside.onPath, `does not ski on the snow beside the path ${JSON.stringify(beside)}`);
      // v Ultra jsou rýhy a vpichy holí vtlačené do sněhu, jinde zůstává šedý pruh
      check(quality === 'ultra' ? beside.grooves > 20 && beside.holes > 5 : !beside.grooves, `ski grooves in the snow ${JSON.stringify(beside)}`);
      await settle(0.3);
      await shot(`${out}/vedle-cesty-${kind}-${quality}.jpg`);
      await page.keyboard.press('KeyE');
      await settle();
      assert.equal(await ev(() => !!window.game.skiing.motion), false);
    }
  }
  /** Lyžař uprostřed strojem upravené stopy na Ladronce, z boku a zezadu. */
  async function laneShots(quality) {
    const [x, z] = toLocal(50.0739, 14.3653);
    await ev(({ x, z }) => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(2026, 1, 15); g.time.seconds = 12 * 3600;
      w.force('clear', 48, true); w.snowCover = 0.99; w.wet = 0;
      g.setSettings({ ...g.settings, weather: 'climate' });
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { x, z });
    await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 300) && window.game.skiing?.lanes?.length, { x, z }, { timeout: 120_000 * T });
    if (quality === 'ultra') await page.waitForFunction(() => window.game.view.ultra && !!window.game.groundPrints.map, null, { timeout: 600_000 });
    await ev(() => { const g = window.game; g.skiing.load(g.time.abs + 86400); });
    const lane = await ev(({ x, z }) => {
      const g = window.game, far = l => Math.hypot(l.x - x, l.z - z);
      // rovný kus: stopa před lyžařem pokračuje stejným směrem ještě 16 m a dá se po ní jet
      const lanes = g.skiing.lanes, ahead = (l, d) => lanes.some(o => Math.abs(Math.sin(o.yaw - l.yaw)) < 0.05 && Math.hypot(o.x - l.x - Math.sin(l.yaw) * d, o.z - l.z - Math.cos(l.yaw) * d) < o.len / 2 + 0.3);
      const near = lanes.filter(l => [4, 8, 12, 16].every(d => ahead(l, d))).sort((a, b) => far(a) - far(b));
      const l = near.find(l => [0, 2, 4, 6, 8, 10, 12, 14, 16].every(d => g.skiing.canStartAt(l.x + Math.sin(l.yaw) * d, l.z + Math.cos(l.yaw) * d)));
      const about = `úseků ${lanes.length}, rovných ${near.length}, nejbližší ${near[0] && JSON.stringify([near[0].x, near[0].z, far(near[0])].map(Math.round))}`;
      if (!l) throw new Error(`Na Ladronce není odkud nasadit běžky: ${about}`);
      g.player.spawn(l.x, l.z, l.yaw); g.rig.yaw = l.yaw; g.rig.target.copy(g.player.pos); g.rig.snap();
      return { ...l, about };
    }, { x, z });
    console.log(`${quality} stopa: ${lane.about}, vybraný ${lane.x.toFixed(1)}, ${lane.z.toFixed(1)}, směr ${lane.yaw.toFixed(2)}`);
    await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 150) && !window.game.world.pendingApply, lane, { timeout: 120_000 * T });
    await settle();
    await page.keyboard.press('KeyE');
    await settle();
    assert.ok(await ev(l => { const g = window.game, m = g.skiing.motion, p = g.player.pos;
      // hráč se posune s lyžemi, jinak by jízda přemístěním skončila
      if (m) { p.x = m.x = l.x; p.z = m.z = l.z; m.yaw = l.yaw; }
      return !!m; }, lane), 'skis on at the groomed track');
    // Fáze kroku zblízka ze tří stran (z boku osm po 0,1 s, jinak čtyři po 0,2 s), pokaždé ze stejného místa a stejnou kamerou.
    for (const [name, turn] of [['bok', Math.PI / 2], ['zezadu', Math.PI - 0.3], ['zepredu', 0.3]]) {
      const { frames, times, real, track } = await ev(async ({ turn, lane, count, gap }) => {
        const g = window.game, m = g.skiing.motion, p = g.player.pos, frames = [], times = [];
        p.x = m.x = lane.x; p.z = m.z = lane.z; m.yaw = lane.yaw;
        g.input.setVirtual('KeyW', 1);
        g.rig.update = () => { const a = m.yaw + turn; g.camera.position.set(p.x + Math.sin(a) * 2.5, p.y + 1.35, p.z + Math.cos(a) * 2.5); g.camera.lookAt(p.x, p.y + 0.8, p.z); };
        await g.waitSim(1);
        for (let i = 0; i < count; i++) {
          await g.waitSim(gap - 1e-4);
          times.push(+g.simTime.toFixed(3)); frames.push(g.renderer.domElement.toDataURL('image/jpeg', 0.92));
        }
        if (!g.skiing.motion) throw new Error('Jízda na běžkách během série skončila.');
        const track = { rychlost: m.speed, ujeto: Math.hypot(m.x - lane.x, m.z - lane.z), stopy: [] };
        g.scene.traverse(o => { if (o.name.startsWith('ski-groomed') && o.visible) {
          const a = o.geometry.attributes.position; let d = 9, y = 0;
          for (let i = 0; i < a.count; i++) { const q = Math.hypot(a.getX(i) - m.x, a.getZ(i) - m.z); if (q < d) { d = q; y = a.getY(i); } }
          if (d < 9) track.stopy.push([+d.toFixed(2), +(y - g.skiing.surfaceAt(m.x, m.z)).toFixed(3)]);
        } });
        return { frames, times, real: g.settings.quality, track };
      }, { turn, lane, count: name === 'bok' ? 8 : 4, gap: name === 'bok' ? 0.1 : 0.2 });
      frames.forEach((data, i) => writeFileSync(`${out}/krok-${quality}-${name}-${i + 1}.jpg`, Buffer.from(data.split(',')[1], 'base64')));
      console.log('série kroku', name, 'kvalita', real, 'časy', times.join(' '), JSON.stringify(track), 'chyby', JSON.stringify(errors));
      assert.equal(real, quality);
      assert.ok(track.ujeto > 1, `lyžař ve stopě nejede ${JSON.stringify(track)}`);
    }
    for (const [name, turn, dist] of [['bok', Math.PI / 2, 4.2], ['zezadu', Math.PI - 0.35, 4.8]]) {
      const off = await ev(async ({ turn, dist, lane }) => {
        const g = window.game, m = g.skiing.motion, p = g.player.pos;
        g.input.setVirtual('KeyW', 1);
        g.rig.update = () => { const a = m.yaw + turn; g.camera.position.set(p.x + Math.sin(a) * dist, p.y + 1.6, p.z + Math.cos(a) * dist); g.camera.lookAt(p.x, p.y + 0.8, p.z); };
        await g.waitSim(1.2);
        return Math.abs((m.x - lane.x) * Math.cos(lane.yaw) - (m.z - lane.z) * Math.sin(lane.yaw));
      }, { turn, dist, lane });
      await shot(`${out}/ve-stope-${name}-${quality}.jpg`);
      console.log(`${quality} odchylka od středu stopy ${off.toFixed(2)} m`);
    }
    await ev(() => { const g = window.game; g.input.setVirtual('KeyW', 0); delete g.rig.update; });
  }
  if (process.env.SKI_CLOSEUPS) {
    // jen snímky zblízka ve vyjmenovaných kvalitách
    for (const quality of process.env.SKI_CLOSEUPS.split(',')) { await closeups(quality); await laneShots(quality); }
    assert.deepEqual([...problems, ...errors], []);
    console.log('✓ close-ups');
    await browser.close();
    process.exit(0);
  }
  const store = toLocal(50.10038757854885, 14.421546990321465);
  const ladronka = toLocal(50.0739, 14.3653);
  await ev(({ store, ladronka }) => {
    const g = window.game;
    g.setSettings({ ...g.settings, weather: 'climate', language: 'cs' });
    g.time.setDate(2026, 1, 15); g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 48, true); g.city.weather.snowCover = 0; g.city.weather.wet = 0;
    g.player.spawn(store[0], store[1], 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { store, ladronka });
  await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 45), { x: store[0], z: store[1] }, { timeout: 45_000 * T });
  await settle();
  assert.doesNotMatch((await prompt()).join(), /běžk/i, 'without snow no rental or ski prompt');
  assert.equal(await ev(() => window.game.skiing), null, 'the module stays unloaded without snow');

  await ev(() => { window.game.city.weather.snowCover = 0.94; });
  await settle();
  assert.doesNotMatch((await prompt()).join(), /Půjčit si běžky/);
  await ev(() => { window.game.city.weather.snowCover = 0.99; });
  await page.waitForFunction(() => !!window.game.skiing, null, { timeout: 60_000 * T });
  await settle();
  assert.match((await prompt()).join(), /Půjčit si běžky.*270[\s\u00a0]Kč/);
  const money = await ev(() => window.game.economy.money);
  await page.keyboard.press('KeyE');
  await settle();
  assert.equal(await ev(() => window.game.economy.money), money - 270);
  assert.ok(await ev(() => window.game.skiing.rentalExpiry));

  await ev(({ x, z }) => { const g = window.game; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, { x: ladronka[0], z: ladronka[1] });
  await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 400), { x: ladronka[0], z: ladronka[1] }, { timeout: 60_000 * T });
  const start = await ev(({ x, z }) => {
    const g = window.game;
    let best = null, bestLength = 12;
    for (const tile of g.world.tilesNear(x, z, 450)) for (const road of tile.data.roads) {
      if (!['cycleway', 'footway', 'path', 'pedestrian', 'track'].includes(road.t) || road.bridge || road.tunnel) continue;
      for (let i = 2; i < road.p.length; i += 2) {
        const ax = road.p[i - 2], az = road.p[i - 1], bx = road.p[i], bz = road.p[i + 1];
        const length = Math.hypot(bx - ax, bz - az), px = (ax + bx) / 2, pz = (az + bz) / 2;
        if (length <= bestLength || !g.skiing.canStartAt(px, pz)) continue;
        bestLength = length;
        best = { x: px, z: pz, yaw: Math.atan2(bx - ax, bz - az), length };
      }
    }
    return best;
  }, { x: ladronka[0], z: ladronka[1] });
  assert.ok(start, 'find a clear, mapped public Ladronka path');
  console.log(`Ladronka test position: ${start.x.toFixed(1)}, ${start.z.toFixed(1)} (${start.length.toFixed(1)} m path)`);
  await ev(({ x, z, yaw }) => { const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap(); }, start);
  await settle();
  assert.match((await prompt()).join(), /Nasadit běžky.*Ladronka/);
  await page.keyboard.press('KeyE');
  await settle();
  assert.ok(await ev(() => !!window.game.skiing.motion));
  assert.equal(await ev(() => window.game.scene.getObjectByName('cross-country-ski-left').visible), true);
  assert.equal(await ev(() => window.game.scene.getObjectByName('cross-country-pole-left').visible), true);
  const runButton = page.locator('#touch [data-touch=run]');
  await page.waitForFunction(() => document.querySelector('#touch [data-touch=run]')?.textContent === 'Soupaž');
  const dead = () => ev(() => ['jump', 'board'].map(id => document.querySelector(`#touch [data-touch=${id}]`).classList.contains('hidden')));
  assert.deepEqual(await dead(), [true, true], 'jump and board are hidden on skis');

  const classic = await ev(async () => {
    const g = window.game, m = g.skiing.motion, before = [m.x, m.z];
    g.input.setVirtual('KeyW', 1);
    await g.waitSim(2.1);
    return { technique: m.technique, speed: m.speed, d: Math.hypot(m.x - before[0], m.z - before[1]), trail: g.skiing.trailLength };
  });
  assert.equal(classic.technique, 'classic');
  assert.ok(classic.d > 1, JSON.stringify(classic));
  await shot(`${out}/ladronka-klasicky-krok.jpg`);
  await ev(() => window.game.input.setVirtual('KeyW', 0));
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  await settle();
  assert.equal((await runButton.textContent()).trim(), 'Double-pole');
  assert.match((await prompt()).join(), /Step out of the skis/);
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  await settle();

  const downhill = await ev(async () => {
    const g = window.game, m = g.skiing.motion;
    await g.waitSim(0.6);
    return { technique: m.technique, speed: m.speed };
  });
  assert.equal(downhill.technique, 'downhill');

  await runButton.tap();
  const double = await ev(async () => {
    const g = window.game;
    g.input.setVirtual('KeyW', 1);
    await g.waitSim(0.65);
    g.input.setVirtual('KeyW', 0);
    return g.skiing.motion.technique;
  });
  assert.equal(double, 'double');
  // Klávesa D zatáčí doprava: proti směru růstu yaw, stejně jako sáně a prkno.
  const right = await ev(async () => {
    const g = window.game, before = g.skiing.motion.yaw;
    g.input.setVirtual('KeyD', 1); await g.waitSim(0.3); g.input.setVirtual('KeyD', 0);
    const change = g.skiing.motion.yaw - before;
    g.skiing.motion.yaw = before;
    return change;
  });
  assert.ok(right < -0.03, `D turns right (${right})`);
  await runButton.tap();
  // Oblouk pro kontrolu návaznosti stopy.
  await ev(async () => { const g = window.game; g.input.setVirtual('KeyW', 1); await g.waitSim(1.5); g.input.setVirtual('KeyA', 1); await g.waitSim(0.5); g.input.setVirtual('KeyA', 0); await g.waitSim(1.5); g.input.setVirtual('KeyW', 0); });
  await shot(`${out}/ladronka-oblouk.jpg`);
  const beforePlow = await ev(() => window.game.skiing.motion.speed);
  const plow = await ev(async () => {
    const g = window.game;
    g.input.setVirtual('KeyS', 1);
    await g.waitSim(1.0);
    const result = { technique: g.skiing.motion.technique, speed: g.skiing.motion.speed };
    g.input.setVirtual('KeyS', 0);
    return result;
  });
  assert.equal(plow.technique, 'plow');
  assert.ok(plow.speed < beforePlow, JSON.stringify({ beforePlow, plow }));

  const tracks = await ev(() => {
    const g = window.game, names = [];
    g.scene.traverse(o => { if (o.name.startsWith('ski-groomed-ladronka:') && o.visible) names.push(o.name); });
    return { player: g.scene.getObjectByName('ski-trail-player').visible, groomed: names.length };
  });
  assert.ok(tracks.player, JSON.stringify(tracks));
  assert.ok(tracks.groomed > 0, JSON.stringify(tracks));
  const skiBudget = await ev(() => {
    const g = window.game, r = g.renderer, shadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false; r.info.autoReset = true; r.render(g.scene, g.camera);
    const result = { calls: r.info.render.calls, triangles: r.info.render.triangles };
    r.shadowMap.autoUpdate = shadow;
    return result;
  });
  assert.ok(skiBudget.calls <= 150 && skiBudget.triangles <= 400_000, JSON.stringify(skiBudget));
  console.log(`aktivní běžkování: ${skiBudget.calls} draw calls, ${skiBudget.triangles} trojúhelníků`);
  await shot(`${out}/ladronka-pluh-a-stopa.jpg`);
  assert.equal(await ev(() => window.game.save()), true);
  const savedUntil = await ev(() => window.game.constructor.loadSave().skiRental.until);
  assert.equal(savedUntil, await ev(() => window.game.skiing.rentalExpiry));

  await page.reload();
  await startGame(page, { buttonTimeout: 180_000, timeout: 30_000 * T });
  await page.waitForFunction(() => !!window.game.skiing, null, { timeout: 60_000 * T });
  await settle();
  assert.equal(await ev(() => window.game.skiing.rentalExpiry), savedUntil, 'one-day rental survives save/load');
  assert.equal(await ev(() => window.game.skiing.motion), null, 'ski motion is restored on foot, not mid-stride');
  assert.equal(await ev(() => window.game.economy.money), money - 270, 'loading the rented kit does not charge a second time');
  assert.match((await prompt()).join(), /Nasadit běžky/);

  await page.keyboard.press('KeyE');
  await settle();
  assert.ok(await ev(() => !!window.game.skiing.motion));
  await page.keyboard.press('KeyE');
  await settle();
  assert.equal(await ev(() => !!window.game.skiing.motion), false);
  assert.deepEqual(await ev(() => ['jump', 'board'].map(id => document.querySelector(`#touch [data-touch=${id}]`).classList.contains('hidden'))), [false, false]);
  assert.equal(await ev(() => window.game.scene.getObjectByName('cross-country-pole-left').visible), false);

  // The mapped trails and equipment vanish from use when the snow falls below the documented threshold.
  await ev(() => { window.game.city.weather.snowCover = 0.9; });
  await settle();
  assert.doesNotMatch((await prompt()).join(), /Nasadit běžky/);
  assert.equal(await ev(() => window.game.scene.getObjectByName('ski-trail-player').visible), false);
  const walk = await ev(async () => {
    const g = window.game, p = g.player.pos.clone();
    g.input.setVirtual('KeyW', 1); await g.waitSim(1); g.input.setVirtual('KeyW', 0);
    return p.distanceTo(g.player.pos);
  });
  assert.ok(walk > 0.8, `ordinary walking remains active without skiable snow (${walk.toFixed(2)} m)`);

  await ev(({ start }) => {
    const g = window.game;
    g.player.spawn(start.x, start.z, start.yaw); g.rig.target.copy(g.player.pos); g.rig.snap();
    g.city.weather.snowCover = 0.99;
    g.time.seconds += 24 * 3600;
  }, { start });
  await settle();
  assert.ok(await ev(() => window.game.skiing.rentalExpiry), 'the expired rental remains due until returned');
  assert.doesNotMatch((await prompt()).join(), /Nasadit běžky/);
  await ev(({ store }) => { const g = window.game; g.player.spawn(store[0], store[1], 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, { store });
  await settle();
  assert.match((await prompt()).join(), /Vrátit běžky do půjčovny/);
  await page.keyboard.press('KeyE');
  await settle();
  assert.equal(await ev(() => window.game.skiing.rentalExpiry), null);

  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  await ev(() => { window.game.city.weather.snowCover = 0.99; });
  await settle();
  assert.match((await prompt()).join(), /Rent cross-country skis and poles/);

  // Kde se kreslený terén liší od plynulé výšky o víc než 0,3 m, jízda nesmí skončit sama (cyklostezka ve Stromovce).
  const hump = { x: -1051.5, z: -2233.8, yaw: Math.atan2(-3.3, -12.7) };
  await ev(({ x, z, yaw }) => { const g = window.game; g.city.weather.snowCover = 0.99; g.skiing.load(g.time.abs + 86400); g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap(); }, hump);
  await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 60) && !window.game.world.pendingApply, hump, { timeout: 120_000 * T });
  await settle();
  await page.keyboard.press('KeyE');
  await settle();
  const ride = await ev(async () => {
    const g = window.game, m = g.skiing.motion;
    if (!m) return { mounted: false };
    let gap = 0;
    g.input.setVirtual('KeyW', 1);
    for (let i = 0; i < 100 && g.skiing.motion && m.distance < 16; i++) { await g.waitSim(0.1); gap = Math.max(gap, Math.abs(g.terrain.heightAt(m.x, m.z) - g.terrain.drawnHeightAt(m.x, m.z))); }
    g.input.setVirtual('KeyW', 0);
    return { mounted: true, riding: !!g.skiing.motion, distance: m.distance, gap };
  });
  console.log(`rozdíl terénů: ${JSON.stringify(ride)}`);
  assert.ok(ride.mounted && ride.gap > 0.3, `the route crosses the height gap ${JSON.stringify(ride)}`);
  assert.ok(ride.riding && ride.distance > 13, `skis stay on across the height gap ${JSON.stringify(ride)}`);
  // Přemístění hráče jízdu dál ukončí.
  assert.equal(await ev(async () => { const g = window.game; g.player.pos.y += 1; await g.waitSim(0.2); return !!g.skiing.motion; }), false, 'moving the player ends skiing');

  // Lyže leží na kreslené ploše cesty (footway i pedestrian), ve střední kvalitě i v Ultra; v Ultra po nich nezůstanou otisky bot.
  await closeups('medium');
  if (!process.env.SKI_NO_ULTRA) await closeups('ultra');
  assert.deepEqual(problems, []);
  assert.deepEqual(weatherRequests, []);
  assert.deepEqual(errors, []);
  console.log('✓ skis on the drawn path surface, 10 cm snow gate, one-day rental, classic stride, double pole, downhill glide, snowplow, mapped tracks, save, return, English strings and ordinary walking without snow; no network or console errors');
} finally {
  await browser.close();
}
