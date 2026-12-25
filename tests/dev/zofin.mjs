// Exteriér: skutečná dávka, kolizní líc, pochůzná terasa, původní stromy a fotopas.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 3, 19);
    g.time.seconds = 10.5 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, toLocal(50.07903, 14.41399));
  await page.waitForFunction(() => window.game.landmarks.sites.some(s => s.name === 'Palác Žofín' && s.placed)
    && window.game.world.pendingApply === 0, null, { timeout: 60_000 * T });
  const state = await page.evaluate(async () => {
    const { STAIRS, TERRACE, ZOFIN, zofinLocal, zofinWorld } = await import('/src/world/zofinLayout.ts');
    const g = window.game, col = g.collision, lm = g.landmarks;
    const origin = lm.towerOrigin(ZOFIN.key);
    const [tx, tz] = zofinWorld(0, 20), [sx, sz] = zofinWorld(0, TERRACE.front + 0.15);
    const terr = col.groundAt(tx, tz).y, foot = col.groundAt(sx, sz).y;
    const ray = zofinWorld(17.50, 0), wall = col.resolve(...ray, 0.32, origin + 1).hit;
    const gardenWall = col.resolve(sx, sz, 0.3, foot).hit;
    const railWall = col.resolve(sx, sz, 0.3, terr).hit;
    // Fyzika hráče na obou krátkých ramenech z terasy k dveřím (interiér není modelovaný).
    const p = g.player, photoPos = p.pos.clone();
    const walked = STAIRS.centers.map((x) => {
      p.spawn(...zofinWorld(x, STAIRS.end + 1));
      g.input.setVirtual('KeyW', 1);
      try {
        for (let i = 0; i < 180 && zofinLocal(p.pos.x, p.pos.z)[1] > TERRACE.back + 0.42; i++) p.update(1 / 60, Math.PI - ZOFIN.a);
      } finally { g.input.setVirtual('KeyW', 0); }
      return { y: p.pos.y, local: zofinLocal(p.pos.x, p.pos.z) };
    });
    const [px, pz] = zofinWorld(-4.18, -26.28), [ox, oz] = zofinWorld(-2.44, -26.28);
    const portico = [col.resolve(px + 0.1, pz, 0.28, origin).hit, col.resolve(ox, oz, 0.28, origin).hit];

    // Plné stavební obrysy (kolizní data, před dávkováním); protínání kmenů a duplicity v okolí.
    const { TowerKit, TOWER_MODELS } = await import('/src/world/towerModels.ts');
    const { pointInRing } = await import('/src/core/util.ts');
    const k = new TowerKit();
    TOWER_MODELS.zofin(k);
    const stems = [];
    for (const tile of g.treeTiles.values()) {
      const a = tile.children[0].instanceMatrix.array;
      for (let i = 0; i < a.length; i += 16) {
        const [u, v] = zofinLocal(a[i + 12], a[i + 14]);
        if (Math.abs(u) < 44 && Math.abs(v) < 44) stems.push([u, v]);
      }
    }
    const blocked = stems.filter(([u, v]) => k.walls.some(w => pointInRing(u, v, w.p))
      || (v >= TERRACE.back && v <= TERRACE.front && u >= TERRACE.left && u <= TERRACE.right));
    const duplicates = stems.filter(([u, v], i) => stems.slice(0, i).some(([x, z]) => Math.hypot(u - x, v - z) < 0.05));
    for (const m of k.group.children) m.geometry.dispose();

    const e = lm.batches.withLod.find(entry => {
      const p = entry.matrix.elements;
      return Math.hypot(p[12] - ZOFIN.c[0], p[14] - ZOFIN.c[1]) < 0.1;
    });
    // Mířit z nábřeží na palác, ne na nedaleký bod půjčovny.
    p.spawn(photoPos.x, photoPos.z);
    g.camera.position.set(photoPos.x, 10.1, photoPos.z);
    g.camera.lookAt(ZOFIN.c[0], origin + 12, ZOFIN.c[1]);
    g.camera.updateMatrixWorld(true);
    g.photo.shoot();
    return { wall, terr, foot, gardenWall, railWall, walked, portico, stems: stems.length, blocked, duplicates, levels: e.levels, slots: e.slots.length,
      hidden: !!e.hidden, proxy: lm.farProxies.has(ZOFIN.key), photo: g.photo.taken.has(ZOFIN.key) };
  });
  assert.equal(state.levels, 3);
  assert.equal(state.slots, 1, 'všechny barvy patří do jedné dávky v každém LOD');
  assert.equal(state.proxy, false);
  assert.equal(state.hidden, false, 'z protějšího nábřeží je palác vidět');
  assert(state.wall, 'obvodová stěna má kolizi');
  assert(state.terr - state.foot > 3.5 && state.terr - state.foot < 5, JSON.stringify(state));
  assert(state.gardenWall && state.railWall, 'ze zahrady nepřístupný sokl, na terase pevná balustráda');
  for (const w of state.walked) assert(w.y - state.terr > 0.45, JSON.stringify(w));
  assert.deepEqual(state.portico, [true, false], 'pilíř překáží, ale otvor pod portikem je průchozí');
  for (const [label, lat, lon] of [
    ['Masarykovo nábřeží', 50.07903, 14.41399],
    ['Národní u divadla (chodník u řeky)', 50.08123, 14.41300],
    ['Karlův most', 50.08648, 14.41135],
    ['Jiráskův most', 50.07540, 14.40966],
  ]) {
    const view = await page.evaluate(async ([x, z]) => {
      const { ZOFIN } = await import('/src/world/zofinLayout.ts');
      const g = window.game, lm = g.landmarks, r = g.renderer;
      const e = lm.batches.withLod.find(({ matrix: { elements: p } }) => Math.hypot(p[12] - ZOFIN.c[0], p[14] - ZOFIN.c[1]) < 0.1);
      const old = r.shadowMap.autoUpdate;
      try {
        // Začít ve stavu po příchodu z dálky; test nesmí projít díky setrvačnosti hystereze.
        lm.batches.setVisible(e, false);
        g.camera.position.set(x, g.collision.groundAt(x, z).y + 1.7, z);
        g.camera.lookAt(ZOFIN.c[0], lm.towerOrigin(ZOFIN.key) + 10, ZOFIN.c[1]);
        lm.updateLod(g.camera.position, g.lodBase);
        r.shadowMap.autoUpdate = false;
        // Samotný počet trojúhelníků nestačí: palác může zakrývat nábřeží, strom nebo dům.
        const gl = r.getContext(), w = 160, h = 100;
        const x0 = (gl.drawingBufferWidth - w) >> 1, y0 = (gl.drawingBufferHeight - h) >> 1;
        const read = () => {
          r.render(g.scene, g.camera);
          const pixels = new Uint8Array(w * h * 4);
          gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return pixels;
        };
        const on = read(), shown = r.info.render.triangles, hidden = !!e.hidden;
        lm.batches.setVisible(e, false);
        const off = read();
        let pixels = 0;
        for (let i = 0; i < on.length; i += 4) {
          if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 25) pixels++;
        }
        return { hidden, tris: shown - r.info.render.triangles, pixels };
      } finally {
        r.shadowMap.autoUpdate = old;
        lm.batches.setVisible(e, true);
      }
    }, toLocal(lat, lon));
    assert(!view.hidden && view.tris > 0 && view.pixels > 10, `Žofín se vykreslí z pohledu ${label}: ${JSON.stringify(view)}`);
  }
  assert(state.stems > 0, 'na ostrově zůstaly stromy');
  assert.deepEqual(state.blocked, [], 'kmeny neprorůstají modelem');
  assert.deepEqual(state.duplicates, [], 'žádné zdvojené stromy');
  assert(state.photo, 'snímek se zapíše do fotopasu');
  // Přímé A/B: ve stejném snímku vypnout jen Žofín, nepočítat kolísající provoz ani postavy.
  for (const [lat, lon] of [[50.08745, 14.42095], [50.08830, 14.40430], [50.08105, 14.42795]]) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.pitch = 0.2;
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, toLocal(lat, lon));
    await page.waitForFunction(() => {
      const { world, player } = window.game;
      return world.isAreaLoaded(player.pos.x, player.pos.z, 450) && world.pendingApply === 0;
    });
    const extra = await page.evaluate(async () => {
      const { ZOFIN } = await import('/src/world/zofinLayout.ts');
      const g = window.game, batches = g.landmarks.batches, r = g.renderer;
      const e = batches.withLod.find(({ matrix: { elements: p } }) => Math.hypot(p[12] - ZOFIN.c[0], p[14] - ZOFIN.c[1]) < 0.1);
      const auto = r.shadowMap.autoUpdate;
      let extra = 0;
      const render = (on) => {
        batches.setVisible(e, on);
        r.render(g.scene, g.camera);
        return r.info.render.calls;
      };
      for (let i = 0; i < 12; i++) {
        g.rig.yaw = Math.PI * i / 6;
        g.rig.snap();
        g.rig.update(0);
        g.landmarks.updateLod(g.camera.position, g.lodBase);
        if (!e.hidden) {
          r.shadowMap.autoUpdate = false;
          extra = Math.max(extra, render(true) - render(false));
          batches.setVisible(e, true);
          r.shadowMap.autoUpdate = auto;
        }
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      return extra;
    });
    assert.equal(extra, 0, `Žofín nepřidává nový draw call v centru (${lat}, ${lon})`);
  }
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log(`✓ Žofín: 3 LOD, jedna dávka, kolize a terasa, fotopas, ${state.stems} okolních stromů bez překryvu`);
} finally { await b.close(); }
