// Nasadí jeden Worker, zkontroluje ho zvenčí a při neúspěchu vrátí předchozí verzi.
// Použití: node tools/cloudflare-deploy.mjs <simulace|web> <složka z tools/cloudflare-package.mjs> <commit>
//   ze složky bere jen statické soubory; konfigurace a program jsou v deploy/cloudflare/
//   CLOUDFLARE_API_TOKEN a CLOUDFLARE_ACCOUNT_ID jen z prostředí, WRANGLER = cesta k programu Wrangler
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { analyticsHeaders, entryModule, PREPARATION, PREPARATION_FILES, readLiveShell, sameRelease, webHeaders } from './cloudflare-package.mjs';
import { securityHeaders } from './lib/security-headers.mjs';

const ZONE = 'rhiz3k.dev';
const MESSAGE = 'Czech LajFFF ';
const CONFIG = fileURLToPath(new URL('../deploy/cloudflare/', import.meta.url));
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));
const WORK_MS = 15 * 60_000;
const RECOVERY_MS = 3 * 60_000;
// Šest úspěšných nahrání 31. 12. 2026 včetně aktivace trvalo 4,33–7,25 s.
const UPLOAD_MS = 5 * 60_000;

function remaining(end, maximum) {
  const left = end - Date.now();
  if (left <= 0) throw new Error('Vypršel společný časový limit nasazení.');
  return Math.min(left, maximum);
}

