// Chromium/Firefox nad běžícím `node web.mjs`: měření, otisky, snímky a video. Playwright bere z kořene repozitáře (npm ci).
// node prohlizec.mjs [--mereni=soubor.json] [--otisky=soubor.json] [--ukazka=složka] [--prohlizec=firefox] [--url=http://127.0.0.1:5190/]
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import playwright from 'playwright';
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const kind = arg('prohlizec') ?? 'chromium', url = arg('url') ?? 'http://127.0.0.1:5190/';
const browser = await playwright[kind].launch({ args: kind === 'chromium' ? ['--enable-unsafe-swiftshader'] : [] }), page = await browser.newPage({ viewport: { width: 1440, height: 640 } }), errors = [];
page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => m.type() === 'error' && !/WebGL/i.test(m.text()) && errors.push(m.text()));
page.setDefaultTimeout(0);
const save = (f, o) => writeFileSync(f, JSON.stringify({ prohlizec: `${kind} ${browser.version()}`, ...o }, null, 1));
await page.goto(url).then(() => console.log(kind, browser.version())); await page.waitForFunction(() => window.lab?.ready, null, { timeout: 60000 });
if (arg('ukazka') || arg('mereni') || arg('otisky')) await page.evaluate(() => window.lab.manual('predmety'));
if (arg('otisky')) save(arg('otisky'), { otisky: await page.evaluate(() => window.lab.repeat()) });
if (arg('mereni')) save(arg('mereni'), { zateze: await page.evaluate(() => window.lab.bench({ rounds: 5 })) });
if (arg('ukazka')) {
  const dir = arg('ukazka'), tmp = dir + '/snimky-tmp'; rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const film = { brzdeni: 5.6, smyk: 5, obrubnik: 3.5, sloupek: 3, dveAuta: 3, prevraceni: 3.5, kolo: 5, chodec: 5, predmety: 4 }, stills = { brzdeni: 5.2, smyk: 2.4, obrubnik: 1.4, sloupek: 1.4, dveAuta: 1.5, prevraceni: 1.5, kolo: 5, chodec: 1.25, predmety: 3.9 };
  let n = 0;
  for (const [k, sec] of Object.entries(film)) {
    await page.evaluate((x) => window.lab.manual(x), k);
    for (let i = 0; i < sec * 30; i++) {
      await page.evaluate(() => window.lab.frame(2));
      await page.screenshot({ path: `${tmp}/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
      if (i === Math.round(stills[k] * 30)) await page.screenshot({ path: `${dir}/${k}.jpg`, type: 'jpeg', quality: 80 });
    }
    console.log(k);
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${tmp}/%05d.jpg`, '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${dir}/srovnani.mp4`]);
  rmSync(tmp, { recursive: true });
}
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
