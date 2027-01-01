// Kontrola dokumentace bez závislostí: node web/dokumentace/kontrola.mjs [--zapsat]
// Shoda cs/en, hlavičky, odkazy a kotvy, obrázky, značky {{…}}, tabulky z kódu a slova, která navenek nepoužíváme.
// --zapsat přegeneruje tabulky mezi <!-- tabulka:… --> a <!-- /tabulka --> a rozměry obrázků v obrazky.json.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import csText from '../texty/cs.mjs';
import enText from '../texty/en.mjs';

const DOC = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(DOC, '../..');
const LANGS = ['cs', 'en'];
const GRAPHICS_URLS = { cs: csText.grafikaUrl, en: enText.grafikaUrl };
const HEAD = ['titulek', 'popis', 'druh', 'adresa', 'overeno'];
const KINDS = ['návod', 'postup', 'přehled', 'vysvětlení'];
/** údaje z web/nastaveni.json a package.json, které doplní sestavení webu */
const VALUES = ['nazev', 'repozitar', 'stavRepozitare', 'spustitUrl', 'podrobnaPlochaPrahyProcent', 'verze'];
const BANNED = {
  cs: /(?<!\p{L})(hra|hry|hru|hře|hrou|her|hrách|hráč\p{L}*|hraj\p{L}*|hrát|herní\p{L}*)(?!\p{L})/iu,
  en: /\b(games?|gameplay|gaming|players?|playing)\b/i,
};

/** obrázky leží ve web/verejne/ a v Markdownu mají adresu od kořene webu */
const PUBLIC = join(ROOT, 'web/verejne'), IMAGES = '/obrazky/dokumentace/', IMAGE_MAX = 200_000;
/** rozměry pro width a height na webu: { "/obrazky/dokumentace/x.webp": { "width": 1280, "height": 720 } } */
const SIZES = join(DOC, 'obrazky.json');

/** rozměry WebP v bodech z hlavičky souboru (ztrátový, bezeztrátový i rozšířený formát) */
function webpSize(file) {
  const b = readFileSync(file), kind = b.toString('latin1', 12, 16);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 }; }
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  return null;
}

const errors = [];
const fail = (file, text) => errors.push(`${relative(ROOT, file)}: ${text}`);
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const between = (text, from, to, what) => {
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`Ve zdroji chybí ${what}`);
  return text.slice(a + from.length, b);
};

/** klíče a jednoduché texty ze slovníků; soubor má nejdřív cs, pak en */
const strings = { cs: new Map(), en: new Map() };
const stringsDir = join(ROOT, 'src/i18n/strings');
for (const name of readdirSync(stringsDir).filter((n) => n.endsWith('.ts'))) {
  const text = readFileSync(join(stringsDir, name), 'utf8');
  const split = text.indexOf('export const en');
  if (split < 0) continue;
  for (const [lang, part] of [['cs', text.slice(0, split)], ['en', text.slice(split)]]) {
    for (const m of part.matchAll(/'([\w.-]+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
      strings[lang].set(m[1], (m[2] ?? m[3]).replace(/\\(.)/g, '$1'));
    }
  }
}

const QUALITIES = ['low', 'medium', 'high', 'ultra'];
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

const TABLES = {
  kvalita(lang) {
    const body = between(read('src/settings/Settings.ts'), 'export const QUALITY_PRESETS: Record<Quality, GraphicsSettings> = {', '\n};', 'QUALITY_PRESETS');
    const preset = {};
    for (const q of QUALITIES) {
      const line = new RegExp(`^\\s*${q}: \\{(.*)\\},?$`, 'm').exec(body);
      if (!line) throw new Error(`V QUALITY_PRESETS chybí ${q}`);
      preset[q] = Object.fromEntries(line[1].split(',').filter((x) => x.trim()).map((x) => x.split(':').map((y) => y.trim())));
    }
    const num = (v, digits) => Number(v).toLocaleString(lang === 'cs' ? 'cs-CZ' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const pct = (v) => `${Math.round(v * 100)}${lang === 'cs' ? ' ' : ''}%`;
    const yes = (v) => (v === 'true' ? (lang === 'cs' ? 'ano' : 'yes') : (lang === 'cs' ? 'ne' : 'no'));
    const line = (key, format) => [`{{ui:${key}}}`, ...QUALITIES.map((q) => format(preset[q]))];
    return table([lang === 'cs' ? 'Položka' : 'Setting', ...QUALITIES.map((q) => `{{ui:set.q.${q}}}`)], [
      line('set.shadows', (p) => yes(p.shadows)),
      line('set.shadowSize', (p) => (p.shadows === 'true' ? `${p.shadowMapSize} × ${p.shadowMapSize}` : '–')),
      line('set.roofDetail', (p) => `{{ui:set.roofDetail.${p.roofDetail.replace(/'/g, '')}}}`),
      line('set.pixelRatio', (p) => `${num(p.pixelRatio, Number.isInteger(Number(p.pixelRatio)) ? 0 : 1)}×`),
      line('set.drawDistance', (p) => `${num(p.drawDistance / 1000, 1)} km`),
      line('set.treeDensity', (p) => pct(p.treeDensity)),
      line('set.pedDensity', (p) => pct(p.pedDensity)),
      line('set.ultraEffects', (p) => yes(p.ultraEffects)),
    ]);
  },
  jizdenky(lang) {
    const body = between(read('src/activities/Economy.ts'), 'export const TICKETS', '\n];', 'TICKETS');
    const rows = [...body.matchAll(/label: '([\w.]+)', price: (\d+)/g)].map((m) => [`{{ui:${m[1]}}}`, lang === 'cs' ? `${m[2]} Kč` : `CZK ${m[2]}`]);
    if (!rows.length) throw new Error('V TICKETS nejsou jízdenky');
    return table(lang === 'cs' ? ['Jízdenka', 'Cena'] : ['Ticket', 'Price'], rows);
  },
};

const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : []));

