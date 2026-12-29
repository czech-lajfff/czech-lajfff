// Troja: zavření mimo sezonu, půjčení výstroje, start slalomu, jízda na kajaku a dotykový záběr.
// Použití: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/troja-slalom.mjs [--out=adresář] [--raft] [--quality=ultra]
// `--series` = jen snímky záběru po 0,15 s a číslo branky z obou stran: střední 4 zboku, s `--quality=ultra` pak 12 zboku a 6 zepředu v Ultra; ostatní kontroly vynechá.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe, engine, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const raft = process.argv.includes('--raft');
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/troja-slalom';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) });
const page = await context.newPage();
if (engine === 'firefox') await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const base = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
const quality = process.argv.find(a => a.startsWith('--quality='))?.slice(10) ?? 'medium', shotsOnly = process.argv.includes('--series');
base.searchParams.set('quality', shotsOnly ? 'medium' : quality);
// série čte obraz přímo z plátna
if (shotsOnly) await page.addInitScript(() => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, o) { return get.call(this, kind, String(kind).startsWith('webgl') ? { ...o, preserveDrawingBuffer: true } : o); };
});
await page.goto(base.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await waitGameProgress(page, { timeout: 30_000 * T });
await page.evaluate(() => {
  const g = window.game;
  g.time.setDate(2026, 12, 18);
  g.time.seconds = 12 * 3600;
  g.city.weather.force('clear', 48, true);
  g.player.spawn(80.8, -2904.2, 0);
  g.rig.setMode(8, 1.7, false);
  g.rig.target.copy(g.player.pos);
  g.rig.snap();
});
await page.waitForFunction(() => window.game.world.isAreaLoaded(80.8, -2904.2, 450), null, { timeout: 90_000 * T, polling: 250 });
if (!shotsOnly) {
  await page.waitForTimeout(1200);
  if (!await page.locator('#hud-prompt').textContent().then(s => /season|sezonu/i.test(s))) throw new Error('Zavřená nabídka mimo sezonu se nezobrazila.');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.querySelector('#dialog') && !document.querySelector('#dialog').classList.contains('hidden'), null, { timeout: 10_000 * T });
  if (await page.locator('#dialog .opts button').count() !== 1) throw new Error('Mimo sezonu se nabídlo půjčení kajaku.');
  await page.keyboard.press('Escape');
}

await page.evaluate(() => window.game.time.setDate(2026, 5, 15));
await page.waitForFunction(() => window.game.attractions.slalom.inSeason, null, { timeout: 5000 });
await page.waitForTimeout(800);
await page.waitForFunction(() => /kayak|kajak/i.test(document.querySelector('#hud-prompt')?.textContent ?? ''), null, { timeout: 15_000 * T });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => document.querySelector('#dialog') && !document.querySelector('#dialog').classList.contains('hidden'), null, { timeout: 10_000 * T });
const details = await page.locator('#dialog').innerText();
for (const fact of ['300', '410', '12']) if (!details.includes(fact)) throw new Error(`Chybí ověřený údaj v nabídce: ${fact}`);
if (!/3[,.]6/.test(details)) throw new Error('Chybí ověřený spád 3,6 m v nabídce.');
await page.locator('#dialog .opts button').nth(raft ? 1 : 0).click();
await page.waitForFunction(() => window.game.attractions.slalom.state === 'countdown', null, { timeout: 20_000 * T });
await page.waitForFunction(() => window.game.attractions.slalom.state === 'racing', null, { timeout: 20_000 * T });

const startState = await page.evaluate(() => {
  const g = window.game, s = g.attractions.slalom, v = g.vehicles.current;
  return {
    state: s.state, kind: v?.kind, raft: v?.raft, gateCount: s.gateCount, ctx: document.querySelector('#touch')?.dataset.ctx,
    touch: !!document.querySelector('[data-touch="paddle"]') && !document.querySelector('[data-touch="paddle"]').classList.contains('hidden'),
    course: !!g.scene.getObjectByName('troja-slalom-course'),
  };
});
if (startState.state !== 'racing' || startState.kind !== 'kayak' || startState.raft !== raft || startState.gateCount !== 18 || startState.ctx !== 'kayak' || !startState.touch || !startState.course) {
  throw new Error('Kajak, branky, animovaná voda nebo dotykové ovládání nejsou připojené: ' + JSON.stringify(startState));
}

