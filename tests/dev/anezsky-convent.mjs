// Playable pocket visit: opening hours, ticket, cross vaults, paintings, visitors, ray closure and return.
// GAME_URL=http://localhost:5190/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/anezsky-convent.mjs [screenshot directory]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/anezsky-convent';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  const url = gameUrl();
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await waitGameProgress(page, { timeout: 180_000 * T, minFrames: 5 });
  await checkRenderer(page);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (fn, arg, timeout = 40_000 * T) => page.waitForFunction(fn, arg, { timeout });
  assert.equal(await ev(() => window.game.settings.quality), 'medium', 'snímky a rozpočet platí pro střední kvalitu');
  const press = async code => {
    await page.keyboard.down(code);
    await ev(() => window.game.waitSim(.16));
    await page.keyboard.up(code);
  };
  const dialog = page.locator('#dialog:not(.hidden)');
  const primary = dialog.locator('button:not(.secondary)');
  const closeDialog = () => ev(() => window.game.hud.closeDialog());
  const doorPoint = toLocal(50.0922573, 14.4239939);

  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 21); // Monday: the gallery is closed.
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
  });
  await ev(([x, z]) => window.game.player.spawn(x, z, 0), doorPoint);
  await wait(([x, z]) => window.game.world.isAreaLoaded(x, z, 70) && window.game.world.pendingApply === 0, doorPoint, 90_000 * T);
  await wait(() => window.game.places.doors.some(d => d.venue?.name() === 'Anežský klášter'), undefined, 60_000 * T);
  const door = await ev(() => {
    const d = window.game.places.doors.find(q => q.venue?.name() === 'Anežský klášter');
    if (!d) throw new Error('Dveře Anežského kláštera se nenačetly.');
    window.game.player.spawn(d.x, d.z, 0);
    return { x: d.x, z: d.z, type: d.type, free: !!window.game.collision.freeSpot(d.x, d.z, .4, 8) };
  });
  assert.equal(door.type, 'museum', 'the actual OSM gallery POI uses the named attraction entrance');
  assert.ok(door.free, 'the snapped entrance is reachable from outside');

  await wait(() => window.game.offerKeys.e);
  await press('KeyE');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Anežský klášter/);
  assert.match(await dialog.innerText(), /zavřen|Zavřen/i);
  assert.equal(await primary.count(), 0, 'Monday closure does not offer a paid entry');
  await closeDialog();

  await ev(() => {
    window.game.time.setDate(2026, 12, 22); // Tuesday, published regular hours.
    window.game.time.seconds = 12 * 3600;
    window.game.economy.money = 1000;
  });
  await wait(() => window.game.offerKeys.e);
  await press('KeyE');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /10:00.*18:00/s);
  assert.equal(await primary.count(), 1);
  assert.match(await primary.innerText(), /250/);
  await primary.click();
  await wait(() => window.game.interiors.current?.type === 'anezsky' && !window.game.fading);
  assert.equal(await ev(() => window.game.economy.money), 750, 'single full-price entry costs 250 Kč');

  const stats = await ev(() => {
    const g = window.game;
    const scene = g.interiors.scene;
    const meshes = scene.children.filter(o => o.isMesh);
    const paintings = meshes.find(o => o.name === 'anezsky:canvas-paintings');
    const glass = meshes.find(o => o.name === 'anezsky:cloister-and-vitrine-glass');
    const c = g.player.collision;
    return {
      scene: scene.name,
      meshNames: meshes.map(o => o.name),
      geometryTriangles: meshes.filter(o => o.name !== 'people-interior').reduce((n,o) => n + o.geometry.getAttribute('position').count / 3, 0),
      paintingQuads: paintings.geometry.getAttribute('position').count / 6,
      glassVertices: glass.geometry.getAttribute('position').count,
      visitors: g.interiors.crowd?.count ?? 0,
      render: { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles },
      column: c.resolve(6.15, 6, .35, 0),
      tomb: c.resolve(-15.265, -7.6, .35, 0),
      sanctuary: c.resolve(-18.6, 0, .35, 0),
      churchPassage: c.resolve(-11.3, 0, .35, 0),
      galleryPassage: c.resolve(11.3, 0, .35, 0),
      churchWall: c.resolve(-10.7, 4, .35, 0),
      spots: g.interiors.spots.map(s => ({ x: s.x, z: s.z, label: typeof s.label === 'function' ? s.label() : s.label })),
    };
  });
  assert.equal(stats.scene, 'anezsky-convent');
  assert.ok(stats.meshNames.includes('anezsky:architecture-and-original-art'), 'architecture is batched into one static mesh');
  assert.ok(stats.meshNames.includes('anezsky:canvas-paintings'), 'all CanvasTexture panels use one atlas mesh');
  assert.ok(stats.meshNames.includes('anezsky:cloister-and-vitrine-glass'), 'windows and vitrines share one glass mesh');
  assert.equal(stats.paintingQuads, 11, 'eight individual panels and three wings are painted');
  assert.ok(stats.glassVertices > 0, 'low parapet windows and display cases have glass surfaces');
  assert.ok(stats.visitors >= 5, `gallery has several shared-system visitors and a custodian: ${stats.visitors}`);
  assert.ok(stats.geometryTriangles > 0 && stats.geometryTriangles < 150_000, `static scene geometry: ${stats.geometryTriangles} triangles`);
  assert.ok(stats.render.calls <= 60 && stats.render.triangles <= 150_000, `interior render budget: ${stats.render.calls} calls / ${stats.render.triangles} triangles`);
  assert.ok(stats.column.hit, 'cloister column collision is active immediately after entry');
  assert.equal(stats.tomb.hit, false, 'the royal tomb slab lies flush with the floor and is walkable');
  assert.equal(stats.sanctuary.hit, false, 'the church is empty, without an altar');
  assert.equal(stats.churchPassage.hit, false, 'the cloister-to-church doorway remains traversable');
  assert.equal(stats.galleryPassage.hit, false, 'the cloister-to-gallery doorway remains traversable');
  assert.ok(stats.churchWall.hit, 'stone beside the church doorway blocks passage');
  assert.equal(stats.spots.length, 6, 'all route stops and the exit are active');

  // Test 24 horizontal/upward directions from each vaulted field and from the church/gallery cells.
  // Only the open paradise court is intentionally excluded from the closed-room assertion.
  const rayAudit = await ev(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const g = window.game, scene = g.interiors.scene;
    const targets = scene.children.filter(o => o.isMesh && o.name !== 'people-interior');
    const ray = new THREE.Raycaster(); ray.far = 55;
    const directions = [];
    for (let i=0;i<11;i++) { const a=i*Math.PI*2/11; directions.push(new THREE.Vector3(Math.cos(a),0,Math.sin(a))); }
    directions.push(new THREE.Vector3(0,1,0));
    for (let i=0;i<8;i++) { const a=i*Math.PI/4; directions.push(new THREE.Vector3(Math.cos(a)*Math.sqrt(3)/2,.5,Math.sin(a)*Math.sqrt(3)/2)); }
    for (let i=0;i<4;i++) { const a=i*Math.PI/2; directions.push(new THREE.Vector3(Math.cos(a)*.342,.94,Math.sin(a)*.342)); }
    const points=[];
    const ax=[-10.7,-6.15,-2.05,2.05,6.15,10.7], az=[-10,-6,-2,2,6,10];
    for(let ix=0;ix<ax.length-1;ix++) for(let iz=0;iz<az.length-1;iz++) {
      const x=(ax[ix]+ax[ix+1])/2,z=(az[iz]+az[iz+1])/2;
      const court=x>-6.15&&x<6.15&&z>-6&&z<6;
      if(!court) points.push({area:'ambit',x,z});
    }
    for(let i=0;i<6;i++) {
      const z=(-13.7+4.5666667)+(i*4.5666667);
      points.push({area:'kostel',x:-15.265,z});
      points.push({area:'sbirka',x:15.265,z});
    }
    for(const z of [12.2,16.5]) for(const x of [-4.1,0,4.1]) points.push({area:'vstupni-chodba',x,z});
    const misses=[];
    for(const p of points) for(let i=0;i<directions.length;i++) {
      ray.set(new THREE.Vector3(p.x,1.62,p.z),directions[i]);
      if(!ray.intersectObjects(targets,false).length) misses.push(`${p.area}@${p.x.toFixed(1)},${p.z.toFixed(1)} směr ${i}`);
    }
    return {points:points.length,directions:directions.length,misses};
  });
  assert.equal(rayAudit.directions,24);
  assert.deepEqual(rayAudit.misses,[],`enclosed rays escape in: ${rayAudit.misses.join(', ')}`);

  const capture = async (name, camera) => {
    await ev(({ camera }) => {
      const g = window.game;
      g.player.avatar.root.visible = false;
      document.querySelectorAll('#hud, #minimap, #loading, #stream-status').forEach(el => { el.style.visibility = 'hidden'; });
      g.rig.update = () => {
        g.camera.position.set(...camera.position);
        g.camera.lookAt(...camera.target);
      };
    }, { camera });
    await ev(() => window.game.waitSim(.3));
    await page.screenshot({ path: `${out}/${name}.jpg`, quality: 88 });
  };
  // Po zavření hra hráče vyvede ven, proto se uvnitř nastavuje jen hodina z otevírací doby. Světlo počítá hra sama ze Slunce.
  const setLight = async (hour,weather='clear') => {
    const open = await ev(async () => {
      const { anezskyHours } = await import('/src/attractions/anezskySchedule.ts');
      return window.game.outdoors ? null : anezskyHours(window.game.time.today) ?? { open: 0, close: 0 };
    });
    assert.ok(!open || (hour >= open.open && hour < open.close), `v ${hour} h je klášter zavřený a hráč je uvnitř`);
    await ev(async ({hour,weather}) => {
      const g=window.game;
      g.time.seconds=hour*3600;
      g.city.weather.force(weather,48,true);
      await g.waitSim(.1);
    },{hour,weather});
  };
  await setLight(12,'clear');
  const daySky = await ev(() => window.game.interiors.scene.background.getHexString());
  await capture('anezsky-ambit-podelne', { position: [0, 2.25, 16.1], target: [0, 5.1, -5.8] });
  await capture('anezsky-ambit-roh', { position: [8.2, 2.1, 8.2], target: [8.2, 6.0, 8.2] });
  await capture('anezsky-dvur-den', { position: [9.4, 2.4, 0], target: [0, 2.8, 0] });
  await setLight(17.5,'cloudy'); // 22. prosince zapadá Slunce v 16:01, otevřeno je do 18:00
  assert.ok(await ev(() => window.game.city.sun.elevation) < -.1, 'noční snímek má být po soumraku');
  const nightSky = await ev(() => window.game.interiors.scene.background.getHexString());
  assert.notEqual(daySky,nightSky,'court sky responds to both time and cloud cover');
  await capture('anezsky-dvur-noc', { position: [9.4, 2.4, 0], target: [0, 2.8, 0] });
  await setLight(12,'clear');
  await capture('anezsky-kostel-nahrobek', { position: [-15.265, 2.2, -2.6], target: [-15.265, 1.4, -13] });
  await capture('anezsky-kostel-zpet', { position: [-17.3, 3.3, 0], target: [-11.4, 5.5, 0] });
  await capture('anezsky-sbirka-oltarnik', { position: [13.1, 2.1, 5.4], target: [19.1, 3.3, 2.28] });
  await capture('anezsky-sbirka-sochy', { position: [18.0, 2.3, 0], target: [15.15, 2.3, -7.1] });
  await capture('anezsky-sbirka-druha-stena', { position: [12.0, 2.2, 2.5], target: [11.1, 3.5, 6.0] });

  assert.equal(await ev(() => window.game.interiors.current?.type), 'anezsky', 'hráč je po snímcích pořád uvnitř');
  // Each stop is actionable and its notice is translated at the time of display.
  const stopInfo = ['anezh.ambitInfo', 'anezh.churchInfo', 'anezh.galleryInfo', 'anezh.sculptureInfo', 'anezh.lapidaryInfo'];
  for (const [index, stop] of stats.spots.slice(1).entries()) {
    await ev(({ x, z }) => {
      const g = window.game;
      g.hud.closeDialog();
      g.player.pos.set(x, 0, z);
      g.player.sync();
      g.rig.target.copy(g.player.pos);
    }, stop);
    await wait(() => window.game.offerKeys.e);
    const expected = await ev(async key => {
      const { t } = await import('/src/i18n/index.ts');
      return t(key);
    }, stopInfo[index]);
    // oznámení zmizí po 7 s skutečného času: při pomalém kreslení se na něj musí čekat už před stiskem
    const shown = wait(label => [...document.querySelectorAll('#hud-notify .notify')].some(n => n.textContent?.includes(label)), expected, 10_000 * T).catch(async () => {
      const seen = await ev(() => { const g = window.game, p = g.player.pos; return { pos: [p.x, p.z], ui: g.input.uiOpen, keys: g.offerKeys, prompt: document.querySelector('#prompt, #hud-prompt')?.textContent, shown: [...document.querySelectorAll('#hud-notify .notify')].map(n => n.textContent), log: g.hud.notices.list.slice(0, 4) ?? null }; });
      throw new Error(`${stopInfo[index]}: oznámení se neukázalo, čeká se „${expected}“, stav ${JSON.stringify(seen)}`);
    });
    await press('KeyE');
    await shown;
  }

  await ev(() => {
    const g = window.game;
    g.player.pos.set(0, 0, 17.1);
    g.player.sync();
    g.rig.target.copy(g.player.pos);
  });
  await wait(() => window.game.offerKeys.e);
  await press('KeyE');
  await wait(() => window.game.outdoors && !window.game.fading);
  const returned = await ev(({ x, z }) => ({
    distance: Math.hypot(window.game.player.pos.x - x, window.game.player.pos.z - z),
    collision: window.game.player.collision.constructor.name,
  }), door);
  assert.ok(returned.distance < 3, 'exit returns the player to the real outside entrance');
  assert.equal(returned.collision, 'Collision', 'outdoor collision is restored');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`Anežský klášter: vstup, 6 zastavení, 24směrné paprsky (${rayAudit.points} stanovišť), návštěvníci, kolize a návrat OK · ${stats.render.calls} draw calls / ${stats.render.triangles} triangles`);
  await page.close();
} finally {
  await browser.close();
}
