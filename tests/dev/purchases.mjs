// Nákupy s účinkem: skutečné volby v dialozích, obě měny, migrace, návštěvy a délka pořadu.
// Posuneme zdroj Date.now, nikoli GameTime: hodiny zůstanou v reálném režimu.
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';

const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('mode', 'sports');
const errors = [];
let reloading = false;
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => {
  if (m.type() === 'error' && !(reloading && /Failed to fetch|NetworkError|aborted/i.test(m.text()))) errors.push(m.text());
});
const timeout = { timeout: 30_000 * T };
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (fn, arg) => page.waitForFunction(fn, arg, timeout);
const click = regex => page.locator('#dialog').getByRole('button', { name: regex }).click(timeout);
const interact = async () => {
  await page.keyboard.press('KeyE');
  await page.locator('#dialog:not(.hidden)').waitFor(timeout);
};
const inside = type => wait(type => window.game.interiors.current?.type === type && !window.game.fading, type);
const outside = () => wait(() => !window.game.fading && window.game.outdoors && window.game.player.mode === 'foot');
const boot = async () => {
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
  await waitGameProgress(page, { timeout: 30_000 * T, minFrames: 5 });
  // Zápis ve zkoušce nemá přidat odměnu za krok Výletu.
  await ev(() => window.game.trip.load({ done: ['ticket', 'orloj', 'bridge', 'tram', 'funicular', 'petrin', 'treat', 'save'] }));
};
const jump = ms => ev(ms => sessionStorage.setItem('test-skew', String(Number(sessionStorage.getItem('test-skew') ?? 0) + ms)), ms);
const clock = async iso => {
  const ms = Date.parse(iso);
  await ev(ms => sessionStorage.setItem('test-skew', String(Number(sessionStorage.getItem('test-skew') ?? 0) + ms - Date.now())), ms);
  await wait(ms => Math.abs(window.game.time.abs - ms / 1000) < 20, ms);
};
const money = () => ev(() => [window.game.economy.money, window.game.economy.euroCents]);
const exit = async () => { await ev(() => { void window.game.interiors.exit(); }); await outside(); };
const findDoor = async ({ where, kind }) => {
  await ev(([x, z]) => window.game.player.spawn(x, z, 0), toLocal(...where));
  await wait(() => {
    const { world, player: { pos } } = window.game;
    return world.isAreaLoaded(pos.x, pos.z, 65) && world.pendingApply === 0;
  });
  await ev(kind => {
    const g = window.game, p = g.player.pos;
    const d = g.places.doors.filter(d => kind === 'gallery' ? d.gallery
      : kind === 'bank' ? d.type === 'bank' : d.landmark?.id === kind)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (!d) throw new Error('Dveře se nenačetly: ' + kind);
    g.player.spawn(d.x, d.z, 0);
  }, kind);
  await wait(() => window.game.offerKeys.e);
};
const counter = async () => {
  await ev(() => {
    const g = window.game;
    const { x, z } = g.interiors.spots[1];
    g.player.spawn(x, z, 0);
  });
  await wait(() => window.game.offerKeys.e);
  await interact();
};
const nm = () => findDoor({ where: [50.07895, 14.43075], kind: 'nm' });
const gallery = () => findDoor({ where: [50.09226, 14.42400], kind: 'gallery' });
const buttonCount = regex => page.locator('#dialog').getByRole('button', { name: regex }).count();

