// D179: A/B snímky přehledu LOD1 se spojeným pásem fasády a slepé výplně (main vs. větev).
// Na větvi vybere pohledy na pásy s kótou okapu ve svislé složce normály (--write-views),
// na main použije tytéž pohledy (--views). LOD1 se vynutí stejně jako v ipr-lod-blind.mjs,
// den 13 h a noc 22 h, vzdálenost 35 m (původní mřížka oken) a 160 m (sloučená mřížka).
// Porovnání surových snímků: node tests/dev/ipr-lod-eave.mjs --compare=A,B
// Použití: GAME_URL=http://localhost:5196/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/ipr-lod-eave.mjs --out=test-results/eave-b --write-views=test-results/eave-views.json
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const W = 1280, H = 720;

if (option('compare')) {
  const [a, b] = option('compare').split(',');
  const rows = [];
  for (const file of readdirSync(a).filter(f => f.endsWith('.rgba')).sort()) {
    const x = readFileSync(join(a, file)), y = readFileSync(join(b, file));
    assert.equal(x.length, y.length);
    let d16 = 0, d48 = 0, max = 0;
    for (let i = 0; i < x.length; i += 4) {
      const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
      if (d > 16) d16++;
      if (d > 48) d48++;
      if (d > max) max = d;
    }
    const n = x.length / 4;
    rows.push({ file, over16: +(d16 / n * 100).toFixed(4), over48: +(d48 / n * 100).toFixed(4), max });
  }
  console.table(rows);
  process.exit(0);
}

const out = option('out') ?? 'test-results/ipr-lod-eave';
mkdirSync(out, { recursive: true });
const tiles = (option('tiles') ?? '-2,-2;-3,-2;1,0').split(';');
const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text()); } });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 120_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.waitForFunction(tiles => {
    const { world, buildings } = window.game;
    return world.lodDone && !world.pendingApply && !world.iprQueue.size &&
      tiles.every(key => buildings.lodTiles.some(t => t.key === key));
  }, tiles, { timeout: 300_000 * T });
  await page.waitForTimeout(3000);

  let views;
  if (option('views')) views = JSON.parse(readFileSync(option('views'), 'utf8'));
  else {
    views = await page.evaluate(tiles => tiles.flatMap(key => {
      const { mesh, range } = window.iprLodBlock(key);
      const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
      const groups = new Map();
      // pozice bloků: Int16 po 1/32 m od středu zakódovaného v `w` (packLodPositions)
      const xyz = i => {
        const code = p.getW(i) + 32768, cx = Math.floor(code / 256);
        return [(cx - 128) * 256 + p.getX(i) / 32, p.getY(i) / 32, (code - cx * 256 - 128) * 256 + p.getZ(i) / 32];
      };
      for (let i = range.vertexStart; i < range.vertexStart + range.vertexCount; i++) {
        if (!(n.getY(i) > 2)) continue;
        const nx = n.getX(i), nz = n.getZ(i), [x, y, z] = xyz(i);
        const k = `${nx.toFixed(3)},${nz.toFixed(3)},${n.getY(i)},${(nx * x + nz * z).toFixed(1)}`;
        const g = groups.get(k) ?? { nx, nz, eave: n.getY(i), lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
        [x, y, z].forEach((v, a) => { g.lo[a] = Math.min(g.lo[a], v); g.hi[a] = Math.max(g.hi[a], v); });
        groups.set(k, g);
      }
      return [...groups.values()]
        .map(g => ({ key, ...g, size: Math.hypot(g.hi[0] - g.lo[0], g.hi[2] - g.lo[2]) }))
        .sort((a, b) => b.size - a.size).slice(0, 4)
        .map(g => ({ key, c: g.lo.map((v, a) => (v + g.hi[a]) / 2), n: [g.nx, g.nz], eave: g.eave, size: g.size }));
    }), tiles);
    assert.ok(views.length >= tiles.length, 'Na větvi chybí spojené pásy.');
    if (option('write-views')) writeFileSync(option('write-views'), JSON.stringify(views, null, 1));
  }
  console.log('Pohledy', views.length);

  const stats = [];
  for (const [light, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, hour);
    await page.waitForFunction(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05,
      light === 'noc', { timeout: 60_000 * T });
    for (const [v, view] of views.entries()) for (const dist of [35, 160]) {
      const shot = await page.evaluate(({ view, dist }) => {
        const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
        const [x, y, z] = view.c, [nx, nz] = view.n;
        g.rig.update = () => {};
        c.position.set(x + nx * dist, y + dist * 0.15, z + nz * dist);
        c.lookAt(x, y, z);
        c.updateMatrixWorld(true);
        const lodCamera = c.position.clone();
        lodCamera.y = b.doorEnd + 100;
        b.updateLod(lodCamera, 1800, b.doorEnd);
        const grab = () => {
          r.render(g.scene, c);
          const gl = r.getContext(), w = r.domElement.width, h = r.domElement.height;
          const px = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let s = '';
          for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode(...px.subarray(i, i + 0x8000));
          return { w, h, raw: btoa(s), png: r.domElement.toDataURL('image/png').split(',')[1] };
        };
        const full = grab();
        // Jen bloky LOD1 a světla: srovnání sítě přehledu a shaderu bez provozu a streamingu.
        const hidden = g.scene.children.filter(o => o.visible && o !== b.lodGroup && !o.isLight);
        hidden.forEach(o => { o.visible = false; });
        const lod = grab();
        hidden.forEach(o => { o.visible = true; });
        return { full, lod, visible: window.iprLodBlock(view.key).visible };
      }, { view, dist });
      const name = `${light}-${v}-${dist}`;
      for (const [suffix, img] of [['', shot.full], ['-lod', shot.lod]]) {
        writeFileSync(join(out, name + suffix + '.png'), Buffer.from(img.png, 'base64'));
        writeFileSync(join(out, name + suffix + '.rgba'), Buffer.from(img.raw, 'base64'));
      }
      shot.w = shot.full.w; shot.h = shot.full.h;
      stats.push({ name, key: view.key, w: shot.w, h: shot.h, lod1: shot.visible });
    }
  }
  writeFileSync(join(out, 'shots.json'), JSON.stringify({ views, stats }, null, 1));
  console.table(stats);
  assert.ok(stats.every(s => s.lod1), 'LOD1 dlaždice musí být viditelná.');
  assert.deepEqual(errors, []);
  console.log('OK bez chyb v konzoli');
} finally {
  await browser.close();
}
