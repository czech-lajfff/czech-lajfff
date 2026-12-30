// Kontrola nasazené simulace nebo webu bez prohlížeče: hlavičky, mezipaměť, komprese, 404, přístup.
// Použití: node tools/check-deploy.mjs <adresa> [--mode=password|public|web] [--commit=<sha>]
//   heslo jen z prostředí: TEST_USER a TEST_PASSWORD
// Skončí kódem 1, když některá kontrola nevyjde. Heslo nevypisuje.
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { analyticsHeaders, APP_URL, webHeaders } from './cloudflare-package.mjs';
import { securityHeaders } from './lib/security-headers.mjs';

/**
 * Soubory simulace kontrolované z hlediska stavu, mezipaměti a Brotli.
 * roads.bin má vlastní kompresi uvnitř (pravidlo COMPRESSED v cloudflare-release.mjs ho vynechává),
 * proto se u něj ověřuje jen stav, velikost a immutable. region/lines.bin a people-light/woman.glb
 * komprimuje jak Cloudflare (application/wasm), tak Caddy (precompressed br z tools/precompress.mjs).
 */
export function appAssetChecks(fingerprint) {
  return [
    ...(fingerprint ? [
      { path: `/data/${fingerprint}/world/index.json`, label: 'data world/index.json', immutable: true, brotli: true },
      { path: `/data/${fingerprint}/roads.bin`, label: 'data roads.bin', immutable: true, brotli: false },
      { path: `/data/${fingerprint}/region/lines.bin`, label: 'data region/lines.bin', immutable: true, brotli: true },
    ] : []),
    { path: '/people-light/woman.glb', label: 'model people-light/woman.glb', immutable: false, brotli: true },
  ];
}

