// Nasadí jeden Worker, zkontroluje ho zvenčí a při neúspěchu vrátí předchozí verzi.
// Použití: node tools/cloudflare-deploy.mjs <simulace|web> <složka z tools/cloudflare-package.mjs> <commit>
//   ze složky bere jen statické soubory; konfigurace a program jsou v deploy/cloudflare/
//   CLOUDFLARE_API_TOKEN a CLOUDFLARE_ACCOUNT_ID jen z prostředí, WRANGLER = cesta k programu Wrangler
import { spawnSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { analyticsHeaders, webHeaders } from './cloudflare-package.mjs';
import { securityHeaders } from './lib/security-headers.mjs';

const ZONE = 'rhiz3k.dev';
const MESSAGE = 'Czech LajFFF ';
const CONFIG = fileURLToPath(new URL('../deploy/cloudflare/', import.meta.url));
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

export class ApiError extends Error {
  constructor(status, path, errors) {
    super(`Cloudflare API ${path}: stav ${status} ${errors.map((e) => `${e.code} ${e.message}`).join('; ')}`);
    this.status = status;
  }
}

/**
 * Převezme z výstupu sestavení statické soubory jednoho Workeru ke konfiguraci z repozitáře. Sestavení spouští cizí
 * závislosti: podstrčená konfigurace by mohla spustit příkaz s tokenem, odkaz by mohl vynést soubor mimo složku.
 */
export function takeFiles(source, name, config = CONFIG) {
  const names = (dir) => readdirSync(dir).sort().join(' ');
  if (names(source) !== 'simulace web' || ['simulace', 'web'].some((worker) => names(join(source, worker)) !== 'soubory')) {
    throw new Error('Výstup sestavení má obsahovat jen simulace/soubory a web/soubory. Nic se nenahrálo.');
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
      ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(30_000),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || body.success === false) throw new ApiError(r.status, path, body.errors ?? []);
    return body.result;
  };
}

/** Běžící verze Workeru, nebo null, když ještě neexistuje. */
export async function activeVersion(api, name) {
  try {
    const { deployments } = await api(`/accounts/:account/workers/scripts/${name}/deployments`);
    return [...(deployments[0]?.versions ?? [])].sort((a, b) => b.percentage - a.percentage)[0]?.version_id ?? null;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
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

function run(command, args, env) {
  const { status, error } = spawnSync(command, args, { stdio: 'inherit', env });
  if (error) throw error;
  if (status !== 0) throw new Error(`${args[0].split('/').at(-1)} skončil kódem ${status}.`);
}

/**
 * Počká, až adresa vrátí nový commit i novou CSP desetkrát po sobě, asi půl minuty. Cloudflare novou verzi šíří postupně,
 * takže po první správné odpovědi může přijít ještě stará. Každý dotaz proto jde novým spojením a stará odpověď počítání
 * vynuluje.
 */
export async function waitForVersion(base, commit, csp, end, { get = fetch, pause = wait } = {}) {
  const left = () => Math.ceil(end - Date.now());
  const load = (path) => get(base + path, { headers: { connection: 'close' }, signal: AbortSignal.timeout(Math.min(15_000, Math.max(1, left()))) })
    .then(async (r) => { const body = await r.text(); if (!r.ok) throw new Error(`stav ${r.status}`); return { r, body }; });
  const late = () => { if (left() <= 0) throw new Error(`${base} neukazuje do konce lhůty novou verzi stále (naposledy ${state || 'bez odpovědi'}).`); };
  let state = '';
  for (let hits = 0; ;) {
    late();
    const now = await Promise.all([load('/version.json'), load('/')])
      .then(([version, home]) => (JSON.parse(version.body).commit !== commit ? `commit ${JSON.parse(version.body).commit}` : home.r.headers.get('content-security-policy') !== csp ? 'jiná CSP' : 'nová verze'))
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
  const [worker, source, commit] = process.argv.slice(2);
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER: wrangler, ...clean } = process.env;
  if (!['simulace', 'web'].includes(worker) || !/^[a-f0-9]{40}$/.test(commit ?? '')) throw new Error('Použití: node tools/cloudflare-deploy.mjs <simulace|web> <složka> <celý commit>');
  for (const [name, value] of Object.entries({ CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER: wrangler })) if (!value) throw new Error(`Chybí ${name}${name === 'WRANGLER' ? '' : ' (Settings → Environments → cloudflare)'}. Nic se nenahrálo.`);
  const file = takeFiles(source, worker);
  const { name, routes } = JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const hostname = routes[0].pattern, api = createApi(token, account);

  const { attached, previous } = await checkOwnership(api, name, hostname);
  if (worker === 'simulace' && attached) await checkPrevious(join(dirname(file), 'soubory'), hostname);
  console.log(`${name} → ${hostname}: ${previous ? 'nová verze' : 'první nasazení'}`);
  try {
    run(process.execPath, [wrangler, 'deploy', '-c', file, '--message', MESSAGE + commit], {
      ...clean, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false',
    });
    const subdomain = await api(`/accounts/:account/workers/scripts/${name}/subdomain`);
    if (subdomain.enabled || subdomain.previews_enabled) throw new Error('Worker má zapnutou adresu workers.dev nebo náhledy.');
    const headers = worker === 'web' ? webHeaders(securityHeaders()) : analyticsHeaders(securityHeaders());
    // Nový certifikát vzniká minuty; další nasazení je vidět skoro hned.
    const end = Date.now() + (attached ? 3 : 30) * 60_000;
    for (;;) {
      await waitForVersion(`https://${hostname}`, commit, headers['Content-Security-Policy'], end);
      const { status, stdout, error } = spawnSync(process.execPath, [fileURLToPath(new URL('check-deploy.mjs', import.meta.url)), `https://${hostname}/`, `--mode=${worker === 'web' ? 'web' : 'public'}`, `--commit=${commit}`, '--no-brotli-bin'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', env: clean, timeout: 120_000 });
      console.log(stdout ?? '');
      if (error) throw new Error(`check-deploy.mjs nedoběhl (${error.code}).`);
      if (status === 0) break;
      if (!sawOldVersion(status, stdout) || Date.now() > end) throw new Error(`check-deploy.mjs skončil kódem ${status}.`);
      console.log('Kontrola dostala ještě starou verzi, čeká se dál.');
    }
  } catch (error) {
    if (!previous) throw new Error(`${error.message}\nPrvní nasazení nemá předchozí verzi, ke které by se dalo vrátit. Adresu odpojí vlastník: Workers & Pages → ${name} → Settings → Domains & Routes.`);
    if (await activeVersion(api, name) !== previous) {
      await activate(api, name, previous, `Návrat z ${commit}`);
      throw new Error(`${error.message}\nVrácena předchozí verze ${previous}.`);
    }
    throw error;
  }
  console.log(`${hostname} běží na ${commit}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.log(`::error::${error.message.replaceAll('\n', '%0A')}`); process.exitCode = 1; });
}
