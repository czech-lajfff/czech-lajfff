// Statické soubory pro oba Workery Cloudflare: simulace/soubory a web/soubory i s hlavičkami. Nic nenahrává.
// Konfigurace zůstává v deploy/cloudflare/, bere ji odtud až tools/cloudflare-deploy.mjs.
// Použití: node tools/cloudflare-package.mjs <sestavená simulace> <sestavený web> <výstup> [--live=<adresa simulace>]
//   --live přibalí neměnné soubory až dvou předchozích verzí, aby karty otevřené před nasazením našly svá data
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isReleased, list, planHistory, release, report } from './cloudflare-release.mjs';
import { securityHeaders } from './lib/security-headers.mjs';

export const APP_URL = 'https://app.czech-lajfff.rhiz3k.dev';
/** files patří právě této verzi, history obsahuje samostatné seznamy od nejnovějšího. `previous` je commit přibalené verze. */
export const MANIFEST = 'soubory.json';
export const PREPARATION = 'priprava';
export const PREPARATION_FILES = ['_headers', 'index.html', MANIFEST, 'version.json'];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * Hlavičky veřejných adres: skript Web Analytics vkládá do stránek sám Cloudflare, my ho jen povolíme.
 * Naměřené údaje odcházejí na stejnou adresu (/cdn-cgi/rum), takže connect-src 'self' stačí.
 */
export function analyticsHeaders(headers) {
  const csp = headers['Content-Security-Policy'].replace(/(^|; )script-src [^;]+/, '$& https://static.cloudflareinsights.com');
  return { ...headers, 'Content-Security-Policy': csp };
}

/** Web má stejné hlavičky jako simulace, jen vlastní CSP: video a přehrávač YouTube, žádný WebAssembly ani počasí. */
export function webHeaders(headers) {
  const csp = [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "media-src 'self' blob:",
    "connect-src 'self'", 'frame-src https://www.youtube-nocookie.com', "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  return analyticsHeaders({ ...headers, 'Content-Security-Policy': csp });
}

/** Co na veřejném webu nesmí chybět nebo být. `read(cesta)` vrací text souboru, nebo undefined. */
export function webProblems(paths, read) {
  const problems = [];
  if (!read('404.html')) problems.push('chybí 404.html');
  if (/^\s*Disallow:\s*\/\s*$/m.test(read('robots.txt') ?? '')) problems.push('robots.txt zakazuje celý web');
  if (!(read('index.html') ?? '').includes(APP_URL)) problems.push(`úvod neodkazuje na ${APP_URL}`);
  for (const path of paths.filter((p) => p.endsWith('.html'))) {
    const html = read(path);
    if (path !== '404.html' && /<meta name="robots" content="[^"]*noindex/.test(html)) problems.push(`${path}: noindex`);
    if (/<style|<[^>]+\s(?:style|on\w+)="|<script(?![^>]*\s(?:src=|type="application\/ld\+json"))/.test(html)) problems.push(`${path}: vložený styl nebo skript, CSP ho zablokuje`);
  }
  const hidden = paths.filter((p) => /(^|\/)[._]/.test(p));
  if (hidden.length) problems.push('skryté nebo řídicí soubory: ' + hidden.join(', '));
  return problems;
}

/** Certifikát, který není náš: adresa zatím míří na jiný server. */
const FOREIGN_CERT = ['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'ERR_TLS_CERT_ALTNAME_INVALID'];

/** Vyjmenované stavy, kdy na adrese naše verze ještě není; cokoli jiného je výpadek. */
export const isFirst = ({ status, server, code }) => (status === 404 && server !== 'cloudflare') || code === 'ENOTFOUND' || FOREIGN_CERT.includes(code);

/**
 * Stáhne neměnné soubory běžící verze, které nová nemá. Vrací její commit a jejich počet, nebo null, když na adrese naše
 * verze podle odpovědi není; že opravdu jde o první nasazení, ověří ještě cloudflare-deploy.mjs přes API. Výpadek i neúplné stažení je chyba: otevřené karty by po nasazení přišly o data.
 */
export async function fetchLive(base, dir, current, count, get = fetch) {
  const load = async (path, parse = (data) => data) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await get(new URL('/' + path, base), { signal: AbortSignal.timeout(60_000) });
        if (!r.ok) throw Object.assign(new Error(`stav ${r.status}`), { status: r.status, server: r.headers.get('server') });
        return parse(Buffer.from(await r.arrayBuffer()));
      } catch (error) {
        error.code ??= error.cause?.code;
        if (attempt === 3 || isFirst(error)) throw Object.assign(new Error(`${base}/${path}: ${error.code ?? error.message}`), { first: isFirst(error) });
        await new Promise((done) => setTimeout(done, attempt * 1000));
      }
    }
  };
  let manifest;
  try {
    manifest = await load(MANIFEST, (data) => {
      const json = JSON.parse(data.toString());
      if (!/^[a-f0-9]{40}$/.test(json.commit) || Array.isArray(json.files) || !Object.keys(json.files ?? {}).length) throw new Error('neplatný seznam souborů');
      return json;
    });
  } catch (error) {
    if (!error.first) throw new Error(`Běžící verzi se nepodařilo načíst, nic se nenasadí. ${error.message}`);
    console.log(`Naše verze zatím neběží, první nasazení (${error.message}).`);
    return null;
  }
  const { missing, history } = planHistory(current, manifest, count);
  const queue = [...missing];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let item; (item = queue.pop());) {
      const [path, hash] = item, data = await load(path);
      if (sha256(data) !== hash) throw new Error(`${path}: obsah neodpovídá seznamu běžící verze`);
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), data);
    }
  }));
  return { commit: manifest.commit, files: manifest.files, count: missing.size, history };
}

