// Vozidla Ultra v prázdné scéně: tvar, lak a světla zblízka bez načítání města.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-cars.mjs [složka] [filtr]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const [out = 'test-results/ultra-cars', only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL|GL_INVALID/.test(m.text())) errors.push(m.text()); });
await page.goto(new URL('tests/dev/studio/cars.html', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForFunction(() => window.ready, null, { timeout: 120_000 });
const F = { from: [3.6, 1.5, 5.2], to: [0, 0.65, 0.2] }, B = { from: [-3.8, 1.6, -5.2], to: [0, 0.65, -0.2] };
const COLORS = { hatchback: '#a51d1d', estate: '#1f4f8f', suv: '#d9dcde', mpv: '#6f767c', liftback: '#15171a', coupe: '#c7501a', sedan: '#8a9096', van: '#e8eaea', taxi: '#f2c418' };
const shots = [];
for (const [b, c] of Object.entries(COLORS)) shots.push([`${b}-predek`, [[b, c]], b === 'van' ? { from: [4.2, 1.8, 6.4], to: [0, 1, 0.2] } : F], [`${b}-zadek`, [[b, c]], b === 'van' ? { from: [-4.4, 1.9, -6.6], to: [0, 1, -0.2] } : B], [`${b}-bok`, [[b, c]], { from: [9, 1.1, 0], to: [0, 0.8, 0], fov: b === 'van' ? 38 : 32 }]);
for (const [b, c] of Object.entries(COLORS)) shots.push([`${b}-sloupek`, [[b, c]], b === 'van' ? { from: [2.6, 1.7, 4.0], to: [0.7, 1.35, 1.4], fov: 38 } : { from: [2.5, 1.35, 3.0], to: [0.6, 0.85, 0.9], fov: 36 }]);
shots.push(['detail-svetlo', [['estate', COLORS.estate]], { from: [1.7, 0.95, 3.6], to: [0.5, 0.62, 2.1], fov: 30 }], ['detail-kolo', [['sedan', '#8a9096']], { from: [2.6, 0.7, 1.9], to: [0.9, 0.42, 1.3], fov: 32 }],
  ['noc', [['estate', '#1f4f8f'], ['suv', '#d9dcde', 3, -1, Math.PI]], { from: [1.6, 1.6, 7], to: [1.4, 0.7, 0] }, { night: true, head: 1, tail: 1, brake: 1, blink: 1 }],
  ['dalka', [['estate', '#1f4f8f', -2.4, 0, 0, 'mid'], ['hatchback', '#a51d1d', 0, 0, 0, 'mid'], ['suv', '#d9dcde', 2.4, 0, 0, 'mid']], { from: [6, 2.5, 13], to: [0, 0.7, 0] }]);
for (const [name, cars, view, state] of shots) {
  if (only && !only.split(',').some((o) => name.includes(o))) continue;
  const info = await page.evaluate(([c, v, s]) => window.show(c, v, s), [cars, view, state ?? {}]);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(name, info.tris, 'trojúhelníků', info.error ? `chyba GL ${info.error}` : '');
}
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 4000)); process.exit(1); }
