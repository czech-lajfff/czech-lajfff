// Výlet po Praze (aplikace v telefonu, src/activities/Trip.ts): průvodce prvním spuštěním, aplikace první na domovské
// obrazovce, kroky se odškrtávají podle hry (jízdenka z telefonu, fotky, přechod Karlova mostu, výstup z MHD,
// nákup v interiéru, ruční uložení), odměny a bonus, navigace k dalšímu kroku a stav výletu po obnovení stránky.
// Chůzi a jízdy MHD tu napodobují souvislé vzorky; skutečnou trasu pokrývá tests/dev/golden.mjs.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/trip.mjs  (PW_SWIFTSHADER=1 = softwarový WebGL)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';

const T = soft ? 5 : 1;
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [];
let reloading = false;
const err = (t) => { if (!(reloading && /Failed to fetch|NetworkError|aborted/i.test(t))) errs.push(t); };
page.on('pageerror', (e) => err(e.message));
page.on('console', (m) => { if (m.type() === 'error') err(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 60000 * T });
};
const sim = (s) => ev((s) => window.game.waitSim(s), s);
const done = () => ev(() => [...window.game.trip.state.done]);

await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href);
await ev(() => localStorage.clear());
reloading = true; await page.reload(); reloading = false;
// Průvodce prvním spuštěním (#1225) nahradil samostatnou hlášku trip.hint; na nové hře ukazuje první krok.
const guide = page.waitForFunction(() => {
  const el = document.getElementById('first-start');
  return el && !el.hidden && el.dataset.step === 'controls' && el.textContent;
}, null, { timeout: 240000 * T, polling: 100 });
await boot();
const hint = await guide.then((h) => h.jsonValue(), () => '');
check('nová hra: průvodce prvním spuštěním', hint.includes('Pohyb') && hint.includes('pauzy'), hint.slice(0, 160));
await ev(() => { const g = window.game, n = g.hud.notify.bind(g.hud); window.__notes = []; g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); }; });

// telefon: Výlet první, krok 1 fotka orloje (navigace)
await page.keyboard.press('KeyP');
await page.waitForSelector('#phone:not(.hidden) .apps .app');
const first = await ev(() => document.querySelector('#phone .apps .app')?.dataset.a);
check('Výlet je první aplikace v telefonu', first === 'trip', first);
await page.click('[data-a="trip"]');
const p0 = await ev(() => document.getElementById('phone').textContent);
check('aplikace: kroky výletu, jízdenka v seznamu', p0.includes('Výlet po Praze') && p0.includes('jízdenku') && p0.includes('Malostranské'), p0.slice(0, 120));
// navigace k orloji a jeho fotka, pak přijde na řadu jízdenka
await page.click('[data-a="trip-nav"]');
const wp0 = await ev(() => { const w = window.game.maps.waypoint; return w && { label: w.label, x: w.x, z: w.z }; });
check('navigace k orloji', !!wp0 && wp0.label.includes('orloj'), JSON.stringify(wp0));
check('telefon se po Navigovat zavře', await ev(() => !window.game.phone.open));
await ev(() => window.game.photo.taken.add('orloj'));
await sim(1);
check('fotka orloje: krok splněn', (await done()).includes('orloj'));
await page.keyboard.press('KeyP');
// jízdenka z telefonu
await page.click('[data-a="tickets"]');
const m0 = await ev(() => window.game.economy.money);
await page.click('[data-a="buy"][data-v="90"]');
await sim(1);
const short = await ev(() => window.game.economy.money);
check('90 minut nestačí na lanovku, krok čeká', !(await done()).includes('ticket') && short === m0 - 46);
// Rychlý návrat dřív, než Trip.update započítá nákup. Výlet je už otevřený při splnění kroku.
const narrowPhone = await page.addStyleTag({ content: '#phone .phone-body { max-height: 180px; }' });
const early = await ev(() => {
  const phone = document.getElementById('phone');
  phone.querySelector('[data-a="buy"][data-v="24h"]').click();
  phone.querySelector('[data-a="trip"]').click();
  const body = phone.querySelector('.phone-body');
  phone.querySelector('.trip-nav').focus();
  body.scrollTop = 64;
  return { action: document.activeElement.dataset.a, scroll: body.scrollTop };
});
await sim(1);
const m1 = await ev(() => window.game.economy.money);
check('24 hodin: krok splněn, odměna 50 Kč', (await done()).includes('ticket') && m1 === short - 140 + 50, `${short} → ${m1} Kč`);
const updated = await ev(() => ({
  action: document.activeElement.dataset.a,
  scroll: document.querySelector('#phone .phone-body').scrollTop,
  done: document.querySelectorAll('#phone .row.done').length,
}));
check('otevřený Výlet po nákupu ihned ukazuje navigaci a drží fokus i posun',
  early.action === 'tickets' && early.scroll > 0 && updated.action === 'trip-nav' &&
  updated.scroll === early.scroll && updated.done === 2, JSON.stringify({ early, updated }));
