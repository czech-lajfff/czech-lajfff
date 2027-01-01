import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, activeVersion, checkOwnership, checkPrevious, createApi, restoreVersion, takeFiles, uploadedVersion, waitForPreparedVersion } from '../../tools/cloudflare-deploy.mjs';
import { APP_URL, fetchLive, webHeaders, webProblems } from '../../tools/cloudflare-package.mjs';
import { LIMITS, headersFile, isReleased, planHistory } from '../../tools/cloudflare-release.mjs';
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

describe('potvrzení přípravné verze', () => {
  const deployment = version => ({ deployments: [{ versions: [{ version_id: version, percentage: 100 }] }] });

  it('po staré, prázdné a cizí odpovědi čeká na přesné ID přípravy', async () => {
    let time = 0;
    const api = vi.fn()
      .mockResolvedValueOnce(deployment('old'))
      .mockResolvedValueOnce({ deployments: [] })
      .mockResolvedValueOnce(deployment('other'))
      .mockResolvedValueOnce(deployment('prepared'));
    const pause = vi.fn(async seconds => { time += seconds * 1000; });
    await expect(waitForPreparedVersion(api, NAME, 'prepared', { pause, now: () => time })).resolves.toBeUndefined();
    expect(api).toHaveBeenCalledTimes(4);
    expect(pause.mock.calls).toEqual([[2], [2], [2]]);
  });

  it('po 60 sekundách ukončí čekání na změnu verze', async () => {
    let time = 0;
    const api = vi.fn().mockResolvedValue(deployment('old'));
    const pause = async seconds => { time += seconds * 1000; };
    await expect(waitForPreparedVersion(api, NAME, 'prepared', { pause, now: () => time })).rejects.toThrow('Cloudflare nepotvrdil přípravnou verzi.');
    expect(time).toBe(60_000);
    expect(api).toHaveBeenCalledTimes(30);
  });

  it('přechodné chyby opakuje, 401 a 403 vrátí hned', async () => {
    const api = vi.fn()
      .mockRejectedValueOnce(new ApiError(503, '/deployments', []))
      .mockRejectedValueOnce(new ApiError(429, '/deployments', []))
      .mockRejectedValueOnce(new DOMException('vypršel dotaz', 'TimeoutError'))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(deployment('prepared'));
    const pause = vi.fn();
    const timing = { pause, now: () => 0 };
    await expect(waitForPreparedVersion(api, NAME, 'prepared', timing)).resolves.toBeUndefined();
    expect(pause.mock.calls).toEqual([[2], [2], [2], [2]]);
    for (const status of [401, 403]) {
      const error = new ApiError(status, '/deployments', []);
      api.mockRejectedValueOnce(error);
      await expect(waitForPreparedVersion(api, NAME, 'prepared', timing)).rejects.toBe(error);
    }
    expect(pause).toHaveBeenCalledTimes(4);
  });

  it('po přerušení těla úspěšné HTTP odpovědi čte přípravnou verzi znovu', async () => {
    const body = new ReadableStream({
      start(controller) { controller.error(new DOMException('přerušené tělo', 'AbortError')); },
    });
    const get = vi.fn().mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(json(200, deployment('prepared')));
    const api = createApi('tajny-token', 'cislo-uctu', get);
    const pause = vi.fn();
    await expect(waitForPreparedVersion(api, NAME, 'prepared', { pause, now: () => 0 })).resolves.toBeUndefined();
    expect(get).toHaveBeenCalledTimes(2);
    expect(pause.mock.calls).toEqual([[2]]);
  });
});

it('návrat potvrdí až jeho konkrétní nasazení, i když původní verze zprvu ještě běží', async () => {
  let time = 60_000;
  const readsAfterPost = [];
  let posted = false;
  const api = async (path, init) => {
    if (path.endsWith('/versions?deployable=true')) return { items: [{ id: 'prepared', annotations: { 'workers/message': 'mine' } }] };
    if (init?.method === 'POST') {
      expect(time).toBe(62_000);
      posted = true;
      return { id: 'rollback-deployment' };
    }
    const [id, version] = posted && time === 62_000 ? ['old-deployment', 'old']
      : time < 62_000 ? ['old-deployment', 'old']
      : time < 66_000 ? ['prepared-deployment', 'prepared'] : ['rollback-deployment', 'old'];
    if (posted) readsAfterPost.push(id);
    return { deployments: [{ id, versions: [{ version_id: version, percentage: 100 }] }] };
  };
  const pause = async seconds => { time += seconds * 1000; };
  const timing = { pause, now: () => time };
  const uploads = Object.assign(new Set(['mine']), timing);
  await expect(restoreVersion(api, NAME, 'old', 'Návrat', uploads, timing)).resolves.toBe(true);
  expect(readsAfterPost).toEqual(['old-deployment', 'prepared-deployment', 'rollback-deployment']);
  expect(time).toBe(66_000);
});

it('prázdný výpis nebo anotace jiné verze ponechají čas na objevení našeho nahrání', async () => {
  const api = vi.fn()
    .mockResolvedValueOnce({ items: [] })
    .mockResolvedValueOnce({ items: [{ id: 'old', annotations: { 'workers/message': 'older upload' } }] })
    .mockResolvedValueOnce({ items: [{ id: 'new', annotations: { 'workers/message': 'this upload' } }] });
  const pause = vi.fn();
  await expect(uploadedVersion(api, NAME, 'this upload', { pause, now: () => 0 })).resolves.toBe('new');
  expect(api.mock.calls.map(([path]) => path)).toEqual(Array(3).fill(`/accounts/:account/workers/scripts/${NAME}/versions?deployable=true`));
  expect(pause.mock.calls).toEqual([[2], [2]]);
});

