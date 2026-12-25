// Ověření hlášení benchmarku z GitHubu a řádek do sběrné tabulky (docs/BENCHMARK.md).
// Obsah hlášení je cizí vstup: čte se jen ze souboru události, nikdy neprochází shellem, a do tabulky jdou
// výhradně hodnoty, které prošly přesným schématem. Testy tests/unit/benchmarkReport.test.ts.
//
// Použití: node tools/benchmark-report.mjs <hlášení.json> <tělo.md> <výstup.md> <kroky.txt>
//   hlášení.json = otevřená hlášení z `gh issue list --json number,body,author`, zpracují se všechna najednou: zrušený
//   čekající běh tak nic neztratí. kroky.txt má na řádku `ok <číslo>` nebo `chyba <číslo> <důvod>`.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const START = '<!-- benchmark:start -->', END = '<!-- benchmark:end -->';
export const HEAD = '| Hlášení | Karta | Prohlížeč | Systém | Okno, Hz | Cíl | Doporučení | FPS trasy (1 %) | Ultra | Vysoká | Střední | Nízká | Verze |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const MAX_JSON = 12_000, MAX_BODY = 60_000;

const num = (lo, hi) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi;
const bool = (v) => typeof v === 'boolean';
const one = (...values) => (v) => values.includes(v);
const text = (re, max) => (v) => typeof v === 'string' && v.length <= max && re.test(v);
const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(int(1, 20_000));
/** přesně tyhle klíče, žádný navíc */
const shape = (fields) => (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === Object.keys(fields).length
  && Object.entries(fields).every(([k, ok]) => Object.hasOwn(v, k) && ok(v[k]));
const dict = (key, ok, max) => (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= max
  && Object.entries(v).every(([k, x]) => key.test(k) && ok(x));

const PART = /^[a-zA-Z]{2,24}$/;
const LEVELS = ['ultra', 'high', 'medium', 'low'];
const row = shape({ fps: num(0, 1000), low1: num(0, 1000), p50: num(0, 60_000), p95: num(0, 60_000), p99: num(0, 60_000), cpu: num(0, 60_000), gpu: num(0, 60_000) });
// název karty nesmí v tabulce nic znamenat: bez svislítek, zavináčů, mřížek, závorek odkazů, značek a adres
const gpu = (v) => text(/^[\p{L}\p{N} .,()/®™+:_-]+$/u, 160)(v) && !/:\/\/|www\./i.test(v);
const FIELDS = {
  v: one(1), build: text(/^[\w. +-]*$/, 60), kind: one('quick', 'full'), goal: one(30, 60, 'max'), held: bool, unsteady: bool,
  device: shape({
    gpu, browser: text(/^(?:Edge|Opera|Samsung Internet|Firefox|Chrome|Safari) \d{1,4}$|^jiný$/, 30), system: one('iOS', 'Android', 'Windows', 'ChromeOS', 'macOS', 'Linux', 'jiný'),
    touch: bool, cores: int(0, 1024), memory: one('neznámá', '8+ GB', '4–8 GB', 'pod 4 GB'), screen: pair, view: pair, pixelRatio: num(0.1, 10), hz: int(24, 1000),
  }),
  loadSeconds: int(0, 100_000), memoryMb: (v) => v === null || int(0, 1_000_000)(v), gpuTimer: bool, quality: one(...LEVELS, 'custom'),
  graphics: dict(/^[a-zA-Z]{2,30}$/, (v) => bool(v) || num(0, 100_000)(v) || one('low', 'medium', 'high')(v), 40),
  ultraOff: (v) => Array.isArray(v) && v.length <= 60 && v.every((x) => typeof x === 'string' && PART.test(x)),
  route: row, routeFull: bool, levels: dict(/^(?:ultra|high|medium|low)$/, row, 4), parts: dict(PART, num(0, 60_000), 60),
};

/** @returns {{ data: object } | { error: string }} */
export function parseReport(body) {
  if (typeof body !== 'string') return { error: 'Hlášení nemá text.' };
  const blocks = [...body.matchAll(/^```json\r?\n([^\r\n]*)\r?\n```\s*$/gm)];
  if (blocks.length !== 1) return { error: 'V hlášení není právě jeden blok s daty.' };
  if (blocks[0][1].length > MAX_JSON) return { error: 'Data jsou příliš dlouhá.' };
  let data;
  try { data = JSON.parse(blocks[0][1]); } catch { return { error: 'Data nejsou platný JSON.' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'Data nemají očekávaný tvar.' };
  // starší hlášení v:1 pole routeFull neměla; původní Runner vždy ověřoval celou trasu
  if (data.v === 1 && !Object.hasOwn(data, 'routeFull')) data = { ...data, routeFull: true };
  // název chybného pole je z našeho seznamu, cizí text se do odpovědi nedostane
  for (const [key, ok] of Object.entries(FIELDS)) if (!Object.hasOwn(data, key) || !ok(data[key])) return { error: `Pole „${key}“ chybí nebo má neplatnou hodnotu.` };
  if (Object.keys(data).length !== Object.keys(FIELDS).length) return { error: 'Data obsahují pole navíc.' };
  return { data };
}

/** kód: GitHub v něm nedělá odkazy z „GH-1“ ani z adres; zpětný apostrof schéma nepustí */
const code = (v) => `\`${v}\``;
const NAMES = { ultra: 'Ultra', high: 'Vysoká', medium: 'Střední', low: 'Nízká', custom: 'Vlastní' };
export function tableRow(issue, d) {
  if (!Number.isInteger(issue) || issue < 1) throw new Error('neplatné číslo hlášení');
  const pick = d.quality === 'custom' && d.graphics.ultraEffects ? `Ultra bez ${d.ultraOff.length} prvků` : NAMES[d.quality];
  const cells = [`#${issue}`, code(d.device.gpu), d.device.browser, d.device.system, `${d.device.view.join('×')}, ${d.device.hz}`, d.goal === 'max' ? 'nejvyšší' : d.goal, `${pick}${d.held ? '' : ' (cíl nedrží)'}`,
    `${d.route.fps} (${d.route.low1})${d.routeFull ? '' : ', jedna scéna'}${d.unsteady ? ', kolísá' : ''}`, ...LEVELS.map((q) => d.levels[q]?.fps ?? '–'), d.build ? code(d.build) : '–'];
  return `| ${cells.join(' | ')} |`;
}

/** nejvýš tolik řádků od jednoho účtu; novější vytlačí jeho starší, jeden člověk tak tabulku nezahltí */
export const PER_AUTHOR = 5;
/** účet se do tabulky píše jen jako jeho číslo v neviditelné poznámce, bez jména */
const AUTHOR = /^[\w=-]{1,64}$/;
const mark = (author) => `<!-- u${author} -->`;

/** doplní nebo nahradí řádek téhož hlášení; ostatní text těla zůstane. Do plné tabulky se vejde po vyřazení nejstarších řádků. */
export function addRow(body, issue, line, author) {
  if (!AUTHOR.test(author)) throw new Error('neplatný účet');
  const a = body.indexOf(START), b = body.indexOf(END);
  if (a < 0 || b < a) throw new Error('ve sběrném issue chybí značky tabulky');
  const rows = body.slice(a + START.length, b).split('\n').filter((l) => l.startsWith('| #') && !l.startsWith(`| #${issue} `));
  rows.push(`${line} ${mark(author)}`);
  const own = rows.filter((l) => l.endsWith(mark(author)));
  const drop = new Set(own.slice(0, Math.max(0, own.length - PER_AUTHOR)));
  const kept = rows.filter((l) => !drop.has(l)), join = () => `${body.slice(0, a)}${START}\n${HEAD}\n${kept.join('\n')}\n${body.slice(b)}`;
  while (kept.length > 1 && join().length > MAX_BODY) kept.shift();
  if (join().length > MAX_BODY) throw new Error('text sběrného issue je příliš dlouhý');
  return join();
}

/** zpracuje všechna otevřená hlášení od nejstaršího; vrací nové tělo tabulky a co s kterým hlášením udělat */
export function sweep(issues, body) {
  const steps = [];
  for (const { number, body: text, author } of [...issues].sort((x, y) => x.number - y.number)) {
    const result = parseReport(text);
    if ('error' in result) steps.push({ number, error: result.error });
    // smazaný účet: jedno hlášení nesmí zastavit ostatní
    else if (typeof author?.id !== 'string' || !AUTHOR.test(author.id)) steps.push({ number, error: 'Hlášení nemá platný účet.' });
    else { body = addRow(body, number, tableRow(number, result.data), author.id); steps.push({ number }); }
  }
  return { body, steps };
}

function main([issuesFile, bodyFile, outFile, stepsFile]) {
  const { body, steps } = sweep(JSON.parse(readFileSync(issuesFile, 'utf8')), readFileSync(bodyFile, 'utf8'));
  writeFileSync(outFile, body);
  // důvod je vždy z našeho seznamu, cizí text se do odpovědi nedostane
  writeFileSync(stepsFile, steps.map((s) => `${s.error ? 'chyba' : 'ok'} ${s.number}${s.error ? ` ${s.error}` : ''}\n`).join(''));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