if (raft) {
  const gateCheck = await page.evaluate(() => {
    const s = window.game.attractions.slalom, gate = s.gates[0], poles = s.polePairs[0];
    const span = Math.hypot(poles.a.x - poles.b.x, poles.a.z - poles.b.z);
    const before = { x: gate.x - gate.tx, z: gate.z - gate.tz };
    const after = { x: gate.x + gate.tx * 0.1, z: gate.z + gate.tz * 0.1 };
    s.recordStep(before, after);
    const result = { span, gateIndex: s.gateIndex, penalty: s.penalty };
    s.gateIndex = 0; s.penalty = 0; s.touched.clear();
    return result;
  });
  if (gateCheck.span < 2.4 || gateCheck.gateIndex !== 1 || gateCheck.penalty !== 0)
    throw new Error('Raft neprojede středem své branky bez trestu: ' + JSON.stringify(gateCheck));
}

const button = page.locator('[data-touch="paddle"]');
await button.waitFor({ state: 'visible', timeout: 10_000 * T });
const box = await button.boundingBox();
if (!box) throw new Error('Chybí dotykové tlačítko Pádluj.');
const before = await page.evaluate(() => window.game.vehicles.current.pos.toArray());
const sendTouch = (type) => page.evaluate(({ type, x, y }) => {
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch { /* syntetický ukazatel */ } };
  document.querySelector('[data-touch="paddle"]').dispatchEvent(new PointerEvent(type, {
    pointerId: 31, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y,
    button: 0, buttons: type === 'pointerdown' ? 1 : 0, bubbles: true, cancelable: true,
  }));
}, { type, x: box.x + box.width / 2, y: box.y + box.height / 2 });
await sendTouch('pointerdown');
await waitForSim(page, 1.1, Math.max(30_000, (1.1) * 6000)); // simulovaný čas: pomalé vykreslování by za 1,1 s loď nerozjelo
await sendTouch('pointerup');
const moved = await page.evaluate(before => {
  const v = window.game.vehicles.current;
  return { distance: Math.hypot(v.pos.x - before[0], v.pos.z - before[2]), speed: v.speed };
}, before);
if (moved.distance < 0.35 || moved.speed <= 0) throw new Error('Dotykový záběr nepohnul kajakem: ' + JSON.stringify(moved));
await page.keyboard.down('KeyW');
await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
// Pádlo za jízdy: v každém snímku dlaně na žerdi, list se noří a vynořuje (kajak střídá obě strany), tempo podle skutečnosti.
const handCheck = await page.evaluate(async () => {
  const g = window.game, v = g.vehicles.current, a = g.player.avatar, stroke = v.paddling.stroke, V = g.camera.position;
  const wet = [false, false], entries = [0, 0], from = g.simTime, end = performance.now() + 60_000, first = stroke.cycle;
  let maxHandDistance = 0, maxDepth = 0;
  while (performance.now() < end && g.simTime - from < 5) {
    await new Promise(requestAnimationFrame);
    a.root.updateWorldMatrix(true, true);
    const pose = stroke.pose(), rig = v.paddling.rig();
    stroke.blades(pose).forEach((b, i) => {
      const depth = 0.2 * Math.abs(pose.axis[1]) - b[1], now = depth > 0;
      maxDepth = Math.max(maxDepth, depth);
      if (now && !wet[i]) entries[i]++;
      wet[i] = now;
    });
    for (const side of [0, 1]) maxHandDistance = Math.max(maxHandDistance, a.palmPoint(side).distanceTo(a.root.localToWorld(V.clone().fromArray(rig.grips[side]))));
  }
  const seconds = g.simTime - from;
  return { maxHandDistance, maxDepth, entries, perMinute: (stroke.cycle - first) / seconds * 60, seconds, speed: v.speed };
});
if (handCheck.maxHandDistance > 0.06) throw new Error('Ruce opouštějí žerď pádla: ' + JSON.stringify(handCheck));
if (handCheck.maxDepth < 0.1 || !handCheck.entries[0] || (!raft && !handCheck.entries[1])) throw new Error('List se při záběru nenoří: ' + JSON.stringify(handCheck));
if (handCheck.perMinute > (raft ? 53 : 81) || handCheck.perMinute < (raft ? 20 : 55)) throw new Error('Tempo pádlování neodpovídá skutečnosti: ' + JSON.stringify(handCheck));