it.each([
  ['starší verze bez zprávy', 'old', [{ id: 'old' }, { id: 'new', annotations: { 'workers/message': 'mine' } }]],
  ['první verze Workeru bez zprávy', 'new', [{ id: 'new', annotations: { 'workers/message': 'mine' } }]],
])('počká na další výpis po odpovědi: %s', async (_label, unannotated, items) => {
  const api = vi.fn().mockResolvedValueOnce({ items: [{ id: unannotated }] }).mockResolvedValueOnce({ items });
  const pause = vi.fn();
  await expect(uploadedVersion(api, NAME, 'mine', { pause, now: () => 0 })).resolves.toBe('new');
  expect(pause.mock.calls).toEqual([[2]]);
});

it('návrat čeká na anotaci právě běžící verze a až potom ji nahradí', async () => {
  let versionLists = 0, restored = false;
  const api = async (path, init) => {
    if (path.endsWith('/versions?deployable=true')) {
      return { items: [++versionLists === 1 ? { id: 'new' } : { id: 'new', annotations: { 'workers/message': 'mine' } }] };
    }
    if (init?.method === 'POST') {
      expect(versionLists).toBe(2);
      restored = true;
      return { id: 'rollback' };
    }
    return { deployments: [{ id: restored ? 'rollback' : 'active', versions: [{ version_id: restored ? 'old' : 'new', percentage: 100 }] }] };
  };
  const pause = vi.fn();
  await expect(restoreVersion(api, NAME, 'old', 'Návrat', new Set(['mine']), { pause, now: () => 0 })).resolves.toBe(true);
  expect(pause.mock.calls).toEqual([[2]]);
});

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
      for (const path of ['tools/cloudflare-deploy.mjs', 'tools/cloudflare-package.mjs', 'tools/cloudflare-release.mjs', 'tools/lib/security-headers.mjs', 'deploy/cloudflare/simulace/wrangler.jsonc']) put(path, readFileSync(path, 'utf8'));
      put('hotovo/web/soubory/index.html', 'web');
      put('hotovo/simulace/soubory/soubory.json', JSON.stringify({ previous: null }));
      put('hotovo/simulace/soubory/index.html', '<script type="module" src="./assets/index-aaaaaaaa.js"></script>');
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

