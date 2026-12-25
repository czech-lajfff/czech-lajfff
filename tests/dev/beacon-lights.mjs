// Ověří noční dosvit majáků na svislé fasádě a zemi bez bodových světel či dalších meshů.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

/**
 * Nejmenší přírůstek modré (0–255, lineárně) na šedém povrchu 5 m od majáku.
 * Naměřeno na Mese ve třech bězích po pěti střídáních, bez jakéhokoli rozptylu: vypnuto 21, zapnuto 26 na fasádě a 25 na zemi.
 * Záře je záměrně slabá, aby v noci nepřebila světlomety.
 */
const MIN_BLUE = 3;

const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1000, height: 650 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);

  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { applyLampLight, lampUniforms, incidentBeaconUniforms } = await import('/src/world/lampLight.ts');
    const g = window.game, renderer = g.renderer;
    const beaconValues = incidentBeaconUniforms.uIncidentBeacons.value;
    const savedBeacons = beaconValues.map(v => v.clone());
    const savedLamp = lampUniforms.uLampK.value.clone();
    const previousTarget = renderer.getRenderTarget();
    const target = new T.WebGLRenderTarget(32, 32);
    lampUniforms.uLampK.value.set(0, 0, 0);

    function surface(mode, facing = 1) {
      const scene = new T.Scene();
      scene.add(new T.AmbientLight(0xffffff, 1.2));
      const mat = new T.MeshStandardMaterial({ color: '#808080', roughness: 1 });
      applyLampLight(mat, mode, mode === 'wall' ? 2 : undefined);
      const compile = mat.onBeforeCompile;
      let shaderHasEmitter = false;
      mat.onBeforeCompile = (shader, renderer) => {
        compile.call(mat, shader, renderer);
        shaderHasEmitter = shader.fragmentShader.includes('uIncidentBeacons');
      };
      const geo = mode === 'wall' ? new T.PlaneGeometry(10, 4) : new T.PlaneGeometry(10, 10);
      if (mode === 'wall') geo.rotateY(facing * Math.PI / 2);
      else geo.rotateX(-Math.PI / 2);
      const mesh = new T.Mesh(geo, mat);
      if (mode === 'wall') mesh.position.y = 2;
      scene.add(mesh);
      const camera = new T.OrthographicCamera(-5, 5, 2.5, -2.5, 0.1, 50);
      camera.up.set(0, mode === 'wall' ? 1 : 0, mode === 'wall' ? 0 : -1);
      camera.position.set(mode === 'wall' ? facing * 14 : 0, mode === 'wall' ? 2 : 20, mode === 'wall' ? 0 : 0);
      camera.lookAt(0, mode === 'wall' ? 2 : 0, 0);
      return { scene, camera, geo, mat, get shaderHasEmitter() { return shaderHasEmitter; } };
    }
    const sample = (s) => {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(s.scene, s.camera);
      const pixel = new Uint8Array(4);
      renderer.readRenderTargetPixels(target, 16, 16, 1, 1, pixel);
      return [...pixel];
    };
    const clean = s => { s.scene.clear(); s.geo.dispose(); s.mat.dispose(); };
    const cases = {};
    try {
      await g.waitSim(0.5);
      for (const [label, mode, facing] of [['wall', 'wall', 1], ['ground', 'ground', 1], ['back', 'wall', -1]]) {
        const s = surface(mode, facing);
        beaconValues.forEach(v => v.set(0, 0, 0, 0));
        beaconValues[0].set(5, 2, 0, 0);
        const off = sample(s);
        // Vypnuto a zapnuto střídavě pětkrát: práh musí ležet zřetelně nad rozptylem vypnutého stavu.
        const offBlue = [], onBlue = [];
        for (let i = 0; i < 5; i++) {
          beaconValues[0].w = 0; offBlue.push(sample(s)[2]);
          beaconValues[0].w = 1; onBlue.push(sample(s)[2]);
        }
        const one = sample(s);
        beaconValues[1].set(5, 2, 1, 1);
        const many = sample(s);
        beaconValues[0].set(30, 2, 0, 1);
        beaconValues.slice(1).forEach(v => v.set(0, 0, 0, 0));
        const far = sample(s);
        cases[label] = { offBlue, onBlue, off, one, many, far, shaderHasEmitter: s.shaderHasEmitter };
        clean(s);
      }
      const { EMERGENCY_SPECS } = await import('/src/vehicles/carSpecs.ts');
      g.roads.traffic.view.writeCars([{
        id: 1, spec: EMERGENCY_SPECS.ambulance, x: 5, y: 0, z: 0, h: 0,
        color: new T.Color('#e6dc1e'), roll: 0, steer: 0, brake: 0, blink: 0, izs: 'ambulance',
      }], 0, 0, 1, 0.05, 0, false);
      cases.trafficPublication = [...beaconValues[1].toArray()];
      return cases;
    } finally {
      beaconValues.forEach((v, i) => v.copy(savedBeacons[i]));
      lampUniforms.uLampK.value.copy(savedLamp);
      renderer.setRenderTarget(previousTarget);
      target.dispose();
    }
  });

  for (const key of ['wall', 'ground']) {
    const { offBlue, onBlue } = result[key], spread = Math.max(...offBlue) - Math.min(...offBlue);
    console.log(key, 'modrá vypnuto', offBlue.join(' '), 'zapnuto', onBlue.join(' '));
    assert.ok(spread <= 1, `${key}: vypnutý stav kolísá o ${spread}`);
    assert.ok(Math.min(...onBlue) >= Math.max(...offBlue) + MIN_BLUE, `${key}: hráčský maják neosvětlil povrch ${JSON.stringify(result[key])}`);
    assert.ok(result[key].many[2] > result[key].one[2] + 2, `${key}: druhý zdroj se nesčítá ${JSON.stringify(result[key])}`);
    assert.deepEqual(result[key].far, result[key].off, `${key}: dosvit přesáhl mez`);
  }
  assert.deepEqual(result.back.one, result.back.off, `fasáda odvrácená od světla se rozsvítila ${JSON.stringify(result.back)}`);
  assert.equal(result.wall.shaderHasEmitter, true);
  assert.equal(result.trafficPublication[3], 1, 'Provozní vůz IZS nepublikuje maják do sdíleného shaderu');
  assert.deepEqual(errors, []);
  console.log('Maják na fasádě a zemi, dva souběžné zdroje, dosah a orientace povrchu bez chyb.');
} finally {
  await b.close();
}