try {
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    if (!sessionStorage.getItem('test-base')) sessionStorage.setItem('test-base', String(Date.parse('2026-12-10T11:00:00Z') - now()));
    Date.now = () => now() + Number(sessionStorage.getItem('test-base')) + Number(sessionStorage.getItem('test-skew') ?? 0);
  });
  await page.goto(url.href);
  await checkRenderer(page);
  await boot();

  await findDoor({ where: [50.08348, 14.42442], kind: 'bank' });
  await page.keyboard.press('KeyE');
  await inside('bank');
  await counter();
  await click(/vyměnit peníze/i);
  await click(/prodat/i);
  assert.deepEqual(await money(), [1500, 0]);
  await click(/koupit/i);
  assert.deepEqual(await money(), [1257.55, 1000]);
  await page.keyboard.press('Escape');
  await exit();
  console.log('✓ směnárna: odmítnutí bez eur a skutečný nákup eur');

  await findDoor({ where: [50.08635, 14.41643], kind: 'klementinum' });
  await page.keyboard.press('KeyE');
  await inside('klementinum-library');
  assert.equal(await ev(() => window.game.interiors.current.name), 'Barokní knihovní sál Klementina');
  assert.deepEqual(await money(), [877.55, 1000]); // skutečná prohlídka stojí 380 Kč
  await exit();
  // Doplníme cenu prohlídky, aby další nezávislé nákupy měly původní rozpočet.
  await ev(() => { window.game.economy.money += 380; });
  assert.deepEqual(await money(), [1257.55, 1000]);
  console.log('✓ Klementinum: placený vstup do knihovního sálu');

  await nm();
  await interact();
  assert.equal(await buttonCount(/^\d\. Vstoupit$/), 0);
  await click(/koupit vstupenku/i);
  assert.deepEqual(await money(), [897.55, 1000]);
  assert.equal(await ev(() => window.game.outdoors), true);
  await page.keyboard.press('Escape');
  assert.equal(await ev(() => window.game.save(true)), true);
  reloading = true;
  await page.reload();
  await boot();
  reloading = false;
  assert.deepEqual(await money(), [897.55, 1000]);
  await nm();
  await jump(6 * 3600_000);
  await wait(() => window.game.time.hours >= 18);
  await interact();
  assert.equal(await buttonCount(/^\d\. Vstoupit$/), 0);
  assert.equal(await buttonCount(/koupit vstupenku/i), 0);
  await page.keyboard.press('Escape');
  await jump(18 * 3600_000);
  await wait(() => window.game.time.hour === 12);
  await interact();
  await click(/^\d\. Vstoupit$/);
  await inside('museum');
  await exit();
  await nm();
  await interact();
  assert.equal(await buttonCount(/^\d\. Vstoupit$/), 0);
  await page.keyboard.press('Escape');
  console.log('✓ muzeum: vstup jen s lístkem a v otevírací době; lístek přežije reload, použije se jednou');

  await gallery();
  await interact();
  await click(/koupit vstupenku a vstoupit/i);
  await inside('anezsky');
  assert.deepEqual(await money(), [647.55, 1000]);
  await exit();
  // Pondělí v poledne (z pátku + 3 dny).
  await jump(3 * 86400_000);
  await wait(() => window.game.time.today.wd === 1);
  await gallery();
  await interact();
  assert.equal(await buttonCount(/koupit vstupenku/i), 0);
  await page.keyboard.press('Escape');
  await jump(86400_000);
  await wait(() => window.game.time.today.wd === 2);
  console.log('✓ galerie: placený jednorázový vstup, v pondělí zavřeno');

  await findDoor({ where: [50.08348, 14.42442], kind: 'bank' });
  await page.keyboard.press('KeyE');
  await inside('bank');
  await counter();
  await click(/vyměnit peníze/i);
  await click(/prodat/i);
  assert.deepEqual(await money(), [890, 0]);
  await page.keyboard.press('Escape');
  await exit();
  console.log('✓ eura načtená z uložení lze směnit zpět na koruny');

  await clock('2026-12-15T13:05:00Z'); // Vstup do divadla od 14 h.
  await findDoor({ where: [50.08105, 14.41355], kind: 'nd' });
  await page.keyboard.press('KeyE');
  await inside('theatre');
  await counter();
  const before = await ev(() => window.game.time.abs);
  await click(/prodaná nevěsta/i);
  await wait(() => window.game.interiors.performance.active && !window.game.fading && window.game.interiors.scene.getObjectByName('show:stage'));
  assert.deepEqual(await money(), [200, 0]);
  const seated = await ev(() => {
    const g = window.game;
    return { dt: g.time.abs, live: g.time.live, mode: g.player.mode, seat: g.player.pos.y, z: g.player.pos.z };
  });
  assert.equal(seated.live, true); assert.equal(seated.mode, 'cutscene'); assert.equal(seated.seat, .46);
  assert.ok(seated.dt - before < 12);
  await page.keyboard.down('KeyW');
  await ev(() => window.game.waitSim(.2));
  await page.keyboard.up('KeyW');
  assert.equal(await ev(() => window.game.player.pos.z), seated.z);
  await jump((180 * 60 - 12) * 1000);
  await wait(() => window.game.time.abs - window.game.interiors.performance.session.start > 179 * 60);
  assert.equal(await ev(() => window.game.interiors.performance.active), true);
  await jump(15_000);
  await outside();
  assert.deepEqual(await money(), [200, 0]);
  console.log('✓ divadlo: skutečná platba, sedadlo, dohledání konce bez skoku GameTime, návrat ven');

  // Dveře planetária se během streamování přichytí ke stěně; pro funkční test použijeme stejné rozhraní pokladny.
  const [x, z] = toLocal(50.10548, 14.42759);
  const planet = async () => {
    await ev(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.attractions.openDoor({ venue: 'planetarium', x, z, interior: 'planetarium' });
    }, { x, z });
  };
  await planet();
  await click(/koupit vstupenku a vstoupit/i);
  assert.equal(await ev(() => window.game.outdoors), true);
  assert.deepEqual(await money(), [200, 0]);
  await ev(() => { window.game.economy.money = 500; });
  await planet();
  await click(/koupit vstupenku a vstoupit/i);
  await inside('planetarium');
  assert.deepEqual(await money(), [201, 0]);
  const starsBefore = await ev(() => window.game.interiors.scene.getObjectByName('planetarium:stars').rotation.y);
  await jump(25 * 60_000);
  await wait(starsBefore => window.game.interiors.scene.getObjectByName('planetarium:stars').rotation.y - starsBefore > 2.9, starsBefore);
  assert.equal(await ev(() => window.game.player.mode), 'cutscene');
  await jump(25 * 60_000);
  await outside();
  assert.equal(await ev(() => window.game.attractions.hasTicket('planetarium')), false);
  console.log('✓ planetárium: odmítnutí bez peněz, projekce, konec po 50 min a žádný opakovaný vstup na lístek');

  await ev(() => { window.game.economy.money = 500; });
  await planet();
  await click(/koupit vstupenku a vstoupit/i);
  await inside('planetarium');
  await wait(() => window.game.offerKeys.e);
  await page.keyboard.press('KeyE');
  await outside();
  console.log('✓ pořad lze dobrovolně opustit bez čekání');

  // Stejný uložený postup, jiná pravidla. Ve výchozí realistické hře nesmí zůstat herní ceny.
  await ev(() => { window.game.economy.money = 1500; window.game.save(); });
  url.searchParams.set('mode', 'real-life');
  reloading = true;
  await page.goto(url.href);
  await boot();
  reloading = false;

  await clock('2026-12-05T11:00:00Z');
  await nm();
  await interact();
  await click(/koupit vstupenku/i);
  const pass = await ev(() => window.game.places.museumDesk.pass);
  assert.ok(pass);
  assert.deepEqual(await money(), [1140, 0]);
  await page.keyboard.press('Escape');
  await clock('2026-12-06T08:30:00Z');
  await interact();
  assert.equal(await buttonCount(/vstoupit|koupit/i), 0);
  await page.keyboard.press('Escape');
  await clock('2026-12-06T11:00:00Z');
  await interact();
  assert.match(await page.locator('#dialog').innerText(), /vstup zdarma/i);
  assert.equal(await buttonCount(/koupit/i), 0);
  await click(/^\d\. Vstoupit$/);
  await inside('museum');
  await exit();
  assert.deepEqual(await money(), [1140, 0]);
  assert.deepEqual(await ev(() => window.game.places.museumDesk.pass), pass);
  await clock('2026-12-07T11:00:00Z');
  await nm();
  await interact();
  await click(/^\d\. Vstoupit$/);
  await inside('museum');
  await exit();
  assert.equal(await ev(() => window.game.places.museumDesk.pass), null);
  // Tentýž volný den bez předem zakoupené vstupenky.
  await clock('2026-12-06T11:00:00Z');
  await nm();
  await interact();
  await click(/^\d\. Vstoupit$/);
  await inside('museum');
  await exit();
  assert.deepEqual(await money(), [1140, 0]);
  console.log('✓ Real life mode: volný den, respektuje hodiny a nespotřebuje placený lístek ani peníze');

  await clock('2026-12-08T11:00:00Z'); // Banka má v neděli zavřeno.
  await findDoor({ where: [50.08348, 14.42442], kind: 'bank' });
  await page.keyboard.press('KeyE');
  await inside('bank');
  await counter();
  await click(/vyměnit peníze/i);
  assert.match(await page.locator('#dialog').innerText(), /historický referenční kurz ČNB.*nejde o nabídku směnárny/is);
  assert.equal(await buttonCount(/koupit|prodat/i), 0);
  assert.equal(await ev(() => window.game.economy.exchange('buy')), false);
  assert.deepEqual(await money(), [1140, 0]);
  await page.keyboard.press('Escape');
  await exit();

  await planet();
  assert.match(await page.locator('#dialog').innerText(), /není doložený pořad/i);
  assert.equal(await buttonCount(/koupit|vstoupit/i), 0);
  await page.keyboard.press('Escape');
  assert.deepEqual(await money(), [1140, 0]);

  await clock('2026-12-20T14:00:00Z'); // Otevřeno, ještě mimo čas prodeje.
  await findDoor({ where: [50.08105, 14.41355], kind: 'nd' });
  await page.keyboard.press('KeyE');
  await inside('theatre');
  await counter();
  assert.equal(await buttonCount(/prodaná nevěsta/i), 0);
  await page.keyboard.press('Escape');
  await clock('2026-12-20T17:55:00Z'); // 18:55 pražského času
  await counter();
  assert.match(await page.locator('#dialog').innerText(), /prodaná nevěsta.*19:00.*250/i);
  await clock('2026-12-20T18:01:00Z');
  await click(/prodaná nevěsta/i); // zastaralá volba po začátku nesmí účtovat
  assert.deepEqual(await money(), [1140, 0]);
  assert.equal(await ev(() => window.game.interiors.performance.active), false);
  await clock('2026-12-20T17:55:00Z');
  await counter();
  await click(/prodaná nevěsta/i);
  await wait(() => window.game.interiors.performance.active && !window.game.fading);
  assert.deepEqual(await money(), [890, 0]);
  const start = Date.parse('2026-12-20T18:00:00Z') / 1000;
  assert.equal(await ev(() => window.game.interiors.performance.session.start), start);
  assert.ok(await ev(start => window.game.time.abs < start && window.game.time.live, start));
  await clock('2026-12-20T21:00:01Z');
  await outside();
  console.log('✓ Real life mode: neověřené nabídky vypnuté; ověřené divadlo má cenu a začátek z programu');

  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
