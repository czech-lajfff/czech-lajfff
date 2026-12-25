// Kontrolní snímky drobných modelů (F5 C5) pro A/B main vs. větev: lavička, koš, stánek, kandelábr, stožár,
// strom, boudy vánočního trhu a zvířata v Zoo, každý zblízka a z dálky. Poledne, jasno. Hra se načte kolem
// hráče, pak se smyčka zastaví a kamera se postaví volně k nejbližšímu objektu daného druhu (stejný výběr
// v obou větvích, protože rozmístění je deterministické).
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/models-shots.mjs --out=test-results/models [--only=bench,zoo:giraffe]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/models';
const only = arg('only')?.split(',');
mkdirSync(out, { recursive: true });

const ll = (lat, lon) => toLocal(lat, lon);
const market = (() => {
  // bouda i = 1 vánočního trhu na Staroměstském nám. (Landmarks.ts: r = 32 m, elipsa 0,8)
  const [cx, cz] = ll(50.08752, 14.42112), a = (1 / 18) * Math.PI * 2;
  return [cx + Math.cos(a) * 32, cz + Math.sin(a) * 32 * 0.8, cx, cz];
})();
// [jméno, místo načtení (x, z), cíl, vzdálenost zblízka, z dálky]
const SHOTS = [
  ['bench', ll(50.0755, 14.4190), 'prop:bench', 3.2, 22],
  ['bin', ll(50.0830, 14.4250), 'prop:bin', 2.4, 18],
  ['stall', ll(50.0870, 14.4300), 'prop:stall', 5, 28],
  ['lamp-historic', ll(50.0860, 14.4170), 'lamp:0', 4.5, 30],
  ['lamp-modern', ll(50.0790, 14.4500), 'lamp:1', 6, 40],
  ['tree', ll(50.0845, 14.4075), 'tree', 9, 45],
  ['market', [market[0] + (market[2] - market[0]) * 0.4, market[1] + (market[3] - market[1]) * 0.4], 'hut', 6, 30],
  ...['elephant', 'giraffe', 'zebra', 'gorilla', 'sealion', 'penguin', 'cheetah', 'leopard', 'flamingo', 'polarbear', 'hippo']
    .map((sp) => [`zoo-${sp}`, [-1050, -3380], `zoo:${sp}`, { penguin: 2.2, flamingo: 3, sealion: 3.5, gorilla: 4 }[sp] ?? 6.5, 22]),
];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(() => { document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; }); });

/** najde cíl kolem hráče: { x, y, z, fx, fz } = bod zájmu a směr „čela“ (odkud se dívat) */
const findTarget = (kind, extra) => page.evaluate(({ kind, extra }) => {
  const g = window.game, p = g.player.pos;
  const near = (list, f) => list.map((o) => [o, Math.hypot(f(o)[0] - p.x, f(o)[1] - p.z)]).sort((a, b) => a[1] - b[1])[0]?.[0];
  if (kind.startsWith('prop:')) {
    const k = kind.slice(5);
    const o = near(g.physics.props.filter((q) => q.kind === k), (q) => [q.pos.x, q.pos.z]);
    if (!o) return null;
    const h = 2 * Math.atan2(o.quat.y, o.quat.w), fx = Math.sin(h), fz = Math.cos(h);
    return { x: o.pos.x, y: o.pos.y, z: o.pos.z, fx, fz };
  }
  if (kind.startsWith('lamp:')) {
    const st = Number(kind.slice(5));
    const o = near(g.city.lamps.index.query(p.x, p.z, 300).filter((l) => l.style === st), (l) => [l.x, l.z]);
    if (!o) return null;
    return { x: o.x, y: o.y + (st ? 4 : 2.6), z: o.z, fx: Math.cos(o.yaw), fz: -Math.sin(o.yaw) };
  }
  if (kind === 'tree') {
    let best = null;
    const m = new (g.camera.matrix.constructor)();
    for (const tile of g.trees.children) for (const ch of tile.children) {
      if (!ch.isInstancedMesh) continue;
      for (let i = 0; i < ch.count; i++) {
        ch.getMatrixAt(i, m);
        const e = m.elements, d = Math.hypot(e[12] - p.x, e[14] - p.z);
        if (d > 6 && (!best || d < best.d)) best = { d, x: e[12], y: e[13], z: e[14] };
      }
    }
    return best && { x: best.x, y: best.y + 3.5, z: best.z, fx: (p.x - best.x) / best.d, fz: (p.z - best.z) / best.d };
  }
  if (kind === 'hut') {
    const [x, z, cx, cz] = extra, d = Math.hypot(cx - x, cz - z);
    return { x, y: g.collision.groundAt(x, z).y + 1.8, z, fx: (cx - x) / d, fz: (cz - z) / d };
  }
  if (kind.startsWith('zoo:')) {
    const sp = kind.slice(4), list = g.attractions.zoo.animals.filter((a) => a.sp === sp);
    if (!list.length) return null;
    const a = list[0], s = { penguin: 0.4, flamingo: 1.0, sealion: 0.4, gorilla: 1.0, giraffe: 2.6, elephant: 2.0 }[sp] ?? 1.0;
    return { x: a.x, y: g.collision.groundAt(a.x, a.z).y + s, z: a.z, fx: Math.sin(a.h + 0.7), fz: Math.cos(a.h + 0.7) };
  }
  return null;
}, { kind, extra });

for (const [name, [x0, z0], kind, dNear, dFar] of SHOTS) {
  if (only && !only.some((o) => name.includes(o))) continue;
  const extra = kind === 'hut' ? market : null;
  const spawn = (x, z) => page.evaluate(({ x, z }) => {
    const g = window.game;
    if (g.vehicles.current) { const v = g.vehicles.current; v.airborne = false; v.vel?.set(0, 0, 0); g.vehicles.tryExit(); }
    g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
  }, { x, z });
  const settle = async (ms) => {
    await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 400); }, null, { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(ms);
    await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
  };
  await spawn(x0, z0);
  await settle(kind.startsWith('zoo:') ? 5000 : 3000);
  let t = await findTarget(kind, extra);
  if (!t) { console.log(`${name}: cíl nenalezen`); continue; }
  // hráč stranou za kamerou (blízko kvůli dosahu kreslení objektů a lamp), dlaždice a výběr kolem cíle
  if (!kind.startsWith('zoo:') && kind !== 'hut') {
    await spawn(t.x + t.fx * (dFar + 6), t.z + t.fz * (dFar + 6));
    await settle(2500);
    t = await findTarget(kind, extra) ?? t;
  }
  for (const [tag, d] of [['near', dNear], ['far', dFar]]) {
    const info = await page.evaluate(({ t, d }) => {
      const g = window.game;
      g.renderer.setAnimationLoop(null);
      g.city.weather.snowCover = 0; g.city.weather.wet = 0;
      const cx = t.x + t.fx * d, cz = t.z + t.fz * d;
      const gy = g.collision.groundAt(cx, cz, t.y + 5).y;
      g.camera.position.set(cx, Math.max(gy + 1.6, t.y + d * 0.12), cz);
      g.camera.lookAt(t.x, t.y, t.z);
      g.camera.updateMatrixWorld();
      g.renderer.render(g.scene, g.camera);
      const r = g.renderer.info.render;
      return { calls: r.calls, tris: r.triangles };
    }, { t, d });
    await page.screenshot({ path: `${out}/${name}-${tag}.png` });
    console.log(`${name}-${tag}: draw ${info.calls}, tris ${(info.tris / 1000).toFixed(0)}k`);
  }
  await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop((tt) => g.frame(tt)); });
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
