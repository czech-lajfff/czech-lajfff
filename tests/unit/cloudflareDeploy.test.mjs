import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const noDomain = ['/workers/domains', 200, []], noWorker = ['/deployments', 404], zone = ['/zones?', 200, [{ id: 'z' }]];

describe('vlastnictví adresy před prvním připojením (#1216)', () => {
  it('volná adresa projde a nic nemění', async () => {
    const { api, calls } = fakeApi([noDomain, noWorker, ['/dns_records', 200, []], zone]);
    expect(await checkOwnership(api, NAME, HOST)).toBe(false);
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
  });

  it('naše připojená adresa nepotřebuje práva k DNS', async () => {
    const { api, calls } = fakeApi([['/workers/domains', 200, [{ hostname: HOST, service: NAME }]]]);
    expect(await checkOwnership(api, NAME, HOST)).toBe(true);
    expect(calls).toHaveLength(1);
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
    expect(await checkOwnership(api, NAME, HOST)).toBe(false);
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

  it('běžící verzi nahradí jen sestavení, které načetlo její data', () => {
    const check = (json) => () => { put('soubory.json', JSON.stringify(json)); checkPrevious(dir, HOST); };
    expect(check({ previous: 'c'.repeat(40) })).not.toThrow();
    for (const json of [{ previous: null }, {}]) expect(check(json)).toThrow('Nic se nenahrálo');
  });

  it('odmítne symbolický odkaz', () => {
    symlinkSync('/etc/passwd', join(dir, 'hotovo/simulace/soubory/odkaz.txt'));
    expect(take).toThrow('odkaz.txt');
  });
});
