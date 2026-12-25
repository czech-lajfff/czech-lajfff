// Blízká rovina kamery ze sedadla tramvaje: blikají kvůli ní plochy v dálce? Stejný stojící snímek se vykreslí s každou
// hodnotou několikrát, kamera se mezi tím posune o zlomek milimetru. Obraz se tím sám skoro nezmění, takže skok jasu bodu
// znamená, že se dvě plochy přetahují o místo v hloubce. Základ pro srovnání je 0,3 m,
// druhé měření se stejnou hodnotou ukáže, kolik bodů mění vítr ve stromech a voda; hrany sloupků u kamery blikají v obou.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/near-plane.mjs [složka] [--quality=ultra] [--states=den,noc]
//   [--places=legii,manes,letna] [--near=0.3,0.3,0.2,0.15,0.1]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { installQuiet } from './lib/quiet.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/near-plane/${quality}`, nears = arg('near', '0.3,0.3,0.2,0.15,0.1').split(',').map(Number);
const STATES = { den: { hour: 13 }, noc: { hour: 21 } };
/** kudy tramvaj jede, kam se cestující dívá (okno je vpravo, vybere se vůz, který to má na té straně), a případně pohled k sousedovi */
const HRAD = [50.0909, 14.4005];
const PLACES = {
  legii: { at: [50.0813, 14.4125], look: HRAD, turns: { hrad: null, soused: 0.49 } }, manes: { at: [50.0894, 14.4125], look: HRAD, turns: { hrad: null } },
  letna: { at: [50.0957, 14.4205], look: [50.0755, 14.4378], turns: { strechy: null } },
};
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [], rows = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID/.test(m.text())) errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
await installQuiet(page);
await page.evaluate(() => {
  const g = window.game;
  window.__quiet = true; g.hud.notify = () => {}; g.time.setDate(2026, 10, 10); g.city.weather.force('clear', 999, true);
});
if (quality === 'ultra') await page.waitForFunction(() => !!window.game.scene.getObjectByName('ultra-mhd'), null, { timeout: 240_000 });
for (const place of arg('places', Object.keys(PLACES).join(',')).split(',')) for (const state of arg('states', 'den').split(',')) {
  const { at, look, turns } = PLACES[place];
  const ride = await page.evaluate(async ([[x, z], [lx, lz], hour]) => {
    const g = window.game, t = g.transitSys;
    window.__resume(); window.__quiet = true; g.time.seconds = hour * 3600;
    clearInterval(window.__hold); if (t.riding) t.exit(t.riding);
    t.lineOn.clear();
    let best = null;
    for (const car of t.cars) if (car.kind === 'tram' && !car.historic && t.lineActive(car.line)) {
      const s = car.line.track.project(x, z).s, [a, b, h] = car.line.track.sample(s), off = Math.hypot(a - x, b - z), turn = Math.atan2(lx - a, lz - b) - h;
      // čím víc je cíl po pravé ruce, tím lépe; vůz musí být do pár desítek metrů od místa
      const d = off + 40 * (1 + Math.sin(turn));
      if (s > 60 && s < car.line.track.length - 60 && (!best || d < best.d)) best = { car, s, d, off };
    }
    const { car, s, off } = best, hold = () => { car.s = s; car.speed = 0; car.dwell = 0.4; car.stoppedAt = -1; car.next = car.line.stopS.findIndex((q) => q > s); };
    hold(); window.__hold = setInterval(hold, 50);
    g.player.spawn(x + 6, z + 6, 0);
    for (let k = 0; k < 1200 && !g.world.isAreaLoaded(x, z, 260); k++) await new Promise((r) => setTimeout(r, 100));
    for (const c of t.cars) if (c !== car && Math.hypot(c.mesh.position.x - x, c.mesh.position.z - z) < 60) { c.s = c.s > c.line.track.length / 2 ? 0 : c.line.track.length - 1; c.dwell = 600; }
    t.board(car); await g.waitSim(3);
    window.__yaw = g.rig.yaw; window.__look = Math.atan2(lx - g.camera.position.x, lz - g.camera.position.z);
    return { line: car.line.route.short, mimo: Math.round(off), near: g.camera.near };
  }, [toLocal(...at), toLocal(...look), STATES[state].hour]);
  console.log(place, state, JSON.stringify(ride));
  if (!rows.length) console.log('hloubka:', JSON.stringify(await page.evaluate(() => { const g = window.game, gl = g.renderer.getContext(), c = g.renderer.capabilities; return { logaritmicka: !!c.logarithmicDepthBuffer, obracena: !!c.reversedDepthBuffer, bitu: gl.getParameter(gl.DEPTH_BITS), dohled: Math.round(g.camera.far) }; })));
  for (const [name, turn] of Object.entries(turns)) {
    const r = await page.evaluate(async ([turn, nears]) => {
      const g = window.game, cam = g.camera, W = cam.position.constructor;
      window.__resume(); window.__quiet = true; g.rig.yaw = turn === null ? window.__look : window.__yaw + turn; g.rig.pitch = 0; g.rig.idle = -1e6;
      // načíst podrobný okruh, postavy a lampy
      await g.waitSim(4); await new Promise((r) => setTimeout(r, 4000)); await window.__shot(2);
      const inGame = cam.near, base = cam.position.clone(), right = new W().setFromMatrixColumn(cam.matrixWorld, 0), canvas = g.renderer.domElement;
      const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height;
      const ctx = copy.getContext('2d', { willReadFrequently: true }), luma = (d) => { const o = new Uint8Array(d.length / 4); for (let i = 0; i < o.length; i++) o[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; return o; };
      const draw = (near, shift) => { cam.near = near; cam.updateProjectionMatrix(); cam.position.copy(base).addScaledVector(right, shift); cam.updateMatrixWorld(); g.view.render(g.scene, cam); ctx.drawImage(canvas, 0, 0); return luma(ctx.getImageData(0, 0, copy.width, copy.height).data); };
      const res = [], img = {}; let first = null, calm = null;
      for (const near of nears) {
        const shots = []; for (let i = 0; i < 4; i++) { shots.push(draw(near, i * 0.0003)); if (!i) img[near] = copy.toDataURL('image/jpeg', 0.9).split(',')[1]; }
        // druhý snímek za jízdy: o 0,3 m dál, jako tramvaj při 32 km/h a 30 snímcích za sekundu
        draw(near, 0.3); img[`${near}-dalsi`] = copy.toDataURL('image/jpeg', 0.9).split(',')[1];
        const again = draw(near, 0), map = ctx.createImageData(copy.width, copy.height); first ??= shots[0]; const seen = new Uint8Array(first.length);
        let flicker = 0, fresh = 0, differs = 0, noise = 0;
        for (let i = 0; i < first.length; i++) {
          let lo = 255, hi = 0; for (const s of shots) { if (s[i] < lo) lo = s[i]; if (s[i] > hi) hi = s[i]; }
          const f = hi - lo > 20, d = Math.abs(shots[0][i] - first[i]) > 20; if (f) { flicker++; seen[i] = 1; if (calm && !calm[i]) fresh++; } if (d) differs++; if (Math.abs(again[i] - shots[0][i]) > 20) noise++;
          map.data[i * 4] = f ? 255 : shots[0][i] >> 2; map.data[i * 4 + 1] = d ? 255 : shots[0][i] >> 2; map.data[i * 4 + 2] = f && calm && !calm[i] ? 255 : shots[0][i] >> 2; map.data[i * 4 + 3] = 255;
        }
        calm ??= seen; ctx.putImageData(map, 0, 0); img[`${near}-mapa`] = copy.toDataURL('image/jpeg', 0.9).split(',')[1];
        res.push({ near, blika: flicker, nove: fresh, 'jine nez 0,3': differs, 'bez posunu': noise });
      }
      cam.near = inGame; cam.position.copy(base); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      return { inGame, res, img };
    }, [turn, nears]);
    for (const [k, v] of Object.entries(r.img)) writeFileSync(`${out}/${place}-${name}-${state}-${k}.jpg`, Buffer.from(v, 'base64'));
    rows.push({ place, name, state, inGame: r.inGame, res: r.res });
    console.log(' ', name, 've hře', r.inGame, r.res.map((q) => `${q.near} m: bliká ${q.blika} (nově ${q.nove}), jiné než první ${q['jine nez 0,3']}, bez posunu ${q['bez posunu']}`).join(' | '));
  }
}
writeFileSync(`${out}/mereni.json`, JSON.stringify({ rows, errors }, null, 2) + '\n');
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 4000)); process.exit(1); }
console.log('✓ bez chyb v konzoli');
