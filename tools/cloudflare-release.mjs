// Připraví složku pro Cloudflare Workers z obsahu /srv vydaného obrazu.
// Použití: node tools/cloudflare-release.mjs <srv> <výstup> [--previous=<srv starší verze>]... [--paid]
//   vynechá .br/.gz (Cloudflare komprimuje sám) a kopii dat bez otisku, kterou aplikace nečte
//   --previous přibalí assets/ a data starší verze pro karty otevřené před vydáním
//   zapíše _headers se stejnými hlavičkami jako Caddy a zkontroluje limity
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { securityHeaders } from './lib/security-headers.mjs';

export const LIMITS = {
  // https://developers.cloudflare.com/workers/platform/limits/ (ověřeno 23. 12. 2026)
  free: { files: 20_000, warn: 15_000, stop: 18_000 },
  paid: { files: 100_000, warn: 75_000, stop: 90_000 },
  fileBytes: 25 * 1024 * 1024,
  headerRules: 100,
  headerLine: 2_000,
};

/** Rozhodne, zda soubor z /srv patří na Cloudflare; u starší verze jen neměnný obsah. */
export function isReleased(path, previous = false) {
  if (/\.(br|gz)$/.test(path)) return false;
  if (/^(assets\/[^/]+-[\w-]{8}\.\w+|data\/[a-f0-9]{64}\/.+)$/.test(path)) return true;
  if (previous) return false;
  return !path.startsWith('data/') || path === 'data/LICENSE-DATA.md';
}

// Cloudflare komprimuje jen vyjmenované typy. model/gltf-binary ani application/octet-stream mezi nimi nejsou,
// application/wasm ano; GLTFLoader i data čtou bajty a na typ se nedívají. Z .bin jen ty, které uvnitř vlastní
// kompresi nemají (ostatní by se nezmenšily); Range aplikace nepoužívá.
const COMPRESSED = [
  '/*.glb',
  '/data/:v/ipr-3d/*.bin',
  '/data/:v/region/buildings.bin',
  '/data/:v/region/lines.bin',
  '/people-ultra/dogs.bin',
  '/assets/tramSupports-*.bin',
];

