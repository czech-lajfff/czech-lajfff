import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeVersion, checkOwnership, checkPrevious, createApi, takeFiles } from '../../tools/cloudflare-deploy.mjs';
import { APP_URL, fetchLive, webHeaders, webProblems } from '../../tools/cloudflare-package.mjs';
import { securityHeaders } from '../../tools/lib/security-headers.mjs';

const NAME = 'czech-lajfff', HOST = 'czech-lajfff.rhiz3k.dev';
const json = (status, result, errors = []) => new Response(JSON.stringify({ success: status < 400, result, errors }), { status });

/** API podle tabulky [část adresy, stav, výsledek]; nic mimo tabulku se nesmí volat. */
function fakeApi(routes) {
  const calls = [];
  const api = createApi('tajny-token', 'cislo-uctu', async (url, init) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    const [, status, result] = routes.find(([part]) => url.includes(part)) ?? expect.fail(url);
    return json(status, result, status < 400 ? [] : [{ code: 10000, message: 'chyba' }]);
  });
  return { api, calls };
}
const ourDomain = ['/workers/domains', 200, [{ hostname: HOST, service: NAME }]], noDomain = ['/workers/domains', 200, []], noWorker = ['/deployments', 404], zone = ['/zones?', 200, [{ id: 'z' }]];