const boundedFetch = end => (url, init = {}) => {
  const deadline = AbortSignal.timeout(remaining(end, 30_000));
  return fetch(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
};

export class ApiError extends Error {
  constructor(status, path, errors) {
    const codes = errors.map(e => e?.code).filter(Number.isInteger);
    super(`Cloudflare API ${path}: stav ${status}${codes.length ? `, kódy ${codes.join(', ')}` : ''}.`);
    this.status = status;
  }
}

/**
 * Převezme z výstupu sestavení statické soubory jednoho Workeru ke konfiguraci z repozitáře. Sestavení spouští cizí
 * závislosti: podstrčená konfigurace by mohla spustit příkaz s tokenem, odkaz by mohl vynést soubor mimo složku.
 */
export function takeFiles(source, name, config = CONFIG) {
  const names = (dir) => readdirSync(dir).sort().join(' ');
  const simulation = join(source, 'simulace');
  const stage = join(simulation, PREPARATION);
  if (names(source) !== 'simulace web' || names(join(source, 'web')) !== 'soubory' ||
      (existsSync(stage) ? names(simulation) !== `${PREPARATION} soubory` || names(stage) !== PREPARATION_FILES.join(' ') : names(simulation) !== 'soubory')) {
    throw new Error('Výstup sestavení má obsahovat jen simulace/soubory a web/soubory, případně přípravné soubory simulace. Nic se nenahrálo.');
  }
  const odd = readdirSync(source, { recursive: true, withFileTypes: true }).find((e) => !e.isFile() && !e.isDirectory());
  if (odd) throw new Error(`Výstup sestavení obsahuje odkaz nebo zvláštní soubor ${odd.name}. Nic se nenahrálo.`);
  const files = join(config, name, 'soubory');
  rmSync(files, { recursive: true, force: true });
  cpSync(join(source, name, 'soubory'), files, { recursive: true });
  return join(config, name, 'wrangler.jsonc');
}

/** Simulace smí nahradit jen tu běžící verzi, jejíž data sestavení přibalilo; jinak by otevřené karty přišly o soubory. */
export async function checkPrevious(files, hostname, get = fetch) {
  const { previous } = JSON.parse(readFileSync(join(files, 'soubory.json'), 'utf8'));
  const live = await get(`https://${hostname}/version.json`, { signal: AbortSignal.timeout(30_000) })
    .then(async (r) => (r.ok ? (await r.json()).commit : `stav ${r.status}`)).catch((e) => e.cause?.code ?? e.name);
  if (!/^[a-f0-9]{40}$/.test(live ?? '') || live !== previous) {
    throw new Error(`Na ${hostname} běží jiná verze (${live}), než jejíž data sestavení přibalilo (${previous ?? 'žádná'}). Nic se nenahrálo; spusťte celý běh znovu.`);
  }
}

/** Volání API; v chybách je jen cesta a odpověď, nikdy token ani číslo účtu. */
export function createApi(token, account, get = fetch) {
  return async (path, init = {}) => {
    const r = await get('https://api.cloudflare.com/client/v4' + path.replace(':account', account), {
      ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: init.signal ?? AbortSignal.timeout(30_000),
    });
    const body = r.ok ? await r.json() : await r.json().catch(() => ({}));
    if (!r.ok || body.success === false) throw new ApiError(r.status, path, body.errors ?? []);
    return body.result;
  };
}

async function activeDeployment(api, name, init) {
  try {
    const { deployments } = await api(`/accounts/:account/workers/scripts/${name}/deployments`, init);
    const deployment = deployments[0];
    const [primary] = [...(deployment?.versions ?? [])].sort((a, b) => b.percentage - a.percentage);
    return primary?.version_id ? { id: deployment.id, version: primary.version_id, percentage: primary.percentage } : null;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/** Běžící verze Workeru, nebo null, když ještě neexistuje. */
export async function activeVersion(api, name, init) {
  return (await activeDeployment(api, name, init))?.version ?? null;
}

function retryableVersionError(error) {
  return error.status === 429 || (error.status >= 500 && error.status <= 599)
    || error.name === 'TimeoutError' || error.name === 'AbortError'
    || (error instanceof TypeError && ['fetch failed', 'terminated'].includes(error.message));
}

async function poll(read, matches, { pause = wait, now = Date.now, deadline = Infinity, limit = 60_000 } = {}) {
  const end = Math.min(now() + limit, deadline);
  let value = null, lastError;
  while (now() < end) {
    const signal = AbortSignal.timeout(Math.max(1, Math.min(30_000, end - now())));
    try {
      value = await read(signal);
      lastError = undefined;
      if (value && matches(value) && now() < end) return { matched: true, value };
    } catch (error) {
      if (!retryableVersionError(error)) throw error;
      lastError = error;
    }
    const left = end - now();
    if (left > 0) await pause(Math.min(2, left / 1000));
  }
  return { matched: false, value, lastError };
}

/** Po nahrání může API krátce vracet původní verzi, i když Wrangler už dokončil práci. */
export async function waitForPreparedVersion(api, name, expected, timing) {
  const { matched, lastError } = await poll(signal => activeDeployment(api, name, { signal }), ({ version, percentage }) => version === expected && percentage === 100, timing);
  if (!matched) throw new Error('Cloudflare nepotvrdil přípravnou verzi.', { cause: lastError });
}

async function versionsForUploads(api, name, messages, signal) {
  // Stejný výpis jako Wrangler 4.177.0: https://github.com/cloudflare/workers-sdk/blob/5ef4788da6772ffaf71be38a9f3726126803e417/packages/deploy-helpers/src/deploy/helpers/versions-api.ts#L118-L123
  const { items = [] } = await api(`/accounts/:account/workers/scripts/${name}/versions?deployable=true`, { signal });
  const missingMessage = items.length && !items.some(item => typeof item.annotations?.['workers/message'] === 'string')
    ? `Cloudflare vrátil ${items.length} položek bez anotace workers/message.` : null;
  const ids = items.filter(item => messages.has(item.annotations?.['workers/message'])).map(item => item.id);
  return { ids, missingMessage };
}

export async function uploadedVersion(api, name, message, timing) {
  const messages = new Set([message]);
  const { matched, value, lastError } = await poll(
    async signal => {
      const versions = await versionsForUploads(api, name, messages, signal);
      if (versions.ids.length > 1) throw new Error('Zpráva tohoto běhu označuje více verzí Workeru.');
      return versions;
    },
    ({ ids: [id] }) => typeof id === 'string' && id.length > 0,
    timing,
  );
  if (!matched) throw new Error(value?.missingMessage ?? 'Cloudflare nevrátil ID verze označené zprávou tohoto běhu.', { cause: lastError });
  return value.ids[0];
}

export async function restoreVersion(api, name, previous, message, uploads, timing) {
  // Po vypršení potvrzení může nahraná verze teprve přebírat provoz.
  const read = signal => activeDeployment(api, name, { signal });
  const observed = await poll(read, ({ version, percentage }) => version !== previous || percentage !== 100, timing);
  if (!observed.matched) {
    if (observed.value?.version === previous && !observed.lastError) return false;
    throw new Error('Běžící verzi před návratem se nepodařilo potvrdit.');
  }
  let missingMessage;
  const ownership = await poll(
    async signal => {
      const versions = await versionsForUploads(api, name, uploads, signal);
      missingMessage = versions.missingMessage;
      // Cloudflare POST nenabízí podmíněný zápis. Workflow nasazení serializuje, před POST ještě čteme živé nasazení.
      return { ids: versions.ids, current: await read(signal) };
    },
    ({ ids, current }) => current && (current.version === previous || current.percentage !== 100 || ids.includes(current.version)),
    { ...timing, limit: 25_000 },
  );
  if (!ownership.matched) {
    const reason = missingMessage ?? (ownership.value?.current
      ? 'Běžící verze nepatří tomuto běhu.' : 'Běžící verzi před návratem se nepodařilo potvrdit.');
    throw new Error(`${reason} Návrat se nespustil.`, { cause: ownership.lastError });
  }
  const { version: live, percentage } = ownership.value.current;
  if (percentage !== 100) throw new Error('Provoz je rozdělen mezi verze Workeru. Návrat se nespustil.');
  if (live === previous) return false;
  const rollback = await activate(api, name, previous, message);
  if (!rollback?.id) throw new Error('Cloudflare nevrátil ID nasazení návratu.');
  const restored = await poll(read, ({ id, version, percentage: traffic }) => id === rollback.id && version === previous && traffic === 100, { ...timing, limit: 50_000 });
  if (!restored.matched) throw new Error('Cloudflare nepotvrdil návrat.', { cause: restored.lastError });
  return true;
}

/**
 * Wrangler mimo terminál bez ptaní přepíše cizí Worker, adresu i záznam DNS. Před prvním připojením proto ověří, že nic
 * z toho nepatří někomu jinému. Vrací, zda adresa už míří na náš Worker (attached), a jeho běžící verzi (previous);
 * verze se čte jen jednou, aby všechny další kontroly i návrat platily pro tutéž odpověď.
 */
export async function checkOwnership(api, name, hostname) {
  const [domain] = (await api(`/accounts/:account/workers/domains?hostname=${hostname}`)).filter((d) => d.hostname === hostname);
  if (domain && domain.service !== name) throw new Error(`Adresa ${hostname} patří Workeru „${domain.service}“. Nic se nenahrálo.`);

  const previous = await activeVersion(api, name);
  if (domain) {
    // Bez známé verze by se nasazení tvářilo jako první: bez kontroly dat a bez možnosti návratu.
    if (!previous) throw new Error(`Adresa ${hostname} je připojená, ale Cloudflare nevrátil běžící verzi Workeru „${name}“. Nic se nenahrálo.`);
    return { attached: true, previous };
  }
  if (previous) {
    // Naše předchozí první nasazení mohlo skončit mezi nahráním a připojením adresy.
    const { items } = await api(`/accounts/:account/workers/scripts/${name}/versions`);
    if (!items[0]?.annotations?.['workers/message']?.startsWith(MESSAGE)) throw new Error(`Worker „${name}“ už existuje a nenahrálo ho toto nasazení. Nic se nenahrálo.`);
  }
  let records;
  try {
    const [zone] = await api(`/zones?name=${ZONE}`);
    if (!zone) throw new Error(`Token nevidí zónu ${ZONE}, chybí mu právo Zone Read. Nic se nenahrálo.`);
    records = (await api(`/zones/${zone.id}/dns_records?name=${hostname}`)).filter((r) => r.name === hostname);
  } catch (error) {
    if (error.status !== 401 && error.status !== 403) throw error;
    throw new Error(`Před prvním připojením ${hostname} je potřeba ověřit DNS, token ale nemá pro ${ZONE} práva Zone Read a DNS Read. Nic se nenahrálo.`);
  }
  if (records.length) throw new Error(`${hostname} má v DNS vlastní záznam (${records.map((r) => r.type).join(', ')}). Nic se nenahrálo; záznam musí odebrat vlastník.`);
  return { attached: false, previous };
}

/** Vrátí provoz na danou verzi. */
export const activate = (api, name, version, message) => api(`/accounts/:account/workers/scripts/${name}/deployments`, {
  method: 'POST',
  body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: version, percentage: 100 }], annotations: { 'workers/message': message } }),
});

