// Noční skok do nenačtené čtvrti (#207): za jak dlouho u hráče stojí a svítí lampy, a kolik procesorového času to ve snímku stojí.
// Kreslení se zahazuje, hodnoty proto neříkají nic o GPU; „za jízdy“ je plynulý posun 15 m/s ulicí pro srovnání běžného provozu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/lamp-jump.mjs [--limit=s]
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.slice(8) ?? 12);
const browser = await launchBrowser();
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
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
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  console.log('WebGL:', await checkRenderer(page));
  await startGame(page);
  await page.evaluate(() => {
    window.__skip = true;
    const g = window.game, own = g.frame.bind(g);
    g.time.setDate(2026, 11, 10); g.time.seconds = 21 * 3600; g.city.weather.force('clear', 999, true);
    window.__cpu = [];
    g.frame = (...a) => { const t = performance.now(); own(...a); window.__cpu.push(performance.now() - t); window.__each?.(); };
  });
  const stat = (v) => { const s = [...v].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1); return `p50 ${q(0.5)}, p95 ${q(0.95)}, nejdelší ${q(1)} ms`; };
  for (const [name, at] of [['Vinohrady', toLocal(50.0755, 14.4500)], ['Smíchov', toLocal(50.0710, 14.4030)], ['Dejvice', toLocal(50.1005, 14.3950)]]) {
    const r = await page.evaluate(async ([[x, z], limit]) => {
      const g = window.game, lamps = g.city.lamps, seen = [], t0 = performance.now();
      window.__cpu = [];
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      let tile = null;
      await new Promise((done) => {
        window.__each = () => {
          const t = (performance.now() - t0) / 1000;
          if (tile === null && g.world.isAreaLoaded(x, z, 100)) tile = t;
          const near = lamps.index.query(x, z, 100);
          seen.push([t, near.map((l) => l.id), near.filter((l) => l.light.fan).length]);
          if (t > limit) { window.__each = null; done(); }
        };
      });
      const cpu = window.__cpu;
      lamps.pump(Infinity); // konečné rozmístění
      const last = lamps.index.query(x, z, 100).map((l) => l.id);
      const when = (ok) => { let i = seen.length; while (i && ok(seen[i - 1])) i--; return i < seen.length ? seen[i][0] : null; };
      return {
        count: last.length, tile, cpu, frames: seen.length,
        stand: when(([, ids]) => last.every((id) => ids.includes(id))),
        light: when(([, ids, fans]) => fans === ids.length && last.every((id) => ids.includes(id))),
      };
    }, [at, limit]);
    const s = (v) => v === null ? `víc než ${limit} s` : `${v.toFixed(2)} s`, late = r.stand === null || r.stand - r.tile > 0.5 * T;
    if (late) failed++;
    console.log(`${late ? '✗' : '✓'} ${name}: ${r.count} lamp do 100 m; dlaždice ${s(r.tile)}, poslední lampa ${s(r.stand)}, světlo na zemi ${s(r.light)}; CPU snímku ${stat(r.cpu)} (${r.frames} snímků)`);
  }
  const drive = await page.evaluate(async () => {
    const g = window.game, { x, z } = g.player.pos;
    window.__cpu = [];
    let n = 0;
    await new Promise((done) => { window.__each = () => { g.player.pos.x = x + ++n * 0.25; g.player.pos.z = z; if (n >= 900) { window.__each = null; done(); } }; });
    return window.__cpu;
  });
  console.log(`za jízdy: CPU snímku ${stat(drive)}`);
  if (errors.length) { failed++; console.log('✗ chyby:', errors.slice(0, 4).join(' | ')); } else console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
