// Z čeho se skládá paměť grafické karty a co zbývá v paměti stránky po doběhnutí front.
// Paměť karty sčítá přímo volání WebGL (buffery, textury, renderbuffery), takže nezávisí na stroji; rozlišení okna ji ovlivňuje.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/gpu-map.mjs [--quality=ultra] [--far=2048] [--out=soubor.json]; bez GPU PW_GL=mesa pod xvfb-run
// --far nastaví `farTexturePx` přes uložené nastavení (parametr ?quality by ho přepsal předvolbou).
import { writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (n, v) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? v, quality = arg('quality', 'ultra'), MB = 1048576;
const far = Number(arg('far', 0));
const mb = (n) => Math.round(n / MB * 10) / 10;

/** účetní kniha alokací na kartě; běží v každé stránce před skripty simulace */
const ledger = () => {
  const P = WebGL2RenderingContext.prototype, live = new Map(), G = WebGL2RenderingContext;
  window.__gpu = live;
  const BPP = new Map([[G.R8, 1], [G.RG8, 2], [G.RGB8, 4], [G.RGBA8, 4], [G.SRGB8_ALPHA8, 4], [G.SRGB8, 4], [G.RGB, 4], [G.RGBA, 4], [G.RED, 1], [G.R16F, 2], [G.RG16F, 4], [G.RGBA16F, 8], [G.R32F, 4], [G.RG32F, 8], [G.RGBA32F, 16],
    [G.DEPTH_COMPONENT16, 2], [G.DEPTH_COMPONENT24, 4], [G.DEPTH_COMPONENT32F, 4], [G.DEPTH24_STENCIL8, 4], [G.DEPTH32F_STENCIL8, 8], [G.R11F_G11F_B10F, 4], [G.RGB10_A2, 4], [G.RGB16F, 8], [G.R8UI, 1], [G.R16UI, 2], [G.R32UI, 4], [G.RGBA8UI, 4], [G.RGBA32UI, 16], [G.RGBA32I, 16]]);
  const bpp = (f) => BPP.get(f) ?? 4;
  const BIND = { [G.ARRAY_BUFFER]: G.ARRAY_BUFFER_BINDING, [G.ELEMENT_ARRAY_BUFFER]: G.ELEMENT_ARRAY_BUFFER_BINDING, [G.UNIFORM_BUFFER]: G.UNIFORM_BUFFER_BINDING, [G.PIXEL_PACK_BUFFER]: G.PIXEL_PACK_BUFFER_BINDING };
  const TEX = { [G.TEXTURE_2D]: G.TEXTURE_BINDING_2D, [G.TEXTURE_2D_ARRAY]: G.TEXTURE_BINDING_2D_ARRAY, [G.TEXTURE_3D]: G.TEXTURE_BINDING_3D, [G.TEXTURE_CUBE_MAP]: G.TEXTURE_BINDING_CUBE_MAP };
  const bound = (gl, target) => gl.getParameter(TEX[target] ?? (target >= G.TEXTURE_CUBE_MAP_POSITIVE_X && target <= G.TEXTURE_CUBE_MAP_NEGATIVE_Z ? G.TEXTURE_BINDING_CUBE_MAP : G.TEXTURE_BINDING_2D));
  const tex = (obj, key, bytes, what) => { if (!obj) return; let e = live.get(obj); if (!e) live.set(obj, e = { kind: 'textura', levels: new Map(), what, bytes: 0 }); e.bytes += bytes - (e.levels.get(key) ?? 0); e.levels.set(key, bytes); if (key === '0:' + 0 || !e.what) e.what = what; };
  const wrap = (name, after) => { const f = P[name]; P[name] = function (...a) { const r = f.apply(this, a); after(this, a); return r; }; };
  wrap('bufferData', (gl, [target, data]) => { const b = gl.getParameter(BIND[target] ?? G.ARRAY_BUFFER_BINDING); if (b) live.set(b, { kind: 'buffer', bytes: typeof data === 'number' ? data : data?.byteLength ?? 0 }); });
  wrap('texImage2D', (gl, a) => { const src = a.length === 6 ? a[5] : null, w = src ? src.width : a[3], h = src ? src.height : a[4]; tex(bound(gl, a[0]), `${a[1]}:${a[0]}`, w * h * bpp(a[2]), `${w}×${h} f${a[2]}`); });
  wrap('texImage3D', (gl, a) => tex(bound(gl, a[0]), `${a[1]}:0`, a[3] * a[4] * a[5] * bpp(a[2]), `${a[3]}×${a[4]}×${a[5]} f${a[2]}`));
  const storage = (gl, [target, levels, format, w, h, d = 1]) => { let n = 0; for (let l = 0; l < levels; l++) n += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === G.TEXTURE_3D ? Math.max(1, d >> l) : d) * bpp(format); tex(bound(gl, target), 'vse', n * (target === G.TEXTURE_CUBE_MAP ? 6 : 1), `${w}×${h}${d > 1 ? `×${d}` : ''} f${format}${levels > 1 ? ' mip' : ''}`); };
  wrap('texStorage2D', storage); wrap('texStorage3D', storage);
  wrap('generateMipmap', (gl, [target]) => { const e = live.get(bound(gl, target)); if (!e || e.levels.has('vse') || e.levels.has('mip')) return; const base = [...e.levels].filter(([k]) => k.startsWith('0:')).reduce((s, [, v]) => s + v, 0); e.levels.set('mip', base / 3); e.bytes += base / 3; e.what += ' mip'; });
  const rb = (gl, samples, format, w, h) => { const o = gl.getParameter(G.RENDERBUFFER_BINDING); if (o) live.set(o, { kind: 'renderbuffer', bytes: w * h * bpp(format) * Math.max(1, samples), what: `${w}×${h} f${format} ×${Math.max(1, samples)}` }); };
  wrap('renderbufferStorage', (gl, [, f, w, h]) => rb(gl, 1, f, w, h)); wrap('renderbufferStorageMultisample', (gl, [, s, f, w, h]) => rb(gl, s, f, w, h));
  for (const n of ['deleteBuffer', 'deleteTexture', 'deleteRenderbuffer']) wrap(n, (gl, [o]) => live.delete(o));
};

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(600_000 * T);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(ledger);
  await fixClock(page, [2026, 12, 10]);
  const url = gameUrl();
  if (far) await page.addInitScript(([q, px]) => localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: q, qualityChosen: true, farTexturePx: px })), [quality, far]);
  else url.searchParams.set('quality', quality);
  await page.goto(url.href); await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 * T });
  if (quality === 'ultra') await waitForUltra(page, { timeoutMs: 400_000 * T });
  // fronty se vyprazdňují po snímcích: bez čekání by je softwarové kreslení nechalo plné
  await page.waitForFunction(() => { const g = window.game; return !g.world.lodPending && !g.terrain.uploading && !g.terrain.patching; }, null, { timeout: 600_000 });
  await waitForSim(page, 5, Math.max(30_000, (5) * 6000));
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(800); }
  const heap = await cdp.send('Runtime.getHeapUsage');
  const r = await page.evaluate(() => {
    const g = window.game, sum = {}, top = [];
    for (const e of window.__gpu.values()) { const s = sum[e.kind] ??= [0, 0]; s[0] += e.bytes; s[1]++; if (e.kind !== 'buffer') top.push([e.bytes, `${e.kind} ${e.what}`]); }
    const big = {}; for (const [b, w] of top) { const x = big[w] ??= [0, 0]; x[0] += b; x[1]++; }
    const geo = {}, held = {}, seen = new Set();
    g.scene.traverse((o) => {
      const gm = o.geometry; if (!gm) return;
      let name = o.name; for (let p = o.parent; p && !name; p = p.parent) name = p.name;
      let top = o; while (top.parent && top.parent !== g.scene) top = top.parent;
      const key = `${top.name || top.type}/${(name || '?').replace(/[-:]?-?\d+(,-?\d+)?(:\d+)?$/, '')}`;
      for (const a of [...Object.values(gm.attributes), gm.index, o.instanceMatrix, o.instanceColor]) {
        const x = a?.data ?? a; if (!x || seen.has(x)) continue; seen.add(x);
        let bytes, js = 0;
        try { bytes = x.array.byteLength; js = bytes; } catch { bytes = x.count * (x.itemSize ?? x.stride) * x.array.BYTES_PER_ELEMENT; }
        geo[key] = (geo[key] ?? 0) + bytes; held[key] = (held[key] ?? 0) + js;
      }
    });
    return { sum, big: Object.entries(big).sort((a, b) => b[1][0] - a[1][0]).slice(0, 40), geo: Object.entries(geo).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, v, held[k]]) };
  });
  console.log(`JS po úklidu ${mb(heap.usedSize + (heap.backingStorageSize ?? 0))} MB (halda ${mb(heap.usedSize)})`);
  console.log('karta:', Object.entries(r.sum).map(([k, [b, n]]) => `${k} ${mb(b)} MB (${n})`).join(', '));
  console.log('\ntextury a cíle:'); for (const [w, [b, n]] of r.big) console.log(`${String(mb(b)).padStart(7)} MB ${n}× ${w}`);
  console.log('\ngeometrie scény (karta / z toho i v paměti stránky):'); for (const [k, v, h] of r.geo) console.log(`${String(mb(v)).padStart(7)} / ${String(mb(h)).padStart(6)} MB ${k}`);
  console.log(errors.length ? `chyby: ${errors.slice(0, 3)}` : 'bez chyb');
  if (arg('out')) writeFileSync(arg('out'), JSON.stringify({ quality, js: heap, ...r }, null, 1));
} finally { await browser.close(); }