function uploadWorker(command, args, env, end) {
  // Wrangler může vypsat přihlašovací údaje. Do logu jde jen vlastní diagnostika.
  const { status, error, signal } = spawnSync(command, args, {
    stdio: 'ignore', env, timeout: remaining(end, UPLOAD_MS), killSignal: 'SIGKILL',
  });
  if (error?.code === 'ETIMEDOUT') throw new Error('Nahrání Workeru nedoběhlo (ETIMEDOUT).', { cause: error });
  if (/^E[A-Z0-9_]{1,24}$/.test(error?.code ?? '')) throw new Error(`Proces nahrání Workeru se nepodařilo spustit (${error.code}).`);
  if (/^SIG[A-Z0-9]+$/.test(signal ?? '')) throw new Error(`Proces nahrání Workeru skončil signálem ${signal}.`);
  if (error || status === null) throw new Error('Proces nahrání Workeru se nepodařilo dokončit.');
  if (status !== 0) throw new Error(`Nahrání Workeru skončilo kódem ${status}.`);
}

/** Fáze A musí obsluhovat nové moduly a přitom ještě hlásit starý commit. */
export async function waitForPrepared(base, previous, modules, { get = fetch, pause = wait, now = Date.now, end = now() + 300_000 } = {}) {
  const load = (path) => get(new URL(path, base), {
    method: path === '/version.json' ? 'GET' : 'HEAD',
    headers: { connection: 'close' },
    signal: AbortSignal.timeout(Math.max(1, Math.min(8000, end - now()))),
  });
  let hits = 0, first = 0;
  let last = 'bez odpovědi';
  while (now() < end) {
    try {
      const version = await load('/version.json');
      if (!version.ok || (await version.json()).commit !== previous) throw new Error('jiná verze');
      for (let i = 0; i < modules.length; i += 12) {
        const responses = await Promise.all(modules.slice(i, i + 12).map(path => load('/' + path)));
        const missing = responses.findIndex(response => !response.ok);
        if (missing !== -1) throw new Error(`${modules[i + missing]}: stav ${responses[missing].status}`);
      }
      if (!hits) first = now();
      hits++;
      last = 'všechny moduly dostupné';
      if (hits >= 10 && now() - first >= 60_000 && now() < end) return;
    } catch (error) {
      hits = 0;
      last = error.message;
    }
    if (end > now()) await pause(Math.min(6, (end - now()) / 1000));
  }
  throw new Error(`Přípravná fáze se neustálila: ${last}.`);
}

