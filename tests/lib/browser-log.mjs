// Výpis prohlížeče (stderr včetně Mesy a konce GPU procesu) do dočasného souboru pro diagnostiku (#1383).
// Playwright čte DEBUG a DEBUG_FILE už při načtení, proto musí být tento import v browser.mjs před ním.
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** vlastní nastavení DEBUG má přednost, výpis pak jde tam, kam si ho uživatel směroval */
const file = process.env.DEBUG || process.env.DEBUG_FILE ? '' : join(tmpdir(), `prohlizec-${process.pid}.log`);
if (file) {
  process.env.DEBUG = 'pw:browser';
  process.env.DEBUG_FILE = file;
  process.on('exit', () => { try { unlinkSync(file); } catch { /* prohlížeč se nespustil */ } });
}

/** po načtení Playwrightu: proměnné nemají zdědit prohlížeč ani další procesy testu */
export function releaseDebugEnv() {
  if (!file) return;
  delete process.env.DEBUG;
  delete process.env.DEBUG_FILE;
}

/** Z výpisu nechá konec GPU procesu a poslední řádky stderr. */
export function browserErrors(log, last = 30) {
  // stroje CI nemají D-Bus; jeho hlášky by vytlačily to podstatné
  const lines = log.split('\n').filter((line) => /\[err\]|process did exit|GPU process/.test(line) && !/:dbus\//.test(line))
    .map((line) => line.replace(/^.*?(?=\[pid=)/, '').slice(0, 400));
  const gpu = lines.filter((line) => /GPU process|gpu_process_host|exit_code/.test(line));
  return { gpu, tail: lines.slice(-last) };
}

/** Řádky diagnostiky pro ztrátu kontextu. */
export function browserLogReport() {
  if (!file) return ['  výpis prohlížeče: směrován vlastním DEBUG'];
  let log = '';
  try { log = readFileSync(file, 'utf8'); } catch { /* níže */ }
  const { gpu, tail } = browserErrors(log);
  return [
    `  GPU proces: ${gpu.length ? '' : 'výpis prohlížeče jeho konec nezaznamenal'}`,
    ...gpu.slice(-5).map((line) => '    ' + line),
    `  posledních ${tail.length} řádků stderr prohlížeče:`,
    ...tail.map((line) => '    ' + line),
  ];
}