describe('šíření nové verze po síti Cloudflare', () => {
  const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40), OK = 'Všechny kontroly prošly.';
  /**
   * Celý skript s maketou sítě, času a kontroly zvenčí. `answers` jsou odpovědi adresy po nahrání (poslední se opakuje):
   * nova | stara | csp (nový commit, stará CSP) | vypadek. `checks` jsou výpisy kontroly, prošla jen s OK. `slow` je
   * doba odpovědi v sekundách.
   */
  function deploy(worker, answers, checks, slow = 0, missingModule = false, repeating = false, fault) {
    const root = mkdtempSync(join(tmpdir(), 'nasazeni-sireni-'));
    const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    const lines = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8').split('\n').filter(Boolean) : []);
    try {
      for (const path of ['tools/cloudflare-deploy.mjs', 'tools/cloudflare-package.mjs', 'tools/cloudflare-release.mjs', 'tools/lib/security-headers.mjs', 'deploy/Caddyfile', `deploy/cloudflare/${worker}/wrangler.jsonc`]) put(path, readFileSync(path, 'utf8'));
      put('hotovo/web/soubory/index.html', 'web');
      const nextEntry = 'assets/index-bbbbbbbb.js';
      const oldEntry = repeating ? nextEntry : 'assets/index-aaaaaaaa.js';
      const liveCommit = repeating ? NEW : OLD;
      const liveHash = (repeating ? 'b' : 'a').repeat(64);
      const oldHtml = `<script type="module" src="./${oldEntry}"></script>`;
      put('hotovo/simulace/priprava/_headers', "  Content-Security-Policy: default-src 'none'\n");
      put('hotovo/simulace/priprava/index.html', oldHtml);
      put('hotovo/simulace/priprava/soubory.json', JSON.stringify({ commit: liveCommit, files: { [oldEntry]: liveHash } }));
      put('hotovo/simulace/priprava/version.json', JSON.stringify({ commit: liveCommit }));
      put('hotovo/simulace/soubory/_headers', 'headers B');
      const newHtml = `<script type="module" src="./${nextEntry}"></script>`;
      put('hotovo/simulace/soubory/index.html', newHtml);
      put('hotovo/simulace/soubory/soubory.json', JSON.stringify({ commit: NEW, previous: liveCommit, files: { [nextEntry]: 'b'.repeat(64) } }));
      put('hotovo/simulace/soubory/version.json', JSON.stringify({ commit: NEW }));
      put('wrangler.mjs', `import { appendFileSync } from 'node:fs';
        appendFileSync(${JSON.stringify(join(root, 'nahrano'))}, process.argv.at(-1) + '\\n');
        if (${fault === 'unreliable-output'}) console.log('Deployed build 123, different output format.');
        else console.log('Current Version ID: ' + (process.argv.at(-1).endsWith('(příprava)') ? 'priprava' : 'nova'));
        if (${fault === 'secret-output'}) {
          console.log('wrangler stdout secret-example-TEST-WRANGLER');
          console.error('wrangler stderr bearer CF_TOKEN_EXAMPLE_92929292929292929292');
        }`);
      put('tools/check-deploy.mjs', `import { appendFileSync, readFileSync } from 'node:fs';
        const log = ${JSON.stringify(join(root, 'kontroly'))}, list = ${JSON.stringify(checks)};
        appendFileSync(log, 'x\\n');
        const text = list[Math.min(readFileSync(log, 'utf8').trim().split('\\n').length, list.length) - 1];
        console.log(text); process.exitCode = text === ${JSON.stringify(OK)} ? 0 : 1;`);
      put('sit.mjs', `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
        import childProcess from 'node:child_process';
        import { syncBuiltinESMExports } from 'node:module';
        import { analyticsHeaders, webHeaders } from './tools/cloudflare-package.mjs';
        import { securityHeaders } from './tools/lib/security-headers.mjs';
        const start = Date.now(), web = ${worker === 'web'}, answers = ${JSON.stringify(answers)}, csp = (web ? webHeaders(securityHeaders()) : analyticsHeaders(securityHeaders()))['Content-Security-Policy'];
        let time = start, home = 0, version = 0, restored, rollbackReads = 0, versionReads = 0;
        Date.now = () => time;
        globalThis.setTimeout = (done, ms) => { time += ms; setImmediate(done); };
        process.on('exit', () => console.log('cekalo ' + Math.round((time - start) / 1000)));
        const counter = ${JSON.stringify(join(root, 'nahrano'))};
        const messages = () => existsSync(counter) ? readFileSync(counter, 'utf8').trim().split('\\n') : [];
        const uploads = () => messages().length;
        const prepared = () => !web && !${repeating} && uploads() === 1;
        const uploaded = () => uploads() > (web || ${repeating} ? 0 : 1);
        if (${['phase-b-timeout', 'phase-a-uncertain', 'phase-b-uncertain', 'wrangler-signal', 'wrangler-enoent'].includes(fault)}) {
          const spawn = childProcess.spawnSync;
          childProcess.spawnSync = (command, args, options) => {
            if (args[0].endsWith('/wrangler.mjs')) {
              if (${fault === 'wrangler-signal'}) return { status: null, signal: 'SIGTERM' };
              if (${fault === 'wrangler-enoent'}) return { status: null, error: Object.assign(new Error('chybí program'), { code: 'ENOENT' }) };
              if ((prepared() || ${fault === 'phase-a-uncertain'}) &&
                  options.timeout === 300_000 && options.killSignal === 'SIGKILL') {
                if (${fault === 'phase-b-timeout'}) spawn(command, args, options);
                return { error: Object.assign(new Error('časový limit'), { code: 'ETIMEDOUT' }) };
              }
            }
            return spawn(command, args, options);
          };
          syncBuiltinESMExports();
        }
        const targetLive = ${fault === 'target-live'};
        globalThis.fetch = async (url, init = {}) => {
          url = String(url);
          if (url.endsWith('/${nextEntry}')) return new Response(null, { status: targetLive || (prepared() && !${missingModule}) || uploaded() ? 200 : 404 });
          if (url.endsWith('/soubory.json')) return new Response(JSON.stringify({
            commit: '${NEW}', files: { '${nextEntry}': '${'b'.repeat(64)}' },
          }));
          const ok = (result) => new Response(JSON.stringify({ success: true, result }));
          if (url.includes('/workers/domains')) return ok([{ hostname: web ? 'czech-lajfff.rhiz3k.dev' : 'app.czech-lajfff.rhiz3k.dev', service: web ? 'czech-lajfff' : 'app-czech-lajfff' }]);
          if (url.includes('/subdomain')) {
            if (${fault === 'shared-deadline'}) time = start + 899_000;
            if (${fault === 'secret-output'}) return new Response(JSON.stringify({ errors: [{ code: 997, message: 'do not log API_SECRET_EXAMPLE' }] }), { status: 403 });
            return ok({ enabled: false, previews_enabled: false });
          }
          if (new URL(url).pathname.endsWith('/versions')) {
            if (new URL(url).searchParams.get('deployable') !== 'true') throw new Error('Chybí deployable=true.');
            if (${fault === 'unannotated-versions'}) return ok({ items: ++versionReads === 1 ? [{ id: 'puvodni' }] : [{ id: 'priprava' }, { id: 'puvodni' }] });
            return ok({ items: messages().map(message => ({
              id: message.endsWith('(příprava)') ? 'priprava' : 'nova',
              annotations: {'workers/message': message},
            })).concat({id: 'foreign', annotations: {'workers/message': 'Czech LajFFF ' + '${NEW}'}}).reverse() });
          }
          if (url.includes('/deployments')) {
            if (init.method === 'POST') {
              if (${fault === 'restore-forbidden'}) return new Response('{}', { status: 403 });
              restored = JSON.parse(init.body).versions[0].version_id;
              appendFileSync(${JSON.stringify(join(root, 'navrat'))}, restored + '\\n');
              return ok({ id: 'navrat' });
            }
            if (${fault === 'restore-outage'} && uploaded() && !restored && rollbackReads++ === 0) return new Response('{}', { status: 503 });
            const ready = prepared() && (!${fault === 'late-preparation'} || time - start >= 61_000);
            const foreign = ${fault === 'foreign'} && existsSync(${JSON.stringify(join(root, 'kontroly'))});
            return ok({ deployments: [{ id: restored ? 'navrat' : 'bezici', versions: [{ version_id: restored ?? (foreign ? 'foreign' : uploaded() || targetLive ? 'nova' : ready || ${fault === 'prior-preparation-live'} ? 'priprava' : 'puvodni'), percentage: 100 }] }] });
          }
          const isVersion = url.endsWith('/version.json');
          const now = uploaded() || targetLive ? answers[Math.min(isVersion ? version++ : home++, answers.length - 1)] : 'stara';
          if (uploaded() && isVersion) time += ${slow * 1000};
          if (now === 'vypadek') throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
          if (isVersion) return new Response(JSON.stringify({ commit: now === 'stara' ? '${liveCommit}' : '${NEW}' }));
          return new Response(now === 'stara' ? ${JSON.stringify(oldHtml)} : ${JSON.stringify(newHtml)}, { headers: { 'content-security-policy': now === 'nova' ? csp : "default-src 'none'" } });
        };`);
      let artifact = join(root, 'hotovo');
      if (repeating) {
        const tile = `data/${'b'.repeat(64)}/world/t_0_0.bin`;
        const hash = createHash('sha256').update('b').digest('hex');
        put(`app/${nextEntry}`, 'b');
        put(`app/${tile}`, 'b');
        put('app/index.html', newHtml);
        put('app/version.json', JSON.stringify({ commit: NEW, version: 'test' }));
        put('web/index.html', `<script src="/web.js" defer></script><a href="${APP_URL}">`);
        put('web/404.html', '<meta name="robots" content="noindex">');
        put('web/web.js', '');
        put('live-build.mjs', `
          const files = {
            '/soubory.json': ${JSON.stringify(JSON.stringify({ commit: NEW, files: { [nextEntry]: hash, [tile]: hash } }))},
            '/version.json': ${JSON.stringify(JSON.stringify({ commit: NEW }))},
            '/': ${JSON.stringify(newHtml)},
          };
          globalThis.fetch = async url => new Response(files[new URL(url).pathname], {
            status: Object.hasOwn(files, new URL(url).pathname) ? 200 : 404,
            headers: { 'content-security-policy': "default-src 'none'" },
          });
        `);
        artifact = join(root, 'rebuilt');
        const packaged = spawnSync(process.execPath, ['--import', join(root, 'live-build.mjs'), join(root, 'tools/cloudflare-package.mjs'),
          join(root, 'app'), join(root, 'web'), artifact, '--live=' + APP_URL], { encoding: 'utf8', timeout: 10_000 });
        expect(packaged.status, packaged.stdout + packaged.stderr).toBe(0);
        const manifest = JSON.parse(readFileSync(join(artifact, 'simulace/soubory/soubory.json'), 'utf8'));
        expect(manifest).toMatchObject({ commit: NEW, previous: NEW });
      }
      const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', pathToFileURL(join(root, 'sit.mjs')).href, join(root, 'tools/cloudflare-deploy.mjs'), worker, artifact, NEW], {
        encoding: 'utf8', env: { CLOUDFLARE_API_TOKEN: 'x', CLOUDFLARE_ACCOUNT_ID: 'x', WRANGLER: join(root, 'wrangler.mjs') },
      });
      return { status, stdout, stderr, checks: lines('kontroly').length, uploads: lines('nahrano').length, back: lines('navrat'), waited: Number(/cekalo (\d+)/.exec(stdout)?.[1]) };
    } finally { rmSync(root, { recursive: true, force: true }); }
  }

  for (const worker of ['simulace', 'web']) {
    it(`${worker}: střídání staré a nové odpovědi přečká a kontrolu spustí až po ustálení`, () => {
      const run = deploy(worker, ['nova', 'stara', 'nova', 'csp', 'nova', 'vypadek', 'nova'], [OK]);
      expect(run, run.stdout + run.stderr).toMatchObject({ status: 0, checks: 1, back: [] });
      expect(run.waited).toBeGreaterThanOrEqual(45);
    });

    it(`${worker}: trvale stará verze nebo stará CSP vede po třech minutách k návratu`, () => {
      for (const answer of ['stara', 'csp']) {
        const run = deploy(worker, [answer], [OK]);
        expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 0, back: [worker === 'simulace' ? 'priprava' : 'puvodni'] });
        const budget = worker === 'simulace' ? 240 : 180;
        expect(run.waited).toBeGreaterThan(budget - 10);
        expect(run.waited).toBeLessThanOrEqual(budget + 1);
      }
    });

    it(`${worker}: skutečná chyba hlavičky vrátí předchozí verzi hned po první kontrole`, () => {
      const run = deploy(worker, ['nova'], ['CHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 1', OK]);
      expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 1, back: [worker === 'simulace' ? 'priprava' : 'puvodni'] });
    });
  }

  it('zopakování po selhání webu využije již nasazenou simulaci stejného commitu', () => {
    const simulation = deploy('simulace', ['nova'], [OK]);
    const web = deploy('web', ['nova'], ['CHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 1']);
    expect(simulation).toMatchObject({ status: 0, uploads: 2 });
    expect(web).toMatchObject({ status: 1, uploads: 1, back: ['puvodni'] });
    const retry = deploy('simulace', ['nova'], [OK], 0, false, true);
    expect(retry, retry.stdout + retry.stderr).toMatchObject({ status: 0, uploads: 1, checks: 1, back: [] });
    expect(retry.waited).toBeGreaterThanOrEqual(27);
    expect(retry.stdout).not.toContain('Fáze A');
    expect(deploy('web', ['nova'], [OK])).toMatchObject({ status: 0, uploads: 1 });
  });

  it('chyba kontrol v novém balíku téhož commitu vrátí původní Worker a vysvětlí úplný návrat', () => {
    const failure = 'CHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 1';
    const run = deploy('simulace', ['nova'], [failure], 0, false, true);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 1, checks: 1, back: ['puvodni'] });
    expect(run.stdout).toContain('check-deploy.mjs skončil kódem 1.');
    expect(run.stdout).toContain('Vrácena předchozí verze puvodni. Předchozí verze má tentýž commit. K návratu na starší vydání je potřeba revertní PR.');
  });

  it('při trvale chybějícím modulu neaktivuje B a obnoví původní verzi', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, true);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 0, back: ['puvodni'] });
    expect(run.stdout).toContain('stav 404');
    expect(run.stdout).not.toContain('Fáze B');
  });

  it('zachytí přípravnou verzi, která začne běžet až po 60 s, a obnoví původní', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'late-preparation');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 1, back: ['puvodni'], waited: 62 });
    expect(run.stdout).toContain('Cloudflare nepotvrdil přípravnou verzi.');
    expect(run.stdout).toContain('Vrácena předchozí verze puvodni.');
  });

  it('nahrání ve fázi B má vlastní limit a při jeho vypršení vyvolá návrat', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'phase-b-timeout');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 2, checks: 0, back: ['priprava'] });
    expect(run.stdout).toContain('Nahrání Workeru nedoběhlo (ETIMEDOUT).');
  });

  it.each([
    ['phase-a-uncertain', 'příprava', OLD, 0],
    ['phase-b-uncertain', 'vydání', NEW, 1],
  ])('po vypršení %s a bez zjištěné změny vyžádá ověření živé verze', (fault, phase, visibleCommit, uploads) => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, fault);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads, checks: 0, back: [] });
    expect(run.stdout).toContain(`je nejistý. Cloudflare může ještě aktivovat fázi ${phase}`);
    expect(run.stdout).toContain(`ve version.json hlásí ${visibleCommit}. Před opakováním celého běhu ověřte živou verzi`);
  });

  it('opakování po opožděné fázi A přijme původní stránku a dokončí B', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'prior-preparation-live');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 0, uploads: 2, checks: 1 });
  });

  it('odmítne stejný artefakt, když cílový commit přepnul až po sestavení', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'target-live');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 0, checks: 0 });
    expect(run.stdout).toContain('Nic se nenahrálo; spusťte celý běh znovu.');
  });

  it.each([['wrangler-signal', 'SIGTERM'], ['wrangler-enoent', 'ENOENT']])('ukáže diagnostiku %s bez výstupu Wrangleru', (fault, detail) => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, fault);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 0, back: [] });
    expect(run.stdout).toContain(detail);
  });

  it('cizí novější nasazení nikdy nepřepíše návratem', () => {
    const run = deploy('web', ['nova'], ['CHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 1'], 0, false, false, 'foreign');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, back: [] });
    expect(run.stdout).toContain('Běžící verze nepatří tomuto běhu.');
  });

  it('nezapíše výstup Wrangleru ani text chyby Cloudflare do logu', () => {
    const run = deploy('web', ['nova'], [OK], 0, false, false, 'secret-output');
    expect(run.stdout + run.stderr).not.toMatch(/secret-example|CF_TOKEN_EXAMPLE|API_SECRET_EXAMPLE/);
    expect(run.stdout).toContain('stav 403, kódy 997');
  });

  it('najde přesná ID obou nahrání v API i bez rozpoznatelného výpisu Wrangleru', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'unreliable-output');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 0, uploads: 2, checks: 1 });
  });

  it('výpis bez zpráv ohlásí počet položek, nepřepne fázi B a neprovede návrat', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'unannotated-versions');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, uploads: 1, checks: 0, back: [] });
    expect(run.stdout).toContain('Cloudflare vrátil 2 položek bez anotace workers/message.');
    expect(run.stdout).not.toContain('Fáze B');
    expect(run.stdout).not.toMatch(/priprava|puvodni/);
    expect(run.waited).toBe(85);
  });

  it('vyčerpaný společný rozpočet ukončí ověřování a nechá čas na návrat', () => {
    const run = deploy('simulace', ['nova'], [OK], 0, false, false, 'shared-deadline');
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 0, back: ['priprava'], waited: 900 });
  });

  it('při návratu překoná 503 a při trvalé chybě vypíše i původní důvod', () => {
    const failure = 'CHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 1';
    const retry = deploy('web', ['nova'], [failure], 0, false, false, 'restore-outage');
    expect(retry, retry.stdout + retry.stderr).toMatchObject({ status: 1, back: ['puvodni'] });
    expect(retry.stdout).toContain('check-deploy.mjs skončil kódem 1.');
    const denied = deploy('web', ['nova'], [failure], 0, false, false, 'restore-forbidden');
    expect(denied, denied.stdout + denied.stderr).toMatchObject({ status: 1, back: [] });
    expect(denied.stdout).toContain('check-deploy.mjs skončil kódem 1.');
    expect(denied.stdout).toContain('Návrat se nepodařilo potvrdit');
    expect(denied.stdout).toContain('stav 403');
  });

  it('když kontrola zastihne ještě starou verzi, čeká se dál; opakovaně nejvýš do stropu', () => {
    const stale = `CHYBA hlavička Content-Security-Policy (x)\nCHYBA běží očekávaný commit (${OLD})\nNeprošlo kontrol: 2`;
    const run = deploy('simulace', ['nova'], [stale, OK]);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 0, checks: 2, back: [] });
    const never = deploy('simulace', ['nova'], [stale]);
    expect(never, never.stdout + never.stderr).toMatchObject({ status: 1, back: ['priprava'] });
    expect(never.waited).toBeLessThanOrEqual(241);
  });

  it('skutečnou chybu nezakryje stará odpověď ve stejné kontrole ani nedokončená kontrola', () => {
    const stale = 'CHYBA hlavička Content-Security-Policy (x)';
    for (const text of [`${stale}\nCHYBA hlavička Permissions-Policy (null)\nNeprošlo kontrol: 2`, stale, 'pád kontroly']) {
      const run = deploy('simulace', ['nova'], [text, OK]);
      expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 1, back: ['priprava'] });
    }
  });

  it('úspěch po konci lhůty neplatí ani s pomalými odpověďmi', () => {
    const run = deploy('simulace', ['stara', 'nova'], [OK], 14);
    expect(run, run.stdout + run.stderr).toMatchObject({ status: 1, checks: 0, back: ['priprava'] });
    expect(run.waited).toBeLessThan(255);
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

  it('zabalí tři po sobě jdoucí vydání, při čtvrtém odstraní i starý otisk z hlaviček', () => {
    const root = mkdtempSync(join(tmpdir(), 'vydani-cloudflare-'));
    const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    const tile = id => `data/${id.repeat(64)}/world/t_0_0.bin`;
    const chunk = id => `assets/late-${id.repeat(8)}.js`;
    try {
      for (const [path, text] of Object.entries(good)) put(`web/${path}`, text);
      for (const path of ['tools/cloudflare-package.mjs', 'tools/cloudflare-release.mjs', 'tools/lib/security-headers.mjs', 'deploy/Caddyfile']) {
        put(path, readFileSync(path, 'utf8'));
      }
      const runs = [];
      const addRun = (id, out, previous) => {
        // Nová cesta spustí CLI znovu, jeho závislosti Node načte jen jednou.
        const cli = join(root, 'tools', `package-${runs.length}.mjs`);
        linkSync(join(root, 'tools/cloudflare-package.mjs'), cli);
        runs.push({ args: [cli, join(root, id), join(root, 'web'), out, ...(previous ? ['--live=https://a.test'] : [])], previous });
      };
      let previous = '';
      for (const id of 'abcd') {
        put(`${id}/version.json`, JSON.stringify({ commit: id.repeat(40), version: id }));
        put(`${id}/${tile(id)}`, id);
        put(`${id}/${chunk(id)}`, id);
        put(`${id}/index.html`, `<script type="module" src="./${chunk(id)}"></script>`);
        const out = join(root, 'out-' + id);
        addRun(id, out, previous);
        previous = join(out, 'simulace/soubory');
        if (id === 'a' || id === 'b') addRun(id, join(root, 'rerun-' + id), previous);
      }
      put('site.mjs', `
        import { readFileSync } from 'node:fs';
        import { pathToFileURL } from 'node:url';
        for (const { args, previous } of ${JSON.stringify(runs)}) {
          globalThis.fetch = async url => new Response(readFileSync(previous + (url.pathname === '/' ? '/index.html' : url.pathname)), {
            headers: { 'content-security-policy': "default-src 'none'" }
          });
          process.argv = [process.execPath, ...args];
          await import(pathToFileURL(args[0]).href);
        }
      `);
      const run = spawnSync(process.execPath, [join(root, 'site.mjs')], { encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      for (const id of 'abcd') {
        const out = join(root, 'out-' + id);
        const simulation = join(out, 'simulace/soubory');
        const manifest = JSON.parse(readFileSync(join(simulation, 'soubory.json'), 'utf8'));
        const ids = 'abcd'.slice(0, 'abcd'.indexOf(id)).slice(-8).split('').reverse();
        expect(manifest.previous).toBe(ids[0]?.repeat(40) ?? null);
        expect(manifest.history.map(entry => entry.commit)).toEqual(ids.map(key => key.repeat(40)));
        if (ids.length) {
          const stage = join(out, 'simulace/priprava');
          expect(readFileSync(join(stage, 'index.html'), 'utf8')).toContain(chunk(ids[0]));
          expect(JSON.parse(readFileSync(join(stage, 'version.json'), 'utf8')).commit).toBe(ids[0].repeat(40));
          const staged = JSON.parse(readFileSync(join(stage, 'soubory.json'), 'utf8'));
          expect(staged.commit).toBe(ids[0].repeat(40));
          expect(staged.history[0].commit).toBe(id.repeat(40));
          expect(readFileSync(join(stage, '_headers'), 'utf8')).toContain("Content-Security-Policy: default-src 'none'");
        }
        expect(Object.keys(manifest.files).sort()).toEqual([chunk(id), tile(id)]);
        if (id === 'a' || id === 'b') {
          const stage = join(root, 'rerun-' + id, 'simulace/priprava');
          const staged = JSON.parse(readFileSync(join(stage, 'soubory.json'), 'utf8'));
          expect(staged.commit).toBe(manifest.commit);
          expect(staged.files).toEqual(manifest.files);
          expect(staged.history).toEqual(manifest.history);
          expect(readFileSync(join(stage, 'index.html'), 'utf8')).toContain(chunk(id));
        }
        const headers = readFileSync(join(simulation, '_headers'), 'utf8');
        for (const key of 'abcd') {
          const included = key === id || ids.includes(key);
          expect(existsSync(join(simulation, tile(key)))).toBe(included);
          expect(existsSync(join(simulation, chunk(key)))).toBe(included);
          expect(headers.includes(key.repeat(64))).toBe(included);
        }
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('měřicí skript Cloudflare povolí jen na veřejných adresách a do stránek nic nepřidá', () => {
    const root = mkdtempSync(join(tmpdir(), 'baleni-cloudflare-'));
    const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    const read = (path) => readFileSync(join(root, path), 'utf8');
    try {
      for (const [path, text] of Object.entries(good)) put(`web/${path}`, text);
      put('app/index.html', '<title>Simulace</title>');
      put('app/version.json', JSON.stringify({ version: 'alfa', commit: 'c'.repeat(40) }));
      put(`app/data/${'a'.repeat(64)}/roads.bin`, 'cesty');
      const { status, stderr } = spawnSync(process.execPath, ['tools/cloudflare-package.mjs', join(root, 'app'), join(root, 'web'), join(root, 'hotovo')], { encoding: 'utf8' });
      expect(status, stderr).toBe(0);

      const directive = (text, name) => new RegExp(`${name} ([^;]+);`).exec(text)[1];
      const caddy = securityHeaders()['Content-Security-Policy'];
      expect(caddy).not.toContain('cloudflareinsights');
      for (const [worker, source] of [['simulace', directive(caddy, 'script-src')], ['web', "'self'"]]) {
        const headers = read(`hotovo/${worker}/soubory/_headers`);
        expect(directive(headers, 'script-src')).toBe(`${source} https://static.cloudflareinsights.com`);
        expect(directive(headers, 'connect-src').split(' ')).toContain("'self'");
        expect(headers.match(/cloudflareinsights/g)).toHaveLength(1);
      }
      expect(read('hotovo/simulace/soubory/index.html')).toBe(read('app/index.html'));
      expect(read('hotovo/web/soubory/index.html')).toBe(good['index.html']);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('neměnné soubory běžící verze', () => {
  const base = 'https://a.test', path = `data/${'a'.repeat(64)}/roads.bin`, data = 'cesty';
  const site = (files, server = 'cloudflare') => async (url) => (url.pathname.slice(1) in files
    ? new Response(files[url.pathname.slice(1)], { headers: { server } }) : new Response('', { status: files.status ?? 404, headers: { server } }));
  const commit = 'c'.repeat(40), manifest = (files) => JSON.stringify({ commit, files });
  const hash = createHash('sha256').update(data).digest('hex');
  const current = { commit: 'd'.repeat(40), files: {} };
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nasazeni-test-'));
    vi.stubGlobal('setTimeout', (done) => queueMicrotask(done));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('stáhne jen to, co nová verze nemá', async () => {
    const get = site({ 'soubory.json': manifest({ [path]: hash }), [path]: data });
    expect(await fetchLive(base, dir, current, 3, get)).toEqual({ commit, files: { [path]: hash }, count: 1, history: [{ commit, files: { [path]: hash } }] });
    expect(readFileSync(join(dir, path), 'utf8')).toBe(data);
    expect(await fetchLive(base, dir, { ...current, files: { [path]: hash } }, 4, get)).toEqual({ commit, files: { [path]: hash }, count: 0, history: [{ commit, files: { [path]: hash } }] });
  });

  const a = { commit: 'a'.repeat(40), files: { 'assets/old-aaaaaaaa.js': hash, [path]: hash } };
  const b = { commit: 'b'.repeat(40), files: { 'assets/late-bbbbbbbb.js': hash, [path]: hash } };
  const c = { commit, files: { 'assets/new-cccccccc.js': hash } };

  it('ponechá nejvýš osm předchozích vydání, deváté vynechá a zastaví se na mezi souborů', () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({
      commit: i.toString(16).repeat(40),
      files: { [`assets/v${i}-${i.toString(16).repeat(8)}.js`]: hash, [path]: hash },
    }));
    let live = entries[0];
    for (let i = 1; i <= 9; i++) {
      const planned = planHistory(entries[i], live, 5);
      live = { ...entries[i], history: planned.history };
    }
    // 9 předchozích (0..8) pro vydání 9 → zůstane osm nejnovějších (8..1), nejstarší (0) se vynechá.
    expect(live.history.map((e) => e.commit)).toEqual(entries.slice(1, 9).reverse().map((e) => e.commit));
    expect(planHistory(entries[9], { ...entries[8], history: entries.slice(0, 8).reverse() }, 5).missing.has('assets/v0-00000000.js')).toBe(false);

    // Na mezi stop vyřadí deváté/osmého… a když se nevejde nejnovější předchozí, vydání zastaví.
    const stop = LIMITS.free.stop;
    const prevLive = { ...entries[8], history: entries.slice(1, 8).reverse() };
    expect(planHistory(entries[9], prevLive, stop - 8).history).toHaveLength(8);
    expect(planHistory(entries[9], prevLive, stop - 7).history).toHaveLength(7);
    expect(() => planHistory(entries[9], prevLive, stop)).toThrow('nevejde');
  });

  it('otisk dat vynechá LICENSE-DATA.md: jiný text licencí dá stejný otisk, jiná data jiný', () => {
    const root = mkdtempSync(join(tmpdir(), 'otisk-dat-'));
    try {
      mkdirSync(join(root, 'world'), { recursive: true });
      writeFileSync(join(root, 'world/a.bin'), 'data-1');
      writeFileSync(join(root, 'LICENSE-DATA.md'), 'licence-1');
      const cmd = "find . -type f ! -path './LICENSE-DATA.md' -print0 | LC_ALL=C sort -z | xargs -0 sha256sum --zero | sha256sum | cut -d' ' -f1";
      const fp = () => spawnSync('bash', ['-lc', cmd], { cwd: root, encoding: 'utf8' }).stdout.trim();
      const h1 = fp();
      writeFileSync(join(root, 'LICENSE-DATA.md'), 'licence-2-zmenena');
      expect(fp()).toBe(h1);
      writeFileSync(join(root, 'world/a.bin'), 'data-2');
      expect(fp()).not.toBe(h1);
      expect(isReleased('data/LICENSE-DATA.md', false)).toBe(true);
      expect(isReleased('data/LICENSE-DATA.md', true)).toBe(false);
      expect(headersFile(securityHeaders(), [h1])).not.toContain('LICENSE-DATA.md');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('po třech vydáních zůstanou všechna předchozí až do osmi', async () => {
    const second = { ...b, history: planHistory(b, a, 5).history };
    const get = vi.fn(site({ 'soubory.json': JSON.stringify(second), [path]: data,
      'assets/late-bbbbbbbb.js': data, 'assets/old-aaaaaaaa.js': data }));
    const third = await fetchLive(base, dir, c, 4, get);
    expect(third).toEqual({ commit: b.commit, files: b.files, count: 3, history: [b, a] });
    expect(get).toHaveBeenCalledTimes(4); // seznam a tři soubory včetně jediné kopie roads.bin
    const fourth = planHistory(current, { ...c, history: third.history }, 3);
    expect(fourth.history).toEqual([c, b, a]);
    expect(fourth.missing.has('assets/old-aaaaaaaa.js')).toBe(true);
    expect(fourth.missing.has(path)).toBe(true);
  });

  it('na hranici započte společný soubor jednou, pak vyřadí jen nejstarší vydání', () => {
    const live = { ...b, history: [a] }, stop = LIMITS.free.stop;
    expect(planHistory(c, live, stop - 3).history).toEqual([b, a]);
    const reduced = planHistory(c, live, stop - 2);
    expect(reduced.history).toEqual([b]);
    expect([...reduced.missing.keys()]).toEqual(Object.keys(b.files));
    expect(() => planHistory(c, live, stop - 1)).toThrow('nevejde');
  });

  it('dvě sestavení stejného commitu mohou mít odlišné moduly', () => {
    const rebuilt = { ...a, files: { 'assets/other-11111111.js': hash, [path]: hash } };
    const second = planHistory(rebuilt, a, 5);
    const third = planHistory(b, { ...rebuilt, history: second.history }, 5);
    expect(third.history).toEqual([rebuilt, a]);
    expect([...third.missing.keys()]).toEqual(['assets/other-11111111.js', 'assets/old-aaaaaaaa.js']);
  });

  it('při opakování téhož balíku je běžící verze už zahrnutá a starší jsou volitelné', () => {
    const live = { ...c, history: [b, a] };
    expect(planHistory(c, live, 4).history).toEqual([b, a]);
    expect(planHistory(c, live, LIMITS.free.stop)).toEqual({ history: [], missing: new Map() });
  });

  it('při návratu ke staršímu sestavení zachová soubory právě běžící verze', () => {
    const rollback = planHistory(a, { ...b, history: [a] }, 5);
    expect(rollback.history).toEqual([b]);
    expect([...rollback.missing.keys()]).toEqual(['assets/late-bbbbbbbb.js']);
  });

  it('chybějící soubor staršího vydání zastaví přípravu, vyřazený se nestahuje', async () => {
    const get = site({ 'soubory.json': JSON.stringify({ ...b, history: [a] }), [path]: data, 'assets/late-bbbbbbbb.js': data });
    await expect(fetchLive(base, dir, c, 4, get)).rejects.toThrow('stav 404');
    expect((await fetchLive(base, dir, c, LIMITS.free.stop - 2, get)).history).toEqual([b]);
  });

  it('odmítne konflikt otisků a neplatnou cestu ve starší verzi', () => {
    for (const files of [{ [path]: '0'.repeat(64) }, { [path + '/../jiný']: hash }]) {
      expect(() => planHistory(c, { ...b, history: [{ ...a, files }] }, 4)).toThrow(/různý obsah|neplatná cesta/);
    }
  });

  it('první nasazení jen ve vyjmenovaných stavech, výpadek je chyba', async () => {
    const down = (code) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); };
    const load = (get) => fetchLive(base, dir, current, 3, get);
    for (const get of [site({}, 'jiny'), down('ENOTFOUND'), down('DEPTH_ZERO_SELF_SIGNED_CERT')]) expect(await load(get)).toBeNull();
    const timeout = async () => { throw new DOMException('timeout', 'TimeoutError'); };
    for (const get of [site({}), site({ status: 503 }, 'jiny'), down('ECONNRESET'), down('EAI_AGAIN'), timeout, site({ 'soubory.json': '<html>' }), site({ 'soubory.json': '{}' }), site({ 'soubory.json': manifest([]) }), site({ 'soubory.json': manifest({}) })]) {
      await expect(load(get)).rejects.toThrow('nic se nenasadí');
    }
  });

  it('odmítne jiný obsah, chybějící soubor i cestu mimo neměnné soubory', async () => {
    await expect(fetchLive(base, dir, current, 3, site({ 'soubory.json': manifest({ [path]: hash }), [path]: 'jiné' }))).rejects.toThrow('neodpovídá');
    await expect(fetchLive(base, dir, current, 3, site({ 'soubory.json': manifest({ [path]: hash }) }))).rejects.toThrow('stav 404');
    for (const bad of [`data/${'a'.repeat(64)}/../../x`, 'index.html']) {
      await expect(fetchLive(base, dir, current, 3, site({ 'soubory.json': manifest({ [bad]: hash }) }))).rejects.toThrow('neplatná cesta');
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
