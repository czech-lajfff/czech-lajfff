// Kamery Z12–Z14 z docs/visuals/audit-noc.md (#415), 15. ledna ve 13 h, jasno.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/zimni-koruny-parku.mjs [výstupní složka] [--reference]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { pos } from './lib/fixed-views.mjs';

const views = [
  ['z12-petrin', 50.08335, 14.40145, 50.0875, 14.3985],
  ['z13-stromovka', 50.10575, 14.4182, 50.1067, 14.4165],
  ['z14-kampa', 50.08425, 14.4081, 50.083, 14.40835],
];
const date = [2027, 1, 15], out = pos[0] ?? 'test-results/zimni-koruny-parku';
const reference = process.argv.includes('--reference');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, date);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('title', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 24, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
  }, date);
  for (const [name, lat, lon, targetLat, targetLon] of views) {
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(targetLat, targetLon);
    await page.evaluate(([x, z, tx, tz]) => {
      const g = window.game;
      g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
      g.rig.update = () => {
        const y = g.collision.groundAt(x, z).y + 1.65;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, y + Math.hypot(tx - x, tz - z) * 0.05, tz);
      };
    }, [x, z, tx, tz]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.stats.farMs > 0 && g.world.isAreaLoaded(p.x, p.z, 450) &&
        g.world.lodPending === 0 && g.world.pendingApply === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    for (const snow of [0, 1]) {
      await page.evaluate(async snow => {
        const g = window.game, w = g.city.weather;
        w.snowCover = snow; w.wet = 0;
        await g.waitSim(0.6);
        if (w.kind !== 'clear' || Math.abs(w.snowCover - snow) > 0.001 || g.time.format() !== '13:00')
          throw new Error('Změnil se čas nebo nastavení sněhu.');
        if (!g.treeRings.rings.some(m => m.visible && m.count)) throw new Error('Okolní stromy nejsou v prstencích.');
      }, snow);
      await page.screenshot({ path: `${out}/${name}-${snow}.jpg`, type: 'jpeg', quality: 90 });
      console.log(name, 'pokrývka', snow);
    }
  }

  // Izolovaný vzorek skutečného materiálu a prstenců. Kamera projde práh 70 m i prolínání s dlaždicí;
  // při porovnání 0/1 stojí stejně a světlo se nemění. Nezasahuje do osazení mapy.
  const stats = await page.evaluate(async () => {
    const [THREE, trees, { surfaceUniforms }, { TREE_KINDS }, { dayOfYear }, { lampUniforms }] = await Promise.all([
      import('/node_modules/.vite/deps/three.js').catch(() => import('/node_modules/three/build/three.module.js')),
      import('/src/world/trees.ts'), import('/src/world/surfaceWeather.ts'), import('/src/world/treeKinds.ts'), import('/src/world/seasons.ts'), import('/src/world/lampLight.ts'),
    ]);
    const g = window.game, r = g.renderer, scene = new THREE.Scene();
    trees.setTreeSeason(dayOfYear(g.time.date));
    scene.background = new THREE.Color(1, 0, 1);
    const ambient = new THREE.AmbientLight(0xffffff, Math.PI);
    scene.add(ambient);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 500);
    const target = new THREE.WebGLRenderTarget(256, 256);
    const rings = new trees.TreeRings(), tiles = new THREE.Group();
    scene.add(tiles, rings.group);
    const pixels = () => {
      const a = new Uint8Array(256 * 256 * 4);
      r.setRenderTarget(target); r.render(scene, camera);
      r.readRenderTargetPixels(target, 0, 0, 256, 256, a);
      return a;
    };
    const results = [];
    const old = r.getRenderTarget(), oldSnow = surfaceUniforms.uSnowTop.value;
    const wind = surfaceUniforms.uWindVec.value.clone();
    const tone = r.toneMapping;
    const lampK = lampUniforms.uLampK.value.clone(), lampNear = lampUniforms.uLampNear.value;
    const lampRect = lampUniforms.uLampRect.value[0].clone();
    const lampTex = new THREE.DataTexture(new Uint8Array([220, 160, 105, 0]), 1, 1);
    lampTex.needsUpdate = true;
    // 130 stromů za kamerou vynutí skutečný střední prstenec místo optimalizovaného jednoho.
    const backup = new THREE.Matrix4().makeTranslation(0, 0, 110);
    const filler = trees.createTreeTile({
      count: 130, fixed: 130, matrices: Float32Array.from(Array.from({ length: 130 }, () => backup.elements).flat()),
      infos: new Float32Array(130 * 3),
    });
    lampUniforms.uLampNear.value = lampTex;
    lampUniforms.uLampRect.value[0].set(-64, -64, 1 / 128);
    lampUniforms.uLampK.value.set(0, 0, 0);
    r.toneMapping = THREE.NoToneMapping;
    surfaceUniforms.uWindVec.value.set(0, 0);
    try {
      for (const kind of ['lipa', 'smrk']) for (const seed of [0.17, 0.73]) {
        const tile = trees.createTreeTile({
          count: 1, fixed: 1, matrices: new Float32Array(new THREE.Matrix4().elements),
          infos: new Float32Array([TREE_KINDS.indexOf(kind), seed, 0]),
        });
        tiles.add(tile);
        for (const distance of [35, 90, 96, 190, 225]) {
          camera.position.set(0, 4, distance);
          camera.lookAt(0, 8, 0);
          camera.fov = Math.atan(12 / distance) * 360 / Math.PI;
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
          if (distance === 96) tiles.add(filler);
          rings.update(tiles, camera.position);
          if (distance === 96) tiles.remove(filler);
          surfaceUniforms.uSnowTop.value = 0; const dry = pixels();
          surfaceUniforms.uSnowTop.value = 1; const wet = pixels();
          let count = 0, brighter = 0, change = 0, green = 0, trunk = 0, trunkChanged = 0;
          for (let i = 0; i < dry.length; i += 4) {
            if (dry[i] > 240 && dry[i + 1] < 5 && dry[i + 2] > 240) continue;
            const y = Math.floor(i / 4 / 256);
            count++;
            const delta = Math.max(0, (wet[i] + wet[i + 1] + wet[i + 2]) - (dry[i] + dry[i + 1] + dry[i + 2])) / 3;
            brighter += +(delta > 16);
            change += delta;
            green += +(wet[i + 1] > wet[i] + 3 && wet[i + 1] > wet[i + 2] + 3);
            // Dolní pás koruny lípy nezasahuje: v detailu je tu jen kmen.
            if (kind === 'lipa' && y < 72) { trunk++; trunkChanged += +(delta > 1); }
          }
          const draw = [r.info.render.calls, r.info.render.triangles];
          let night = null;
          if (kind === 'lipa' && (distance === 35 || distance === 225)) {
            // Tma bez lampy vs. světlo z lampové mapy, obojí s plnou pokrývkou.
            ambient.intensity = 0;
            const unlit = pixels();
            lampUniforms.uLampK.value.x = 1;
            const lit = pixels();
            ambient.intensity = Math.PI;
            lampUniforms.uLampK.value.x = 0;
            night = 0;
            for (let i = 0; i < dry.length; i += 4) {
              if (dry[i] > 240 && dry[i + 1] < 5 && dry[i + 2] > 240) continue;
              night += +(lit[i] > unlit[i] + 8 && lit[i + 1] > unlit[i + 1] + 4);
            }
            night /= count;
          }
          results.push({ kind, seed, distance, count, brighter: brighter / count, change: change / count, green: green / count,
            trunk, trunkChanged, rings: rings.rings.map(m => m.count), draw, night });
        }
        tiles.remove(tile); trees.disposeTreeTile(tile);
      }
    } finally {
      r.setRenderTarget(old); r.toneMapping = tone;
      surfaceUniforms.uSnowTop.value = oldSnow;
      surfaceUniforms.uWindVec.value.copy(wind);
      lampUniforms.uLampK.value.copy(lampK);
      lampUniforms.uLampNear.value = lampNear;
      lampUniforms.uLampRect.value[0].copy(lampRect);
      lampTex.dispose();
      trees.disposeTreeTile(filler);
      target.dispose();
      rings.rings.forEach(m => m.dispose());
    }
    return results;
  });
  for (const s of stats) {
    console.log(`${s.kind} ${s.seed} @ ${s.distance} m: ${s.count} pixelů, změna ${s.change.toFixed(2)}, světlejší ${(s.brighter * 100).toFixed(1)} %, zelené ${(s.green * 100).toFixed(1)} %`);
  }
  const drawAt = new Map([[35, [1, 32]], [90, [1, 32]], [96, [2, 130 * 32 + 18]], [190, [2, 44]], [225, [1, 12]]]);
  for (const s of stats) {
    assert.deepEqual(s.draw, drawAt.get(s.distance), 'Změnil se počet draw callů nebo trojúhelníků stromu.');
    assert(s.count > 150, 'Strom v některém LOD zmizel.');
    assert.deepEqual(s.rings, s.distance === 96 ? [130, 1] : s.distance < 200 ? [1, 0] : [0, 0],
      'Vzorek nepřešel z detailního prstence přes střední do dlaždice.');
    if (s.night !== null) assert(s.night > 0.3, 'Lampová mapa neosvětlila zasněžený strom.');
    if (reference) continue;
    if (s.kind === 'smrk') {
      // Světlejší o 16/255 ještě neznamená bílý pixel. Odděleně hlídáme podíl zelené,
      // rozsah zesvětlení a to, že horní patra nezůstala úplně suchá.
      assert(s.brighter < 0.48 && s.change < 26 && s.green > 0.70, 'Smrk ztratil tmavou zelenou korunu.');
      assert(s.change > 0.2, 'Sníh se neukázal ani na horní části pater smrku.');
    } else {
      assert(s.brighter < 0.12 && s.change < 7, 'Při plné pokrývce zbělela kostra lípy.');
      if (s.distance === 35) {
        assert(s.trunk > 10 && s.trunkChanged === 0, 'Plná pokrývka vybělila kmen.');
        assert(s.change > 0.02, 'Sníh se neukázal ani na horním líci větví.');
      }
    }
    const near = stats.find(m => m.kind === s.kind && m.seed === s.seed && m.distance === 35);
    assert(Math.abs(s.change - near.change) < 5, 'Při přepnutí LOD skokově zesvětlila koruna.');
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('Bez chyb v konzoli.');
} finally {
  await browser.close();
}
