// Srovnávací snímky z pevných kamer (season-shots.mjs, night-shots.mjs): stejné místo, datum, počasí a kvalita před
// změnou a po ní, u každého záběru počet trojúhelníků a draw callů hlavního průchodu, na konci přehledový list.
// PW_SWIFTSHADER=1 → softwarové WebGL (cloud).
import { startGame } from '../../lib/start-game.mjs';
import { checkQuality } from '../../lib/fixed-scene.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, soft } from '../../lib/browser.mjs';

/** poziční argumenty a přepínač --klíč=hodnota */
export const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
export const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;

/**
 * @param views [název, odkud (lat, lon), kam (lat, lon), pitch, vzdálenost kamery, volitelná pevná výška očí ve světě]
 * @param states [{ label, date: 'RRRR-MM-DD', hour, snow?, wet? }]
 * @param quality výchozí kvalita, přepínač --quality má přednost
 * @param captureView vlastní uložení po ustálení scény, bez výchozího JPG a přehledového listu
 * @param settle simulované sekundy po přesunu kamery (chodci vznikají postupně, na zaplnění náměstí stačí asi 20 s)
 */
export async function shootViews({ views, states, out, only, cols = states.length, quality = 'medium', setupPage, prepareView, captureView, weather = 'clear', moving = false, settle = moving ? 1.5 : 1, metricsPath, diagnosticsPath }) {
  mkdirSync(out, { recursive: true });
  const T = soft ? 4 : 1;
  const b = await launchBrowser({ longRun: true });
  const page = await b.newPage({ viewport: {
    width: Number(process.env.DAILY_WIDTH ?? 1280), height: Number(process.env.DAILY_HEIGHT ?? 720),
  }, locale: 'cs-CZ' });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  // vánoční trh a jiné věci podle data se staví při startu: hodiny prohlížeče začínají dnem prvního snímku
  await page.addInitScript((start) => {
    const Real = Date, off = start - Real.now();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } };
  }, Date.parse(`${states[0].date}T12:00:00`));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', arg('quality', quality));
  if (setupPage) await setupPage(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await checkQuality(page, arg('quality', quality));
  const ev = (fn, a) => page.evaluate(fn, a);
  await ev((moving) => { const g = window.game; g.hud.notify = () => {}; g.time.paused = !moving; document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; }); }, moving);

  const sheet = [], metrics = [];
  // `complete` = všechny snímky hotové; do té doby platí chyby jen pro `shots` snímků
  const save = (complete = false) => {
    if (metricsPath) writeFileSync(metricsPath, JSON.stringify(metrics, null, 2) + '\n');
    if (diagnosticsPath) writeFileSync(diagnosticsPath, JSON.stringify({ errors: errs, shots: metrics.length, complete }, null, 2) + '\n');
  };
  for (const [name, lat, lon, tLat, tLon, pitch, dist, eyeY] of views) {
    if (only && !only.some((o) => name.startsWith(o))) continue;
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon), yaw = Math.atan2(tx - x, tz - z);
    for (const [i, s] of states.entries()) {
      const stateWeather = s.weather ?? weather;
      await ev(([ymd, s, weather, x, z, yaw, pitch, dist, eyeY]) => {
        const g = window.game, w = g.city.weather;
        g.time.setDate(...ymd);
        g.time.seconds = s.hour * 3600;
        w.force(weather, 999, true); w.snowCover = s.snow ?? 0; w.wet = s.wet ?? 0;
        g.player.fallEmergencyProtected = true; // pád ze střechy by postavu převezl do nemocnice a město by se načítalo tam
        g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
        g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
        // Pevné oko např. nad jezem nebo pod mostovkou: nezávisí na výšce hráče či kolizi kamery.
        if (eyeY != null) {
          g.rig.update = () => {
            g.camera.position.set(x, eyeY, z);
            g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
          };
        } else delete g.rig.update;
        // pohled z očí (vzdálenost kamery pod 1 m): postava by zakryla záběr
        g.player.avatar.root.visible = dist >= 1;
      }, [s.date.split('-').map(Number), s, stateWeather, x, z, yaw, pitch, dist, eyeY]);
      if (i === 0) await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 60000 * T }).catch(() => {});
      // skok času povrch osuší, mokro proto platí až po prvním snímku
      if (s.wet) await ev(async (wet) => { await window.game.waitSim(0.1); window.game.city.weather.wet = wet; }, s.wet);
      if (prepareView) await prepareView(page, name, s);
      await ev((s) => window.game.waitSim(s), i === 0 ? settle : Math.min(settle, 0.6));
      // detailní textura země se kreslí ve workeru až po dlaždicích, bez ní chybí trávníky (nad 220 m ji hra nepřekresluje)
      if (i === 0) await page.waitForFunction(() => {
        const g = window.game, d = g.detail, r = g.detailRect(), p = g.player.pos;
        return g.camera.position.y > 220 || !g.airport.inCity(p.x, p.z)
          || (!d.busy && !d.dirty && !g.terrain.uploading && r && p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ);
      }, null, { timeout: 60000 * T }).catch(() => console.log(`! ${name}: textura země se nedokreslila`));
      // zahrady se do přehledové textury domalují až po startu
      if (i === 0) await page.waitForFunction(() => window.game.world.gardens !== 'wanted' && !window.game.terrain.patching, null, { timeout: 120000 * T })
        .catch(() => console.log(`! ${name}: zahrady v přehledu se nedokreslily`));
      if (i === 0 && await ev(() => window.game.world.gardens === 'failed')) console.log(`! ${name}: zahrady v přehledu chybí, worker při malování dvakrát spadl`);
      // lampy se po přesunu rozmisťují po snímcích, bez GPU i desítky sekund
      if (s.hour > 16 || s.hour < 8) {
        // okrajová dlaždice bez načtených sousedů parkování nedokončí nikdy: konec, když pump nemá co dělat
        await page.waitForFunction(() => {
          const l = window.game.city.lamps, before = l.pending;
          l.pump(5000);
          return !l.pending || (l.pending === before && !l.queue.size);
        }, null, { timeout: 1_200_000 });
        await ev(() => window.game.waitSim(0.5));
      }
      if (captureView) { await captureView(page, name, s); continue; }
      const img = await page.screenshot({ path: `${out}/${name}-${s.label}.jpg`, type: 'jpeg', quality: 95, timeout: 900000 }); // Ultra bez GPU kreslí snímek i minuty
      const info = await ev(() => {
        const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false; r.info.autoReset = true;
        r.render(g.scene, g.camera);
        const o = { tris: r.info.render.triangles, calls: r.info.render.calls };
        r.shadowMap.autoUpdate = auto;
        o.eye = g.view.pipeline?.readEye?.();
        return o;
      });
      metrics.push({ name, label: s.label, date: s.date, hour: s.hour, weather: stateWeather, calls: info.calls, triangles: info.tris, eye: info.eye, file: `${name}-${s.label}.jpg` });
      sheet.push({ name: `${name} ${s.label}`, img: img.toString('base64') });
      console.log(`${name} ${s.label}: ${(info.tris / 1000).toFixed(0)}k trojúhelníků, ${info.calls} draw callů, chyb v konzoli ${errs.length}`);
      save(); // běh zkrácený limitem jinak přijde o měření i chyby hotových snímků
    }
  }
  await page.close(); // hra bez GPU by snímek přehledu zdržela přes limit
  if (captureView) {
    await b.close();
    if (errs.length) throw new Error(errs.join(' | '));
    return;
  }
  const view = await b.newPage({ viewport: { width: 420 * cols, height: 900 } });
  await view.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},1fr);align-content:start;gap:4px;font:13px sans-serif;color:#fff}div{position:relative}img{width:100%;display:block}b{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000}</style>`
    + sheet.map((s) => `<div><img src="data:image/jpeg;base64,${s.img}"><b>${s.name}</b></div>`).join(''));
  await view.screenshot({ path: `${out}/prehled.jpg`, type: 'jpeg', quality: 85, fullPage: true });
  save(true);
  console.log(errs.length ? '✗ chyby:\n  ' + errs.slice(0, 5).join('\n  ') : '✓ bez chyb v konzoli');
  await b.close();
  if (errs.length) throw new Error(`Chyby v konzoli: ${errs.slice(0, 5).join(' | ')}`);
}
