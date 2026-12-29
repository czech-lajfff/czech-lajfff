// Playable rental test for the SUP and rowing boat: season, hourly rate, strokes, falling, reboarding and touch controls.
// Usage: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/paddle-crafts.mjs [--out=directory]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = arg('out') ?? 'test-results/paddle-crafts';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const waitSim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000));
const shot = async (name) => { await waitSim(0.15); await page.screenshot({ path: `${out}/${name}.png` }); };
const helpMatchesDevice = (help, device) => device === 'touch'
  ? /joystick/i.test(help) && !/gamepad|spouště|W\/S|keyboard|kláves/i.test(help)
  : device === 'gamepad'
    ? /stick|páčk|trigger|spouště/i.test(help) && !/joystick|W\/S|keyboard|kláves|dotyk/i.test(help)
    : /W\/S/i.test(help) && !/joystick|gamepad|trigger|spouště|dotyk/i.test(help);
const rowboatViews = async (label, phase) => {
  const views = [
    { angle: 'front', offset: Math.PI, pitch: 0.18, distance: 5.2 },
    { angle: 'side', offset: Math.PI / 2, pitch: 0.16, distance: 5.2 },
    { angle: 'rear', offset: 0, pitch: 0.18, distance: 5.2 },
    { angle: 'top', offset: Math.PI, pitch: 1.15, distance: 5.0 },
  ];
  for (const view of views) {
    await page.evaluate(({ offset, pitch, distance, phase }) => {
      const g = window.game, v = g.vehicles.current;
      g.rig.follow = false;
      g.rig.setMode(distance, 1.15, false);
      g.rig.distance = distance;
      g.rig.yaw = v.heading + offset;
      g.rig.pitch = pitch;
      g.rig.target.copy(g.player.pos); g.rig.snap();
      v.strokePhase = phase; v.strokeActive = true;
    }, { ...view, phase });
    await waitSim(0.025);
    await page.screenshot({ path: `${out}/rowboat-${label}-${view.angle}.png` });
  }
};