describe('vlastnictví adresy před prvním připojením (#1216)', () => {
  it('volná adresa projde a nic nemění', async () => {
    const { api, calls } = fakeApi([noDomain, noWorker, ['/dns_records', 200, []], zone]);
    expect(await checkOwnership(api, NAME, HOST)).toEqual({ attached: false, previous: null });
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
  });

  it('naše připojená adresa nepotřebuje práva k DNS', async () => {
    const { api, calls } = fakeApi([ourDomain, ['/deployments', 200, { deployments: [{ versions: [{ version_id: 'v', percentage: 100 }] }] }]]);
    expect(await checkOwnership(api, NAME, HOST)).toEqual({ attached: true, previous: 'v' });
    expect(calls).toHaveLength(2);
  });

  it('připojená adresa bez známé verze není první nasazení', async () => {
    for (const unknown of [noWorker, ['/deployments', 200, { deployments: [] }], ['/deployments', 200, { deployments: [{ versions: [] }] }]]) {
      await expect(checkOwnership(fakeApi([ourDomain, unknown]).api, NAME, HOST)).rejects.toThrow(/nevrátil běžící verzi.*Nic se nenahrálo/);
    }
  });

  it('běžící verzi čte před nahráním jen jednou: pozdější prázdná odpověď kontrolu dat nevypne', () => {
    // Celý skript ve vlastní složce, s maketou sítě a Wranglerem, který jen zapíše, že se spustil.
    const root = mkdtempSync(join(tmpdir(), 'nasazeni-skript-'));
    const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    try {
      for (const path of ['tools/cloudflare-deploy.mjs', 'deploy/cloudflare/simulace/wrangler.jsonc']) put(path, readFileSync(path, 'utf8'));
      put('hotovo/web/soubory/index.html', 'web');
      put('hotovo/simulace/soubory/soubory.json', JSON.stringify({ previous: null }));
      put('wrangler.mjs', `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(root, 'nahrano'))}, ''); process.exit(1);`);
      put('sit.mjs', `let asked = 0;
        globalThis.fetch = async (url) => {
          const host = 'app.czech-lajfff.rhiz3k.dev', ok = (result) => new Response(JSON.stringify({ success: true, result }));
          if (url.includes('/workers/domains')) return ok([{ hostname: host, service: 'app-czech-lajfff' }]);
          if (url.includes('/deployments')) return ok({ deployments: asked++ ? [] : [{ versions: [{ version_id: 'v', percentage: 100 }] }] });
          if (url === 'https://' + host + '/version.json') return new Response(JSON.stringify({ commit: '${'a'.repeat(40)}' }));
          throw new Error('nečekaný dotaz ' + url);
        };`);
      const { status, stdout } = spawnSync(process.execPath, ['--import', pathToFileURL(join(root, 'sit.mjs')).href, join(root, 'tools/cloudflare-deploy.mjs'), 'simulace', join(root, 'hotovo'), 'b'.repeat(40)], {
        encoding: 'utf8', env: { CLOUDFLARE_API_TOKEN: 'x', CLOUDFLARE_ACCOUNT_ID: 'x', WRANGLER: join(root, 'wrangler.mjs') },
      });
      expect(stdout).toContain('Nic se nenahrálo');
      expect(status).toBe(1);
      expect(existsSync(join(root, 'nahrano'))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('cizí Worker na adrese, cizí Worker téhož jména i vlastní záznam DNS zastaví nasazení', async () => {
    const cases = [
      [[['/workers/domains', 200, [{ hostname: HOST, service: 'cizi' }]]], /patří Workeru „cizi“/],
      [[noDomain, ['/deployments', 200, { deployments: [{ versions: [{ version_id: 'v', percentage: 100 }] }] }], ['/versions', 200, { items: [{ annotations: {} }] }]], /nenahrálo ho toto nasazení/],
      [[noDomain, noWorker, ['/dns_records', 200, [{ name: HOST, type: 'A' }]], zone], /vlastní záznam \(A\)/],
    ];
    for (const [routes, message] of cases) await expect(checkOwnership(fakeApi(routes).api, NAME, HOST)).rejects.toThrow(message);
  });

  it('nedokončené první nasazení jde zopakovat', async () => {
    const { api } = fakeApi([
      noDomain, ['/deployments', 200, { deployments: [{ versions: [{ version_id: 'v', percentage: 100 }] }] }],
      ['/versions', 200, { items: [{ annotations: { 'workers/message': 'Czech LajFFF abc' } }] }], ['/dns_records', 200, []], zone,
    ]);
    expect(await checkOwnership(api, NAME, HOST)).toEqual({ attached: false, previous: 'v' });
  });

  it('chybějící právo k DNS vysvětlí a neprozradí token ani číslo účtu', async () => {
    for (const routes of [[noDomain, noWorker, ['/zones?', 200, []]], [noDomain, noWorker, ['/dns_records', 403], zone]]) {
      const error = await checkOwnership(fakeApi(routes).api, NAME, HOST).catch((e) => e);
      expect(error.message).toMatch(/Zone Read/);
    }
    const error = await activeVersion(fakeApi([['/deployments', 500]]).api, NAME).catch((e) => e);
    expect(error.message).toContain('stav 500');
    expect(error.message).not.toMatch(/tajny-token|cislo-uctu/);
  });
});

describe('web pro Cloudflare', () => {
  const good = { 'index.html': `<script src="/web.js" defer></script><a href="${APP_URL}">`, '404.html': '<meta name="robots" content="noindex">', 'robots.txt': 'User-agent: *\nAllow: /\n' };
  const problems = (files) => webProblems(Object.keys(files), (path) => files[path]);

  it('pustí hotový web a zachytí nehotový', () => {
    expect(problems(good)).toEqual([]);
    expect(problems({ ...good, 'robots.txt': 'User-agent: *\nDisallow: /\n' })).toEqual([expect.stringContaining('robots.txt')]);
    expect(problems({ ...good, 'en/index.html': '<meta name="robots" content="noindex"><script>x</script>' })).toHaveLength(2);
    expect(problems({ ...good, '.env': '' })).toEqual([expect.stringContaining('.env')]);
    expect(problems({ 'index.html': '' })).toHaveLength(2);
  });

  it('přebírá hlavičky simulace, jen CSP má vlastní', () => {
    const app = securityHeaders(), web = webHeaders(app);
    expect(Object.keys(web)).toEqual(Object.keys(app));
    expect(web['Content-Security-Policy']).not.toMatch(/unsafe|wasm/);
    // blob: jen pro náhradní přehrání videa ve web.js
    expect(web['Content-Security-Policy'].match(/[^;]*blob:[^;]*/g)).toEqual([" media-src 'self' blob:"]);
  });
});

describe('neměnné soubory běžící verze', () => {
  const base = 'https://a.test', path = `data/${'a'.repeat(64)}/roads.bin`, data = 'cesty';
  const site = (files, server = 'cloudflare') => async (url) => (url.pathname.slice(1) in files
    ? new Response(files[url.pathname.slice(1)], { headers: { server } }) : new Response('', { status: files.status ?? 404, headers: { server } }));
  const commit = 'c'.repeat(40), manifest = (files) => JSON.stringify({ commit, files });
  const hash = createHash('sha256').update(data).digest('hex');
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nasazeni-test-'));
    vi.stubGlobal('setTimeout', (done) => queueMicrotask(done));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('stáhne jen to, co nová verze nemá', async () => {
    const get = site({ 'soubory.json': manifest({ [path]: hash }), [path]: data });
    expect(await fetchLive(base, dir, () => false, get)).toEqual({ commit, count: 1 });
    expect(readFileSync(join(dir, path), 'utf8')).toBe(data);
    expect(await fetchLive(base, dir, () => true, get)).toEqual({ commit, count: 0 });
  });

  it('první nasazení jen ve vyjmenovaných stavech, výpadek je chyba', async () => {
    const down = (code) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); };
    const load = (get) => fetchLive(base, dir, () => false, get);
    for (const get of [site({}, 'jiny'), down('ENOTFOUND'), down('DEPTH_ZERO_SELF_SIGNED_CERT')]) expect(await load(get)).toBeNull();
    const timeout = async () => { throw new DOMException('timeout', 'TimeoutError'); };
    for (const get of [site({}), site({ status: 503 }, 'jiny'), down('ECONNRESET'), down('EAI_AGAIN'), timeout, site({ 'soubory.json': '<html>' }), site({ 'soubory.json': '{}' }), site({ 'soubory.json': manifest([]) }), site({ 'soubory.json': manifest({}) })]) {
      await expect(load(get)).rejects.toThrow('nic se nenasadí');
    }
  });

  it('odmítne jiný obsah, chybějící soubor i cestu mimo neměnné soubory', async () => {
    await expect(fetchLive(base, dir, () => false, site({ 'soubory.json': manifest({ [path]: hash }), [path]: 'jiné' }))).rejects.toThrow('neodpovídá');
    await expect(fetchLive(base, dir, () => false, site({ 'soubory.json': manifest({ [path]: hash }) }))).rejects.toThrow('stav 404');
    for (const bad of [`data/${'a'.repeat(64)}/../../x`, 'index.html']) {
      await expect(fetchLive(base, dir, () => false, site({ 'soubory.json': manifest({ [bad]: hash }) }))).rejects.toThrow('neplatná cesta');
    }
  });
});

describe('výstup sestavení', () => {
  let dir;
  const put = (path, text = 'x') => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text); };
  const take = () => takeFiles(join(dir, 'hotovo'), 'web', join(dir, 'config'));
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nasazeni-test-'));
    put('hotovo/simulace/soubory/index.html'); put('hotovo/web/soubory/en/index.html', 'nový');
    put('config/web/wrangler.jsonc', 'z repozitáře'); put('config/web/soubory/stary.html');
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  it('předá jen statické soubory, konfigurace zůstane z repozitáře', () => {
    expect(readFileSync(take(), 'utf8')).toBe('z repozitáře');
    expect(readFileSync(join(dir, 'config/web/soubory/en/index.html'), 'utf8')).toBe('nový');
    expect(existsSync(join(dir, 'config/web/soubory/stary.html'))).toBe(false);
  });

  it.each(['web/wrangler.jsonc', 'simulace/not-found.js', 'package.json', 'web/.env'])('odmítne podstrčený soubor %s', (path) => {
    put('hotovo/' + path);
    expect(take).toThrow('jen simulace/soubory a web/soubory');
  });

  it('běžící verzi nahradí jen sestavení, které přibalilo právě její data', async () => {
    const a = 'a'.repeat(40), c = 'c'.repeat(40), live = (commit) => async () => new Response(JSON.stringify({ commit }));
    const check = (previous, get) => { put('soubory.json', JSON.stringify({ previous })); return checkPrevious(dir, HOST, get); };
    await expect(check(a, live(a))).resolves.toBeUndefined();
    const down = async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); };
    for (const [previous, get] of [[a, live(c)], [null, live(a)], [null, live(null)], [a, down], [undefined, live(undefined)], [a, async () => new Response('', { status: 503 })]]) {
      await expect(check(previous, get)).rejects.toThrow('Nic se nenahrálo');
    }
  });

  it('odmítne symbolický odkaz', () => {
    symlinkSync('/etc/passwd', join(dir, 'hotovo/simulace/soubory/odkaz.txt'));
    expect(take).toThrow('odkaz.txt');
  });
});