/** kotva nadpisu; stejné pravidlo musí mít převod na HTML */
export const anchor = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const expand = (text, lang) => text.replace(/\{\{ui:([\w.-]+)\}\}/g, (all, key) => strings[lang].get(key) ?? all);

const write = process.argv.includes('--zapsat');
const pages = new Map();
for (const lang of LANGS) for (const file of walk(join(DOC, lang))) {
  let text = readFileSync(file, 'utf8');
  text = text.replace(/<!-- tabulka:(\w+) -->\n([\s\S]*?)\n?<!-- \/tabulka -->/g, (all, name, old) => {
    if (!TABLES[name]) { fail(file, `neznámá tabulka „${name}“`); return all; }
    const fresh = TABLES[name](lang);
    if (old !== fresh && !write) fail(file, `tabulka „${name}“ neodpovídá kódu, spusť kontrolu s --zapsat`);
    return write ? `<!-- tabulka:${name} -->\n${fresh}\n<!-- /tabulka -->` : all;
  });
  if (write && text !== readFileSync(file, 'utf8')) writeFileSync(file, text);

  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const meta = Object.fromEntries((front?.[1] ?? '').split('\n').filter(Boolean).map((l) => {
    const i = l.indexOf(':');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }));
  for (const key of HEAD) if (!meta[key]) fail(file, `v hlavičce chybí „${key}“`);
  for (const key of Object.keys(meta)) if (!HEAD.includes(key)) fail(file, `neznámé pole hlavičky „${key}“`);
  if (meta.druh && !KINDS.includes(meta.druh)) fail(file, `neznámý druh „${meta.druh}“`);
  if (meta.overeno && !/^\d{4}-\d\d-\d\d$/.test(meta.overeno)) fail(file, 'overeno musí být RRRR-MM-DD');

  const body = text.slice(front?.[0].length ?? 0);
  const plain = body.replace(/```[\s\S]*?```/g, '');
  const headings = [...plain.matchAll(/^(#+) (.+)$/gm)].map((m) => ({ level: m[1].length, text: m[2] }));
  if (headings.filter((h) => h.level === 1).length !== 1) fail(file, 'stránka musí mít právě jeden nadpis první úrovně');
  if (headings[0] && headings[0].text !== meta.titulek) fail(file, 'nadpis se neshoduje s titulkem');
  for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) {
    if (m[1].startsWith('ui:')) { if (!strings[lang].has(m[1].slice(3))) fail(file, `neznámý text rozhraní ${m[0]}`); }
    else if (!VALUES.includes(m[1])) fail(file, `neznámá značka ${m[0]}`);
  }
  if (/<(?!!--)\/?[a-z]/i.test(plain)) fail(file, 'HTML v Markdownu je zakázané');
  const own = `${meta.titulek} ${meta.popis}\n${plain}`.replace(/\{\{[^}]*\}\}|\]\([^)]*\)/g, '');
  for (const [i, l] of own.split('\n').entries()) {
    const word = BANNED[lang].exec(l);
    if (word) fail(file, `slovo „${word[0]}“ navenek nepoužíváme (řádek textu ${i + 1})`);
  }
  pages.set(file, { lang, meta, plain, headings, key: relative(join(DOC, lang), file), anchors: new Set(headings.map((h) => anchor(expand(h.text, lang)))) });
}

