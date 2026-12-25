// Kvantizace a jitter doby snímku: stejné měření (rozdíly razítek requestAnimationFrame) na prázdné three.js scéně
// a ve hře (stojící hráč v centru, kamera se otáčí). Odhad periody obnovy (regrese razítek na pořadí vsync),
// histogram intervalů po 0,1 ms, p50/p95/p99, podíl snímků > 1,5× periody a p95 se zaokrouhlením na celé
// periody (počet vsync na snímek). Ověřuje, zda je striktní p95 ≤ 16,7 ms měřitelné (#28).
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/vsync.mjs [--seconds=15] [--runs=4] [--only=empty|game]
import { startGame } from '../lib/start-game.mjs';
import { loadavg } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { frameBudget } from '../../src/core/frameBudget.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const SECONDS = Number(arg('seconds') ?? 15);
const RUNS = Number(arg('runs') ?? 4);
const only = arg('only');
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ');

const browser = await launchBrowser();

/** zaznamená razítka rAF po `seconds` sekund (vlastní smyčka rAF vedle smyčky stránky) */
const record = (page, seconds, spin) => page.evaluate(async ({ seconds, spin }) => {
  const ts = [];
  const g = window.game;
  await new Promise((res) => {
    const step = (t) => {
      ts.push(t);
      if (spin && g) g.rig.yaw += (Math.PI * 2 / seconds) / 60;
      if (ts.length > 1 && t - ts[0] >= seconds * 1000) res(); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  return { ts, hz: screen.width + '×' + screen.height };
}, { seconds, spin });

async function emptyScene() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(new URL('/favicon.svg', url).href).catch(() => {});
  await page.setContent('<!doctype html><html><body style="margin:0;background:#000"></body></html>');
  await page.addScriptTag({ type: 'module', content: `
    import * as THREE from '${new URL('/node_modules/three/build/three.module.js', url).href}';
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setSize(1280, 720); document.body.appendChild(r.domElement);
    const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 100);
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshNormalMaterial()); s.add(m); c.position.z = 3;
    r.setAnimationLoop((t) => { m.rotation.y = t / 1000; r.render(s, c); });
    window.__ready = true;` });
  await page.waitForFunction(() => window.__ready, null, { timeout: 30_000 });
  await page.waitForTimeout(1000);
  return page;
}

async function gameScene() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForTimeout(1500);
  const [x, z] = toLocal(50.08745, 14.42095);
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z, Math.PI / 2); g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z });
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(3000);
  return page;
}

const pages = {};
if (only !== 'game') pages.empty = await emptyScene();
if (only !== 'empty') pages.game = await gameScene();
const all = { empty: [], game: [] };
console.log(`load average na startu: ${load()}`);
for (let run = 0; run < RUNS; run++) {
  for (const [name, page] of Object.entries(pages)) {
    await page.bringToFront();
    const { ts } = await record(page, SECONDS, name === 'game');
    const b = frameBudget(ts);
    all[name].push(b);
    const hist = new Map();
    for (const d of b.intervals) { const k = (Math.round(d * 10) / 10).toFixed(1); hist.set(k, (hist.get(k) ?? 0) + 1); }
    const top = [...hist].sort((a, c) => c[1] - a[1]).slice(0, 5).map(([k, n]) => `${k}:${(100 * n / b.frames).toFixed(1)}%`).join(' ');
    console.log(`${name.padEnd(5)} běh ${run + 1}: perioda ${b.periodMs.toFixed(3)} ms (${(1000 / b.periodMs).toFixed(2)} Hz), snímků ${b.frames}, p50 ${b.p50Ms.toFixed(1)} p95 ${b.p95Ms.toFixed(1)} p99 ${b.p99Ms.toFixed(1)} max ${b.maxMs.toFixed(1)}, > 1,5× periody ${b.missed} (${(100 * b.missedFrac).toFixed(2)} %), p95 ≤ 16,7: ${b.p95Ms <= 16.7 ? 'ano' : 'NE'}; rozpočet ${b.pass ? 'splněn' : 'NE'} | ${top}  [load ${load()}]`);
  }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[(s.length - 1) >> 1]; };
console.log('\nmedián běhů:');
for (const [name, list] of Object.entries(all)) {
  if (!list.length) continue;
  console.log(`  ${name.padEnd(5)} p95 ${med(list.map((b) => b.p95Ms)).toFixed(1)} ms, p99 ${med(list.map((b) => b.p99Ms)).toFixed(1)} ms, > 1,5× periody ${med(list.map((b) => b.missedFrac * 100)).toFixed(2)} %, striktní p95 ≤ 16,7 ms v ${list.filter((b) => b.p95Ms <= 16.7).length}/${list.length} bězích, nový rozpočet v ${list.filter((b) => b.pass).length}/${list.length}`);
}
console.log(`load average na konci: ${load()}`);
await browser.close();