await narrowPhone.evaluate(el => el.remove());
// po jízdence vede navigace dál ke Karlovu mostu
await page.click('[data-a="home"]');
await page.click('[data-a="trip"]');
await page.click('[data-a="trip-nav"]');
const wp1 = await ev(() => { const w = window.game.maps.waypoint; return w && w.label; });
check('po jízdence navigace ke Karlovu mostu', !!wp1 && wp1.includes('Karlův most'), wp1);
await page.keyboard.press('KeyP');
await page.click('#phone [data-a="trip"]');
const viewDone = () => page.locator('#phone .row.done').count();
const checkView = async (label) => {
  const count = await viewDone(), expected = (await done()).length;
  check(`otevřený Výlet: ${label}`, count === expected, `${count}/${expected}`);
};

await checkView('jízdenka');
// Vzorky souvislé chůze přes mostovku. Nemění polohu hráče ve skutečné scéně.
await ev(() => {
  const g = window.game, pos = g.trip.d.player.pos;
  const before = pos.clone();
  try {
    for (let i = 0; i <= 1600; i++) {
      const f = i / 1600;
      pos.set(-505 - f * 529, 12, 158 - f * (158 - 21.41));
      g.trip.update(0.05);
    }
  } finally { pos.copy(before); }
});
check('po přechodu Karlova mostu až k Malostranské věži', (await done()).includes('bridge'));
await checkView('Karlův most');

const ride = (kind, from, to) => ev(([kind, from, to]) => {
  const { trip } = window.game;
  const car = { kind, line: { variant: { stops: [from, to] } }, s: 0, stoppedAt: 0, dwell: 10 };
  trip.onRide(car);
  car.stoppedAt = -1;
  car.dwell = 0;
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const step = kind === 'funicular' ? 0.175 : 0.5;
  while (car.s < distance) {
    car.s = Math.min(distance, car.s + step);
    trip.update(0.05);
  }
  car.stoppedAt = 1;
  car.dwell = 10;
  trip.onRide(null);
}, [kind, from, to]);
const mal = { name: 'Malostranské náměstí', x: -1211, z: -51 };
const ujezd = { name: 'Újezd', x: -1203, z: 650 };
await ride('bus', mal, ujezd);
check('autobus na Újezd krok tramvaje nesplní', !(await done()).includes('tram'));
// skutečný skok na další zastávku (Tab): krok se nesplní a hráč to hned uvidí
const skipped = await ev(([from, to]) => {
  const { trip } = window.game, seen = [], hud = trip.d.hud, notify = hud.notify;
  hud.notify = (text, ...rest) => { seen.push(text); return notify.call(hud, text, ...rest); };
  const car = { kind: 'tram', line: { variant: { stops: [from, to] } }, s: 0, stoppedAt: 0, dwell: 10 };
  try {
    trip.onRide(car);
    Object.assign(car, { stoppedAt: -1, dwell: 0, s: 0.4 });
    trip.update(0.05);
    const before = seen.length;
    car.s = 700;
    trip.update(0.05);
    trip.update(0.05);
    Object.assign(car, { stoppedAt: 1, dwell: 10 });
    trip.onRide(null);
    return { before, seen };
  } finally { hud.notify = notify; }
}, [mal, ujezd]);
check('přeskočená zastávka: krok nesplněn, jedna zpráva', !(await done()).includes('tram') && skipped.before === 0 &&
  skipped.seen.length === 1 && skipped.seen[0].includes('Malostranské náměstí'), JSON.stringify(skipped));
await ride('tram', mal, ujezd);
check('tramvají na Újezd', (await done()).includes('tram'));
await checkView('tramvaj');
await ride('funicular', { name: 'Újezd', x: -1277, z: 539 }, { name: 'Petřín', x: -1760, z: 619 });
check('lanovkou na Petřín', (await done()).includes('funicular'));
await checkView('lanovka');
await ev(() => window.game.photo.taken.add('petrin'));
await sim(1);
check('fotka rozhledny', (await done()).includes('petrin'));
await checkView('fotka rozhledny');
await ev(() => window.game.interiors.onBuy?.());
check('nákup v interiéru', (await done()).includes('treat'));
await checkView('nákup v interiéru');
// ruční uložení z telefonu = poslední krok, bonus
const m2 = await ev(() => window.game.economy.money);
await page.click('[data-a="home"]').catch(() => {});
await page.click('[data-a="save"]');
await page.keyboard.press('KeyP');
const m3 = await ev(() => window.game.economy.money);
const notes = await ev(() => window.__notes.join(' | '));
check('uložení: výlet dokončen, odměna 50 Kč a bonus 500 Kč', (await done()).length === 8 && m3 === m2 + 550 && notes.includes('Výlet po Praze je za tebou'), `${m2} → ${m3} Kč`);
const saved = await ev(() => JSON.parse(localStorage.getItem('prague-life-save')));
check('save obsahuje výlet i s odměnou', saved?.trip?.done?.length === 8 && saved.money === m3, JSON.stringify(saved?.trip));

reloading = true; await page.reload(); reloading = false;
await boot();
const after = await ev(() => ({ done: window.game.trip.state.done.length, money: window.game.economy.money }));
check('po obnovení stránky výlet hotový, peníze s bonusem', after.done === 8 && after.money === m3, JSON.stringify(after));
await page.keyboard.press('KeyP');
await page.click('[data-a="trip"]');
const p1 = await ev(() => document.getElementById('phone').textContent);
check('aplikace po dokončení: hotovo, bez navigace', p1.includes('Výlet je hotový') && !(await page.$('[data-a="trip-nav"]')), p1.slice(-80));

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
