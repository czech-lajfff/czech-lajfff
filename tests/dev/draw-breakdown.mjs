// Rozpad draw callů a trojúhelníků jednoho snímku podle vrstev scény (přímí potomci scény, u velkých skupin
// i podle jména objektu) a průchodu (hlavní / stínový). Obalí renderer.renderBufferDirect.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/draw-breakdown.mjs [--quality=medium] [--at=old,wenc,manes,drive,air150,air250,air600,letna,invalidovna,trznice]
//          [--detail]   (vypíše i jednotlivé objekty)
//          [--date=2026-12-31 --hour=23.5]   (pevné datum a hodina, herní čas stojí; Silvestr = dav z NewYear.ts)
//          [--weather=rain]   (počasí, výchozí jasno)
//          [--worst=tris]   (nejhorší snímek podle trojúhelníků hlavního průchodu, výchozí podle draw callů)
//          [--fixed]        (pevná orientace z katalogu, skryté pohyblivé skupiny)
//          (PW_SWIFTSHADER=1 = softwarový WebGL, např. v cloudu; počty nezávisí na GPU; PW_BROWSER=firefox = Firefox)
//          --budget [--only=center,night,rain,newYear] [--json=soubor.json] (přesná metodika rozpočtu)
import { startGame } from '../lib/start-game.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { districtViews } from '../lib/district-views.mjs';

if (process.argv.includes('--budget')) {
  const script = fileURLToPath(new URL('../e2e/budget.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--breakdown', ...process.argv.slice(2).filter(a => a !== '--budget')], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const detail = process.argv.includes('--detail');
// [lat, lon, yaw, výška letadla]
const PLACES = {
  old: [50.08745, 14.42095, Math.PI / 2, 0], bridge: [50.08648, 14.41135, -Math.PI / 2, 0], mala: [50.08830, 14.40430, -1.0, 0],
  wenc: [50.08105, 14.42795, Math.PI * 0.8, 0], drive: [50.0855, 14.4245, Math.atan2(-1, -0.5), 0],
  air150: [50.0975, 14.42, 0, 150], air250: [50.0975, 14.42, 0, 250], air600: [50.0975, 14.42, 0, 600],
  belvedere: [50.09359, 14.40446, 1.4, 0], // Královská zahrada západně od fontány
  manes: [50.08933, 14.41343, -1.86, 0],
  ...Object.fromEntries(districtViews.map(([id, lat, lon, azimuth]) => [id, [lat, lon, (180 - azimuth) * Math.PI / 180, 0]])),
  josefov: [50.09035, 14.42047, 1.57, 0], // Dušní u Španělské synagogy
  'praha1-d1': [...toLatLon(-1389, -121.5), Math.atan2(5, -17.5), 0],
  'praha1-d2': [...toLatLon(-1309, 33), Math.atan2(16, 23), 0],
  'praha1-d3': [...toLatLon(-906, 120), Math.atan2(-22, 10), 0],
  'praha1-d4': [...toLatLon(-16, 391), Math.atan2(-23, -17), 0],
  'praha1-d5': [...toLatLon(-780, -395), Math.atan2(25, -13), 0],
  'praha1-d6': [...toLatLon(-2152, 152), Math.atan2(-22, 12), 0],
};
const at = (arg('at') ?? 'old,wenc,air250').split(',');
const date = arg('date')?.split('-').map(Number);
const hour = Number(arg('hour') ?? 12);
const weather = arg('weather') ?? 'clear';
const worstBy = arg('worst') === 'tris' ? 'tris' : 'calls';
const fixed = process.argv.includes('--fixed'); // jedna orientace z katalogu, statická scéna pro A/B
const T = soft ? 4 : 1;

// PW_BROWSER=firefox: rozpad bez WEBGL_multi_draw přímo ve Firefoxu (softwarové WebGL, jako budget.mjs)
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500 * T);
await page.evaluate(({ date, hour, weather, fixed }) => {
  const g = window.game;
  if (date) { g.time.setDate(...date); g.time.paused = true; }
  g.time.seconds = hour * 3600; g.city.weather.force(weather, 48, true);
  const r = g.renderer, orig = r.renderBufferDirect.bind(r);
  const B = (window.__bd = { on: false, arm: false, rows: [] });
  const render = r.render.bind(r);
  // jeden celý render() (vč. stínového průchodu) po nastavení arm
  r.render = function (s, c) {
    if (!B.arm || s !== g.scene) return render(s, c);
    B.arm = false; B.rows = []; B.on = true;
    const animated = fixed ? [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean) : [];
    const visibility = animated.map(o => o.visible);
    try {
      animated.forEach(o => { o.visible = false; });
      return render(s, c);
    } finally {
      animated.forEach((o, i) => { o.visible = visibility[i]; });
      B.on = false;
      B.done = true;
    }
  };
  const top = (o) => { let p = o; while (p.parent && p.parent !== g.scene) p = p.parent; return p; };
  // nepojmenované vrstvy pojmenuje podle systému hry, který je drží (g.<systém>.<pole>)
  const label = new Map();
  for (const [sk, sys] of Object.entries(g)) {
    if (!sys || typeof sys !== 'object') continue;
    for (const [fk, v] of Object.entries(sys)) if (v && v.isObject3D && v.parent === g.scene && !label.has(v)) label.set(v, `${sk}.${fk}`);
    if (sys.isObject3D && sys.parent === g.scene) label.set(sys, sk);
  }
  const layerName = (t) => t.name || label.get(t) || t.type;
  r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (!B.on) return orig(camera, scene, geometry, material, object, group);
    const c0 = r.info.render.calls, t0 = r.info.render.triangles;
    const res = orig(camera, scene, geometry, material, object, group);
    const t = top(object);
    B.rows.push({ layer: layerName(t), obj: object.name || ((object.parent?.name || object.parent?.parent?.name || '?') + '/' + object.type + (object.isInstancedMesh ? '[' + object.count + ']' : '')), mat: material.name || material.type, shadow: !!r.getRenderTarget()?.isWebGLRenderTarget && camera.isOrthographicCamera, calls: r.info.render.calls - c0, tris: r.info.render.triangles - t0 });
    return res;
  };
}, { date, hour, weather, fixed });

