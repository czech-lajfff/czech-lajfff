// Z čeho se skládá paměť stránky: pole na procesoru podle systémů, halda JS, workery, WebAssembly a procesy prohlížeče.
//   xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/memory-map.mjs [--quality=ultra] [--out=soubor.json] [--shot=soubor.png] [--drive] [--views] [--gpu-owners]
// --views: rozpis na třech pevných místech (centrum, nábřeží, zeleň). Paměť grafiky (geometrie, textury, renderbuffery)
// se sčítá z volání WebGL a přiřazuje vlastníkovi ve scéně; plátno stránky se nepočítá.
// --drive: po startu změří paměť podruhé, po přejezdu šesti míst města s načtenými dlaždicemi.
// Bez GAME_URL si spustí `vite preview` nad hotovým `dist` (jméno tříd zachová `vite build --minify false`).
// Měří po vynuceném úklidu paměti, takže odpad z načítání nepočítá. Zpráva workerů potřebuje hlavičky izolace, ty přidá preview.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { installQuiet } from './lib/quiet.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
// --gpu-owners: zdroj alokací a stav kreslení bufferů v každém okně; mění režii měření.
import { trackGpu } from './lib/gpu-bytes.mjs';

const arg = (name, value) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const quality = arg('quality', 'ultra'), MB = 1048576, mb = (n) => Math.round(n / MB * 10) / 10;
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const audit = process.argv.includes('--gpu-owners');
const server = process.env.GAME_URL ? null : await preview({ preview: { port: 4179, strictPort: true, headers: isolation } });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:4179/');
url.searchParams.set('quality', quality);

/** paměť procesů prohlížeče podle druhu (Linux), v MB */
const processes = () => {
  const out = {};
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) try {
    const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    if (!/chrome|headless_shell/.test(cmd)) continue;
    const type = /--type=([\w-]+)/.exec(cmd)?.[1] ?? 'browser', rss = Number(/RssAnon:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
    out[type] = Math.round((out[type] ?? 0) + rss);
  } catch { /* proces mezitím skončil */ }
  return out;
};

