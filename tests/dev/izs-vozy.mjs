// Jediný klient, stejné místo, počasí a kamera pro čtyři karoserie. --main použije dosavadní
// karoserie provozu (pro dosud neexistující zásahovou dodávku běžnou dodávku).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
const main = process.argv.includes('--main');
const dir = 'test-results/izs-' + (main ? 'main' : 'vysledek');
mkdirSync(dir, { recursive: true });
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1000, height: 650 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('vehicle', 'ambulance'); url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.paused = true;
    await g.waitSim(1);
  });
  // Dvě izolované vozovky se stejným XZ. Ze stejné kamery odečítáme modrý kanál
  // středu každé z nich; bez světel je jediným zdrojem změny shader majáku.
  if (!main) await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { applyLampLight, incidentBeaconUniforms } = await import('/src/world/lampLight.ts');
    const beacon = incidentBeaconUniforms.uIncidentBeacons.value[0];
    const r = window.game.renderer, scene = new T.Scene();
    scene.add(new T.AmbientLight(0xffffff, 1.2));
    const camera = new T.OrthographicCamera(-1,1,1,-1,.1,30);
    camera.up.set(0,0,-1);
    camera.position.set(0,20,0); camera.lookAt(0,0,0);
    const rt = new T.WebGLRenderTarget(4,4), old = r.getRenderTarget(), saved = beacon.clone();
    const geo = new T.PlaneGeometry(4,4); geo.rotateX(-Math.PI/2);
    for (const [mode,height] of [['ground',0],['deck',8]]) {
      const mat = new T.MeshStandardMaterial(); applyLampLight(mat,mode);
      const road = new T.Mesh(geo,mat); road.position.y = height; scene.add(road);
      const read = (y,w) => {
        beacon.set(0,y,0,w); r.setRenderTarget(rt); r.render(scene,camera);
        const pixel = new Uint8Array(4); r.readRenderTargetPixels(rt,2,2,1,1,pixel); return pixel[2];
      };
      const off = read(0,0);
      const near = read(height+2,1), wrong = read(10-height,1);
      if (near <= off || wrong !== off)
        throw Error(`Maják neodpovídá patru vozovky: ${mode} (${off}/${near}/${wrong})`);
      scene.remove(road); mat.dispose();
    }
    beacon.copy(saved); r.setRenderTarget(old); rt.dispose(); geo.dispose();
  });
  for (const kind of ['ambulance', 'police', 'fire', 'responseVan']) {
    await page.evaluate(async ([kind, main]) => {
      const g = window.game, m = g.vehicles;
      const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const v = !main && kind === 'ambulance' ? m.vehicles.find(v => v.kind === kind)
        : new Vehicle(main ? 'van' : kind, 6, 2, 0, '#ced2d3', true, main && kind === 'responseVan' ? 'van' : kind);
      if (!m.vehicles.includes(v)) m.addVehicle(v);
      v.pos.set(6, g.collision.groundAt(6, 2, 1e4).y, 2); v.heading = 0;
      if (!main) g.input.bindings = { ...g.input.bindings, KeyJ: 'KeyL', KeyK: 'KeyN' };
      v.paid = true; m.enter(v);
      g.time.seconds = 13 * 3600;
      g.rig.update = () => {
        g.camera.position.set(v.pos.x + 7, v.pos.y + 3.2, v.pos.z + 5.7);
        g.camera.lookAt(v.pos.x, v.pos.y + 1.0, v.pos.z);
      };
      if (!main) {
        const z = v.pos.z;
        // A fully loaded tender accelerates more slowly because of its power-to-mass ratio.
        g.input.setVirtual('KeyW', 1); await g.waitSim(kind === 'fire' ? 1.2 : 0.65); g.input.setVirtual('KeyW', 0);
        if (v.speed < (kind === 'fire' ? 0.65 : 0.8) || v.pos.z - z < 0.25) throw Error('Vehicle failed to move: ' + kind);
      }
      v.speed = 0; v.pos.x = 6; v.pos.z = 2;
    }, [kind, main]);
    for (const night of [false, true]) {
      const img = await page.evaluate(async ([night, main]) => {
        const g = window.game, v = g.vehicles.current;
        g.time.seconds = (night ? 23 : 13) * 3600;
        if (night && !main) for (const code of ['KeyL', 'KeyN']) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code }));
        }
        await g.waitSim(1);
        if (night && !main) {
          if (!v.beacons || !v.siren || !g.audio.playerSirenPlaying) throw Error('Maják nebo siréna nereaguje');
          const { incidentBeaconUniforms } = await import('/src/world/lampLight.ts');
          while (!incidentBeaconUniforms.uIncidentBeacons.value[0].w) await g.waitSim(0.04);
        }
        g.renderer.render(g.scene, g.camera);
        return g.renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1];
      }, [night, main]);
      writeFileSync(dir + '/' + kind + (night ? '-noc' : '-den') + '.jpg', Buffer.from(img, 'base64'));
    }
    await page.evaluate(() => {
      const g = window.game, m = g.vehicles, v = m.current;
      if (v.siren) {
        // Oba skutečné oscilátory smějí hrát naráz; vypnutí AI nesmí přerušit řidiče.
        g.audio.siren('police', 0.1, 1, 0, 0);
        if (!g.audio.sirenPlaying || !g.audio.playerSirenPlaying) throw Error('Chybí druhý kanál');
        g.audio.stopSiren();
        if (!g.audio.playerSirenPlaying) throw Error('Provoz vypnul hráčovu sirénu');
      }
      m.tryExit(); m.removeVehicle(v);
      if (window.game.audio.playerSirenPlaying) throw Error('Siréna po vystoupení nezmlkla');
    });
    console.log('✓', kind);
  }
  assert.deepEqual(errors, []);
} finally { await b.close(); }