const probeLog = (path, response) => console.log([
  new Date().toISOString(), path, response.status,
  ...['cf-ray', 'cache-control', 'age', 'cf-cache-status'].map(name => `${name}=${response.headers.get(name) ?? '-'}`),
].join(' '));

/**
 * Počká, až adresa vrátí nový commit i novou CSP desetkrát po sobě, asi půl minuty. Cloudflare novou verzi šíří postupně,
 * takže po první správné odpovědi může přijít ještě stará. Každý dotaz proto jde novým spojením a stará odpověď počítání
 * vynuluje.
 */
export async function waitForVersion(base, commit, csp, end, { get = fetch, pause = wait, entry } = {}) {
  const left = () => Math.ceil(end - Date.now());
  const load = (path) => get(base + path, { headers: { connection: 'close' }, signal: AbortSignal.timeout(Math.min(15_000, Math.max(1, left()))) })
    .then(async (r) => {
      probeLog(path, r);
      const body = await r.text();
      if (!r.ok) throw new Error(`stav ${r.status}`);
      return { r, body };
    });
  const late = () => { if (left() <= 0) throw new Error(`${base} neukazuje do konce lhůty novou verzi stále (naposledy ${state || 'bez odpovědi'}).`); };
  let state = '';
  for (let hits = 0; ;) {
    late();
    const now = await Promise.all([load('/version.json'), load('/')])
      .then(async ([version, home]) => {
        const observed = JSON.parse(version.body).commit;
        if (observed !== commit) return `commit ${observed}`;
        if (home.r.headers.get('content-security-policy') !== csp) return 'jiná CSP';
        if (entry) {
          if (entryModule(home.body) !== entry) return 'jiný vstupní modul v HTML';
          const path = '/' + entry;
          const response = await get(base + path, { method: 'HEAD', signal: AbortSignal.timeout(Math.max(1, Math.min(8000, left()))) });
          probeLog(path, response);
          if (!response.ok) return `vstupní modul: stav ${response.status}`;
        }
        return 'nová verze';
      })
      .catch((e) => e.cause?.code ?? (e instanceof SyntaxError ? 'jiný obsah' : e.message));
    hits = now === 'nová verze' ? hits + 1 : 0;
    if (now !== state) console.log(`${base}: ${state = now}`);
    late();
    if (hits === 10) return;
    await pause(Math.min(hits ? 3 : 5, left() / 1000));
  }
}