// bez přesného údaje drží Chrome performance.memory 20 minut v mezipaměti
const browser = await launchBrowser({ args: ['--enable-precise-memory-info', '--enable-blink-features=ForceEagerMeasureMemory'] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  await page.addInitScript(trackGpu, { audit });
  if (audit) await page.addInitScript(() => {
    // Zabal kreslení hned po zpřístupnění rendereru, před prvními snímky hry.
    Object.defineProperty(window, 'game', {
      configurable: true,
      set(game) {
        Object.defineProperty(window, 'game', { value: game, writable: true, enumerable: true, configurable: true });
        const renderer = game.renderer, render = renderer.renderBufferDirect;
        renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
          const names = [];
          for (let node = object; node; node = node.parent) if (node.name) names.unshift(node.name);
          const owner = names.slice(0, 2).join('/') || `(${object.constructor.name})`;
          return window.__gpu.withOwner(owner, () => render.call(this, camera, scene, geometry, material, object, group));
        };
      },
    });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 240000, timeout: 240000 });
  await checkRenderer(page);
  const missing = quality === 'ultra' ? await waitForUltra(page, { timeoutMs: 240000 }) : [];
  const loadedMB = mb(await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0));
  // přehled města a detailní dlaždice se dotahují ještě po startu
  await page.waitForFunction(() => window.game.world.stats.farMs > 0 && !window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing, null, { timeout: 240000 });
  await page.waitForTimeout(15000);
  if (arg('shot')) await page.screenshot({ path: arg('shot') });
  // vlastník geometrie podle kreslení: zachytí i tu, ke které se z hry nedá dojít po odkazech
  await page.evaluate(() => {
    const renderer = window.game.renderer, draw = renderer.renderBufferDirect.bind(renderer);
    const drawn = window.__drawn = new WeakMap(), buffers = window.__drawnBuffers = new WeakMap();
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      let top = object; const names = [];
      for (; top; top = top.parent) if (top.name) names.unshift(top.name);
      const owner = `kreslení/${names.slice(0, 2).join('/') || `(${object.constructor.name})`}|geometrie`;
      for (const attribute of [...Object.values(geometry.attributes), geometry.index, object.instanceMatrix, object.instanceColor]) {
        if (!attribute) continue;
        try {
          const key = attribute.isGLBufferAttribute ? attribute.buffer : attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array;
          if (key && !drawn.has(key)) drawn.set(key, owner);
        } catch { /* uvolněné pole */ }
      }
      const result = draw(camera, scene, geometry, material, object, group);
      for (const buffer of window.__gpu.drawn(renderer.getContext()) ?? []) if (!buffers.has(buffer)) buffers.set(buffer, owner);
      return result;
    };
  });
  await page.waitForTimeout(5000);
  const measure = async (label) => {
  const beforeGc = processes(), cdp = await page.context().newCDPSession(page);
  const dirty = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
  await cdp.send('HeapProfiler.enable');
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(1500); }
  const heap = await cdp.send('Runtime.getHeapUsage'), clean = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0), afterGc = processes();

  const map = await page.evaluate((audit) => {
    const g = window.game, buffers = new Map(), seen = new Set(), images = [], three = { geometry: 0, texture: 0 };
    const gpu = window.__gpu, owners = new Map(), views = new Map(), shadowOwners = new Map();
    const own = (object, path) => { if (object && !owners.has(object)) owners.set(object, path); };
    /** projde graf objektů do šířky, každé pole připíše první (nejkratší) cestě; první cesty jsou systémy ve scéně */
    const queue = [];
    const add = (o, path) => {
      if (!o || (typeof o !== 'object' && typeof o !== 'function') || seen.has(o)) return;
      seen.add(o);
      // uvolněné pole (render/releaseBatch.ts) vyhodí chybu už při čtení vlastnosti
      try {
        if (o.isTexture) own(g.renderer.properties.get(o).__webglTexture, path);
        if (o.isGLBufferAttribute) own(o.buffer, path);
        if (o.isBufferAttribute && o.array) views.set(o.array, views.get(o.array) ?? path);
        if (o.isMaterial) add(g.renderer.properties.get(o).uniforms, `${path}.uniforms`);
      } catch { /* není vlastník objektu grafiky */ }
      const buffer = ArrayBuffer.isView(o) ? o.buffer : o instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && o instanceof SharedArrayBuffer) ? o : null;
      if (buffer) { if (!buffers.has(buffer)) buffers.set(buffer, { bytes: buffer.byteLength, path }); return; }
      if (o instanceof HTMLCanvasElement || o instanceof ImageBitmap || o instanceof HTMLImageElement) { images.push({ bytes: o.width * o.height * 4, path: `${o.width}×${o.height} ${path}` }); return; }
      if (o instanceof Node || o === window) return;
      queue.push([o, path]);
    };
    const drain = () => {
      for (let i = 0; i < queue.length; i++) {
        const [o, path] = queue[i]; queue[i] = null;
        if (o instanceof Map || o instanceof Set) { for (const e of o instanceof Map ? [...o.keys(), ...o.values()] : o) add(e, path); continue; }
        if (Array.isArray(o)) { if (typeof o[0] !== 'number') for (const e of o) add(e, path); continue; }
        for (const k of Object.getOwnPropertyNames(o)) {
          if (k === 'parent') continue;
          const d = Object.getOwnPropertyDescriptor(o, k);
          if (d && 'value' in d) add(d.value, path.length < 90 ? `${path}.${k}` : path);
        }
      }
      queue.length = 0;
    };
    const mesh = (o, owner) => {
      if (o.geometry) add(o.geometry, `scéna/${owner}|geometrie`);
      if (o.isBatchedMesh) for (const k of ['_matricesTexture', '_indirectTexture', '_colorsTexture']) add(o[k], `scéna/${owner}|instance`);
      for (const m of [o.material].flat()) add(m, `scéna/${owner}|materiál`);
    };
    g.scene.traverse((o) => {
      if (audit && o.shadow?.map) {
        const props = g.renderer.properties;
        for (const [kind, tex] of [['color', o.shadow.map.texture], ['depth', o.shadow.map.depthTexture]]) {
          const handle = tex && props.get(tex).__webglTexture;
          if (handle) shadowOwners.set(handle, `scéna/${o.name || o.type}|stínová mapa ${kind}`);
        }
      }
      let top = o; const names = [];
      for (; top && top !== g.scene; top = top.parent) if (top.name) names.unshift(top.name);
      if (o.isMesh || o.isPoints || o.isLine) mesh(o, names.slice(0, 2).join('/') || `(${o.constructor.name})`);
    });
    drain();
    for (const k of Object.getOwnPropertyNames(g)) add(g[k], `game.${k}`);
    drain();
    const group = {}, list = [...buffers.values()];
    for (const { bytes, path } of list) {
      const key = path.startsWith('scéna/') ? path.replace(/\|(\w+|[^.]+)\..*$/u, '|$1') : path.split('.').slice(0, 3).join('.');
      (group[key] ??= { bytes: 0, count: 0 }).bytes += bytes; group[key].count++;
    }
    const short = (path) => /^(scéna|kreslení)\//.test(path) ? path.replace(/\|(\w+|[^.]+)\..*$/u, '|$1') : path.split('.').slice(0, 3).join('.');
    const video = {}, gpuOwners = [];
    for (const [object, record] of gpu.entries()) {
      const view = record.source?.deref();
      const owner = owners.get(object) ?? (view && (views.get(view) ?? window.__drawn?.get(view))) ?? window.__drawn?.get(object) ?? window.__drawnBuffers?.get(object);
      // velikost textury je součást klíče, ať se vrstvy jednoho vlastníka neslijí
      const name = owner ? short(owner) : record.from ? `nekreslené: ${record.from}` : 'bez vlastníka';
      if (audit && record.allocation) {
        const { allocation, drawOwner } = record;
        const path = shadowOwners.get(object) || (owner && !/(^|\.)scene\.children(?:\.|$)/.test(owner) ? short(owner) : '');
        const named = [drawOwner, allocation.owner].find(label => label && !label.startsWith('('));
        const source = allocation.details.image;
        const label = path || (named && `kreslení/${named}`) || source || allocation.stack || drawOwner || name;
        const evidence = path ? 'odkaz' : named ? 'kreslení nebo kontext nahrání' : source ? 'zdroj obrázku' : 'místo nahrání';
        gpuOwners.push({ label, legacy: name, evidence, kind: record.kind, bytes: record.bytes(),
          shape: record.shape, usage: gpu.usage(record), allocation,
          imageOrigin: gpu.imageOrigin(source) });
      }
      const key = record.kind === 'geometrie' ? name : `${name} ${record.shape}`;
      const kind = (video[record.kind] ??= {});
      const item = (kind[key] ??= { bytes: 0, count: 0, shape: record.shape });
      item.bytes += record.bytes(); item.count++;
    }
    const info = g.renderer.info.memory;
    three.geometry = info.geometries; three.texture = info.textures;
    return { video, gpuOwners, total: list.reduce((n, b) => n + b.bytes, 0), objects: seen.size, group, three, images: images.sort((a, b) => b.bytes - a.bytes).slice(0, 40), imageBytes: images.reduce((n, b) => n + b.bytes, 0),
      top: list.sort((a, b) => b.bytes - a.bytes).slice(0, 60) };
  }, audit);
  const parts = await page.evaluate(async () => {
    if (!crossOriginIsolated || !performance.measureUserAgentSpecificMemory) return null;
    const r = await Promise.race([performance.measureUserAgentSpecificMemory(), new Promise((ok) => setTimeout(ok, 40000))]);
    return r && { bytes: r.bytes, breakdown: r.breakdown.filter((b) => b.bytes).map((b) => ({ bytes: b.bytes, types: b.types, where: b.attribution.map((a) => `${a.scope} ${String(a.url).split('/').pop()}`) })) };
  });
  const groups = Object.entries(map.group).sort((a, b) => b[1].bytes - a[1].bytes);
  const video = Object.fromEntries(Object.entries(map.video).map(([kind, items]) => {
    const sorted = Object.entries(items).sort((a, b) => b[1].bytes - a[1].bytes);
    return [kind, { MB: mb(sorted.reduce((n, [, v]) => n + v.bytes, 0)), top: sorted.slice(0, 15).map(([k, v]) => `${mb(v.bytes)} ${v.count}× ${k} ${v.shape}`) }];
  }));
  // Ponecháme i původní přiřazení, aby součty šlo porovnat s předchozím měřením.
  const gpuOwners = new Map();
  for (const item of map.gpuOwners) {
    const key = JSON.stringify([item.kind, item.label, item.evidence]);
    if (!gpuOwners.has(key)) gpuOwners.set(key, { label: item.label, kind: item.kind, evidence: item.evidence,
      count: 0, bytes: 0, unresolvedBeforeBytes: 0, byUsage: {}, byLegacy: {}, samples: [] });
    const row = gpuOwners.get(key);
    row.count++;
    row.bytes += item.bytes;
    if (/^(bez vlastníka|nekreslené:)|(^|\.)scene\.children(?:\.|$)/.test(item.legacy)) {
      row.unresolvedBeforeBytes += item.bytes;
    }
    row.byUsage[item.usage] = (row.byUsage[item.usage] ?? 0) + item.bytes;
    row.byLegacy[item.legacy] = (row.byLegacy[item.legacy] ?? 0) + item.bytes;
    if (row.samples.length < 3 || item.bytes > row.samples.at(-1).bytes) {
      row.samples.push({ bytes: item.bytes, shape: item.shape, imageOrigin: item.imageOrigin, ...item.allocation });
      row.samples.sort((a, b) => b.bytes - a.bytes);
      if (row.samples.length > 3) row.samples.pop();
    }
  }
  const rankedOwners = audit ? [...gpuOwners.values()].sort((a, b) => b.unresolvedBeforeBytes - a.unresolvedBeforeBytes || b.bytes - a.bytes) : undefined;
  const result = { video, gpuOwners: rankedOwners, label, quality, missing, loadedMB, dirtyMB: mb(dirty), cleanMB: mb(clean), heapMB: mb(heap.usedSize), buffersMB: mb(heap.backingStorageSize ?? 0), foundMB: mb(map.total), beforeGc, afterGc,
    three: map.three, parts: parts && { MB: mb(parts.bytes), list: parts.breakdown.map((b) => `${mb(b.bytes)} ${b.types} ${b.where}`) },
    groups: Object.fromEntries(groups.map(([k, v]) => [k, [mb(v.bytes), v.count]])), top: map.top.map((b) => `${mb(b.bytes)} ${b.path}`), imagesMB: mb(map.imageBytes), images: map.images.map((b) => `${mb(b.bytes)} ${b.path}`), errors };
  console.log(JSON.stringify({ ...result, groups: undefined, video: undefined, gpuOwners: undefined, top: undefined, images: undefined }, null, 1));
  console.log(groups.slice(0, 45).map(([k, v]) => `${String(mb(v.bytes)).padStart(7)} MB ${String(v.count).padStart(6)}× ${k}`).join('\n'));
  for (const [kind, v] of Object.entries(video)) console.log(`\n${kind} ${v.MB} MB:\n${v.top.slice(0, 8).join('\n')}`);
  if (rankedOwners) console.log('\nGPU podle vlastníka (dříve nepřiřazené / celkem):\n' + rankedOwners.slice(0, 10)
    .map(row => `${mb(row.unresolvedBeforeBytes)} / ${mb(row.bytes)} MiB ${row.count}× ${row.kind} ${row.label}`).join('\n'));
  console.log('\nplátna a bitmapy:\n' + result.images.slice(0, 20).join('\n'));
  console.log('\nnejvětší pole:\n' + result.top.slice(0, 40).join('\n'));
  return result;
  };
  const results = [await measure('start')];
  if (process.argv.includes('--views')) {
    results.length = 0;
    for (const [name, lat, lon] of [['centrum Václavské náměstí', 50.0813, 14.4280], ['nábřeží Smetanovo', 50.0840, 14.4135], ['zeleň Kinského zahrada', 50.0800, 14.3995]]) {
      const [x, z] = toLocal(lat, lon);
      await page.evaluate(([x, z]) => {
        window.__gpu.beginWindow?.();
        window.game.player.spawn(x, z, 0);
      }, [x, z]);
      await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 300) && !window.game.world.missingAround(x, z).missing, [x, z], { timeout: 600000 });
      await waitForSim(page, 8, 900_000);
      await page.waitForTimeout(20000);
      results.push(await measure(name));
      if (arg('out')) writeFileSync(arg('out'), JSON.stringify(results, null, 1));
    }
  }
  if (process.argv.includes('--drive')) {
    // cestou se město nekreslí, softwarové vykreslování by na něj čekalo minuty
    await installQuiet(page);
    await page.evaluate(() => { window.__quiet = true; });
    // Hrad, Nové Město, Vinohrady, Smíchov, Karlín a zpět; na každém místě jede provoz a MHD
    for (const [x, z] of [[-1500, -250], [300, 900], [1600, 1100], [-1200, 1700], [1700, -700], [0, 0]]) {
      await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), [x, z]);
      await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 300), [x, z], { timeout: 120000 });
      await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    }
    await page.evaluate(() => {
      window.__gpu.beginWindow?.();
      window.__quiet = false;
    });
    await page.waitForTimeout(12000);
    results.push(await measure('po jízdě'));
  }
  if (arg('out')) writeFileSync(arg('out'), JSON.stringify(results, null, 1));
} finally { await browser.close(); await server?.close(); }
