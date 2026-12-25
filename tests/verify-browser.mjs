// Prohlížečové kontroly jedním příkazem (#260): spustí vývojový server a vybrané skripty na Mese a vypíše tabulku.
// Použití: npm run verify:browser -- [skripty…] [--base=origin/main] [--gl=mesa|swiftshader|gpu]
//   bez skriptů vybere kontroly podle změny proti základu (tests/select.mjs); skript lze zadat jménem (`signs`,
//   `budget`) nebo cestou. Bez GPU (cloud, agent v sandboxu) kreslí Chromium přes Mesu s oknem pod Xvfb; když
//   chybí X displej, spustí se každý skript pod `xvfb-run`. Logy jsou v test-results/verify/<skript>.log.
// Na sdíleném stroji s jednou iGPU nespouštěj víc prohlížečů najednou; těžké běhy patří do cloudu (CLAUDE.md).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, createWriteStream } from 'node:fs';
import { createServer } from 'vite';
import { changedFiles, selectTests } from './select.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const named = args.filter((a) => !a.startsWith('--'));
const resolve = (n) => (n.includes('/') ? n : ['tests/e2e/', 'tests/dev/'].map((d) => `${d}${n.replace(/\.mjs$/, '')}.mjs`).find(existsSync) ?? n);
const tests = (named.length ? named.map(resolve) : selectTests(changedFiles(opt('base', 'origin/main'))));
const gl = opt('gl', process.env.PW_GL ?? 'mesa');
const port = Number(opt('port', 5199));
const out = 'test-results/verify';
mkdirSync(out, { recursive: true });

const hasXvfb = (() => { try { execFileSync('which', ['xvfb-run'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const needX = gl !== 'gpu' && !process.env.DISPLAY;
if (needX && !hasXvfb) {
  console.error('Chybí X displej i xvfb-run: sudo apt-get install -y --no-install-recommends xvfb xauth libgl1 libglx-mesa0 libgl1-mesa-dri libegl1');
  process.exit(2);
}

// Scénáře importují moduly z /src/. Obsah checkoutu se během dávky nemění.
const vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, watch: null } });
const url = `http://127.0.0.1:${port}/`;

const rows = [];
try {
  await vite.listen();
  for (const t of tests) {
    const name = t.split('/').pop().replace(/\.mjs$/, '');
    if (!existsSync(t)) { rows.push([name, 'chybí', 0]); continue; }
    const cmd = needX ? ['xvfb-run', '-a', '-s', '-screen 0 1400x900x24', 'node', t] : ['node', t];
    const t0 = Date.now();
    process.stdout.write(`${name} … `);
    const log = createWriteStream(`${out}/${name}.log`);
    const code = await new Promise((res) => {
      const p = spawn(cmd[0], cmd.slice(1), { env: { ...process.env, PW_GL: gl, GAME_URL: url }, stdio: ['ignore', 'pipe', 'pipe'] });
      p.stdout.pipe(log, { end: false }); p.stderr.pipe(log, { end: false });
      p.on('close', res);
    });
    log.end();
    const s = Math.round((Date.now() - t0) / 1000);
    console.log(code === 0 ? `ok (${s} s)` : `SELHALO (${s} s, kód ${code})`);
    rows.push([name, code === 0 ? 'ok' : `selhalo (${code})`, s]);
  }
} finally {
  await vite.close();
}

console.log(`\nPW_GL=${gl}, ${tests.length} skriptů, logy v ${out}/`);
console.log('| Skript | Výsledek | Doba |\n| --- | --- | --- |');
for (const [n, r, s] of rows) console.log(`| ${n} | ${r} | ${s} s |`);
process.exit(rows.every((r) => r[1] === 'ok') ? 0 : 1);
