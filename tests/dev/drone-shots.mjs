import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const output = process.env.DRONE_SHOT_DIR ?? '/var/tmp/drone-shots';
mkdirSync(output, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/drone-preview', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  await page.goto(new URL('/drone-preview', process.env.GAME_URL ?? 'http://127.0.0.1:5173/').href);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { DroneMesh } = await import('/src/vehicles/droneMesh.ts');
    const { createDroneState, stepDrone } = await import('/src/vehicles/droneModel.ts');
    document.body.innerHTML = '';
    document.body.style.margin = '0';
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1280, 720); renderer.setPixelRatio(1);
    document.body.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1280 / 720, 0.1, 100);
    camera.position.set(0, 1.65, -1); camera.lookAt(0, 1.65, 0);
    const drone = new DroneMesh(); drone.root.position.set(0, 1.65, 0); scene.add(drone.root);
    const ambient = new THREE.HemisphereLight(0xcce3ff, 0x53604a, 2); scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(2, 4, 3); scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x5c665b }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    window.droneShot = (mode) => {
      scene.background = new THREE.Color(mode === 'night' ? 0x101a2d : 0x94b9d1);
      ambient.intensity = mode === 'night' ? 0.45 : 2; sun.intensity = mode === 'night' ? 0.35 : 3;
      camera.position.set(mode === 'forward' ? 1 : 0, 1.65, mode === 'forward' ? 0 : -1); camera.lookAt(0, 1.65, 0);
      const state = stepDrone(createDroneState({ x: 0, y: 1.65, z: 0 }), { forward: mode === 'forward' ? 1 : 0, right: mode === 'right' ? 1 : 0, vertical: 0, yaw: 0, wind: { x: 0, y: 0, z: 0 } }, 1);
      drone.update(0.1, { yaw: state.yaw, pitch: state.pitch, roll: state.roll, rotorSpeed: 60, cameraPitch: -0.2 });
      renderer.render(scene, camera);
    };
  });
  for (const [mode, file] of [['day', '1-den.png'], ['night', '2-noc.png'], ['forward', '3-dopredu.png'], ['right', '4-doprava.png']]) {
    await page.evaluate(mode => window.droneShot(mode), mode);
    await page.screenshot({ path: join(output, file) });
  }
  assert.deepEqual(errors, []);
  console.log('drone-shots: den, noc, dopředu a doprava bez chyb konzole');
} finally { await browser.close(); }
