// Rozpad GPU času po vrstvách scény: změří medián GPU času render() (EXT_disjoint_timer_query_webgl2)
// se všemi vrstvami a pak s každou vrstvou skrytou; rozdíl ≈ cena vrstvy (vč. stínového průchodu).
// Použití: GAME_URL=http://localhost:5181/ node tests/dev/gpu-layers.mjs [--quality=medium] [--at=old|bridge|wenc|air]
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const PLACES = { old: [50.08745, 14.42095, Math.PI / 2, 0], bridge: [50.08648, 14.41135, -Math.PI / 2, 0], wenc: [50.08105, 14.42795, Math.PI * 0.8, 0], air: [50.0975, 14.42, 0, 250] };
const [lat, lon, yaw, alt] = PLACES[arg('at') ?? 'old'];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
const [x, z] = toLocal(lat, lon);
await page.evaluate(({ x, z, yaw }) => {
  const g = window.game;
  g.time.seconds = 12 * 3600; g.city.weather.force('clear', 24, true);
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
}, { x, z, yaw });
await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 }).catch(() => {});
await page.waitForTimeout(5000);
if (alt) await page.evaluate((alt) => { const g = window.game; g.rig.target.y = alt; g.rig.pitch = 0.5; g.rig.snap(); }, alt);

// --exp=soubor.mjs: vlastní experimenty [{ name, on: 'js', off: 'js' }] místo rozpadu po vrstvách
const expFile = arg('exp');
const exps = expFile ? (await import(new URL(expFile, `file://${process.cwd()}/`).href)).default : null;
const out = await page.evaluate(async ({ exps }) => {
  const g = window.game;
  g.__T = g.__T ?? (await import('/node_modules/.vite/deps/three.js').catch(() => null));
  const gl = g.renderer.getContext();
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  // zmrazit simulaci: render jen statické scény s pevnou kamerou
  const cam = g.camera;
  g.renderer.setAnimationLoop(null);
  const measure = async (n = 60) => {
    const vals = [];
    let calls = 0, tris = 0;
    for (let i = 0; i < n; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      g.renderer.render(g.scene, cam);
      gl.endQuery(tq.TIME_ELAPSED_EXT);
      calls = g.renderer.info.render.calls; tris = g.renderer.info.render.triangles;
      await new Promise((r) => { const p = () => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? r() : setTimeout(p, 1); p(); });
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) vals.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
    vals.sort((a, b) => a - b);
    return { med: vals[vals.length >> 1], calls, tris };
  };
  const res = [];
  const base = await measure(90);
  res.push(['vše', base]);
  // prokládané A/B: 6× (vrstva zapnutá 20 snímků, vypnutá 20 snímků), rozdíl mediánů párů → odolné vůči kolísání zátěže GPU
  const toggle = async (name, off, on) => {
    const deltas = [], offs = [];
    let mOff;
    for (let k = 0; k < 6; k++) {
      const a = await measure(20);
      off(); mOff = await measure(20); on();
      deltas.push(mOff.med - a.med); offs.push(mOff.med);
    }
    deltas.sort((x, y) => x - y); offs.sort((x, y) => x - y);
    res.push([name, { ...mOff, med: offs[3], delta: (deltas[2] + deltas[3]) / 2 }]);
  };
  if (exps) {
    for (const e of exps) await toggle(e.name, new Function('g', e.on).bind(null, g), new Function('g', e.off ?? '').bind(null, g));
    res.push(['vše (znovu)', await measure(90)]);
    return res;
  }
  await toggle('bez stínů (shadowMap off)', () => { g.renderer.shadowMap.enabled = false; }, () => { g.renderer.shadowMap.enabled = true; });
  // stínový průchod sám: autoUpdate=false a needsUpdate=false => jen hlavní průchod
  await toggle('stín se nepřekresluje', () => { g.renderer.shadowMap.autoUpdate = false; }, () => { g.renderer.shadowMap.autoUpdate = true; });
  for (const ch of g.scene.children) {
    if (!ch.visible) continue;
    const name = ch.name || ch.type + (ch.children.length ? `(${ch.children.length})` : '');
    await toggle('− ' + name, () => { ch.visible = false; }, () => { ch.visible = true; });
  }
  return res;
}, { alt, exps });
const base = out[0][1].med;
console.log(`GPU render() medián: ${base.toFixed(2)} ms\n`);
for (const [n, m] of out) console.log(n.padEnd(42) + m.med.toFixed(2).padStart(7) + ' ms' + (m.delta ?? m.med - base).toFixed(2).padStart(8) + String(m.calls).padStart(6) + ` ${(m.tris / 1000).toFixed(0)}k`.padStart(7));
await browser.close();