/** Vyhodnotí odpověď pro jednu položku z appAssetChecks. */
export function evaluateAssetResponse(spec, status, size, headers) {
  const cacheControl = headers.get('cache-control') ?? '';
  const encoding = headers.get('content-encoding');
  const results = [{
    name: `${spec.label}: 200${spec.immutable ? ' a immutable' : ''}`,
    ok: status === 200 && size > 0 && (!spec.immutable || cacheControl.includes('immutable')),
    detail: `${status} ${size === 0 ? 'prázdná odpověď' : cacheControl}`.trim(),
  }];
  if (spec.brotli) {
    results.push({
      name: `${spec.label}: Brotli`,
      ok: encoding === 'br',
      detail: String(encoding),
    });
  }
  return results;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string', default: 'password' },
      commit: { type: 'string' },
      // Zachováno bez účinku, aby nespadly dosavadní příkazy a workflow.
      'no-brotli-bin': { type: 'boolean', default: false },
    },
  });
  const base = new URL(positionals[0]);
  const locked = values.mode === 'password', web = values.mode === 'web';
  if (!['password', 'public', 'web'].includes(values.mode)) throw new Error('--mode je password, public, nebo web');
  const user = process.env.TEST_USER ?? '', password = process.env.TEST_PASSWORD ?? '';
  if (locked && (!user || !password)) throw new Error('Chybí TEST_USER a TEST_PASSWORD v prostředí.');
  const auth = locked ? { authorization: 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64') } : {};

  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'OK   ' : 'CHYBA'} ${name}${ok || !detail ? '' : ` (${detail})`}`);
  };
  const get = (path, headers = auth) => fetch(new URL(path, base), { headers, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  const cache = (r) => r.headers.get('cache-control') ?? '';

  if (values['no-brotli-bin']) console.log('POZN  přepínač --no-brotli-bin už není potřeba a nemá žádný účinek');

  // Úvodní stránka jako prohlížeč: bez Accept: text/html do ní Cloudflare nic nevkládá a vložený skript by nebyl vidět.
  const home = await get('/', { ...auth, accept: 'text/html' });
  const html = await home.text();
  check('/ vrací 200 a HTML', home.status === 200 && /text\/html/.test(home.headers.get('content-type') ?? ''), `stav ${home.status}`);
  check('/ se vždy ověřuje', /no-cache|max-age=0/.test(cache(home)), cache(home));
  const expected = web ? webHeaders(securityHeaders()) : locked ? securityHeaders() : analyticsHeaders(securityHeaders());
  for (const [name, value] of Object.entries(expected)) {
    check(`hlavička ${name}`, home.headers.get(name) === value, String(home.headers.get(name)));
  }
  check('bez cookies a vložených adres Cloudflare', !home.headers.has('set-cookie') && !html.includes('/cdn-cgi/'), String(home.headers.get('set-cookie')));
  // Měřicí skript vkládá Cloudflare podle svého nastavení, ne nasazená verze: návrat na starší by nepomohl, proto jen upozornění.
  const beacons = html.match(/<script\b[^>]*static\.cloudflareinsights\.com\/beacon\.min\.js/gi)?.length ?? 0;
  if (locked) check('bez měření Cloudflare', !html.includes('cloudflareinsights'));
  else if (beacons > 1) console.log(`POZN  POZOR: měřicích skriptů Cloudflare Web Analytics je ve stránce ${beacons}, má být jeden; opravit v nastavení Cloudflare`);
  else if (!beacons) console.log('POZN  ve stránce není měřicí skript Cloudflare Web Analytics, návštěvy se nepočítají; zapíná se v nastavení Cloudflare');
  check('chybí Last-Modified a Server od Caddy', !home.headers.has('last-modified') && !/caddy/i.test(home.headers.get('server') ?? ''));

  const version = await (await get('/version.json')).json().catch(() => ({}));
  check('version.json má verzi a commit', Boolean(version.version && version.commit), JSON.stringify(version));
  if (values.commit) check('běží očekávaný commit', version.commit === values.commit, version.commit);

  if (web) await checkWeb(); else await checkApp();
  // Požadavek bez šifrování: prohlížeče ho na doméně .dev samy nepošlou, proto je to jen upozornění.
  if (base.protocol === 'https:') {
    const plain = await fetch('http://' + base.host + '/', { redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (plain && !/^https:/.test(plain.headers.get('location') ?? '')) console.log(`POZN  http:// nepřesměruje na https:// (stav ${plain.status}); u adres .dev to nevadí, prohlížeče jdou díky HSTS preload vždy přes https`);
  }
  console.log(failed ? `Neprošlo kontrol: ${failed}` : 'Všechny kontroly prošly.');
  process.exitCode = failed ? 1 : 0;

  async function checkWeb() {
    check('úvod odkazuje na simulaci', html.includes(APP_URL));
    check('bez noindex', !home.headers.has('x-robots-tag') && !/<meta name="robots" content="[^"]*noindex/.test(html));
    const robots = await get('/robots.txt');
    check('robots.txt web nezakazuje', robots.status === 200 && !/^\s*Disallow:\s*\/\s*$/m.test(await robots.text()), `stav ${robots.status}`);
    for (const [, path] of html.matchAll(/(?:href|src)="(\/[^"/][^"#]*)"/g)) {
      const r = await get(path);
      await r.arrayBuffer();
      check(`${path} vrací 200`, r.status === 200, `stav ${r.status}`);
    }
    for (const path of ['/neexistuje', '/_headers', '/.env', '/nastaveni.json']) {
      const r = await get(path);
      check(`${path}: stránka 404`, r.status === 404 && /text\/html/.test(r.headers.get('content-type') ?? ''), `stav ${r.status}`);
    }
  }

  async function checkApp() {
    const script = /<script[^>]+src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
    const js = script ? await get('/' + script, { ...auth, 'accept-encoding': 'br' }) : null;
    const code = js ? await js.text() : '';
    check('hlavní skript: 200 a immutable', js?.status === 200 && cache(js).includes('immutable'), js ? `${js.status} ${cache(js)}` : 'skript nenalezen');
    check('hlavní skript: Brotli', js?.headers.get('content-encoding') === 'br', String(js?.headers.get('content-encoding')));
    const fingerprint = /\b[a-f0-9]{64}\b(?=\/)/.exec(code)?.[0];
    check('otisk dat ve skriptu', Boolean(fingerprint));
    for (const spec of appAssetChecks(fingerprint)) {
      const r = await get(spec.path, { ...auth, 'accept-encoding': 'br' });
      const size = (await r.arrayBuffer()).byteLength;
      for (const res of evaluateAssetResponse(spec, r.status, size, r.headers)) {
        check(res.name, res.ok, res.detail);
      }
    }
    if (fingerprint) {
      const missing = await get(`/data/${fingerprint}/neexistuje.bin`);
      check('chybějící data: 404 bez trvalého uložení', missing.status === 404 && !/immutable|max-age=[1-9]/.test(cache(missing)), `${missing.status} ${cache(missing)}`);
    }
    const texture = await get('/textures/surface-atlas.webp');
    const etag = texture.headers.get('etag');
    await texture.arrayBuffer();
    check('soubor bez otisku má ETag', texture.status === 200 && Boolean(etag), `${texture.status}`);
    if (etag) check('nezměněný soubor vrací 304', (await get('/textures/surface-atlas.webp', { ...auth, 'if-none-match': etag })).status === 304);
    for (const path of ['/.env', '/CLAUDE.md', '/src/main.ts', '/Dockerfile', '/_headers', script ? `/${script}.map` : '/x.map']) {
      const r = await get(path);
      check(`${path} není dostupné`, r.status === 404, `stav ${r.status}`);
    }
    if (locked) {
      const paths = ['/', '/version.json', '/textures/surface-atlas.webp', ...(script ? ['/' + script] : []), ...(fingerprint ? [`/data/${fingerprint}/roads.bin`] : [])];
      for (const path of paths) {
        const r = await get(path, {});
        check(`${path} bez hesla: 401, neukládá se`, r.status === 401 && cache(r) === 'no-store' && /^Basic /.test(r.headers.get('www-authenticate') ?? ''), `${r.status} ${cache(r)}`);
      }
      const wrong = await get('/', { authorization: 'Basic ' + Buffer.from(`${user}:spatne-heslo-123456`).toString('base64') });
      check('špatné heslo: 401', wrong.status === 401, `stav ${wrong.status}`);
      check('noindex', (home.headers.get('x-robots-tag') ?? '').includes('noindex'));
    } else {
      check('bez noindex', !home.headers.has('x-robots-tag'));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