/**
 * Kontrola doběhla a neprošla jen proto, že se ještě ozvala stará verze: commit i CSP byly těsně předtím ověřené jako
 * nové. Jakákoli další chyba je skutečná, i kdyby přišla spolu s nimi.
 */
export function sawOldVersion(status, output) {
  const failures = output.split('\n').filter((line) => line.startsWith('CHYBA'));
  return status === 1 && /^Neprošlo kontrol: \d+$/m.test(output) && failures.length > 0
    && failures.every((line) => /^CHYBA (běží očekávaný commit|hlavička Content-Security-Policy)( |$)/.test(line));
}

async function main() {
  const workEnd = Date.now() + WORK_MS;
  const recoveryEnd = workEnd + RECOVERY_MS;
  const [worker, source, commit] = process.argv.slice(2);
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER: wrangler, ...clean } = process.env;
  if (!['simulace', 'web'].includes(worker) || !/^[a-f0-9]{40}$/.test(commit ?? '')) throw new Error('Použití: node tools/cloudflare-deploy.mjs <simulace|web> <složka> <celý commit>');
  for (const [name, value] of Object.entries({ CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER: wrangler })) if (!value) throw new Error(`Chybí ${name}${name === 'WRANGLER' ? '' : ' (Settings → Environments → cloudflare)'}. Nic se nenahrálo.`);
  const file = takeFiles(source, worker);
  const { name, routes } = JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const hostname = routes[0].pattern, get = boundedFetch(workEnd), api = createApi(token, account, get);

  const { attached, previous } = await checkOwnership(api, name, hostname);
  const files = join(dirname(file), 'soubory');
  const base = `https://${hostname}`;
  const entry = worker === 'simulace' ? entryModule(readFileSync(join(files, 'index.html'), 'utf8')) : null;
  if (worker === 'simulace' && !entry) throw new Error('V nové stránce chybí vstupní modul.');
  const stage = join(source, worker, PREPARATION);
  let rollback = previous;
  let preparation, attemptedRelease, sameCommitRollback = false;
  const uploads = new Set();
  const releaseMessage = MESSAGE + commit + ' ' + randomUUID();
  const deploy = async (phase, visibleCommit) => {
    const message = releaseMessage + ' (' + phase + ')';
    uploads.add(message);
    attemptedRelease = { phase, visibleCommit, message };
    uploadWorker(process.execPath, [wrangler, 'deploy', '-c', file, '--message', message], {
      ...clean, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false',
    }, workEnd);
    return uploadedVersion(api, name, message, { deadline: workEnd });
  };
  if (worker === 'simulace' && attached) {
    await checkPrevious(files, hostname, get);
    if (!existsSync(stage)) throw new Error('Chybí přípravný balík simulace. Nic se nenahrálo.');
    const old = JSON.parse(readFileSync(join(stage, 'soubory.json'), 'utf8'));
    const live = await readLiveShell(base, old.commit, old.files, get);
    const oldHtml = readFileSync(join(stage, 'index.html'), 'utf8');
    const before = JSON.parse(readFileSync(join(files, 'soubory.json'), 'utf8'));
    const stageHeaders = readFileSync(join(stage, '_headers'), 'utf8').split('\n');
    if (old.commit !== before.previous || live.html !== oldHtml ||
        !stageHeaders.includes('  Content-Security-Policy: ' + live.csp) || await activeVersion(api, name) !== previous) {
      throw new Error('Živá stránka se od sestavení změnila. Nic se nenasadí.');
    }
    sameCommitRollback = old.commit === commit;
    if (sameRelease(old, before)) {
      console.log('Stejný commit i soubory už běží, přípravná fáze není potřeba.');
    } else {
      preparation = {
        old: old.commit,
        modules: Object.keys(before.files).filter(path => path.startsWith('assets/') && !Object.hasOwn(old.files, path)),
      };
    }
  }
  console.log(`${name} → ${hostname}: ${previous ? 'nová verze' : 'první nasazení'}`);
  try {
    if (preparation) {
      const saved = PREPARATION_FILES.map(path => [path, readFileSync(join(files, path))]);
      console.log('Fáze A: nové soubory, původní stránka.');
      try {
        for (const path of PREPARATION_FILES) cpSync(join(stage, path), join(files, path));
        const prepared = await deploy('příprava', preparation.old);
        await waitForPreparedVersion(api, name, prepared, { deadline: workEnd });
        await waitForPrepared(base, preparation.old, preparation.modules, { get, end: Math.min(workEnd, Date.now() + 300_000) });
        rollback = prepared;
      } finally {
        for (const [path, data] of saved) writeFileSync(join(files, path), data);
      }
      console.log('Fáze B: nová stránka.');
    }
    const deployed = await deploy('vydání', commit);
    const confirmed = await poll(signal => activeDeployment(api, name, { signal }), ({ version, percentage }) => version === deployed && percentage === 100, { deadline: workEnd });
    if (!confirmed.matched) throw new Error('Cloudflare nepotvrdil verzi vydání.', { cause: confirmed.lastError });
    const subdomain = await api(`/accounts/:account/workers/scripts/${name}/subdomain`);
    if (subdomain.enabled || subdomain.previews_enabled) throw new Error('Worker má zapnutou adresu workers.dev nebo náhledy.');
    const headers = worker === 'web' ? webHeaders(securityHeaders()) : analyticsHeaders(securityHeaders());
    // Nový certifikát vzniká minuty; další nasazení je vidět skoro hned.
    const end = Math.min(workEnd, Date.now() + (attached ? 3 : 15) * 60_000);
    for (;;) {
      await waitForVersion(base, commit, headers['Content-Security-Policy'], end, { entry, get });
      const { status, stdout, error } = spawnSync(process.execPath, [fileURLToPath(new URL('check-deploy.mjs', import.meta.url)), `https://${hostname}/`, `--mode=${worker === 'web' ? 'web' : 'public'}`, `--commit=${commit}`, '--no-brotli-bin'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', env: clean, timeout: remaining(workEnd, 120_000), killSignal: 'SIGKILL' });
      console.log(stdout ?? '');
      if (error) throw new Error(`check-deploy.mjs nedoběhl (${error.code}).`);
      if (status === 0) break;
      if (!sawOldVersion(status, stdout) || Date.now() > end) throw new Error(`check-deploy.mjs skončil kódem ${status}.`);
      console.log('Kontrola dostala ještě starou verzi, čeká se dál.');
    }
  } catch (error) {
    if (!uploads.size) throw error;
    const uncertain = error.cause?.code === 'ETIMEDOUT' && attemptedRelease
      ? `\nStav nasazení je nejistý. Cloudflare může ještě aktivovat fázi ${attemptedRelease.phase} (${attemptedRelease.message}), která ve version.json hlásí ${attemptedRelease.visibleCommit}. Před opakováním celého běhu ověřte živou verzi na ${hostname}.` : '';
    if (!rollback) throw new Error(`${error.message}${uncertain}\nPrvní nasazení nemá předchozí verzi, ke které by se dalo vrátit. Adresu odpojí vlastník: Workers & Pages → ${name} → Settings → Domains & Routes.`);
    let restored;
    try {
      const deadline = Math.min(recoveryEnd, Date.now() + RECOVERY_MS);
      const recoveryApi = createApi(token, account, boundedFetch(deadline));
      restored = await restoreVersion(recoveryApi, name, rollback, `Návrat z ${commit}`, uploads, { deadline });
    } catch (restoreError) {
      throw new Error(`${error.message}${uncertain}\nNávrat se nepodařilo potvrdit: ${restoreError.message}`, { cause: error });
    }
    if (!restored) {
      if (uncertain) throw new Error(error.message + uncertain, { cause: error });
      throw error;
    }
    const olderRelease = sameCommitRollback ? ' Předchozí verze má tentýž commit. K návratu na starší vydání je potřeba revertní PR.' : '';
    throw new Error(`${error.message}\nVrácena předchozí verze ${rollback}.${olderRelease}`, { cause: error });
  }
  console.log(`${hostname} běží na ${commit}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.log(`::error::${error.message.replaceAll('\n', '%0A')}`); process.exitCode = 1; });
}
