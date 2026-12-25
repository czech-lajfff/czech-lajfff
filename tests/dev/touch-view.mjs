// Tlačítko s okem na dotyku (#1348): je vidět přesně tam, kde klávesa V přepíná pohled (auto, lanovka ve službě,
// šlapadlo, kajak, loďka), ťuknutí pohled přepne a zpět, na paddleboardu a v letadle není. Na úzkých displejích
// se tlačítka nepřekrývají navzájem ani s údaji HUD.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/touch-view.mjs [složka]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/touch-view';
mkdirSync(out, { recursive: true });
const SIZES = [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [844, 390]];
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' });
const page = await context.newPage();
page.setDefaultTimeout(30_000 * T);
const errors = [];
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 10, 14]); // lodičky ještě jezdí a lanovka po rekonstrukci už také
const url = gameUrl();
url.searchParams.set('quality', 'low');
url.searchParams.set('touch', '1');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await checkRenderer(page);
await startGame(page, { input: 'touch' });
const ev = (fn, arg) => page.evaluate(fn, arg);
const frames = (n = 3) => ev((n) => new Promise((done) => { const next = () => (n-- > 0 ? requestAnimationFrame(next) : done()); next(); }), n);
const eye = () => ev(() => {
  const b = document.querySelector('[data-touch="view"]');
  return { ctx: document.querySelector('#touch').dataset.ctx, shown: b.getClientRects().length > 0, label: b.getAttribute('aria-label'), first: window.game.rig.firstPerson };
});

/** překryvy viditelných tlačítek mezi sebou a s údaji HUD, případně přesah z displeje */
const overlaps = () => ev(() => {
  // energie a peníze se v klidu schovají; měří se vždy s nimi (další snímek si je hra skryje sama)
  for (const id of ['hud-energy-row', 'hud-money']) document.getElementById(id).hidden = false;
  const seen = (sel) => [...document.querySelectorAll(sel)].map((el) => [el.dataset.touch ?? (el.id || 'oznámení'), el.getBoundingClientRect()]).filter(([, r]) => r.width > 1 && r.height > 1);
  const status = document.querySelector('#stream-status');
  if (status.hidden) { status.hidden = false; status.textContent = 'Okolí se načítá…'; }
  const buttons = seen('#touch .touch-btn'), hud = seen('#hud-now, #hud-vitals, #minimap, #hud-speedometer, #flight-hud, #stream-status, .notify');
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const found = [];
  buttons.forEach(([id, r], i) => {
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`${id} mimo displej`);
    for (const [other, o] of [...buttons.slice(i + 1), ...hud]) if (hit(r, o)) found.push(`${id} × ${other}`);
  });
  hud.forEach(([id, r], i) => { for (const [other, o] of hud.slice(i + 1)) if (hit(r, o)) found.push(`${id} × ${other}`); });
  return found;
});

/** nápověda k letadlu: jen její `i`-tá část, jako když se části střídají */
const planeTip = async (i) => {
  const shown = await ev((i) => {
    const { hud, vehicles: vm } = window.game;
    for (const s of hud.shownNotices.values()) s.el.remove();
    hud.shownNotices.clear(); hud.noticeQueue.waiting.length = 0;
    vm.planeHelp();
    if (i) { hud.shownNotices.forEach((s) => s.el.remove()); hud.shownNotices.clear(); vm.nextPlaneTip(60); }
    return [...document.querySelectorAll('.notify')].map((el) => el.textContent);
  }, i);
  check(shown.length === 1 && /Letadlo|Páčka/.test(shown[0]), `letadlo: část ${i + 1} nápovědy „${shown.join(' | ')}“`);
  await frames(1);
};

/** nápověda vozidla znovu na obrazovku: na pomalém stroji by mezi velikostmi displeje sama zmizela */
const showHelp = async (text) => {
  const shown = await ev((text) => {
    const { hud } = window.game;
    for (const s of hud.shownNotices.values()) s.el.remove();
    hud.shownNotices.clear(); hud.noticeQueue.waiting.length = 0;
    hud.notify(text, 'info', 60_000);
    return document.querySelectorAll('.notify').length;
  }, text);
  await frames(1);
  return shown === 1;
};