export const entryModule = html => /<script[^>]+src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1];

/** Zachytí HTML a jeho CSP ze stejného vydání jako manifest neměnných souborů. */
export async function readLiveShell(base, commit, files, get = fetch) {
  const request = (path) => get(new URL(path, base), { signal: AbortSignal.timeout(15_000), cache: 'no-cache' });
  const checkVersion = async () => {
    const response = await request('/version.json');
    if (!response.ok) throw new Error(`version.json: stav ${response.status}`);
    const body = await response.text();
    if (JSON.parse(body).commit !== commit) throw new Error('Běžící verze se při přípravě změnila.');
    return body;
  };
  const version = await checkVersion();
  const response = await request('/');
  if (!response.ok) throw new Error(`Běžící HTML: stav ${response.status}`);
  const html = await response.text();
  const csp = response.headers.get('content-security-policy');
  const entry = entryModule(html);
  if (!csp || !entry || !Object.hasOwn(files, entry)) throw new Error('Běžící HTML nebo CSP neodpovídají manifestu.');
  await checkVersion();
  return { version, html, csp };
}

export function sameRelease(a, b) {
  return a.commit === b.commit && Object.keys(a.files).length === Object.keys(b.files).length &&
    Object.entries(a.files).every(([path, hash]) => b.files[path] === hash);
}

export function prepareSimulation(out, manifest, live, shell) {
  const final = join(out, 'soubory'), stage = join(out, PREPARATION);
  const { history, previous, ...candidate } = manifest;
  if (live.commit !== previous || JSON.parse(shell.version).commit !== previous) {
    throw new Error('Přípravná fáze neodpovídá běžícímu vydání.');
  }
  const headers = readFileSync(join(final, '_headers'), 'utf8');
  const cspLine = /^  Content-Security-Policy: .+$/m;
  if (!cspLine.test(headers)) throw new Error('V balíku chybí CSP.');
  mkdirSync(stage);
  writeFileSync(join(stage, '_headers'), headers.replace(cspLine, () => '  Content-Security-Policy: ' + shell.csp));
  writeFileSync(join(stage, 'index.html'), shell.html);
  writeFileSync(join(stage, 'version.json'), shell.version);
  // Po návratu na A zůstává nový build dostupný kartám, které už dostaly B.
  const earlier = history.filter(entry => !sameRelease(entry, live));
  const retained = sameRelease(candidate, live) ? earlier : [candidate, ...earlier];
  writeFileSync(join(stage, MANIFEST), JSON.stringify({ commit: live.commit, files: live.files, previous, history: retained }));
  report(list(final).map(path => ({
    path, size: statSync(join(PREPARATION_FILES.includes(path) ? stage : final, path)).size,
  })));
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { live: { type: 'string' } } });
  const [app, web, out] = positionals;
  if (!app || !web || !out) throw new Error('Použití: node tools/cloudflare-package.mjs <simulace> <web> <výstup> [--live=<adresa>]');
  if (existsSync(out)) throw new Error(`${out} už existuje; smažte ho, ať se nesmíchají dvě vydání.`);
  const appOut = join(out, 'simulace/soubory'), webOut = join(out, 'web/soubory');

  let version;
  console.log('SIMULACE');
  const previous = mkdtempSync(join(tmpdir(), 'bezici-verze-'));
  try {
    const paths = list(app).filter(path => isReleased(path));
    const own = paths.filter(path => isReleased(path, true));
    const files = Object.fromEntries(own.map(path => [path, sha256(readFileSync(join(app, path)))]));
    const current = { ...JSON.parse(readFileSync(join(app, 'version.json'), 'utf8')), files };
    // K souborům z obrazu přibudou _headers a soubory.json.
    const live = values.live ? await fetchLive(values.live, previous, current, paths.length + 2) : null;
    if (live) console.log(`Přibaleno souborů: ${live.count}, vydání: ${live.history.map(v => v.commit).join(', ')}`);
    const manifest = { ...current, previous: live?.commit ?? null, history: live?.history ?? [] };
    version = release(app, appOut, { previous: [previous], headers: analyticsHeaders(securityHeaders()), manifest });
    if (live) {
      const shell = await readLiveShell(values.live, live.commit, live.files);
      prepareSimulation(join(out, 'simulace'), manifest, live, shell);
    }
  } finally {
    rmSync(previous, { recursive: true, force: true });
  }

  console.log('WEB');
  const paths = list(web);
  const problems = webProblems(paths, (path) => (existsSync(join(web, path)) ? readFileSync(join(web, path), 'utf8') : undefined));
  if (problems.length) throw new Error('Web nejde zveřejnit:\n' + problems.join('\n'));
  cpSync(web, webOut, { recursive: true });
  const headers = Object.entries(webHeaders(securityHeaders())).map(([name, value]) => `  ${name}: ${value}`);
  writeFileSync(join(webOut, 'version.json'), JSON.stringify(version));
  writeFileSync(join(webOut, '_headers'), ['/*', ...headers, ''].join('\n'));
  report(paths.map((path) => ({ path, size: statSync(join(web, path)).size })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
