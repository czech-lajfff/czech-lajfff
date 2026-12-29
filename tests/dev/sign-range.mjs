// Dosah vývěsek a markýz: táž ulice ze 60, 90 a 115 m, kolem 112 m po metru (prolnutí 105–120 m) a jednou v noci.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/sign-range.mjs <složka> [medium|ultra]
// Každý pohled má celý záběr a pětinásobný výřez na cílový štít. Mimo Ultra se vypíše i počet bodů obrazu, které vývěsky
// opravdu mění (0 = zakryté, snímek nic nedokazuje).
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const [out = 'test-results/sign-range', quality = 'medium'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
for (const [k, v] of [['quality', quality], ['title', '0'], ['mode', 'real-life']]) url.searchParams.set(k, v);
const DISTANCES = [60, 90, 111, 112, 113, 115];
// Štít a směr od něj ke kameře, ve kterém nic nestojí ve výhledu ani ze 118 m (ulicí U Radnice).
const SCENES = {
  maiselova: { s: [-173.9, 8.2, -58.9], d: [0.2524, 0.9676] },
};
const browser = await launchBrowser({ longRun: true }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true; g.city.weather.force('clear', 48, true);
    g.player.avatar.root.visible = false; g.player.fallEmergencyProtected = true;
  });
  await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)), #hud, #ui { visibility: hidden !important }' });
  if (quality === 'ultra') await page.evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); });
  const shot = async (scene, name, d, hour) => {
    const view = SCENES[scene];
    for (const zoom of [1, 5]) {
      await page.evaluate(({ s, d: [dx, dz], d2, hour, zoom }) => {
        const g = window.game, x = s[0] + dx * d2, z = s[2] + dz * d2, y = g.collision.groundAt(x, z).y + 1.7;
        g.time.seconds = hour * 3600;
        g.rig.update = () => {
          g.camera.position.set(x, y, z); g.camera.lookAt(s[0], s[1], s[2]);
          if (zoom > 1) g.camera.setViewOffset(1280 * zoom, 720 * zoom, 640 * (zoom - 1), 360 * (zoom - 1), 1280, 720); else g.camera.clearViewOffset();
        };
      }, { ...view, d2: d, hour, zoom });
      await waitForBudgetTiles(page);
      await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
      await page.screenshot({ path: `${out}/${quality}-${scene}-${name}${zoom > 1 ? '-vyrez' : ''}.jpg`, quality: 92, type: 'jpeg' });
    }
    const q = await page.evaluate(({ s, ultra }) => {
      const g = window.game, r = g.renderer, gl = r.getContext(), mesh = g.shopSigns.mesh, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const read = (on) => { mesh.visible = on; r.render(g.scene, g.camera); const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      let px = null;
      if (!ultra) {
        const on = read(true), off = read(false); mesh.visible = true; px = 0;
        for (let i = 0; i < on.length; i += 4) if (on[i] !== off[i] || on[i + 1] !== off[i + 1] || on[i + 2] !== off[i + 2]) px++;
      }
      return { d: Math.hypot(g.camera.position.x - s[0], g.camera.position.y - s[1], g.camera.position.z - s[2]), t: mesh.geometry.index.count / 3, px };
    }, { s: view.s, ultra: quality === 'ultra' });
    console.log(`✓ ${scene} ${name}: ${q.d.toFixed(1)} m od štítu, vývěsky ${q.t} trojúhelníků${q.px === null ? '' : `, ve výřezu mění ${q.px} bodů`}`);
    if (q.px === 0) errors.push(`${scene} ${name}: vývěsky nejsou vidět`);
  };
  for (const scene of Object.keys(SCENES)) {
    const { s, d } = SCENES[scene];
    await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), [s[0] + d[0] * 60, s[2] + d[1] * 60]);
    await waitForBudgetTiles(page);
    for (const m of DISTANCES) await shot(scene, `${m}m`, m, 13);
    await shot(scene, '90m-noc', 90, 23.5);
  }
  console.log(errors.length ? `✗ chyby: ${errors.slice(0, 5).join(' | ')}` : '✓ bez chyb v konzoli');
  if (errors.length) process.exitCode = 1;
} finally { await browser.close(); }
