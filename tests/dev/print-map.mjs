// Mapa stop (`src/world/ultra/printMap.ts`) samostatně bez hry: kreslení nesmí hlásit chybu WebGL, zmenšené úrovně musí odpovídat
// průměru základní a postupné přikreslování musí dát totéž co celé okno. Trvá pár sekund.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/print-map.mjs   (Firefox PW_BROWSER=firefox, bez GPU PW_GL=mesa pod xvfb-run)
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser(), page = await browser.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
// prázdná stránka na stejné adrese: moduly dodá vývojový server, hra se nespustí
const base = new URL('__stopy', process.env.GAME_URL ?? 'http://localhost:5173/').href;
await page.route(base, (r) => r.fulfill({ contentType: 'text/html', body: '<canvas id="c"></canvas>' }));
await page.goto(base);
const result = await page.evaluate(async () => {
  const load = (p) => import(/* @vite-ignore */ p);
  const { PrintMap } = await load('/src/world/ultra/printMap.ts'), { PrintLog, GROUND_LAYER } = await load('/src/world/printLog.ts'), { printUniforms } = await load('/src/world/groundTread.ts');
  const source = await (await fetch('/src/world/ultra/printMap.ts')).text(), THREE = await load(source.match(/from "([^"]*three[^"]*)"/)[1]);
  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') }), gl = renderer.getContext(), errors = [];
  const check = (what) => { for (let e; (e = gl.getError());) errors.push(`${what}: ${e}`); };
  const read = (map, l) => {
    const t = map.target, n = t.width >> l, px = new Uint8Array(n * n * 4), out = new Uint8Array(n * n);
    renderer.setRenderTarget(t, 0, l); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px); renderer.setRenderTarget(null);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
    return { n, out };
  };
  const draw = (step) => {
    const log = new PrintLog(), map = new PrintMap(renderer, log);
    map.update(0, 0, true, 1); check('prázdná');
    for (let i = 0; i < 1200; i++) {
      log.boots.push(((i * 37) % 440) / 10 - 22, ((i * 91) % 431) / 10 - 21.5, i, 0.3, 0.11, i % 9 ? 0 : [2, 4, 5][i % 3 ? 0 : 1 + (i / 9) % 2], i % 2 ? 1 : -1, 0, GROUND_LAYER);
      if (i % step === step - 1) map.update(0, 0, true, 1);
    }
    map.update(0, 0, true, 1); check(`po ${step}`);
    return map;
  };
  const parts = draw(100), whole = draw(1200);
  whole.drawn = [0, 0, 0]; whole.window.x = 1e9; whole.update(0, 0, true, 1); check('celé okno');
  const levels = [];
  for (let l = 0; l < 7; l++) {
    const a = read(parts, l), b = read(whole, l), sum = (v) => v.reduce((s, x) => s + x, 0) / v.length;
    let worst = 0; for (let i = 0; i < a.out.length; i++) worst = Math.max(worst, Math.abs(a.out[i] - b.out[i]));
    levels.push({ l, mean: +sum(a.out).toFixed(3), meanWhole: +sum(b.out).toFixed(3), worst });
  }
  check('čtení');
  const px = new Uint8Array(4), time = (run) => { const all = []; for (let i = 0; i < 7; i++) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = performance.now(); run(i); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); all.push(performance.now() - t); } return +all.sort((x, y) => x - y)[3].toFixed(1); };
  const ms = { nove: time((k) => { for (let i = 0; i < 20; i++) parts.log.boots.push(i - 10, k, 0, 0.3, 0.1, 0, 1, 0, GROUND_LAYER); parts.update(0, 0, true, 1); }), cele: time(() => { whole.window.x = 1e9; whole.update(0, 0, true, 1); }) };
  const bound = printUniforms.uPrintAt.value.w; parts.dispose(); whole.dispose(); check('uvolnění');
  return { errors, levels, ms, bound, renderer: gl.getParameter(gl.VERSION) };
});
console.log(JSON.stringify(result, null, 1));
await browser.close();
assert.deepEqual(result.errors, [], 'kreslení mapy hlásí chybu WebGL');
assert.deepEqual(errors, [], 'chyby v konzoli');
assert.equal(result.bound, 1);
const base0 = result.levels[0].mean;
assert.ok(base0 > 0.5, 'v mapě nejsou otisky');
for (const v of result.levels) {
  assert.ok(Math.abs(v.mean - base0) < 0.6 && Math.abs(v.meanWhole - base0) < 0.6, `úroveň ${v.l} neodpovídá průměru základní`);
  assert.ok(v.worst <= 3, `úroveň ${v.l}: přikreslená mapa se liší od celé o ${v.worst}`);
}
console.log('✓ mapa stop: bez chyb WebGL, zmenšené úrovně odpovídají, přikreslení = celé okno');
