import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { brotliCompressSync } from 'node:zlib';
import { afterEach, expect, it } from 'vitest';
import { analyticsHeaders, APP_URL, webHeaders } from '../../tools/cloudflare-package.mjs';
import { appAssetChecks, evaluateAssetResponse } from '../../tools/check-deploy.mjs';
import { securityHeaders } from '../../tools/lib/security-headers.mjs';

const BEACON = '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v1" data-cf-beacon=\'{"token":"test"}\'></script>';
const HEADERS = { web: webHeaders(securityHeaders()), public: analyticsHeaders(securityHeaders()), password: securityHeaders() };

let server;
afterEach(() => server?.close());

/** Adresa za maketou Cloudflare: `inject` vloží do stránky, jen když si o ni řekne prohlížeč (Accept: text/html). */
async function check(inject, { mode = 'web', headers = {}, extraArgs = [] } = {}) {
  server = createServer((req, res) => {
    const send = (status, type, body, extra = {}) => { res.writeHead(status, { 'content-type': type, ...extra }); res.end(body); };
    if (req.url === '/') {
      const extra = /text\/html/.test(req.headers.accept ?? '') ? inject : '';
      return send(200, 'text/html', `<a href="${APP_URL}">Simulace</a>${extra}`, { ...HEADERS[mode], 'cache-control': 'no-cache', ...headers });
    }
    if (req.url === '/version.json') return send(200, 'application/json', '{"version":"alfa-1","commit":"abc"}');
    if (req.url === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nAllow: /\n');
    return send(404, 'text/html', 'Nenalezeno');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return new Promise((done) => {
    const env = { ...process.env, TEST_USER: 'test', TEST_PASSWORD: 'test' };
    execFile(process.execPath, ['tools/check-deploy.mjs', `http://127.0.0.1:${server.address().port}`, `--mode=${mode}`, ...extraArgs], { env }, (error, stdout) => done({ code: error?.code ?? 0, stdout }));
  });
}

it('jeden měřicí skript Cloudflare projde bez upozornění', async () => {
  const { code, stdout } = await check(BEACON);
  expect(stdout).toContain('Všechny kontroly prošly.');
  expect(stdout).not.toContain('POZN');
  expect(code).toBe(0);
});

it('chybějící měřicí skript jen ohlásí, nasazení neshodí', async () => {
  const { code, stdout } = await check('');
  expect(stdout).toMatch(/^POZN {2}ve stránce není měřicí skript/m);
  expect(stdout).not.toContain('CHYBA');
  expect(code).toBe(0);
});

it('dva měřicí skripty výrazně ohlásí s počtem, nasazení neshodí', async () => {
  const { code, stdout } = await check(BEACON + BEACON);
  expect(stdout).toMatch(/^POZN {2}POZOR: měřicích skriptů Cloudflare Web Analytics je ve stránce 2,/m);
  expect(stdout).not.toContain('CHYBA');
  expect(code).toBe(0);
});

it('veřejná simulace skript povoluje, zkušební verze za heslem ho mít nesmí', async () => {
  const open = await check(BEACON, { mode: 'public' });
  server.close();
  const locked = await check(BEACON, { mode: 'password' });
  for (const { stdout } of [open, locked]) expect(stdout).toContain('OK    hlavička Content-Security-Policy');
  expect(open.stdout).not.toMatch(/POZN|měření Cloudflare/);
  expect(locked.stdout).toContain('CHYBA bez měření Cloudflare');
});

it('cookies a jiný zásah Cloudflare do stránky jsou dál chyba', async () => {
  for (const args of [['<script src="/cdn-cgi/scripts/x.js"></script>'], [BEACON, { headers: { 'set-cookie': 'a=b' } }]]) {
    const { code, stdout } = await check(...args);
    server.close();
    expect(stdout).toContain('CHYBA bez cookies a vložených adres Cloudflare');
    expect(code).toBe(1);
  }
});

it('výběr souborů simulace zkouší Brotli na region/lines.bin a woman.glb, u roads.bin ne', () => {
  const fp = 'a'.repeat(64);
  expect(appAssetChecks(fp)).toEqual([
    { path: `/data/${fp}/world/index.json`, label: 'data world/index.json', immutable: true, brotli: true },
    { path: `/data/${fp}/roads.bin`, label: 'data roads.bin', immutable: true, brotli: false },
    { path: `/data/${fp}/region/lines.bin`, label: 'data region/lines.bin', immutable: true, brotli: true },
    { path: '/people-light/woman.glb', label: 'model people-light/woman.glb', immutable: false, brotli: true },
  ]);
  expect(appAssetChecks(undefined)).toEqual([
    { path: '/people-light/woman.glb', label: 'model people-light/woman.glb', immutable: false, brotli: true },
  ]);
});

it('vyhodnocení odpovědi hlídá stav, velikost, immutable i Brotli podle souboru', () => {
  const fp = 'b'.repeat(64);
  const [indexSpec, roadsSpec, linesSpec, modelSpec] = appAssetChecks(fp);
  const imm = 'public, max-age=31536000, immutable';

  expect(evaluateAssetResponse(roadsSpec, 200, 1401741, new Headers({ 'cache-control': imm }))).toEqual([
    { name: 'data roads.bin: 200 a immutable', ok: true, detail: `200 ${imm}` },
  ]);
  expect(evaluateAssetResponse(roadsSpec, 200, 0, new Headers({ 'cache-control': imm }))).toEqual([
    { name: 'data roads.bin: 200 a immutable', ok: false, detail: '200 prázdná odpověď' },
  ]);
  expect(evaluateAssetResponse(indexSpec, 200, 27082, new Headers({ 'cache-control': imm, 'content-encoding': 'br' }))).toEqual([
    { name: 'data world/index.json: 200 a immutable', ok: true, detail: `200 ${imm}` },
    { name: 'data world/index.json: Brotli', ok: true, detail: 'br' },
  ]);
  expect(evaluateAssetResponse(linesSpec, 200, 141219, new Headers({ 'cache-control': imm, 'content-encoding': 'gzip' }))).toEqual([
    { name: 'data region/lines.bin: 200 a immutable', ok: true, detail: `200 ${imm}` },
    { name: 'data region/lines.bin: Brotli', ok: false, detail: 'gzip' },
  ]);
  expect(evaluateAssetResponse(linesSpec, 200, 141219, new Headers({ 'cache-control': 'no-cache', 'content-encoding': 'br' }))).toEqual([
    { name: 'data region/lines.bin: 200 a immutable', ok: false, detail: '200 no-cache' },
    { name: 'data region/lines.bin: Brotli', ok: true, detail: 'br' },
  ]);
  expect(evaluateAssetResponse(modelSpec, 200, 461820, new Headers({ 'cache-control': 'public, max-age=0, must-revalidate', 'content-encoding': 'br' }))).toEqual([
    { name: 'model people-light/woman.glb: 200', ok: true, detail: '200 public, max-age=0, must-revalidate' },
    { name: 'model people-light/woman.glb: Brotli', ok: true, detail: 'br' },
  ]);
  expect(evaluateAssetResponse(modelSpec, 200, 461820, new Headers({ 'cache-control': 'no-cache' }))).toEqual([
    { name: 'model people-light/woman.glb: 200', ok: true, detail: '200 no-cache' },
    { name: 'model people-light/woman.glb: Brotli', ok: false, detail: 'null' },
  ]);
});

it('--no-brotli-bin je přijímaný bez účinku s upozorněním', async () => {
  const { code, stdout } = await check(BEACON, { mode: 'web', extraArgs: ['--no-brotli-bin'] });
  expect(stdout).toContain('POZN  přepínač --no-brotli-bin už není potřeba a nemá žádný účinek');
  expect(stdout).toContain('Všechny kontroly prošly.');
  expect(code).toBe(0);
});

it('simulace s --no-brotli-bin dál vyžaduje Brotli na region/lines.bin', async () => {
  const fp = 'c'.repeat(64);
  const imm = 'public, max-age=31536000, immutable';
  const br = (text) => brotliCompressSync(Buffer.from(text));
  server = createServer((req, res) => {
    const send = (status, type, body, extra = {}) => { res.writeHead(status, { 'content-type': type, ...extra }); res.end(body); };
    if (req.url === '/') return send(200, 'text/html', `<script src="./assets/index-12345678.js"></script>${BEACON}`, { ...HEADERS.public, 'cache-control': 'no-cache' });
    if (req.url === '/version.json') return send(200, 'application/json', '{"version":"alfa-1","commit":"abc"}');
    if (req.url === '/assets/index-12345678.js') return send(200, 'application/javascript', br(`const d = "${fp}/";`), { 'cache-control': imm, 'content-encoding': 'br' });
    if (req.url === `/data/${fp}/world/index.json`) return send(200, 'application/json', br('{}'), { 'cache-control': imm, 'content-encoding': 'br' });
    if (req.url === `/data/${fp}/roads.bin`) return send(200, 'application/octet-stream', 'roads', { 'cache-control': imm });
    if (req.url === `/data/${fp}/region/lines.bin`) return send(200, 'application/wasm', 'lines', { 'cache-control': imm });
    if (req.url === '/people-light/woman.glb') return send(200, 'application/wasm', br('glb'), { 'cache-control': 'no-cache', 'content-encoding': 'br' });
    if (req.url === '/textures/surface-atlas.webp') return send(200, 'image/webp', 'img', { etag: '"e1"' });
    return send(404, 'text/html', 'Nenalezeno');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { code, stdout } = await new Promise((done) => {
    execFile(process.execPath, ['tools/check-deploy.mjs', `http://127.0.0.1:${server.address().port}`, '--mode=public', '--no-brotli-bin'], (error, stdout) => done({ code: error?.code ?? 0, stdout }));
  });
  expect(stdout).toContain('POZN  přepínač --no-brotli-bin už není potřeba a nemá žádný účinek');
  expect(stdout).toContain('OK    data roads.bin: 200 a immutable');
  expect(stdout).not.toContain('data roads.bin: Brotli');
  expect(stdout).toContain('CHYBA data region/lines.bin: Brotli (null)');
  expect(stdout).toContain('OK    model people-light/woman.glb: 200');
  expect(stdout).toContain('OK    model people-light/woman.glb: Brotli');
  expect(code).toBe(1);
});