let failed = false;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ` · ${detail}` : ''}`);
  if (!ok) failed = true;
};

try {
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, ready: false });
  await waitGameProgress(page, { timeout: 30_000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 7, 15); // Wednesday within the documented summer season
    g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 48, true);
    g.economy.money = 100_000;
  });
  await waitSim(0.5);

  const sitePoints = {
    yellow: toLocal(50.0515, 14.4145),
    slovanka: toLocal(50.0793436, 14.4122267),
  };
  for (const p of Object.values(sitePoints)) {
    await page.evaluate(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { x: p[0], z: p[1] });
    await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 260),
      { x: p[0], z: p[1] }, { timeout: 90_000 * T });
    await waitSim(0.4);
  }

  const fleet = await page.evaluate(() => {
    const g = window.game;
    const sup = g.vehicles.vehicles.find((v) => v.kind === 'paddleboard');
    const row = g.vehicles.vehicles.find((v) => v.kind === 'rowboat');
    if (!sup || !row) return null;
    const waterAt = (v) => g.collision.groundAt(v.pos.x, v.pos.z, -Infinity).water;
    return {
      sup: { site: sup.rentalSite, water: waterAt(sup), position: sup.pos.toArray(), paddles: sup.model.paddles?.length ?? 0 },
      row: { site: row.rentalSite, water: waterAt(row), position: row.pos.toArray(), oars: row.model.oars?.length ?? 0 },
    };
  });
  assert.ok(fleet, 'Půjčované plavidlo nebylo nalezeno.');
  check(fleet.sup.site === 'yellow-baths' && fleet.sup.water && fleet.sup.paddles === 1,
    'SUP je viditelný ve Žlutých lázních a plave na vodě', JSON.stringify(fleet.sup));
  check(fleet.row.site === 'slovanka' && fleet.row.water && fleet.row.oars === 2,
    'Veslice je viditelná u Slovanky a má pár vesel', JSON.stringify(fleet.row));

  const hireAt = async (kind, site, price, seasonText) => {
    await page.evaluate(({ kind }) => {
      const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === kind);
      g.player.spawn(v.pos.x + 0.25, v.pos.z + 0.2, v.heading);
      g.rig.setMode(6, 1.6, false); g.rig.yaw = v.heading + Math.PI + 0.55; g.rig.pitch = 0.2;
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { kind });
    await waitSim(0.15);
    await page.waitForFunction(() => document.getElementById('hud-prompt')?.classList.contains('show'), null, { timeout: 10_000 * T });
    await page.keyboard.press('KeyF');
    await page.waitForFunction(() => window.game.hud.dialogOpen, null, { timeout: 10_000 * T });
    const details = (await page.locator('#dialog').innerText()).replace(/\s+/g, ' ');
    check(details.includes(site) && details.includes(price) && details.includes(seasonText), `Podmínky půjčovny ${site}`, details);
    await page.locator('#dialog .opts button').first().click();
    await page.waitForFunction((kind) => window.game.vehicles.current?.kind === kind, kind, { timeout: 10_000 * T });
    await page.evaluate(() => { window.game.rig.follow = false; });
    return await page.evaluate(() => ({
      money: window.game.economy.money,
      expires: window.game.vehicles.current.rentalUntil,
      now: window.game.time.abs,
      device: window.game.input.controlDevice,
      help: [...document.querySelectorAll('#hud-notify .notify')].map((n) => n.textContent),
    }));
  };

  const afterSupHire = await hireAt('paddleboard', 'Žluté lázně', '250 Kč/h', 'květen–září');
  check(afterSupHire.money === 99_750 && afterSupHire.expires > afterSupHire.now, 'SUP strhne jednu doloženou hodinu', `${afterSupHire.money} Kč`);
  check(afterSupHire.help.length === 1 && afterSupHire.help[0].includes('Paddleboard')
      && helpMatchesDevice(afterSupHire.help[0], afterSupHire.device) && afterSupHire.help[0].split('\n').length <= 2,
    `Nápověda SUP má nejvýš dva řádky pro používané zařízení (${afterSupHire.device})`, JSON.stringify(afterSupHire.help));
  await waitSim(0.35);
  const supControls = await page.evaluate(() => ({
    context: window.game.touch?.root.dataset.ctx,
    stance: !document.querySelector('[data-touch="paddleStance"]')?.classList.contains('hidden'),
    fall: !document.querySelector('[data-touch="paddleFall"]')?.classList.contains('hidden'),
  }));
  check(supControls.context === 'paddleboard' && supControls.stance && supControls.fall,
    'Dotykové ovládání nabízí postoj a pád', JSON.stringify(supControls));
  await page.evaluate(() => document.getElementById('hud-notify')?.replaceChildren());

  const supStart = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    g.rig.setMode(5.5, 1.4, false); g.rig.yaw = v.heading + Math.PI + 0.5; g.rig.pitch = 0.22;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return v.pos.toArray();
  });
  await page.keyboard.down('KeyW');
  await waitSim(1.1);
  const stroke = await page.evaluate(() => {
    const v = window.game.vehicles.current;
    return { phase: v.strokePhase, count: v.strokeCount, speed: v.speed, position: v.pos.toArray() };
  });
  await page.keyboard.up('KeyW');
  check(stroke.phase > 0.2 && stroke.speed > 0.2 && Math.hypot(stroke.position[0] - supStart[0], stroke.position[2] - supStart[2]) > 0.25,
    'Záběr pádla žene prkno po Vltavě', JSON.stringify(stroke));
  await shot('after-sup-stand-and-stroke');

  await page.locator('[data-touch="paddleStance"]').tap();
  await waitSim(0.6);
  const kneeling = await page.evaluate(() => window.game.vehicles.current?.kneeling);
  check(kneeling === true, 'Dotykem se jezdec přesune do kleku');
  await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    g.rig.follow = false; g.rig.yaw = v.heading - Math.PI / 2; g.rig.pitch = 0.24;
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.evaluate(() => document.getElementById('hud-notify')?.replaceChildren());
  await shot('after-sup-kneeling');

  await page.locator('[data-touch="paddleFall"]').tap();
  await waitSim(0.2);
  await page.waitForFunction(() => window.game.player.swimming, null, { timeout: 10_000 * T });
  const fall = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'paddleboard');
    return { mode: g.player.mode, current: g.vehicles.current?.kind ?? null, water: g.collision.groundAt(g.player.pos.x, g.player.pos.z, -Infinity).water,
      swimming: g.player.swimming, retained: g.vehicles.vehicles.includes(v), lease: v.rentalUntil > g.time.abs };
  });
  check(fall.mode === 'foot' && fall.current === null && fall.water && fall.swimming && fall.retained && fall.lease,
    'Pád přepne jezdce do plavání a ponechá prkno i zaplacený pronájem poblíž', JSON.stringify(fall));
  await shot('after-sup-fall');

  const moneyBeforeReboard = await page.evaluate(() => window.game.economy.money);
  await page.evaluate(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'paddleboard');
    g.player.spawn(v.pos.x + 0.2, v.pos.z + 0.15, v.heading);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await waitSim(0.15);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => window.game.hud.dialogOpen, null, { timeout: 10_000 * T });
  await page.locator('#dialog .opts button').first().click();
  await page.waitForFunction(() => window.game.vehicles.current?.kind === 'paddleboard', null, { timeout: 10_000 * T });
  const reboarded = await page.evaluate(() => window.game.economy.money);
  check(reboarded === moneyBeforeReboard, 'Zpětný výstup na prkno v zaplacené hodině je bez další platby');
  await shot('after-sup-reboard');

  await page.evaluate(() => { document.getElementById('hud-notify')?.replaceChildren(); const g = window.game; g.vehicles.current.speed = 0; g.vehicles.tryExit(); });
  const afterRowHire = await hireAt('rowboat', 'Slovanský ostrov', '300 Kč/h', 'duben–říjen');
  check(afterRowHire.money === 99_450 && afterRowHire.expires > afterRowHire.now, 'Veslice strhne jednu doloženou hodinu', `${afterRowHire.money} Kč`);
  await waitSim(0.35);
  await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    if (v?.kind === 'rowboat') { g.rig.follow = false; g.rig.yaw = v.heading - Math.PI / 2; g.rig.pitch = 0.22; g.rig.target.copy(g.player.pos); g.rig.snap(); }
  });
  const rowingHelp = afterRowHire.help;
  check(rowingHelp.length === 1 && rowingHelp[0].includes('Veslice')
      && helpMatchesDevice(rowingHelp[0], afterRowHire.device) && rowingHelp[0].split('\n').length <= 2,
    `Nápověda veslice má nejvýš dva řádky pro používané zařízení (${afterRowHire.device})`, JSON.stringify(rowingHelp));
  await page.evaluate(() => document.getElementById('hud-notify')?.replaceChildren());
  const rowControls = await page.evaluate(() => ({
    context: window.game.touch?.root.dataset.ctx,
    paddle: !document.querySelector('[data-touch="paddle"]')?.classList.contains('hidden'),
    stance: !document.querySelector('[data-touch="paddleStance"]')?.classList.contains('hidden'),
  }));
  check(rowControls.context === 'rowboat' && rowControls.paddle && !rowControls.stance,
    'Dotykové ovládání veslice zobrazuje veslování bez postoje SUP', JSON.stringify(rowControls));
  const rowVisual = await page.evaluate(() => {
    const v = window.game.vehicles.current;
    const hull = v?.model.root.children.find((o) => o.name === 'rowboat-hull');
    return { current: v?.kind === 'rowboat', visible: v?.model.root.visible && hull?.visible,
      triangles: hull?.geometry.index ? hull.geometry.index.count / 3 : (hull?.geometry.attributes.position.count ?? 0) / 3,
      oars: v?.model.oars?.length ?? 0, swimmer: window.game.player.swimming };
  });
  check(rowVisual.current && rowVisual.visible && rowVisual.triangles > 0 && rowVisual.oars === 2 && !rowVisual.swimmer,
    'Veslice s viditelným trupem, vesly a sedícím veslařem', JSON.stringify(rowVisual));
  const rowingPose = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current, avatar = g.player.avatar, hull = v.model.root.children.find((o) => o.name === 'rowboat-hull');
    const root = v.model.root;
    root.updateWorldMatrix(true, true);
    const local = (object) => root.worldToLocal(object.getWorldPosition(object.position.clone()));
    const bounds = hull.geometry.boundingBox ?? (hull.geometry.computeBoundingBox(), hull.geometry.boundingBox);
    const freeboard = root.position.y - v.pos.y;
    const pelvis = local(avatar.bones[0]);
    const feet = [0, 1].map((side) => root.worldToLocal(avatar.footPoint(side)));
    const joints = avatar.bones.map((bone) => local(bone));
    const lower = joints.slice(8, 14);
    return {
      keelY: bounds.min.y + freeboard, gunwaleY: bounds.max.y + freeboard,
      benches: root.children.filter((o) => o.name.startsWith('rowboat-bench')).length,
      brace: root.children.some((o) => o.name === 'rowboat-foot-brace'),
      pelvisGap: Math.hypot(pelvis.x, pelvis.y - 0.39, pelvis.z - 0.14),
      footGaps: feet.map((p) => Math.hypot(p.y - 0.15, p.z + 0.69)),
      jointsBelowHull: joints.some((p) => p.y < bounds.min.y - 0.01),
      lowerJointsAboveGunwale: lower.some((p) => p.y > 0.53 || Math.abs(p.x) > 0.62),
      backToBow: Math.cos(avatar.root.rotation.y - v.heading),
    };
  });
  check(rowingPose.keelY < 0 && rowingPose.gunwaleY >= 0.7 && rowingPose.benches === 2 && rowingPose.brace,
    'Kýl je pod čarou ponoru; trup má zvednuté konce, dvě lavice a opěrku', JSON.stringify(rowingPose));
  check(rowingPose.pelvisGap <= 0.03, 'Pánev dosedá do 3 cm od lavice', `${(rowingPose.pelvisGap * 100).toFixed(1)} cm`);
  check(rowingPose.footGaps.every((gap) => gap <= 0.04), 'Chodidla jsou do 4 cm od opěrky', JSON.stringify(rowingPose.footGaps));
  check(!rowingPose.jointsBelowHull && !rowingPose.lowerJointsAboveGunwale && rowingPose.backToBow < -0.98,
    'Nohy zůstávají uvnitř trupu a veslař sedí zády k přídi', JSON.stringify(rowingPose));

  const photoPosition = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    const water = (x, z) => g.collision.groundAt(x, z, -Infinity).water;
    const clearance = (x, z) => {
      let metres = 0;
      for (let r = 4; r <= 24; r += 4) {
        let allWater = true;
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          if (!water(x + Math.cos(a) * r, z + Math.sin(a) * r)) { allWater = false; break; }
        }
        if (!allWater) break;
        metres = r;
      }
      return metres;
    };
    let best = null;
    for (let r = 0; r <= 56; r += 4) for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12, x = v.pos.x + Math.cos(a) * r, z = v.pos.z + Math.sin(a) * r;
      if (!water(x, z)) continue;
      const margin = clearance(x, z);
      if (!best || margin > best.margin) best = { x, z, margin };
    }
    if (!best) return null;
    const ground = g.collision.groundAt(best.x, best.z, -Infinity);
    v.pos.set(best.x, ground.level, best.z);
    v.model.root.position.copy(v.pos);
    v.model.root.rotation.set(0, v.heading, 0, 'YXZ');
    g.player.pos.copy(v.pos);
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return { ...best, level: ground.level };
  });
  check(photoPosition && photoPosition.margin >= 8, 'Fotopohledy jsou bezpečně nad otevřenou vodou', JSON.stringify(photoPosition));
  await waitSim(0.2);

  await page.keyboard.down('KeyW');
  await page.evaluate(() => { const v = window.game.vehicles.current; v.strokePhase = 0.37; v.strokeActive = true; });
  await waitSim(1.2);
  const rowing = await page.evaluate(() => {
    const v = window.game.vehicles.current;
    return { phase: v.strokePhase, speed: v.speed, oars: v.model.oars.map((o) => o.rotation.y) };
  });
  check(rowing.phase > 0.2 && rowing.speed > 0.2 && rowing.oars.length === 2,
    'Vesla se pohybují v záběru a ženou veslici', JSON.stringify(rowing));
  // celé tempo (asi 2,8 s) po snímcích, bez zásahu do fáze: přechod mezi polohami je plynulý, skok by měřil jen jeho dojezd
  const straightOars = [];
  for (let i = 0; i < 32; i++) {
    await waitSim(0.1);
    straightOars.push(await page.evaluate(() => window.game.vehicles.current.model.oars.map((o) => o.rotation.y)));
  }
  const sweeps = straightOars.map((o) => o[1]);
  check(straightOars.every((o) => o.length === 2 && Math.abs(o[0] + o[1]) < 1e-6) && Math.max(...sweeps) > 0.3 && Math.min(...sweeps) < -0.3,
    'V přímém záběru se obě vesla pohybují souměrně', JSON.stringify(sweeps.map((v) => +v.toFixed(2))));
  await page.evaluate(() => { const v = window.game.vehicles.current; v.strokePhase = 0.37; v.strokeActive = true; });
  await waitSim(0.03);
  const powerBlades = await page.evaluate(() => {
    const v = window.game.vehicles.current, root = v.model.root;
    const freeboard = root.position.y - v.pos.y;
    return v.model.oars.map((o, i) => root.worldToLocal(o.localToWorld(o.position.clone().set(i === 0 ? -1.22 : 1.22, -0.75, 0))).y + freeboard);
  });
  check(powerBlades.every((y) => y < 0), 'Oba listy jsou během záběru ve vodě', JSON.stringify(powerBlades));
  await rowboatViews('zaber', 0.37);
  await page.evaluate(() => { const v = window.game.vehicles.current; v.strokePhase = 0.81; v.strokeActive = true; }); // vesla přecházejí plynule
  await waitSim(0.16);
  const recoveryBlades = await page.evaluate(() => {
    const v = window.game.vehicles.current, root = v.model.root;
    const freeboard = root.position.y - v.pos.y;
    return v.model.oars.map((o, i) => root.worldToLocal(o.localToWorld(o.position.clone().set(i === 0 ? -1.22 : 1.22, -0.75, 0))).y + freeboard);
  });
  check(recoveryBlades.every((y) => y > 0.1), 'Oba listy jsou při návratu nad vodou', JSON.stringify(recoveryBlades));
  await rowboatViews('navrat', 0.86);
  await page.keyboard.down('KeyD');
  await page.evaluate(() => { const v = window.game.vehicles.current; v.strokePhase = 0.25; v.strokeActive = true; });
  await waitSim(0.35); // přejezd vesla do klidu trvá až 0,3 s
  const turnOars = await page.evaluate(() => window.game.vehicles.current.model.oars.map((o) => Math.abs(o.rotation.y)));
  check(turnOars.filter((angle) => angle < 0.2).length === 1 && turnOars.filter((angle) => angle > 0.5).length === 1,
    'Při zatáčení zabírá jen jedno veslo', JSON.stringify(turnOars));
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  const beforeRenewal = await page.evaluate(() => window.game.economy.money);
  await page.evaluate(() => window.game.time.advance(3600));
  await waitSim(0.15);
  const renewal = await page.evaluate(() => ({ money: window.game.economy.money,
    now: window.game.time.abs, until: window.game.vehicles.current?.rentalUntil }));
  check(renewal.money === beforeRenewal - 300 && renewal.until > renewal.now,
    'Po zaplacené hodině se účtuje další hodina jen při pokračování pronájmu', JSON.stringify(renewal));

  const weir = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    const saved = { pos: v.pos.clone(), heading: v.heading, speed: v.speed };
    let crossing = null;
    for (const cut of g.terrain.water.cuts) {
      if (cut.kind !== 'weir') continue;
      for (let i = 0; i + 3 < cut.p.length && !crossing; i += 2) {
        const ax = cut.p[i], az = cut.p[i + 1], bx = cut.p[i + 2], bz = cut.p[i + 3];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const nx = -dz / len, nz = dx / len;
        for (const t of [0.25, 0.5, 0.75]) {
          const mx = ax + dx * t, mz = az + dz * t;
          const a = g.collision.groundAt(mx + nx * 5, mz + nz * 5, -Infinity);
          const b = g.collision.groundAt(mx - nx * 5, mz - nz * 5, -Infinity);
          if (!a.water || !b.water || Math.abs(a.level - b.level) <= 0.3) continue;
          const highIsA = a.level > b.level;
          const start = { x: mx + (highIsA ? nx : -nx) * 3.2, z: mz + (highIsA ? nz : -nz) * 3.2 };
          const target = { x: mx - (highIsA ? nx : -nx) * 5, z: mz - (highIsA ? nz : -nz) * 5 };
          const from = g.collision.groundAt(start.x, start.z, -Infinity);
          if (!from.water || Math.abs(from.level - Math.max(a.level, b.level)) > 0.3) continue;
          crossing = { ...start, heading: Math.atan2(target.x - start.x, target.z - start.z), level: from.level, name: cut.name };
          break;
        }
      }
      if (crossing) break;
    }
    if (!crossing) return { found: false };
    const notices = [], notify = g.hud.notify.bind(g.hud);
    g.hud.notify = (text, kind, ms) => { notices.push(text); notify(text, kind, ms); };
    v.pos.set(crossing.x, crossing.level, crossing.z); v.heading = crossing.heading; v.speed = 1.35;
    v.strokePhase = 0.42; v.strokeActive = true; v.strokeCount = 0;
    g.input.setVirtual('KeyW', 1);
    for (let step = 0; step < 160; step++) g.vehicles.drive(v, 0.05, false);
    g.input.setVirtual('KeyW', 0);
    g.hud.notify = notify;
    const end = g.collision.groundAt(v.pos.x, v.pos.z, -Infinity);
    const result = { found: true, name: crossing.name, startLevel: crossing.level, endLevel: end.level,
      endWater: end.water, note: notices.some((n) => n.includes('Jez')), distance: Math.hypot(v.pos.x - crossing.x, v.pos.z - crossing.z) };
    v.pos.copy(saved.pos); v.heading = saved.heading; v.speed = saved.speed; g.vehicles.place(v);
    return result;
  });
  check(weir.found && weir.endWater && Math.abs(weir.startLevel - weir.endLevel) <= 0.3 && weir.note,
    'Veslice dostane varování a zůstane ve svém úseku před jezem', JSON.stringify(weir));

  const boundary = await page.evaluate(async () => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'paddleboard');
    const { SUP_NORTH_LIMIT_Z } = await import('/src/vehicles/paddleCraftLogic.ts');
    let x = null;
    for (let candidate = -1000; candidate <= -100; candidate += 2)
      if (g.terrain.isWater(candidate, SUP_NORTH_LIMIT_Z + 1)) { x = candidate; break; }
    if (x === null) return { found: false };
    g.vehicles.tryExit();
    g.player.spawn(v.pos.x, v.pos.z, v.heading);
    g.vehicles.enter(v);
    v.pos.set(x, g.terrain.waterLevelAt(x, SUP_NORTH_LIMIT_Z + 0.1), SUP_NORTH_LIMIT_Z + 0.1);
    v.heading = Math.PI; v.speed = 1.2;
    g.input.setVirtual('KeyW', 0);
    g.vehicles.drive(v, 0.1, false);
    return { found: true, z: v.pos.z, limit: SUP_NORTH_LIMIT_Z };
  });
  check(boundary.found && boundary.z >= boundary.limit, 'SUP nepustí do zákázaného úseku u Železničního mostu', JSON.stringify(boundary));
} catch (e) {
  failed = true;
  console.error('✗ výjimka:', e?.stack ?? e);
  await page.screenshot({ path: `${out}/error.png` }).catch(() => {});
}

check(errors.length === 0, errors.length ? 'chyby v konzoli:\n  ' + errors.slice(0, 15).join('\n  ') : 'bez chyb v konzoli');
await browser.close();
process.exit(failed ? 1 : 0);
