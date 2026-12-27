import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { analyticsHeaders, APP_URL, webHeaders } from '../../tools/cloudflare-package.mjs';
import { securityHeaders } from '../../tools/lib/security-headers.mjs';

const BEACON = '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v1" data-cf-beacon=\'{"token":"test"}\'></script>';
const HEADERS = { web: webHeaders(securityHeaders()), public: analyticsHeaders(securityHeaders()), password: securityHeaders() };

let server;
afterEach(() => server?.close());

/** Adresa za maketou Cloudflare: `inject` vloží do stránky, jen když si o ni řekne prohlížeč (Accept: text/html). */
async function check(inject, { mode = 'web', headers = {} } = {}) {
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
    execFile(process.execPath, ['tools/check-deploy.mjs', `http://127.0.0.1:${server.address().port}`, `--mode=${mode}`], { env }, (error, stdout) => done({ code: error?.code ?? 0, stdout }));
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
