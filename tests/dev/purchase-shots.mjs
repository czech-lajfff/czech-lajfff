// A/B stejných scén v poledne, bez hráčova avatara a náhodného davu (podle interior-shots.mjs).
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/purchase-shots.mjs [adresář] [--reference]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const reference = process.argv.includes('--reference');
const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/purchase-shots';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/purchase-fixture', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/purchase-fixture', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);

  for (const view of ['theatre', 'planetarium', 'gallery']) {
    const stats = await page.evaluate(async ({ view, reference }) => {
      const { Interiors } = await import('/src/interiors/Interiors.ts');
      const { roomPlan } = await import('/src/interiors/roomPlan.ts');
      const { registerInteriors } = await import('/src/attractions/interiorsExtra.ts');
      const THREE = await import('/node_modules/three/build/three.module.js');
      const renderer = window.fixtureRenderer ??= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(900, 540);
      document.body.append(renderer.domElement);
      const time = { hours: 12, day: 20800, abs: 1796900400 };
      const a = { ctx: { time }, deps: {} };
      const interiors = a.deps.interiors = new Interiors(a.ctx);
      const camera = new THREE.PerspectiveCamera(64, 900 / 540, .1, 150);
      const seed = 216;
      let scene;
      if (view === 'theatre') {
        const { D } = roomPlan('theatre', seed);
        ({ scene } = interiors.build('theatre', 'Národní divadlo', seed));
        camera.position.set(0, 1.24, -D / 2 + 19.1);
        camera.lookAt(0, 3.2, -D / 2 + 1);
        if (!reference) {
          const { stageProjection } = await import('/src/attractions/stageProjection.ts');
          const stage = stageProjection(scene, 8, -D / 2 + 1);
          scene.children.find(o => o.isHemisphereLight).intensity = .22;
          scene.children.find(o => o.isDirectionalLight).intensity = .08;
          stage.draw({ cue: 0, seconds: 27 });
        }
      } else if (view === 'planetarium') {
        registerInteriors(a);
        ({ scene } = interiors.custom.get('planetarium')('', () => {}));
        camera.position.set(Math.cos(3 * Math.PI / 7) * 5.1, 1.35, Math.sin(3 * Math.PI / 7) * 5.1);
        camera.lookAt(0, 4.65, 0);
        if (!reference) {
          const { drawPlanetarium } = await import('/src/attractions/planetariumShow.ts');
          drawPlanetarium(scene.getObjectByName('planetarium:stars'), { cue: 2, seconds: 25 * 60, progress: .5 }, false);
        }
      } else {
        const { W, D } = roomPlan('museum', seed);
        ({ scene } = interiors.build('museum', reference ? 'Národní galerie v Praze - Klášter sv. Anežky České' : 'Anežský klášter', seed));
        camera.position.set(-W * .3 + 1.65, 1.62, -D / 2 + 7.3);
        camera.lookAt(-W * .3, 1.44, -D / 2 + 5);
      }
      renderer.render(scene, camera);
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    }, { view, reference });
    console.log(view, stats);
    await page.screenshot({ path: `${out}/${view}.jpg`, type: 'jpeg', quality: 88 });
  }
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
