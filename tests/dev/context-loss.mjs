// Ověření, že společný hlídač v tests/lib/browser.mjs okamžitě pozná ztrátu WebGL kontextu: dítě vyvolá
// `webglcontextlost` přes WEBGL_lose_context a musí skončit kódem 1 s jasnou příčinou, vykreslovačem, verzí Mesy
// a volnou pamětí. Rodič ověří návratový kód i text pro obě cesty vzniku stránky (`browser.newPage` i
// `browser.newContext().newPage`); ztráta se nesmí skrýt ani opakovat. V Chromiu navíc shodí GPU proces a čeká
// v hlášce jeho návratový kód.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/context-loss.mjs
//          (prohlížeč a WebGL podle PW_BROWSER a PW_GL, tests/lib/browser.mjs)
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** PID GPU procesu Chromia, které spustil tento proces (Linux) */
function gpuProcess() {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' }).split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean);
  const parent = new Map(rows.map(([, pid, ppid]) => [+pid, +ppid]));
  const ours = (pid) => { for (; pid > 1; pid = parent.get(pid) ?? 0) if (pid === process.pid) return true; return false; };
  return Number(rows.find(([, pid, , args]) => args.includes('--type=gpu-process') && ours(+pid))?.[1] ?? 0);
}

if (process.argv.includes('--dite')) {
  const mode = process.argv[process.argv.indexOf('--dite') + 1] ?? 'page';
  const { checkRenderer, gameUrl, launchBrowser } = await import('../lib/browser.mjs');
  const browser = await launchBrowser();
  const options = { viewport: { width: 320, height: 200 } };
  const page = mode === 'context'
    ? await (await browser.newContext(options)).newPage()
    : await browser.newPage(options);
  const url = new URL('/zkouska-ztraty-kontextu', gameUrl());
  await page.route(url.href, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Ztráta kontextu</title><canvas id="zkouska" width="32" height="32"></canvas>',
  }));
  await page.goto(url.href);
  await checkRenderer(page);
  console.log('PRIPRAVENO');
  if (mode === 'gpu') {
    await page.evaluate(() => { const c = document.getElementById('zkouska'); c.getContext('webgl2') ?? c.getContext('webgl'); });
    const pid = gpuProcess();
    if (!pid) { console.error('CHYBA: GPU proces nenalezen'); process.exit(2); }
    process.kill(pid, 'SIGABRT');
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    console.error('CHYBA: pád GPU procesu neukončil test do 15 s');
    process.exit(2);
  }
  await page.evaluate(() => {
    const canvas = document.getElementById('zkouska');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) throw new Error('Chybí WebGL kontext');
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('Chybí rozšíření WEBGL_lose_context');
    ext.loseContext();
  });
  // browser.mjs má proces ukončit hned; když ne, test selže vlastním kódem 2.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  console.error('CHYBA: ztráta kontextu neukončila proces do 5 s');
  process.exit(2);
}

const self = fileURLToPath(import.meta.url);
let failed = false;
const chromium = (process.env.PW_BROWSER ?? 'chromium') === 'chromium';
for (const mode of chromium ? ['page', 'context', 'gpu'] : ['page', 'context']) {
  console.log(`--- ${mode} ---`);
  const result = spawnSync(process.execPath, [self, '--dite', mode], {
    encoding: 'utf8',
    env: process.env,
    timeout: 180_000,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  const checks = [
    ['dítě skončilo kódem 1', result.status === 1],
    ['ztráta přišla po přípravě stránky', stdout.includes('PRIPRAVENO')],
    ['hláška obsahuje webglcontextlost', /webglcontextlost/i.test(stderr)],
    ['hláška obsahuje vykreslovač', /vykreslovač: (?!\(nezjištěn\))\S/.test(stderr)],
    ['hláška obsahuje verzi Mesy', /Mesa: (?!nezjištěna)\S/.test(stderr)],
    ['hláška obsahuje volnou paměť', /volná paměť: \S/.test(stderr)],
    ...(mode === 'gpu' ? [['hláška obsahuje kód konce GPU procesu', /GPU process exited.*exit_code=\d+/.test(stderr)]] : []),
  ];
  for (const [name, ok] of checks) console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (checks.every(([, ok]) => ok)) {
    console.log(stderr.trim());
  } else {
    failed = true;
    if (result.error) console.error('chyba potomka: ' + result.error.message);
    if (stdout.trim()) console.error('--- stdout ---\n' + stdout.trim());
    if (stderr.trim()) console.error('--- stderr ---\n' + stderr.trim());
  }
}
console.log(failed ? 'SELHALO' : 'VŠE OK');
process.exit(failed ? 1 : 0);
