// Oživlé postavy #243: vlastní hliněný golem a socha sv. Jana Nepomuckého.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('title', '1'); url.searchParams.set('mode', 'god'); url.searchParams.set('lang', 'cs'); url.searchParams.set('quality', 'low');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page, { force: true });
  await clearWeather(page);
  await waitGameProgress(page);
  const open = async () => { await page.keyboard.press('F2'); await page.waitForSelector('#god-panel[open]'); };
  const close = async () => { await page.click('#god-close'); await page.waitForSelector('#god-panel:not([open])', { state: 'attached' }); };
  const shots = process.env.GOD_CHARACTER_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const capture = async (name) => {
    if (shots) await page.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 90 });
  };

  await open();
  assert.match(await page.locator('#god-manifestations').innerText(), /golema|obra/i);
  await page.click('#god-golem');
  await page.waitForFunction(() => window.game.god.characters.golemActive);
  assert.equal(await page.locator('#god-golem').innerText(), 'Odvolat golema');
  await close();
  await page.waitForFunction(() => window.game.god.characters.obstacles.length === 1);
  const initial = await page.evaluate(() => {
    const g = window.game, mesh = g.scene.getObjectByName('god-golem');
    const p = g.god.characters.golemPosition;
    return { position: p, mesh: !!mesh, triangles: mesh.geometry.index ? mesh.geometry.index.count / 3 : mesh.geometry.getAttribute('position').count / 3,
      shadow: mesh.castShadow, rig: mesh.geometry.getAttribute('aGolemRig')?.itemSize, y: p?.[1] };
  });
  assert.ok(initial.mesh && initial.shadow && initial.rig === 4, 'golem je vlastní animovaný hliněný mesh se stínem');
  assert.ok(initial.triangles > 100 && initial.triangles <= 6000, `golem má ${initial.triangles} trojúhelníků`);
  await page.evaluate(() => {
    const g = window.game, p = g.player, h = p.heading;
    p.spawn(p.pos.x + Math.sin(h) * 1.5, p.pos.z + Math.cos(h) * 1.5, h);
  });
  await page.waitForTimeout(1800);
  const moved = await page.evaluate(() => window.game.god.characters.golemPosition);
  assert.ok(initial.position && moved && Math.hypot(moved[0] - initial.position[0], moved[2] - initial.position[2]) > 0.05,
    'golem pomalu následuje hráče');

  // Přesun o 500 m: přivolaná postava se znovu objeví poblíž, ale mimo aktuální záběr kamery.
  await page.evaluate(() => {
    const g = window.game, p = g.player;
    p.spawn(p.pos.x + 500, p.pos.z + 100, p.heading);
    g.rig.target.copy(p.pos); g.rig.snap();
    return { x: p.pos.x, z: p.pos.z };
  });
  await page.waitForFunction(() => {
    const g = window.game, q = g.god.characters.golemPosition, p = g.player.pos;
    return !!q && Math.hypot(q[0] - p.x, q[2] - p.z) < 32;
  }, null, { timeout: 5000 });
  const relocated = await page.evaluate(() => {
    const g = window.game, q = g.god.characters.golemPosition, p = g.player.pos;
    const V3 = g.camera.position.constructor;
    g.camera.updateMatrixWorld(true);
    const ndc = new V3(q[0], q[1] + 2.5, q[2]).project(g.camera);
    return { distance: Math.hypot(q[0] - p.x, q[2] - p.z), visible: ndc.z > -1 && ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1,
      target: [p.x, p.z] };
  });
  assert.ok(relocated.distance < 32, 'po přesunu o 500 m je golem do pěti sekund poblíž hráče');
  assert.equal(relocated.visible, false, 'golem se objeví mimo záběr');

  // V kapesním interiéru i metru postavy stojí na venkovní poloze a neputují k souřadnicím kolem nuly.
  await page.evaluate(() => {
    const g = window.game, p = g.player;
    g.interiors.enter('pub', 'Zkouška', p.pos.x, p.pos.z, 7);
  });
  await page.waitForFunction(() => !!window.game.interiors.scene, null, { timeout: 60000 });
  const frozen = await page.evaluate(() => ({ golem: window.game.god.characters.golemPosition, player: window.game.player.pos.toArray() }));
  await page.waitForTimeout(1200);
  const still = await page.evaluate(() => window.game.god.characters.golemPosition);
  assert.deepEqual(still, frozen.golem, 'golem zůstává stát v interiéru');
  await page.evaluate(() => window.game.interiors.exit());
  // Během zatmívání se panel neotevře, proto počkat, až se hráč zase může pohybovat.
  await page.waitForFunction(() => !window.game.interiors.scene && window.game.canTravel, null, { timeout: 60000 });

  await open(); await page.click('#god-golem'); await close();
  await page.waitForFunction(() => !window.game.god.characters.golemActive && window.game.god.characters.obstacles.length === 0);

  // Hráč stojí na mostovce před sv. Janem, kamera i chodci jsou v načteném okolí.
  const bridge = await page.evaluate(() => {
    const g = window.game, s = g.landmarks.charlesStatues.find((p) => p.id === 1326769332);
    const fx = Math.sin(s.rotY), fz = Math.cos(s.rotY), x = s.x + fx * 8, z = s.z + fz * 8, yaw = s.rotY + Math.PI;
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = -0.02;
    g.rig.targetDistance = g.rig.distance = 12; g.rig.target.copy(g.player.pos); g.rig.snap();
    return { x, z, yaw, y: s.y };
  });
  await page.waitForFunction(({ x, z }) => window.game.world.missingAround(x, z).missing === 0, bridge, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1000);

  // Kamera pro kontrolní snímky: samostatné pohledy zepředu a z boku, nikoli zvětšení obyčejného chodce.
  await open(); await page.click('#god-golem'); await close();
  await page.waitForFunction(() => window.game.god.characters.golemActive);
  if (shots) {
    await page.waitForFunction(() => window.game.people.count >= 6, null, { timeout: 20000 }).catch(() => {});
    const placement = await page.evaluate((bridge) => {
      const g = window.game, a = g.god.characters.golem, s = g.landmarks.charlesStatues.find((p) => p.id === 1326769332);
      const h = s.rotY + Math.PI / 2, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      // Výchozí bod je ověřená mostovka před pomníkem; jdeme podél její osy, ne napříč přes parapet.
      const axisX = Math.cos(s.rotY), axisZ = -Math.sin(s.rotY);
      const anchor = { x: bridge.x + axisX * 15, z: bridge.z + axisZ * 15 };
      // Chodec na volném úseku mostovky poskytne srovnání měřítek bez zakrytí sochou či podstavcem.
      const slots = g.people.slots; let nearest = null, best = Infinity;
      for (let i = 0; i < slots.n; i++) {
        const id = slots.ids[i];
        const d = Math.hypot(slots.x[id] - anchor.x, slots.z[id] - anchor.z);
        if (d < best) { best = d; nearest = [slots.x[id], slots.z[id]]; }
      }
      if (nearest && best < 18) {
        a.x = nearest[0] + rx * 2.2; a.z = nearest[1] + rz * 2.2; a.heading = h;
      } else { a.x = anchor.x; a.z = anchor.z; a.heading = h; }
      a.y = g.collision.groundAt(a.x, a.z, Infinity).y;
      g.god.characters.writeGolem(a, false, 0);
      g.player.spawn(a.x - fx * 2.2 - rx * 1.8, a.z - fz * 2.2 - rz * 1.8, h);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      return { x: a.x, y: a.y, z: a.z, heading: a.heading, pedestrian: nearest, pedestrianDistance: best };
    }, bridge);
    const openCamera = async () => {
      await page.evaluate(() => { window.game.player.avatar.root.visible = false; });
      await open(); await page.click('#god-camera'); await page.waitForSelector('#god-camera-view');
      await page.addStyleTag({ content: '#god-camera-view section,#god-panel-button,#hud,#minimap {visibility:hidden!important}' });
    };
    const closeCamera = async () => {
      await page.locator('#god-camera-close').evaluate((button) => button.click());
      await page.waitForSelector('#god-camera-view', { state: 'detached' });
      await page.evaluate(() => { window.game.player.avatar.root.visible = true; });
    };
    const view = async (pos, target) => page.evaluate(([p, t]) => {
      const camera = window.game.god.camera.view;
      camera.position.set(...p); camera.lookAt(...t); window.game.god.camera.update(0);
    }, [pos, target]);
    await openCamera();
    const actor = placement;
    const center = [actor.x, actor.y + 2.7, actor.z], fwd = [Math.sin(actor.heading), Math.cos(actor.heading)], side = [Math.cos(actor.heading), -Math.sin(actor.heading)];
    const front = [actor.x + fwd[0] * 8, actor.y + 3.1, actor.z + fwd[1] * 8];
    const sideView = [actor.x - side[0] * 8, actor.y + 3.1, actor.z - side[1] * 8];
    await view(front, center); await page.waitForTimeout(300); await capture('golem-zepredu-den');
    await view(sideView, center); await page.waitForTimeout(300); await capture('golem-z-boku-den');
    await page.evaluate(() => window.game.time.setInstant(Date.parse('2024-06-21T23:00:00+02:00')));
    await page.waitForTimeout(1200);
    await view(front, center); await capture('golem-zepredu-noc');
    await view(sideView, center); await capture('golem-z-boku-noc');
    await page.evaluate(() => window.game.time.setInstant(Date.parse('2024-06-21T12:00:00+02:00')));
    await page.waitForTimeout(700);
    const pedestrian = placement.pedestrian ?? [actor.x - side[0] * 2.2, actor.z - side[1] * 2.2];
    const mid = [(pedestrian[0] + actor.x) / 2, (pedestrian[1] + actor.z) / 2];
    await view([mid[0] + fwd[0] * 12, actor.y + 4.0, mid[1] + fwd[1] * 12], [mid[0], actor.y + 2.0, mid[1]]);
    await page.waitForTimeout(300); await capture('golem-u-chodcu');
    await closeCamera();
  }

  // Golem a socha používají vlastní geometrii, ale změny nesmí zvýšit herní rozpočet nad obecné stropy.
  await open(); await page.click('#god-golem'); await close();
  await page.waitForFunction(() => !window.game.god.characters.golemActive);
  await open();
  await page.click('#god-statue');
  await page.waitForFunction(() => window.game.god.characters.statueActive);
  assert.equal(await page.locator('#god-statue').innerText(), 'Vrátit sochu na podstavec');
  await close();
  const samplePath = async (stage) => page.evaluate(async (wanted) => {
    const g = window.game, c = g.god.characters, samples = [];
    const s = g.landmarks.charlesStatues.find((p) => p.id === 1326769332);
    const until = performance.now() + 15000;
    while (performance.now() < until && c.statueActive && (wanted === 'any' || c.statueStage === wanted)) {
      const p = c.statuePosition;
      if (p) {
        const dx = p[0] - s.x, dz = p[2] - s.z, co = Math.cos(s.rotY), si = Math.sin(s.rotY);
        const x = dx * co - dz * si, z = dx * si + dz * co, below = p[1] < s.y + 3 - 1e-4;
        samples.push({ stage: c.statueStage, progress: c.statueProgress, below, inside: Math.abs(x) < 3.6 / 2 && Math.abs(z) < 2 / 2, p });
      }
      await new Promise(requestAnimationFrame);
    }
    return samples;
  }, stage);
  const descentPromise = samplePath('descending');
  if (shots) {
    await page.evaluate(() => {
      window.game.player.avatar.root.visible = false;
      const golem = window.game.scene.getObjectByName('god-golem'); if (golem) golem.visible = false;
    });
    await page.evaluate(() => window.game.god.open());
    await page.waitForSelector('#god-panel[open]');
    await page.click('#god-camera'); await page.waitForSelector('#god-camera-view');
    await page.addStyleTag({ content: '#god-camera-view section,#god-panel-button,#hud,#minimap {visibility:hidden!important}' });
    for (const [progress, name] of [[0.18, 'socha-sestup-1'], [0.59, 'socha-sestup-2'], [0.91, 'socha-sestup-3']]) {
      await page.waitForFunction((min) => window.game.god.characters.statueStage === 'descending' && window.game.god.characters.statueProgress >= min, progress, { timeout: 10000 });
      const v = await page.evaluate((bridge) => {
        const g = window.game, p = g.god.characters.statuePosition, s = g.landmarks.charlesStatues.find((x) => x.id === 1326769332);
        const ax = Math.cos(s.rotY), az = -Math.sin(s.rotY);
        return { camera: [bridge.x + ax * 7, s.y + 5.8, bridge.z + az * 7], target: [p[0], p[1] + 1.4, p[2]] };
      }, bridge);
      await page.evaluate(({ camera, target }) => { const c = window.game.god.camera.view; c.position.set(...camera); c.lookAt(...target); window.game.god.camera.update(0); }, v);
      await capture(name);
    }
    const deckPose = await page.evaluate(() => {
      const p = window.game.god.characters.statuePosition;
      return p ? [p[0], p[1], p[2]] : null;
    });
    if (deckPose) {
      const v = await page.evaluate(() => {
        const g = window.game, p = g.god.characters.statuePosition;
        return { camera: [p[0] + 5, p[1] + 2.5, p[2] + 7], target: [p[0], p[1] + 1.3, p[2]] };
      });
      await page.evaluate(({ camera, target }) => { const c = window.game.god.camera.view; c.position.set(...camera); c.lookAt(...target); window.game.god.camera.update(0); }, v);
      await page.waitForFunction(() => window.game.god.characters.statueStage === 'following', null, { timeout: 10000 });
      await page.waitForTimeout(300); await capture('socha-na-mostovce');
    }
    await page.locator('#god-camera-close').evaluate((button) => button.click()); await page.waitForSelector('#god-camera-view', { state: 'detached' });
    await page.evaluate(() => {
      window.game.player.avatar.root.visible = true;
      const golem = window.game.scene.getObjectByName('god-golem'); if (golem) golem.visible = true;
    });
  }
  const descent = await descentPromise;
  assert.ok(descent.some((p) => p.below), 'během sestupu je socha pod horní hranou podstavce');
  assert.ok(descent.every((p) => !p.below || !p.inside), 'při sestupu není střed podstavce pod sochou');
  await page.waitForFunction(() => window.game.god.characters.statueStage === 'following', null, { timeout: 15000 });

  // V interiéru se nehýbou ani socha, ani golem: město kolem nuly nesmí přesměrovat jejich cíl.
  await page.evaluate(() => {
    const g = window.game, p = g.player;
    g.interiors.enter('pub', 'Zkouška', p.pos.x, p.pos.z, 11);
  });
  await page.waitForFunction(() => !!window.game.interiors.scene, null, { timeout: 60000 });
  const inside = await page.evaluate(() => ({ golem: window.game.god.characters.golemPosition, statue: window.game.god.characters.statuePosition }));
  await page.waitForTimeout(1000);
  const unchanged = await page.evaluate(() => ({ golem: window.game.god.characters.golemPosition, statue: window.game.god.characters.statuePosition }));
  assert.deepEqual(unchanged, inside, 'postavy čekají na venkovní poloze');
  await page.evaluate(() => window.game.interiors.exit());
  // Během zatmívání se panel neotevře, proto počkat, až se hráč zase může pohybovat.
  await page.waitForFunction(() => !window.game.interiors.scene && window.game.canTravel, null, { timeout: 60000 });

  await page.evaluate(() => {
    const g = window.game, p = g.player;
    p.spawn(p.pos.x + 500, p.pos.z + 100, p.heading); g.rig.target.copy(p.pos); g.rig.snap();
    return { x: p.pos.x, z: p.pos.z };
  });
  await page.waitForFunction(() => {
    const g = window.game, q = g.god.characters.statuePosition, p = g.player.pos;
    return !!q && Math.hypot(q[0] - p.x, q[2] - p.z) < 32;
  }, null, { timeout: 5000 });

  await open(); await page.click('#god-statue');
  await page.waitForFunction(() => window.game.god.characters.statueReturning);
  assert.equal(await page.locator('#god-statue').isDisabled(), true);
  await close();
  let ascent = [];
  if (shots) {
    await page.waitForFunction(() => window.game.god.characters.statueStage === 'ascending', null, { timeout: 60000 });
    await page.evaluate(() => {
      const g = window.game, s = g.landmarks.charlesStatues.find((x) => x.id === 1326769332), yaw = s.rotY + Math.PI;
      g.player.spawn(s.x + Math.sin(s.rotY) * 8, s.z + Math.cos(s.rotY) * 8, yaw);
      g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap(); g.player.avatar.root.visible = false;
      const golem = g.scene.getObjectByName('god-golem'); if (golem) golem.visible = false;
    });
    const ascentPromise = samplePath('any');
    await page.evaluate(() => window.game.god.open()); await page.waitForSelector('#god-panel[open]');
    await page.click('#god-camera'); await page.waitForSelector('#god-camera-view');
    await page.addStyleTag({ content: '#god-camera-view section,#god-panel-button,#hud,#minimap {visibility:hidden!important}' });
    const v = await page.evaluate((bridge) => {
      const g = window.game, p = g.god.characters.statuePosition, s = g.landmarks.charlesStatues.find((x) => x.id === 1326769332);
      const ax = Math.cos(s.rotY), az = -Math.sin(s.rotY);
      return { camera: [bridge.x + ax * 7, s.y + 5.8, bridge.z + az * 7], target: [p[0], p[1] + 1.3, p[2]] };
    }, bridge);
    await page.evaluate(({ camera, target }) => { const c = window.game.god.camera.view; c.position.set(...camera); c.lookAt(...target); window.game.god.camera.update(0); }, v);
    await page.waitForFunction(() => window.game.god.characters.statueProgress >= 0.45, null, { timeout: 10000 });
    await capture('socha-navrat');
    await page.locator('#god-camera-close').evaluate((button) => button.click()); await page.waitForSelector('#god-camera-view', { state: 'detached' });
    await page.evaluate(() => {
      window.game.player.avatar.root.visible = true;
      const golem = window.game.scene.getObjectByName('god-golem'); if (golem) golem.visible = true;
    });
    ascent = await ascentPromise;
  } else ascent = await samplePath('any');
  assert.ok(ascent.some((p) => p.below), 'během návratu je socha pod horní hranou');
  assert.ok(ascent.every((p) => !p.below || !p.inside), 'ani při návratu socha neprochází podstavcem');
  await page.waitForFunction(() => !window.game.god.characters.statueActive, null, { timeout: 60000 });
  const restored = await page.evaluate(() => {
    const g = window.game;
    return !g.god.characters.statueActive && g.landmarks.charlesStatueAtPedestal(1326769332);
  });
  assert.equal(restored, true, 'po návratu je na podstavci původní Nepomuk');
  if (shots) {
    await page.evaluate(() => {
      window.game.player.avatar.root.visible = false;
      const golem = window.game.scene.getObjectByName('god-golem'); if (golem) golem.visible = false;
    });
    await page.evaluate(() => window.game.god.open()); await page.waitForSelector('#god-panel[open]');
    await page.click('#god-camera'); await page.waitForSelector('#god-camera-view');
    await page.addStyleTag({ content: '#god-camera-view section,#god-panel-button,#hud,#minimap {visibility:hidden!important}' });
    const v = await page.evaluate((bridge) => {
      const g = window.game, s = g.landmarks.charlesStatues.find((x) => x.id === 1326769332), ax = Math.cos(s.rotY), az = -Math.sin(s.rotY);
      return { camera: [bridge.x + ax * 7, s.y + 5.8, bridge.z + az * 7], target: [s.x, s.y + 2.6, s.z] };
    }, bridge);
    await page.evaluate(({ camera, target }) => { const c = window.game.god.camera.view; c.position.set(...camera); c.lookAt(...target); window.game.god.camera.update(0); }, v);
    await page.waitForTimeout(300); await capture('socha-zpet-na-podstavci');
    await page.locator('#god-camera-close').evaluate((button) => button.click()); await page.waitForSelector('#god-camera-view', { state: 'detached' });
    await page.evaluate(() => {
      window.game.player.avatar.root.visible = true;
      const golem = window.game.scene.getObjectByName('god-golem'); if (golem) golem.visible = true;
    });
  }

  const stats = await page.evaluate(() => {
    const g = window.game, perf = g.telemetry.snapshot();
    return { calls: perf.calls, triangles: perf.triangles, pedestal: g.landmarks.charlesStatueAtPedestal(1326769332) };
  });
  assert.ok(stats.calls <= 150 && stats.triangles <= 400000, `rozpočet ${stats.calls} draw calls / ${stats.triangles} trojúhelníků`);
  assert.equal(stats.pedestal, true);
  if (await page.evaluate(() => window.game.god.characters.golemActive)) {
    await open(); await page.click('#god-golem'); await close();
    await page.waitForFunction(() => !window.game.god.characters.golemActive);
  }
  await page.evaluate(() => window.game.god.characters.restore());
  assert.deepEqual(errors, []);
  console.log(`Golem ${initial.triangles} trojúhelníků, teleport, interiér, sestup, návrat a podstavec: OK (${stats.calls} draw calls / ${stats.triangles} trojúhelníků)`);
} finally { await browser.close(); }
