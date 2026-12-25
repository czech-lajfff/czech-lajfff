// Tráva Ultra: výsek buněk podle záběru nesmí změnit obraz. Každý záběr se vykreslí s výsekem a s celým kruhem
// z téhož stavu; vypíše rozdílné body a trojúhelníky trávy.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/grass-cut.mjs
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const browser = await launchBrowser();
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { // okolí se načítá po snímcích, při čekání se proto nic nekreslí (softwarový snímek Ultra trvá sekundy)
    const P = WebGL2RenderingContext.prototype, wrap = (o, names) => { for (const n of names) { const own = o[n]; o[n] = function (...a) { if (!window.__skip) own.apply(this, a); }; } };
    wrap(P, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
    const get = P.getExtension;
    P.getExtension = function (n) {
      const e = get.call(this, n);
      if (e && n === 'WEBGL_multi_draw' && !e.__skips) { e.__skips = true; wrap(e, ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']); }
      return e;
    };
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'ultra');
  await page.goto(url.href);
  console.log('WebGL:', await checkRenderer(page));
  await startGame(page);
  await page.evaluate(() => { window.__skip = true; // stepFrame zastaví smyčku hry: mezi záběry ji krokuje tahle, jinak by se okolí nenačetlo
    window.__idle = true;
    const loop = () => { if (window.__idle) window.game.stepFrame(1000 / 60); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  for (const [name, at] of [['Letná', toLocal(50.0958, 14.4192)], ['Petřín', toLocal(50.0835, 14.3985)]]) {
    await page.evaluate(async ([x, z]) => {
      const { ultraMode } = await import('/src/render/ultraMode.ts');
      await ultraMode.settled();
      const g = window.game;
      g.time.setDate(2026, 6, 15); g.time.seconds = 12 * 3600; g.city.weather.force('clear', 999, true);
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, at);
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 300) && !g.terrain.uploading; }, null, { timeout: 60_000 * T });
    await page.waitForFunction(() => window.game.scene.getObjectByName('ultra-trava')?.visible, null, { timeout: 60_000 * T });
    const views = await page.evaluate(async () => {
      const g = window.game, r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const rings = g.scene.getObjectByName('ultra-trava').children, eye = g.camera.position.clone();
      const draw = () => {
        const s = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
        r.setRenderTarget(null); r.render(g.scene, g.camera); r.shadowMap.autoUpdate = s;
        const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
      };
      const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++; return n; };
      const tris = () => rings.reduce((n, m) => n + m.geometry.index.count / 3 * m.geometry.instanceCount, 0);
      const rows = [];
      window.__idle = false;
      g.stepFrame(1);
      // Porovnává se samotná tráva: ostatní by ji zakrývalo a celý snímek Ultra se softwarově kreslí sekundy.
      const hidden = [];
      for (let o = g.scene.getObjectByName('ultra-trava'); o.parent; o = o.parent)
        for (const s of o.parent.children) if (s !== o && s.visible && !s.isLight && !s.isCamera) { s.visible = false; hidden.push(s); }
      window.__skip = false;
      for (const pitch of [0, -0.35, -0.9, -1.5]) for (let k = 0; k < 6; k++) {
        g.camera.position.copy(eye); g.camera.rotation.set(pitch, k * Math.PI / 3, 0, 'YXZ'); g.camera.updateMatrixWorld();
        const cut = draw(), cutTris = tris();
        const own = rings.map((m) => m.onBeforeRender);
        rings.forEach((m, i) => { m.onBeforeRender = (...a) => { const p = a[2].projectionMatrix.elements, v = p[11]; p[11] = 0; own[i](...a); p[11] = v; }; });
        const full = draw(), fullTris = tris();
        rings.forEach((m) => { m.visible = false; });
        const none = draw();
        rings.forEach((m, i) => { m.visible = true; m.onBeforeRender = own[i]; });
        rows.push({ pitch, k, wrong: differ(cut, full), grass: differ(full, none), cutTris, fullTris });
      }
      hidden.forEach((o) => { o.visible = true; });
      window.__idle = true; window.__skip = true;
      return rows;
    });
    const wrong = views.filter((v) => v.wrong), grass = views.filter((v) => v.grass > 200).length, flat = views.filter((v) => v.pitch > -0.5);
    const mean = (k) => flat.reduce((n, v) => n + v[k], 0) / flat.length / 1000;
    const ok = !wrong.length && grass > views.length / 2;
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${name}: ${views.length} záběrů, s trávou ${grass}, jiných ${wrong.length}${wrong.length ? ` (${wrong.map((v) => `sklon ${v.pitch} směr ${v.k}: ${v.wrong} b.`).join('; ')})` : ''}; běžný pohled ${mean('fullTris').toFixed(0)} → ${mean('cutTris').toFixed(0)} tis. trojúhelníků`);
  }
  if (errors.length) { failed++; console.log('✗ chyby:', errors.slice(0, 4).join(' | ')); } else console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
