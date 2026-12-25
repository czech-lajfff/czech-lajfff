// Dech, sníh od bot a kol a cákance (`src/world/ultra/puffs.ts`) samostatně bez hry: překlad shaderu, chyby WebGL a jas proti zemi.
// Zrnka sněhu nesmí ve dne, v modré hodině ani v noci mimo lampy svítit víc než sníh pod nimi. Trvá pár sekund.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/puffs.mjs [složka na snímky]   (Firefox PW_BROWSER=firefox, bez GPU PW_GL=mesa pod xvfb-run)
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/puffs';
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 960, height: 540 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: |THREE\./.test(m.text())) errors.push(m.text()); });
const base = new URL('__puffs', process.env.GAME_URL ?? 'http://localhost:5173/').href;
await page.route(base, (r) => r.fulfill({ contentType: 'text/html', body: '<canvas id="c" width="960" height="540"></canvas>' }));
await page.goto(base);
const shots = await page.evaluate(async () => {
  const load = (p) => import(/* @vite-ignore */ p), file = '/src/world/ultra/puffs.ts';
  const { Puffs } = await load(file), { Stir } = await load('/src/world/stir.ts'), { GROUND_LAYER } = await load('/src/world/printLog.ts'), { blueHour, blueSky } = await load('/src/render/ultraLight.ts');
  const THREE = await load((await (await fetch(file)).text()).match(/from "([^"]*three[^"]*)"/)[1]);
  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), preserveDrawingBuffer: true, antialias: true }), gl = renderer.getContext(), W = 960, H = 540;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const eye = { x: 0, y: 1.6, z: 3 }, step = { x: 0, z: 0.9, angle: 0.9, len: 0.3, paw: false, layer: GROUND_LAYER }, flat = () => 0, results = [];
  /** [název, barva země, výška Slunce (°), obloha, Slunce, expozice, co se stane, čas snímku po vzniku] */
  const car = (stir, w) => { for (let i = 0; i <= 40; i++) stir.spray(i / 60, 1 / 60, eye, [{ id: 1, x: -4 + i / 6, y: 0, z: -2, h: Math.PI / 2, spec: { axleZ: 1.3, track: 1.5 } }], w); return 40 / 60; };
  const snow = (stir) => { const t = car(stir, { temp: -3, snowCover: 1, wet: 0 }); for (let k = 0; k < 3; k++) stir.kick(t, eye, { ...step, x: k * 0.6 - 0.6 }, flat, 1); return t; };
  const exhale = (stir, h, pace) => { for (let t = 0; t < 4; t += 1 / 30) stir.breath(t, 1, -0.6, 0, 0.8, h, 1, -5, pace); return stir.ring.data[3]; };
  const breath = (stir) => exhale(stir, 1.2, 1), breathFront = (stir) => exhale(stir, 0.3, 0);
  const white = [0.86, 0.88, 0.92], dark = [0.05, 0.05, 0.055], day = [30, 1.6, 2.5, 0.8], late = [-6, 0.5, 0, 2.5], night = [-30, 0.12, 0, 6];
  const cases = [['snih-den', white, day, snow, 0.12], ['snih-1640', white, late, snow, 0.12], ['snih-noc', white, night, snow, 0.12], ['dech-den', dark, day, breath, 0.55], ['dech-noc', dark, night, breath, 0.55], ['dech-snih-bok', white, day, breath, 0.7], ['dech-snih-celo', white, day, breathFront, 0.7]];
  if (Stir.prototype.splash) {
    const { puddleAt } = await load('/src/world/puddles.ts');
    let px = 0, pz = 0; while (puddleAt(px, pz) < 1 || puddleAt(px + 0.4, pz) < 1) { px += 0.3; if (px > 200) { px = 0; pz += 0.3; } }
    const splash = (stir) => { const at = { x: px, y: 1.6, z: pz }; stir.splash(0, at, { ...step, x: px, z: pz }, flat, 0.9); shift(stir, -px, 0.9 - pz); return 0; };
    // auto jede přes kaluže podél x; kaluže jsou pevné ve světě, hledá se řada, kde kola trefí vodu
    const wade = (stir) => { let best = 0; for (let z = 0, n = -1; z < 60; z++) { let c = 0; for (let i = 0; i < 24; i++) c += puddleAt(i * 0.25, z - 0.75) > 0.5; if (c > n) { n = c; best = z; } } for (let i = 0; i <= 30; i++) stir.spray(i / 60, 1 / 60, { x: 3, y: 1.6, z: best }, [{ id: 1, x: i / 5, y: 0, z: best, h: Math.PI / 2, spec: { axleZ: 1.3, track: 1.5 } }], { temp: 8, snowCover: 0, wet: 0.9 }); shift(stir, -5, -2 - best); return 0.5; };
    const leaves = (stir) => { for (let k = 0; k < 3; k++) stir.rustle(0, eye, { ...step, x: k * 0.6 - 0.6 }, 0, 1); return 0; };
    cases.push(['kaluz-den', dark, day, splash, 0.16], ['kaluz-noc', dark, night, splash, 0.16], ['kolo-den', dark, day, wade, 0.02], ['kolo-noc', dark, night, wade, 0.02], ['listi-den', [0.12, 0.17, 0.06], day, leaves, 0.3]);
  }
  function shift(stir, dx, dz) { const d = stir.ring.data; for (let i = 0; i < stir.ring.total; i++) { d[i * 12] += dx; d[i * 12 + 2] += dz; } }
  const read = () => { const p = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
  for (const [name, color, [elevation, sky, sunK, exposure], act, after] of cases) {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 100), stir = new Stir({ feet: true, wheels: true }), blue = blueSky(blueHour(elevation));
    scene.background = new THREE.Color(0.02, 0.025, 0.03); scene.fog = new THREE.FogExp2(0x8899aa, 0.0001);
    camera.position.set(eye.x, name.startsWith('dech') ? 1.55 : eye.y * 0.7, eye.z); camera.lookAt(0, name.startsWith('dech') ? 1.5 : 0.1, 0);
    if (name.startsWith('dech-snih')) { camera.position.set(0, 2.7, 2.6); camera.lookAt(-0.3, 1.4, 0.8); } // shora, aby za dechem byl sníh
    renderer.toneMappingExposure = exposure;
    const hemi = new THREE.HemisphereLight(0xb8cce8, 0x8a8f98, sky), sun = new THREE.DirectionalLight(0xfff0dc, sunK); sun.position.set(2, 3, 1); scene.add(hemi, sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial()); ground.material.color.setRGB(...color); scene.add(ground);
    // stejný výpočet jako Game.airLight; úprava pro modrou hodinu se v Ultra týká i světla na zemi
    const light = hemi.color.clone().multiplyScalar(0.7).add(hemi.groundColor.clone().multiplyScalar(0.3)).multiplyScalar(0.9 * sky / Math.PI).add(sun.color.clone().multiplyScalar(sunK * 0.45 / Math.PI));
    hemi.intensity = sky * blue;
    renderer.render(scene, camera); const before = read(), puffs = new Puffs(scene, stir.ring), t = act(stir) + after;
    puffs.update(t, 0.6, 0.2, light, Math.sin(elevation * Math.PI / 180), 0.1);
    renderer.render(scene, camera);
    const now = read(), err = []; for (let e; (e = gl.getError());) err.push(e);
    let changed = 0, over = 0, brightest = 0;
    for (let i = 0; i < now.length; i += 4) { const a = now[i + 1] - before[i + 1]; if (Math.abs(a) > 2) changed++; if (a > 2 && before[i + 1] > 60) { over++; brightest = Math.max(brightest, a); } }
    results.push({ name, kusu: stir.ring.total, zmeneno: changed, svetlejsich: over, nejvic: brightest, chyby: err, png: renderer.domElement.toDataURL('image/png').split(',')[1] });
    puffs.dispose();
  }
  return results;
});
await browser.close();
mkdirSync(out, { recursive: true });
for (const { png, ...s } of shots) { writeFileSync(`${out}/${s.name}.png`, Buffer.from(png, 'base64')); console.log(JSON.stringify(s)); }
assert.deepEqual(errors, [], 'chyby v konzoli');
for (const s of shots) {
  assert.deepEqual(s.chyby, [], `${s.name}: chyba WebGL`);
  assert.ok(s.zmeneno > 20, `${s.name}: na snímku nic není`);
  if (s.name.startsWith('snih')) assert.ok(s.nejvic <= 12, `${s.name}: zrnka svítí o ${s.nejvic} víc než sníh pod nimi`);
}
for (const s of shots) if (s.name.startsWith('dech-snih')) assert.ok(s.nejvic <= 25, `${s.name}: dech ve dne svítí o ${s.nejvic} víc než sníh za ním`);
console.log('✓ dech, sníh od bot a cákance: bez chyb, zrnka nesvítí víc než sníh');