const VEHICLES = [['car', true], ['paddle', true], ['kayak', true], ['rowboat', true], ['paddleboard', false], ['plane', false]];
for (const [kind, expected] of VEHICLES) {
  const found = await ev((kind) => {
    const g = window.game, vm = g.vehicles;
    if (vm.current) { vm.current = null; g.player.mode = 'foot'; }
    // nápovědy předchozích plavidel by se na sebe vršily jen v testu
    for (const n of g.hud.shownNotices.values()) n.el.remove();
    g.hud.shownNotices.clear(); g.hud.noticeQueue.waiting.length = 0;
    g.rig.firstPerson = false;
    g.economy.money = 100000;
    let v = vm.vehicles.find((v) => v.kind === kind);
    if (!v && kind === 'kayak') {
      // kajak se půjčuje jen na slalomové trati v Troji, tady stačí jeden vedle loďky
      const row = vm.vehicles.find((v) => v.kind === 'rowboat');
      v = new row.constructor('kayak', row.pos.x + 4, row.pos.z, row.heading, '#df573b', true);
      vm.addVehicle(v);
    }
    if (!v) return false;
    if (v.rentalSite) v.rentalUntil = g.time.abs + 3600; // půjčovna může mít po sezóně zavřeno
    g.player.spawn(v.pos.x + 2, v.pos.z);
    vm.enter(v);
    return { help: [...g.hud.shownNotices.keys()][0] ?? '' };
  }, kind);
  if (!found) { check(false, `${kind}: vozidlo ve městě není`); continue; }
  await frames();
  const before = await eye();
  check(before.ctx !== 'foot' && before.shown === expected, `${kind} (${before.ctx}): oko ${expected ? 'je' : 'není'} vidět`);
  // tlačítko a klávesa musí mluvit o tomtéž: V pohled přepne právě tehdy, když je oko vidět
  await ev(() => window.game.input.press('KeyV'));
  await frames();
  check(((await eye()).first !== before.first) === before.shown, `${kind}: klávesa V odpovídá tlačítku`);
  if (expected) {
    await page.tap('[data-touch="view"]');
    await frames();
    check((await eye()).first === before.first, `${kind}: ťuknutí na oko přepne pohled zpět`);
  }
  if (!['car', 'rowboat', 'plane'].includes(kind)) continue;
  if (kind === 'rowboat') check(!!found.help, 'rowboat: nápověda po nastoupení');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await frames();
    if (kind === 'plane') await planeTip(0);
    if (kind !== 'plane' && found.help) check(await showHelp(found.help), `${kind} ${width}×${height}: nápověda je na obrazovce`);
    const bad = await overlaps();
    if (kind === 'plane') { await planeTip(1); bad.push(...await overlaps()); }
    if (kind === 'plane') {
      const wrong = await ev(() => [['thrDown', 'thrUp'], ['rudderL', 'rudderR']].filter(([left, right]) => {
        const [a, b] = [left, right].map((id) => document.querySelector(`[data-touch="${id}"]`).getBoundingClientRect());
        return a.right > b.left || a.bottom <= b.top || b.bottom <= a.top;
      }).map((pair) => pair.join(' a ')));
      check(!wrong.length, `plane ${width}×${height}: minus a šipka vlevo stojí vlevo ve stejné řadě${wrong.length ? ': ne ' + wrong.join(', ') : ''}`);
    }
    check(!bad.length, `${kind} ${width}×${height}: nic se nepřekrývá${bad.length ? ': ' + bad.join(', ') : ''}`);
    await page.screenshot({ path: `${out}/${kind}-${width}.jpg`, type: 'jpeg', quality: 84 });
  }
  await page.setViewportSize({ width: 844, height: 390 });
}

// pěšky pro srovnání: nejplnější řada nahoře (pět tlačítek)
await ev(() => { const g = window.game; g.vehicles.current = null; g.player.mode = 'foot'; g.rig.firstPerson = false; g.player.spawn(-25, 5.6, 0); });
await frames();
for (const [width, height] of SIZES) {
  await page.setViewportSize({ width, height });
  await frames();
  console.log(`  pěšky ${width}×${height}:`, (await overlaps()).join(', ') || 'bez překryvu');
}
check((await eye()).shown, 'pěšky: oko je vidět');

// lanovka ve službě a záběr, kde V nic nedělá
const duty = await ev(() => {
  const g = window.game, stop = g.funicularDuty.up?.variant.stops[0];
  if (!stop) return false;
  g.player.spawn(stop.x, stop.z); g.funicularDuty.start('Újezd');
  return g.funicularDuty.active;
});
await frames();
const cab = await eye();
check(duty && cab.ctx === 'tram' && cab.shown, `lanovka ve službě (${cab.ctx}): oko je vidět`);
if (duty) {
  await page.tap('[data-touch="view"]');
  await frames();
  check((await eye()).first !== cab.first, 'lanovka: ťuknutí na oko přepne pohled');
}
const labels = [];
for (const language of ['cs', 'en']) {
  await ev((language) => { const g = window.game; g.setSettings({ ...g.settings, language }); }, language);
  await frames();
  labels.push((await eye()).label);
}
check(labels[0] === 'Pohled z očí nebo zvenku' && labels[1] === 'First-person or outside view', `popis pro čtečku: ${labels.join(' / ')}`);

check(!errors.length, errors.length ? 'konzole: ' + errors.slice(0, 10).join(' | ') : 'bez chyb v konzoli');
await browser.close();
process.exitCode = failed ? 1 : 0;
