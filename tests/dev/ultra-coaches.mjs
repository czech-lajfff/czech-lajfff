// Vozy MHD Ultra v prázdné scéně: tvar, dveře, kloubení a noční světla bez načítání města.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-coaches.mjs [složka] [filtr]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const [out = 'test-results/ultra-coaches', only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL|GL_INVALID/.test(m.text())) errors.push(m.text()); });
await page.goto(new URL('tests/dev/studio/coaches.html', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
const F = { from: [-5.6, 1.9, 5.6], to: [-0.2, 1.75, -1.4], fov: 40 }, SIDE = { from: [-17, 2.2, -4], to: [0, 1.6, -11], fov: 50 }, DOORS = { from: [-4.2, 1.7, -0.4], to: [0, 1.4, -4], fov: 55 };
const NOSE = { from: [-2.6, 1.7, 5.2], to: [0, 1.55, 0], fov: 38 };
const KINDS = ['short', 'kt8', 'articulated', '15t', '52t', 'historicMotor', 'historicTrailer', 'bus', 'busPid', 'busLong', 'trolley', 'twin-head', 'single-head', 'train-head'], shots = [];
for (const k of KINDS) shots.push([`${k}-predek`, k, F], [`${k}-celo`, k, NOSE], [`${k}-bok`, k, SIDE], [`${k}-dvere`, k, DOORS, { doors: 1 }], [`${k}-noc`, k, F, { night: true, head: 1, tail: 1, cabin: 1 }]);
for (const k of ['short', '15t', 'bus', 'twin-tail', 'single-tail']) shots.push([`${k}-zadek`, k, { from: [-7, 2.4, k.includes('tail') ? -35 : k === '15t' ? -40 : k === 'bus' ? -20.5 : -22.5], to: [0, 1.5, k.includes('tail') ? -24 : k === '15t' ? -29 : k === 'bus' ? -10 : -12], fov: 40 }]);
shots.push(['15t-oblouk', '15t', { from: [-14, 6, 6], to: [6, 1, -14], fov: 55 }, { bend: 24 }], ['short-uvnitr', 'short', { from: [0, 2.35, -11.5], to: [0, 1.9, 0], fov: 65 }], ['15t-uvnitr', '15t', { from: [0, 1.95, -9], to: [0, 1.6, 0], fov: 65 }]);
for (const [name, kind, view, state] of shots) {
  if (only && !only.split(',').some((o) => name.includes(o))) continue;
  const info = await page.evaluate(([k, v, s]) => window.show(k, v, s), [kind, view, state ?? {}]);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(name, info.tris, 'trojúhelníků', info.error ? `chyba GL ${info.error}` : '');
}
// ze sedadla cestujícího: podrobný vůz Ultra a vnitřek pro ostatní kvality
for (const [k, ride] of [['15t', '15t'], ['articulated', 'articulated'], ['short', 'short'], ['bus', 'bus'], ['busLong', 'busLong'], ['train-head', 'train'], ['single-head', 'single'], ['historicMotor', 'historic']])
  for (const [quality, base] of [['ultra', null], ['ostatni', ride]]) for (const [dir, turn] of [['vpred', 0], ['okno', -1.1], ['dozadu', 2.7]]) for (const night of [false, true]) {
    const name = `${k}-sedadlo-${quality}-${dir}-${night ? 'noc' : 'den'}`;
    if (only && !only.split(',').some((o) => name.includes(o))) continue;
    const info = await page.evaluate((a) => window.sit(...a), [k, turn, night, base]);
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
    console.log(name, info.tris, 'trojúhelníků', info.error ? `chyba GL ${info.error}` : '');
  }
// z místa řidiče tramvaje: podrobný pult a jednoduchý vůz pro ostatní kvality
for (const [name, plain, night, state] of [['vpred-den', false, false, { speed: 38, lever: 1 }], ['vpred-noc', false, true, { speed: 38, lever: 1 }], ['pult', false, false, { speed: 57, down: 0.55 }],
  ['pult-brzda', false, false, { speed: 12, lever: -1, down: 0.55, turn: 0.35 }], ['pult-noc', false, true, { speed: 38, down: 0.55 }], ['vlevo', false, false, { turn: 1.2 }], ['vpravo', false, false, { turn: -1.2 }],
  ['ostatni-den', true, false, { speed: 38 }], ['ostatni-noc', true, true, { speed: 38 }], ['ostatni-pult', true, false, { speed: 38, down: 0.45 }]]) {
  if (only && !only.split(',').some((o) => `ridic-${name}`.includes(o))) continue;
  const info = await page.evaluate((a) => window.drive(...a), [plain, night, state]);
  await page.screenshot({ path: `${out}/ridic-${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(`ridic-${name}`, info.tris, 'trojúhelníků', info.error ? `chyba GL ${info.error}` : '');
}
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 4000)); process.exit(1); }