// Série záběru: loď na rovném úseku trati, kamera drží u ní a kroky měří simulovaný čas.
const series = async (q) => {
  for (const [name, yaw, count] of q === 'ultra' ? [['bok', Math.PI / 2, 12], ['predek', Math.PI, 6]] : [['bok', Math.PI / 2, 4]]) {
    const { frames, times, real } = await page.evaluate(async ({ yaw, count }) => {
      const g = window.game, v = g.vehicles.current, [x, z, h] = g.attractions.slalom.line.sample(45), frames = [], times = [];
      v.pos.set(x, v.currentAt(x, z, g.simTime).y, z); v.heading = h; v.speed = 1.5;
      window.__rigUpdate ??= g.rig.update;
      g.rig.update = () => {
        const a = v.heading + yaw, d = 4.6;
        g.camera.position.set(v.pos.x - Math.sin(a) * d, v.pos.y + 1.5, v.pos.z - Math.cos(a) * d);
        g.camera.lookAt(v.pos.x, v.pos.y + 0.45, v.pos.z);
      };
      await g.waitSim(1.5);
      for (let i = 0; i < count; i++) {
        await g.waitSim(0.15 - 1e-4);
        times.push(+g.simTime.toFixed(3)); frames.push(g.renderer.domElement.toDataURL('image/jpeg', 0.9));
      }
      g.rig.update = window.__rigUpdate;
      return { frames, times, real: g.settings.quality };
    }, { yaw, count });
    frames.forEach((data, i) => writeFileSync(`${out}/${raft ? 'raft' : 'kajak'}-${q}-${name}-${String(i + 1).padStart(2, '0')}.jpg`, Buffer.from(data.split(',')[1], 'base64')));
    console.log('série', q, name, 'kvalita', real, 'časy', times.join(' '), 'chyby', JSON.stringify(errors));
    if (real !== q) throw new Error(`Série má kvalitu ${real} místo ${q}.`);
  }
  for (const side of [1, -1]) {
    const data = await page.evaluate(async (side) => {
      const g = window.game, gate = g.attractions.slalom.gates[0], y = g.terrain.waterLevelAt(gate.x, gate.z);
      g.rig.update = () => {
        g.camera.position.set(gate.x + gate.tx * side * 3, y + 1.8, gate.z + gate.tz * side * 3);
        g.camera.lookAt(gate.x, y + 1.6, gate.z);
      };
      await g.waitSim(0.3);
      const shot = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
      g.rig.update = window.__rigUpdate;
      return shot;
    }, side);
    writeFileSync(`${out}/branka-${raft ? 'raft' : 'kajak'}-${q}-${side > 0 ? 'po-proudu' : 'proti-proudu'}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
  }
};
if (shotsOnly) {
  await series('medium');
  if (quality === 'ultra') {
    await page.evaluate(async () => { const g = window.game; g.setSettings({ ...g.settings, quality: 'ultra', ultraEffects: true }); await g.view.ready; });
    await page.waitForFunction(() => window.game.view.ultra, null, { timeout: 420_000 });
    await series('ultra');
  }
}
await page.keyboard.up('KeyW');
if (shotsOnly) {
  if (errors.length) throw new Error('Chyby v konzoli:\n' + errors.join('\n'));
  console.log('✓ série záběru', JSON.stringify(handCheck));
  await browser.close();
  process.exit(0);
}
await page.waitForTimeout(500);
const render = await page.evaluate(() => {
  const { calls, triangles } = window.game.renderer.info.render;
  return { calls, triangles };
});
if (render.calls > 150 || render.triangles > 400_000) throw new Error('Rozpočet Troji překročen: ' + JSON.stringify(render));

const paused = await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current, before = v.pos.clone(), sim = g.simTime;
  g.setPaused(true);
  return { x: before.x, z: before.z, sim };
});
await page.waitForTimeout(900);
const pauseCheck = await page.evaluate((before) => {
  const g = window.game, v = g.vehicles.current;
  const distance = Math.hypot(v.pos.x - before.x, v.pos.z - before.z);
  const simTimeDelta = g.simTime - before.sim;
  g.setPaused(false);
  return { distance, simTimeDelta };
}, paused);
if (pauseCheck.distance > 0.005 || pauseCheck.simTimeDelta > 0.005) throw new Error('Pauza posunula kajak v proudu: ' + JSON.stringify(pauseCheck));

await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current;
  v.controlsLocked = true;
  g.rig.follow = false;
  g.rig.yaw = v.heading + Math.PI / 2;
  g.rig.distance = g.rig.targetDistance = 5.2;
  g.rig.pitch = 0.19;
  g.rig.target.set(v.pos.x, v.pos.y + 0.28, v.pos.z); g.rig.snap();
});
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/troja-kajak-bok.png` });

for (const [name, yawOffset, front] of [['troja-kajak-zezadu', 0, false], ['troja-kajak-zepredu', Math.PI - 0.48, true]]) {
  await page.evaluate(({ yawOffset, front }) => {
    const g = window.game, v = g.vehicles.current;
    if (front) {
      const s = g.attractions.slalom, [x, z, h] = s.line.sample(152);
      const y = v.currentAt(x, z, g.simTime).y;
      v.heading = h; v.pos.set(x, y, z);
      v.model.root.position.copy(v.pos); v.model.root.rotation.set(0, h, 0, 'YXZ');
      g.player.pos.copy(v.pos); g.player.heading = h;
      g.player.avatar.root.rotation.set(0, h, 0, 'YXZ');
      g.player.avatar.root.position.set(v.spec.seatX ?? 0, v.spec.seatY, v.spec.seatZ ?? 0)
        .applyEuler(g.player.avatar.root.rotation).add(v.pos);
    }
    g.rig.yaw = v.heading + yawOffset;
    g.rig.pitch = 0.18;
    g.rig.distance = g.rig.targetDistance = 5.4;
    g.rig.target.set(v.pos.x, v.pos.y + 0.28, v.pos.z); g.rig.snap();
  }, { yawOffset, front });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${name}.png` });
}

// Kajak pod zavěšenou brankou, s oběma tyčemi, drátem a číslem v záběru.
await page.evaluate(() => {
  const g = window.game, s = g.attractions.slalom, v = g.vehicles.current, gate = s.gates[0];
  const h = Math.atan2(gate.tx, gate.tz), back = 1.1;
  v.heading = h;
  v.pos.set(gate.x - gate.tx * back, g.terrain.waterLevelAt(gate.x, gate.z) + 0.04, gate.z - gate.tz * back);
  v.model.root.position.copy(v.pos); v.model.root.rotation.set(0, h, 0, 'YXZ');
  g.player.pos.copy(v.pos); g.player.heading = h;
  g.player.avatar.root.rotation.set(0, h, 0, 'YXZ');
  g.player.avatar.root.position.set(v.spec.seatX ?? 0, v.spec.seatY, v.spec.seatZ ?? 0).applyEuler(g.player.avatar.root.rotation).add(v.pos);
  g.rig.yaw = h; g.rig.pitch = 0.16; g.rig.distance = g.rig.targetDistance = 7.0;
  g.rig.target.copy(v.pos); g.rig.target.y += 0.32; g.rig.snap();
});
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/troja-prujezd-brankou.png` });