for (const name of at) {
  const [lat, lon, yaw, alt] = PLACES[name];
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(({ x, z, yaw, alt }) => {
    const g = window.game;
    if (g.vehicles.current) { const v = g.vehicles.current; v.airborne = false; v.speed = 0; v.vel?.set(0, 0, 0); g.vehicles.tryExit(); }
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    if (alt) {
      const v = g.vehicles.vehicles.find((v) => v.kind === 'plane');
      g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v);
      v.heading = 0; v.pos.set(x, alt, z); v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
      v.vel.set(0, 0, 50); v.airborne = true; v.throttle = 0.8; g.rig.target.copy(v.pos); g.rig.snap();
    }
  }, { x, z, yaw, alt });
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 * T }).catch(() => {});
  // Silvestr: dav se staví až u náměstí a varianty se pečou po snímcích
  if (date) await page.waitForFunction(() => { const ny = window.game.attractions.newYear; return ny.phase === 'none' || ny.crowdsBuilt; }, null, { timeout: 30_000 * T }).catch(() => {});
  await page.waitForTimeout((alt ? 1500 : 4000) * T);
  const res = await page.evaluate(async ({ worstBy, fixed }) => {
    const g = window.game, B = window.__bd;
    // nejhorší z 36 snímků (podle draw callů hlavního průchodu), kamera pěšky se otáčí dokola po 10°
    let worst = null;
    // dav Silvestra (dávka: zobrazení, z toho mezistupeň, trojúhelníky) a postavy game.people podle LOD
    const crowdStats = () => {
      const c = g.attractions.newYear.crowd?.stats(), s = g.people.slots, lod = [0, 0, 0];
      for (let j = 0; j < s.n; j++) if (s.visible[j]) lod[s.lod[j]]++;
      return c ? { shown: c.shown, shownMid: c.shownMid, live: c.live, tris: c.tris, cells: c.cells, peopleLod: lod } : { peopleLod: lod };
    };
    for (let i = 0; i < (fixed ? 1 : 36); i++) {
      if (!fixed && g.player.mode === 'foot') { g.rig.yaw += Math.PI / 18; for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r)); }
      B.done = false; B.arm = true;
      while (!B.done) await new Promise((r) => requestAnimationFrame(r));
      const calls = B.rows.reduce((a, r) => a + (r.shadow ? 0 : r.calls), 0);
      const tris = B.rows.reduce((a, r) => a + (r.shadow ? 0 : r.tris), 0);
      if (!worst || (worstBy === 'tris' ? tris > worst.tris : calls > worst.calls)) worst = { calls, tris, rows: B.rows.slice(), info: { ...g.renderer.info.render }, cam: g.camera.position.toArray().map((v) => Math.round(v)), yaw: g.rig.yaw, crowd: crowdStats() };
    }
    return worst;
  }, { worstBy, fixed });
  const agg = new Map();
  for (const r of res.rows) {
    const k = r.layer + (r.shadow ? ' [stín]' : '');
    const a = agg.get(k) ?? { calls: 0, tris: 0, objs: new Map() };
    a.calls += r.calls; a.tris += r.tris;
    const ok = r.obj.replace(/:[-\d,]+(:\d)?$/, ':*');
    const o = a.objs.get(ok) ?? { calls: 0, tris: 0 }; o.calls += r.calls; o.tris += r.tris; a.objs.set(ok, o);
    agg.set(k, a);
  }
  const tot = res.rows.reduce((a, r) => [a[0] + r.calls, a[1] + r.tris], [0, 0]);
  const sh = res.rows.filter((r) => r.shadow).reduce((a, r) => [a[0] + r.calls, a[1] + r.tris], [0, 0]);
  console.log(`\n== ${name} (kamera ${res.cam.join(', ')}, yaw ${res.yaw.toFixed(2)}): ${tot[0]} draw, ${(tot[1] / 1000).toFixed(0)}k tris; z toho stín ${sh[0]} draw, ${(sh[1] / 1000).toFixed(0)}k  (info ${res.info.calls} / ${(res.info.triangles / 1000).toFixed(0)}k)`);
  if (fixed) {
    const buildings = ['buildings', 'buildings-lod'].map(layer => agg.get(layer) ?? { calls: 0, tris: 0 });
    console.log(JSON.stringify({ calls: res.calls, tris: res.tris,
      buildingCalls: buildings.reduce((n, b) => n + b.calls, 0), buildingTris: buildings.reduce((n, b) => n + b.tris, 0) }));
  }
  console.log(`  dav a postavy: ${JSON.stringify(res.crowd)}`);
  for (const [k, a] of [...agg].sort((p, q) => q[1][worstBy] - p[1][worstBy])) {
    if (!a.calls && !a.tris) continue;
    console.log(`  ${k.padEnd(34)} ${String(a.calls).padStart(4)} ${(a.tris / 1000).toFixed(1).padStart(7)}k`);
    if (detail) for (const [ok, o] of [...a.objs].sort((p, q) => q[1][worstBy] - p[1][worstBy]).slice(0, 12)) console.log(`      ${ok.slice(0, 40).padEnd(40)} ${String(o.calls).padStart(4)} ${(o.tris / 1000).toFixed(1).padStart(7)}k`);
  }
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 5).join('\n  '));
await browser.close();