/** Každá cesta smí dostat Cache-Control jen z jednoho pravidla, jinak Cloudflare hodnoty spojí čárkou. */
export function headersFile(headers, fingerprints) {
  const immutable = '  Cache-Control: public, max-age=31536000, immutable';
  const text = [
    '/*',
    ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`),
    '/assets/*',
    immutable,
    ...fingerprints.flatMap((f) => [`/data/${f}/*`, immutable]),
    ...COMPRESSED.flatMap((path) => [path, '  Content-Type: application/wasm']),
    '',
  ].join('\n');
  const rules = 2 + fingerprints.length + COMPRESSED.length;
  if (rules > LIMITS.headerRules) throw new Error(`_headers má ${rules} pravidel, limit je ${LIMITS.headerRules}.`);
  const long = text.split('\n').find((line) => line.length > LIMITS.headerLine);
  if (long) throw new Error(`Řádek _headers má ${long.length} znaků, limit je ${LIMITS.headerLine}.`);
  return text;
}

/** @returns {{ errors: string[], warnings: string[] }} */
export function checkLimits(files, plan = 'free') {
  const limit = LIMITS[plan];
  const errors = files.filter((f) => f.size > LIMITS.fileBytes).map((f) => `${f.path} má ${(f.size / 1048576).toFixed(1)} MiB, limit je 25 MiB.`);
  const warnings = [];
  if (files.length > limit.stop) errors.push(`${files.length} souborů, zastaveno nad ${limit.stop} (limit ${limit.files}).`);
  else if (files.length > limit.warn) warnings.push(`${files.length} souborů, blíží se limitu ${limit.files}.`);
  return { errors, warnings };
}

export const list = (root) => readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => relative(root, join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/')).sort();

/** Nová verze a nejvýše osm předchozích. Sdílená cesta zabere místo jen jednou.
 * Nejnovější předchozí je povinná i při návratu. Když se nevejde, vydání zastavíme. */
export function planHistory(current, live, count, plan = 'free') {
  const history = [], missing = new Map();
  const previous = live.commit;
  if (live.history !== undefined && !Array.isArray(live.history)) throw new Error('neplatná historie vydání');
  for (const entry of [live, ...(live.history ?? [])]) {
    if (history.length === 8) break;
    const { commit, files } = entry;
    if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit) || !files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) {
      throw new Error('neplatný seznam souborů vydání');
    }
    const extra = new Map();
    for (const [path, hash] of Object.entries(files)) {
      if (!isReleased(path, true) || /[\\?#%]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new Error(`neplatná cesta ${path}`);
      }
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error(`neplatný otisk ${path}`);
      const known = current.files[path] ?? missing.get(path);
      if (known && known !== hash) throw new Error(`různý obsah neměnné cesty ${path}`);
      if (!known) extra.set(path, hash);
    }
    // I stejný commit může při jiných parametrech sestavení vytvořit jiné moduly.
    if ([current, ...history].some(other => other.commit === commit &&
      Object.keys(other.files).length === Object.keys(files).length &&
      Object.entries(files).every(([path, hash]) => other.files[path] === hash))) continue;
    const next = [...history, { commit, files }];
    const bytes = Buffer.byteLength(JSON.stringify({ ...current, previous, history: next }));
    // count zahrnuje i soubory bez otisku a generované soubory balíku.
    if (count + missing.size + extra.size > LIMITS[plan].stop || bytes > LIMITS.fileBytes) {
      if (entry === live) throw new Error('Běžící vydání se nevejde do balíku. Nic se nenasadí.');
      console.log(`Pro nedostatek místa vynechávám starší vydání ${commit}.`);
      break;
    }
    history.push({ commit, files });
    for (const [path, hash] of extra) missing.set(path, hash);
  }
  return { history, missing };
}

/** Vypíše souhrn a varování, při překročení limitu skončí chybou. */
export function report(files, plan = 'free') {
  const { errors, warnings } = checkLimits(files, plan);
  const largest = files.reduce((a, b) => (b.size > a.size ? b : a));
  const total = files.reduce((sum, f) => sum + f.size, 0);
  console.log(`souborů: ${files.length}, celkem ${(total / 1e6).toFixed(1)} MB, největší ${largest.path} ${(largest.size / 1e6).toFixed(1)} MB`);
  for (const w of warnings) console.log('VAROVÁNÍ: ' + w);
  if (errors.length) throw new Error(errors.join('\n'));
}

/** Složka simulace z /srv obrazu. Vrací obsah version.json. */
export function release(source, out, { previous = [], paid = false, headers = securityHeaders(), manifest } = {}) {
  if (existsSync(out)) throw new Error(`${out} už existuje; smažte ho, ať se nesmíchají dvě vydání.`);

  const copied = new Map();
  for (const [i, root] of [source, ...previous].entries()) {
    for (const path of list(root)) {
      if (copied.has(path) || !isReleased(path, i > 0)) continue;
      const target = join(out, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(root, path), target);
      copied.set(path, statSync(target).size);
    }
  }
  const version = JSON.parse(readFileSync(join(out, 'version.json'), 'utf8'));
  const fingerprints = [...new Set([...copied.keys()].map((p) => /^data\/([a-f0-9]{64})\//.exec(p)?.[1]).filter(Boolean))];
  if (!fingerprints.length) throw new Error('Chybí data pod otiskem; použijte /srv z obrazu, ne samotný Vite build.');
  writeFileSync(join(out, '_headers'), headersFile(headers, fingerprints));

  if (manifest) {
    writeFileSync(join(out, 'soubory.json'), JSON.stringify(manifest));
    copied.set('soubory.json', statSync(join(out, 'soubory.json')).size);
  }
  copied.set('_headers', statSync(join(out, '_headers')).size);
  console.log(`verze ${version.version} (${version.commit}), verzí dat: ${fingerprints.length}`);
  report([...copied].map(([path, size]) => ({ path, size })), paid ? 'paid' : 'free');
  return version;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { previous: { type: 'string', multiple: true, default: [] }, paid: { type: 'boolean', default: false } },
  });
  const [source, out] = positionals;
  if (!source || !out) throw new Error('Použití: node tools/cloudflare-release.mjs <srv> <výstup> [--previous=<srv>]... [--paid]');
  release(source, out, values);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