const byKey = (lang) => new Map([...pages.values()].filter((p) => p.lang === lang).map((p) => [p.key, p]));
const [cs, en] = LANGS.map(byKey), used = new Set();
for (const [file, page] of pages) {
  const other = (page.lang === 'cs' ? en : cs).get(page.key);
  if (!other) { fail(file, 'chybí druhá jazyková verze'); continue; }
  if (page.lang === 'cs') {
    if (page.headings.map((h) => h.level).join() !== other.headings.map((h) => h.level).join()) fail(file, 'cs a en mají jinou osnovu nadpisů');
    if (page.meta.druh !== other.meta.druh || page.meta.overeno !== other.meta.overeno) fail(file, 'cs a en mají jiný druh nebo datum ověření');
    const rows = (p) => p.plain.split('\n').filter((l) => l.startsWith('|')).length;
    if (rows(page) !== rows(other)) fail(file, 'cs a en mají jiný počet řádků tabulek');
  }
  const images = [...page.plain.matchAll(/!\[([^\]]*)\]\(([^)]*)\)/g)];
  if (page.lang === 'cs' && images.length !== [...other.plain.matchAll(/!\[/g)].length) fail(file, 'cs a en mají jiný počet obrázků');
  for (const [, alt, src] of images) {
    used.add(src);
    if (!alt.trim()) fail(file, `obrázku ${src} chybí popis`);
    if (!src.startsWith(IMAGES) || !src.endsWith('.webp')) fail(file, `obrázek ${src} musí být WebP v ${IMAGES}`);
    else if (!existsSync(join(PUBLIC, src))) fail(file, `obrázek ${src} neexistuje`);
    else if (statSync(join(PUBLIC, src)).size > IMAGE_MAX) fail(file, `obrázek ${src} má přes ${IMAGE_MAX / 1000} kB`);
  }
  for (const m of page.plain.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(m[1]) || m[1] === GRAPHICS_URLS[page.lang]) continue;
    const [path, hash] = m[1].split('#');
    const target = path ? resolve(dirname(file), path) : file;
    const found = pages.get(target);
    if (!found || found.lang !== page.lang) fail(file, `odkaz ${m[1]} nikam nevede`);
    else if (hash && !found.anchors.has(hash)) fail(file, `odkaz ${m[1]}: kotva neexistuje`);
  }
}
for (const lang of LANGS) {
  const seen = new Map();
  for (const [file, page] of pages) if (page.lang === lang) {
    if (seen.has(page.meta.adresa)) fail(file, `adresa „${page.meta.adresa}“ se opakuje`);
    seen.set(page.meta.adresa, file);
  }
}

const imageDir = join(PUBLIC, IMAGES);
for (const name of existsSync(imageDir) ? readdirSync(imageDir) : []) if (!used.has(IMAGES + name)) fail(join(imageDir, name), 'obrázek žádná stránka nepoužívá');

const sizes = {};
for (const name of existsSync(imageDir) ? readdirSync(imageDir).filter((n) => n.endsWith('.webp')).sort() : []) {
  const size = webpSize(join(imageDir, name));
  if (size) sizes[IMAGES + name] = size; else fail(join(imageDir, name), 'soubor není platný WebP');
}
const sizesText = `{\n${Object.entries(sizes).map(([src, s]) => `  ${JSON.stringify(src)}: { "width": ${s.width}, "height": ${s.height} }`).join(',\n')}\n}\n`;
if (write) writeFileSync(SIZES, sizesText);
else if (!existsSync(SIZES) || readFileSync(SIZES, 'utf8') !== sizesText) fail(SIZES, 'rozměry neodpovídají obrázkům, spusť kontrolu s --zapsat');

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\nChyb: ${errors.length}`);
  process.exitCode = 1;
} else console.log(`Dokumentace v pořádku: ${cs.size} stránek česky a ${en.size} anglicky.`);