// Snímky peřeje ze dvou výšek. Kamera je nezávislá na hráči, aby bylo vidět navazující vlny.
await page.evaluate(() => {
  const g = window.game;
  window.__trojaCameraUpdate = g.rig.update;
  g.rig.follow = false;
  g.rig.update = () => {};
  g.camera.fov = 58; g.camera.updateProjectionMatrix();
});
for (const [height, name] of [[2, 'troja-perej-2m'], [30, 'troja-perej-30m']]) {
  await page.evaluate(({ height }) => {
    const g = window.game, s = g.attractions.slalom;
    // Záběr z 2 m míří na vlnový hřeben v jeho skutečné simulační poloze, ne na již odteklé místo.
    const station = Math.min(300, 166 + g.simTime * 0.6);
    const [x, z, h] = s.line.sample(station), nx = -Math.cos(h), nz = Math.sin(h), tx = Math.sin(h), tz = Math.cos(h);
    const y = g.terrain.waterLevelAt(x, z);
    g.camera.position.set(x + nx * 2.4 - tx * (height < 5 ? 4 : 9), y + height, z + nz * 2.4 - tz * (height < 5 ? 4 : 9));
    g.camera.lookAt(x, y + 0.06, z);
  }, { height });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}.png` });
}
await page.evaluate(() => {
  const g = window.game;
  g.rig.update = window.__trojaCameraUpdate;
  delete window.__trojaCameraUpdate;
});

// Čisté ukončení testu bez připsání nedokončeného času.
await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current;
  if (v) { v.controlsLocked = false; v.speed = 0; v.currentAt = undefined; g.vehicles.tryExit(); }
});
await page.waitForTimeout(450);
if (errors.length) throw new Error('Chyby v konzoli:\n' + errors.join('\n'));
console.log('✓ mimo sezonu zavřeno, duben–říjen otevřeno; vybavení, 18 branek a dotykový záběr fungují:', JSON.stringify(moved));
console.log('✓ obě dlaně do 6 cm od žerdi, list se noří a tempo odpovídá:', JSON.stringify(handCheck));
console.log('✓ pauza nemění polohu lodě ani simulační čas proudu:', JSON.stringify(pauseCheck));
console.log(`✓ Troja budget: draw ${render.calls} / 150, tris ${render.triangles} / 400000`);
console.log('✓ bez chyb v konzoli');
await browser.close();
