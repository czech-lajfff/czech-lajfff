// Úsporné nahrávání dat na GPU (složené indexy dávek, výběr instancí, řádky tabulek stínů vozidel) nesmí změnit obraz.
// Při otáčení kamery a jízdě se každý kontrolní snímek vykreslí dvakrát z téhož stavu: s daty, jak je hra průběžně
// nahrála, a po vynuceném úplném složení a nahrání. Obrazy se musí shodovat na bajt.
// Použití: GAME_URL=http://localhost:5174/ PW_BROWSER=firefox xvfb-run -a node tests/dev/upload-pixels.mjs [--quality=medium] [--checks=24]
// V Chromiu zkouší také náhradu WEBGL_multi_draw (`?multidraw=0`), s `--native` běžnou cestu.
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const checks = Number(arg('checks', 24)), native = process.argv.includes('--native');
const browser = await launchBrowser();
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', arg('quality', 'medium'));
  if (!native) url.searchParams.set('multidraw', '0');
  await page.goto(url.href);
  console.log('WebGL:', await checkRenderer(page));
  await startGame(page);
  await page.evaluate(() => { // stepFrame zastaví smyčku hry: mezi kontrolami ji krokuje tahle, jinak by se okolí nenačetlo
    window.__idle = true;
    const loop = () => { if (window.__idle) window.game.stepFrame(1000 / 60); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  for (const [name, from, to] of [['otáčení na Staroměstském náměstí', toLocal(50.08745, 14.42095)], ['jízda k Vltavě', toLocal(50.0905, 14.4365), toLocal(50.0745, 14.4035)]]) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.time.setDate(2026, 12, 15); g.time.seconds = 12 * 3600; g.city.weather.force('clear', 999, true);
      g.player.spawn(x, z, 0); g.rig.yaw = 0; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, from);
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 600); }, null, { timeout: 60_000 * T });
    await page.waitForTimeout(4000);
    const r = await page.evaluate(async ({ checks, from, to }) => {
      window.__idle = false;
      const { contactShade } = await import('/src/vehicles/contactShade.ts');
      const g = window.game, r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const draw = () => {
        r.setRenderTarget(null); r.shadowMap.needsUpdate = true;
        r.render(g.scene, g.camera);
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      };
      const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++; return n; };
      const full = () => {
        g.scene.traverse((o) => {
          if (!o.isBatchedMesh) return;
          o._visibilityChanged = true;
          if (o.geometry.index) o.geometry.index.needsUpdate = true;
          for (const t of [o._matricesTexture, o._indirectTexture, o._colorsTexture]) if (t) { t.clearUpdateRanges(); t.needsUpdate = true; }
        });
        for (const t of [contactShade.uniforms.uCarGrid.value, contactShade.uniforms.uCarPoses.value]) { t.clearUpdateRanges(); t.needsUpdate = true; }
      };
      let same = 0, control = 0;
      const wrong = [];
      for (let i = 0; i < checks; i++) {
        for (let k = 0; k < 7; k++) {
          const n = i * 7 + k;
          if (to) { const q = n * 0.33 / Math.hypot(to[0] - from[0], to[1] - from[1]), x = from[0] + (to[0] - from[0]) * q, z = from[1] + (to[1] - from[1]) * q; g.player.pos.set(x, g.collision.groundAt(x, z).y, z); g.rig.yaw = Math.atan2(to[0] - from[0], to[1] - from[1]); }
          else g.rig.yaw = n * Math.PI * 2 / (checks * 7);
          g.stepFrame(1000 / 60);
        }
        const kept = draw(), again = draw();
        full();
        const fresh = draw();
        if (!differ(kept, again)) same++;
        const d = differ(kept, fresh);
        if (d) wrong.push(`${i}: ${d}`);
        // kontrola citlivosti: bez vzdálených bloků se obraz musí změnit
        const blocks = []; g.scene.traverse((o) => { if (o.isBatchedMesh && o.visible) blocks.push(o); });
        blocks.forEach((o) => { o.visible = false; }); if (differ(kept, draw())) control++; blocks.forEach((o) => { o.visible = true; });
        full(); draw();
      }
      window.__idle = true;
      return { active: g.multiDrawFallback.active, same, control, wrong };
    }, { checks, from, to });
    const ok = r.same === checks && r.control === checks && !r.wrong.length && r.active === !native;
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${name}: opakovaný snímek shodný ${r.same}/${checks}, po úplném nahrání jiný ${r.wrong.length}/${checks}${r.wrong.length ? ` (snímek: bodů ${r.wrong.join(', ')})` : ''}, kontrola citlivosti ${r.control}/${checks}, náhrada multi_draw ${r.active}`);
  }
  if (errors.length) { failed++; console.log('✗ chyby:', errors.slice(0, 4).join(' | ')); } else console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
