// Kontrolní snímky vzhledu pro A/B (main vs. větev): centrum (Staroměstské, Malostranské, Václavské nám.)
// střechy z Petřína a Letné a průlet letadlem (150, 250, 600 m), pevné datum, poledne a jasno.
// Kamera ve výšce je pevná i za pohybu letadla. --only=petrin,letna vybere jednotlivé záběry.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/lod-shots.mjs --out=test-results/lod-shots [--quality=medium]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/lod-shots';
mkdirSync(out, { recursive: true });
// [jméno, lat, lon, yaw, pitch, výška letadla]
const SHOTS = [
  ['old', 50.08745, 14.42095, Math.PI / 2, 0.15, 0],
  ['mala', 50.08830, 14.40430, -1.0, 0.15, 0], // dolní Malostranské nám., pohled na sv. Mikuláše
  ['wenc', 50.08105, 14.42795, Math.PI * 0.8, 0.15, 0],
  ['petrin', 50.0838, 14.3953, 2.14, 0.13, 0],
  ['letna', 50.09393, 14.41625, 0.30, 0.14, 0],
  ['strechy-mala', 50.0872, 14.4033, 2.27, 0.37, 0],
  ['strechy-stare', 50.08760, 14.42280, 1.15, 0.42, 0],
  ['vikyr', 50.088023, 14.419850, 3.5309, 0.46, 0], // dům 27859120, 12 m od vikýře
  ['mansarda', 50.089479, 14.417788, 3.05254, 0.49, 0], // OSM 497894878, 12 m od jižní šikminy
  ['air150', 50.0975, 14.42, Math.PI, 0.35, 150],
  ['air250', 50.0975, 14.42, Math.PI, 0.35, 250],
  ['air600', 50.0975, 14.42, Math.PI, 0.45, 600],
];
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await checkRenderer(page);
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(() => { const g = window.game; g.time.paused = true; g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true); document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
// Počítáme jen první dávku bloků, ne proměnlivý provoz před kamerou.
await page.waitForFunction(() => window.game.buildings.lodGroup.children.length > 0);
await page.evaluate(() => {
  const g = window.game, m = g.buildings.lodGroup.children[0];
  const before = m.onBeforeRender, after = m.onAfterRender;
  let tris, calls;
  m.onBeforeRender = function (...args) { before.apply(this,args); ({ triangles: tris, calls } = g.renderer.info.render); };
  m.onAfterRender = function (...args) { after.apply(this,args); const r = g.renderer.info.render; window.lodSample = [r.calls - calls, r.triangles - tris]; };
});
for (const [name, lat, lon, yaw, pitch, alt] of SHOTS) {
  if (arg('only') && !arg('only').split(',').includes(name)) continue;
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(({ x, z, yaw, pitch, alt }) => {
    const g = window.game; delete g.rig.update;
    if (g.vehicles.current && !alt) { const v = g.vehicles.current; v.airborne = false; v.vel.set(0, 0, 0); g.vehicles.tryExit(); }
    g.player.spawn(x, z, yaw);
    if (alt) {
      const v = g.vehicles.current ?? g.vehicles.vehicles.find((v) => v.kind === 'plane');
      if (!g.vehicles.current) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
      v.pos.set(x, alt, z); v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0;
      v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, yaw); v.heading = yaw;
      g.rig.target.copy(v.pos);
    } else g.rig.target.copy(g.player.pos);
    g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.snap();
  }, { x, z, yaw, pitch, alt });
  await page.waitForFunction(() => { const g = window.game; return !g.world.missingAround(g.player.pos.x, g.player.pos.z).missing && !g.world.lodPending && !g.terrain.uploading; }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(alt ? 2500 : 3500);
  if (alt) await page.evaluate(({ x, z, alt }) => { const v = window.game.vehicles.current; v.pos.set(x, alt, z); v.vel.set(0, 0, 0); }, { x, z, alt });
  // počasí je jinak náhodné: sníh a vlhkost na zemi z počátečního stavu by A/B rozhodily víc než LOD
  await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
  await page.waitForTimeout(400);
  await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
  const eye = ({ old: process.argv.includes('--coverage') ? 2 : 0, vikyr: 20.5, mansarda: 20, petrin: 18, letna: 34, 'strechy-mala': 28, 'strechy-stare': 30 })[name];
  if (eye || alt) await page.evaluate(async ({ x, z, yaw, pitch, eye, alt }) => {
    const g = window.game;
    g.rig.update = () => {
      const y = alt || g.terrain.heightAt(x,z) + eye;
      g.camera.position.set(x,y,z);
      g.camera.lookAt(x + Math.sin(yaw), y - Math.tan(pitch), z + Math.cos(yaw));
    };
    await g.waitSim(0.65);
  }, { x,z,yaw,pitch,eye,alt });
  await page.screenshot({ path: `${out}/${name}.png` });
  const info = await page.evaluate(() => { const r = window.game.renderer.info.render; return { calls: r.calls, tris: r.triangles, lod: window.lodSample }; });
  console.log(`${name}: draw ${info.calls}, tris ${(info.tris / 1000).toFixed(0)}k; LOD1 draw/tris ${info.lod}`);
  // --coverage: jednorázová diagnostika geometrického překryvu. Do kanálu R
  // přičteme 1 za pokrytý pixel každé přední plochy bez Z testu a bez MSAA.
  // Není to hardwarové počítadlo spuštění produkčního fragment shaderu.
  if (process.argv.includes('--coverage')) {
    const sample = await page.evaluate(async () => {
      const T = await import('/node_modules/.vite/deps/three.js');
      const g = window.game, r = g.renderer, b = g.buildings;
      const size = r.getDrawingBufferSize(new T.Vector2());
      const target = new T.WebGLRenderTarget(size.x, size.y, { depthBuffer: false });
      const mat = new T.MeshBasicMaterial({ color: new T.Color(1/255,0,0), fog: false, toneMapped: false,
        depthTest: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending });
      const s = g.scene, bg = s.background, override = s.overrideMaterial, prev = r.getRenderTarget();
      const clear = r.getClearColor(new T.Color()), alpha = r.getClearAlpha(), shadows = r.shadowMap.enabled;
      const hidden = [...s.children.filter(o => o !== b.group && o !== b.lodGroup),
        ...b.group.children.filter(o => !o.name.startsWith('btile:'))].filter(o => o.visible);
      try {
        hidden.forEach(o => o.visible = false);
        s.background = null; s.overrideMaterial = mat; r.shadowMap.enabled = false;
        r.setRenderTarget(target); r.setClearColor(0, 0); r.clear();
        r.render(s, g.camera);
        const pixels = new Uint8Array(size.x * size.y * 4);
        r.readRenderTargetPixels(target, 0, 0, size.x, size.y, pixels);
        let covered = 0, max = 0;
        for (let i = 0; i < pixels.length; i += 4) { covered += pixels[i]; max = Math.max(max, pixels[i]); }
        if (!covered || max === 255) throw Error('Neplatný nebo saturovaný čítač pokrytí.');
        return { pokryti: covered, maximum: max, draw: r.info.render.calls, tris: r.info.render.triangles };
      } finally {
        hidden.forEach(o => o.visible = true);
        s.background = bg; s.overrideMaterial = override; r.shadowMap.enabled = shadows;
        r.setRenderTarget(prev); r.setClearColor(clear, alpha); mat.dispose(); target.dispose();
      }
    });
    console.log(name, 'budovy před Z testem:', sample);
  }
}
// Volitelná sekvence průletu pro kontrolu siluety při přechodu LOD0 → LOD1.
// Kamera přeletí práh dlaždice 0,0; hráč u ní zůstane, aby se netestovalo odnačtení.
if (process.argv.includes('--sweep')) {
  await page.setViewportSize({ width: 800, height: 450 });
  await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    if (v) { v.airborne = false; v.vel.set(0,0,0); g.vehicles.tryExit(); }
    g.player.spawn(100, 100, 0);
    g.settings.fov = 36;
    g.rig.update = () => {
      g.camera.position.set(110, 145, window.sweepZ);
      g.camera.lookAt(110, 20, 90);
    };
    window.sweepZ = -650;
  });
  await page.waitForFunction(() => {
    const w = window.game.world;
    return w.stats.farMs > 0 && !w.lodPending && !w.pendingApply && w.isAreaLoaded(100, 100, 600);
  }, null, { timeout: 90_000 });
  await page.evaluate(async () => {
    const g = window.game;
    await g.waitSim(0.25);
    g.renderer.setAnimationLoop(null);
  });
  const levels = [], coverage = [];
  for (let frame = 0; frame < 32; frame++) {
    const { near, png, comparison, mask } = await page.evaluate(({ z, wasNear, recull }) => {
      const g = window.game;
      window.sweepZ = z;
      // Jeden krok kamery na snímek záznamu. Nečekáme na časovač cullingu:
      // na softwarovém WebGL by každá pozice zbytečně kreslila pět stejných snímků.
      g.cullTimer = recull ? 0 : 1;
      g.frame();
      const png = g.renderer.domElement.toDataURL('image/png').split(',')[1];
      const m = g.buildings.group.children.find(m => m.name.startsWith('btile:0,0:'));
      const mask = m?.geometry.attributes.lodDoor?.array[0];
      if (m?.visible && mask > 0) {
        const b = g.buildings, id = b.lodTiles.find(t => t.key === '0,0').ids[0], batch = b.lodGroup.children[0];
        const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(id));
        if (!batch.getVisibleAt(id) || batch.geometry.attributes.lodDoor.array[range.vertexStart] !== -mask)
          throw Error('LOD0 a LOD1 v pásmu nemají doplňkové pokrytí.');
      }
      let comparison;
      if (mask === undefined && wasNear && m?.visible === false) {
        // Stejná kamera i okamžik. Vrať na jediný kontrolní snímek jen
        // dlaždici 0,0 do LOD0, aby rozdíl nezahrnoval pohyb nebo počasí.
        const b = g.buildings, tile = b.tiles.get('0,0');
        const id = b.lodTiles.find(t => t.key === '0,0').ids[0], batch = b.lodGroup.children[0];
        if (!batch.getVisibleAt(id)) throw Error('V místě přechodu chybí LOD1.');
        batch.setVisibleAt(id, false); tile.meshes.forEach(o => o.visible = true);
        g.renderer.render(g.scene, g.camera);
        comparison = g.renderer.domElement.toDataURL('image/png').split(',')[1];
        batch.setVisibleAt(id, true); tile.meshes.forEach(o => o.visible = false);
      }
      return { near: m?.visible, png, comparison, mask };
    }, { z: -650 - 2*frame, wasNear: levels.at(-1), recull: !process.argv.includes('--check-door') || frame % 5 === 0 });
    if (comparison) {
      writeFileSync(`${out}/hranice-lod0.png`, Buffer.from(comparison, 'base64'));
      writeFileSync(`${out}/hranice-lod1.png`, Buffer.from(png, 'base64'));
    }
    levels.push(near);
    coverage.push(near ? mask : 16);
    writeFileSync(`${out}/prelet-${String(frame).padStart(2,'0')}.png`, Buffer.from(png, 'base64'));
  }
  if (process.argv.includes('--check-door')) {
    const half = coverage.filter(n => n > 0 && n < 16);
    console.log('Pokrytí LOD1 v pásmu (šestnáctiny):', half.join(', '));
    if (new Set(half).size < 6 || coverage.some((n, i) => i && n < coverage[i-1])) errors.push('Chybí postupné prolínání.');
  }
  if (process.argv.includes('--check-door')) {
    // Tentýž produkční shader, dvě přesně překryté plochy: výsledek má být
    // nezávislý na jejich pořadí a bez jediného pixelu pozadí.
    await page.evaluate(async () => {
      const T = await import('/node_modules/.vite/deps/three.js');
      const { addDoor, paintDoor, withDoor } = await import('/src/world/lodDither.ts');
      const r = window.game.renderer, scene = new T.Scene();
      const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      camera.position.z = 2;
      const pair = [0xff0000, 0x0000ff].map(color => {
        const g = new T.PlaneGeometry(2, 2), m = new T.MeshBasicMaterial({ color, toneMapped: false });
        addDoor(g); withDoor(m);
        const mesh = new T.Mesh(g, m);
        scene.add(mesh); return mesh;
      });
      const target = new T.WebGLRenderTarget(4, 4), orig = r.getRenderTarget();
      scene.background = new T.Color(0x00ff00);
      try {
        r.setRenderTarget(target);
        for (const n of [1, 8, 15]) {
          pair.forEach((m, i) => paintDoor(m.geometry, 0, 4, i ? -n : n));
          for (const order of [-1, 1]) {
            pair[0].renderOrder = order;
            r.render(scene, camera);
            const px = new Uint8Array(64); r.readRenderTargetPixels(target, 0, 0, 4, 4, px);
            const pixels = (ch) => px.filter((v, i) => i % 4 === ch && v > 200).length;
            if (pixels(0) !== 16 - n || pixels(2) !== n) throw Error(`Chyba pixelové masky při ${n}/16.`);
          }
        }
      } finally {
        r.setRenderTarget(orig); target.dispose();
        pair.forEach(m => { m.geometry.dispose(); m.material.dispose(); });
      }
    });
  }
  const firstFar = levels.indexOf(false);
  console.log('První snímek LOD1:', firstFar);
  if (firstFar < 1 || levels.some((v, i) => v !== (i < firstFar))) errors.push('Průlet neprošel jednou z LOD0 do LOD1.');
}
if (errors.length) process.exitCode = 1;
if (errors.length) console.log('chyby:\n  ' + errors.join('\n  '));
await browser.close();
