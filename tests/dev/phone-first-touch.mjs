// Otevření telefonu bez překryvu, dotyková páčka, pauza a nákup jízdenky pro Výlet.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const baseline = process.env.BASELINE === '1';
const lang = process.env.UI_LANG ?? 'en';
const out = process.env.SHOTS ?? 'test-results/phone-first-touch';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const context = await browser.newContext({ locale: lang === 'cs' ? 'cs-CZ' : 'en-GB', timezoneId: 'Europe/Prague', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const tap = selector => page.locator(selector).first().tap({ timeout: 35000 });
const touch = key => tap(`#touch [data-touch="${key}"]`);
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45000, polling: 100 });
const shot = name => page.screenshot({ path: `${out}/${name}.png`, timeout: 45000 });
const afterTransition = (selector, visible) => page.evaluate(({ selector, visible }) => {
  const panel = document.querySelector(selector);
  window.phonePaint = null;
  const observer = new MutationObserver(() => {
    if (panel.classList.contains('hidden') === visible) return;
    observer.disconnect();
    const root = document.querySelector('#touch');
    const blocked = [...panel.querySelectorAll('.phone-dock button')].filter(button => {
      const r = button.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#touch');
    }).map(button => button.dataset.a);
    window.phonePaint = { ctx: root.dataset.ctx, blocked, move: window.game.input.value('KeyW') };
  });
  observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
}, { selector, visible });
const paint = async () => {
  await wait(() => window.phonePaint !== null);
  return page.evaluate(() => window.phonePaint);
};
const expectPaint = async (label, ctx) => {
  const value = await paint();
  console.log(label, JSON.stringify(value));
  if (!baseline) assert.deepEqual(value, { ctx, blocked: [], move: 0 });
};

const ticketView = () => page.evaluate(() => {
  const body = document.querySelector('#phone .phone-body');
  const box = body.getBoundingClientRect();
  const button = body.querySelector('[data-v="24h"]');
  const rect = button.getBoundingClientRect();
  const row = button.closest('.row').getBoundingClientRect();
  const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const backToTrip = body.querySelector('[data-a="trip"]')?.getBoundingClientRect();
  const status = body.querySelector('p').getBoundingClientRect();
  return {
    height: innerHeight, width: innerWidth, scroll: body.scrollTop,
    rowVisible: row.top >= box.top - 1 && row.bottom <= box.bottom + 1,
    tappable: button.contains(target),
    marked: Boolean(button.closest('.row').querySelector('.trip-ticket')),
    order: [...body.querySelectorAll('[data-a="buy"]')].map(b => b.dataset.v),
    prices: [...body.querySelectorAll('[data-a="buy"]')].map(b => b.textContent.trim()),
    notice: document.querySelector('#phone .phone-latest').textContent.trim(),
    noticeKind: document.querySelector('#phone .phone-latest').dataset.kind,
    tripButton: Boolean(backToTrip),
    tripButtonVisible: !!backToTrip && backToTrip.top >= box.top - 1 && backToTrip.bottom <= box.bottom + 1,
    statusVisible: status.top >= box.top - 1 && status.bottom <= box.bottom + 1,
  };
});

try {
  await fixClock(page, [2026, 12, 30]);
  const url = new URL(process.env.GAME_URL ?? 'http://127.0.0.1:5173/');
  url.searchParams.set('lang', lang);
  await page.goto(url.href);
  await page.locator('#start-btn:not(.hidden):enabled').waitFor({ timeout: 360000 });
  await checkRenderer(page);
  await startGame(page, { input: 'touch', timeout: 360000 });
  await wait(() => document.querySelector('#touch')?.dataset.ctx === 'foot');

  // Jedním prstem drž páčku, druhým otevři telefon. Zásah čteme při změně DOM,
  // dřív než by následující snímek stihl opravit původní dotykový kontext.
  const finger = { x: 95, y: 744, id: 1 };
  const button = await page.locator('[data-touch="phone"]').boundingBox();
  const phone = { x: Math.round(button.x + button.width / 2), y: Math.round(button.y + button.height / 2), id: 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
  try {
    finger.y -= 55;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger] });
    await wait(() => window.game.input.value('KeyW') > .5);
    await afterTransition('#phone', true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger, phone] });
    await expectPaint('phone open holding stick', 'ui');
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await afterTransition('#phone', false);
  await touch('close');
  await expectPaint('phone close', 'foot');
  await afterTransition('#pause', true);
  await touch('pause');
  await expectPaint('pause open', 'hidden');
  await afterTransition('#phone', true);
  await tap('#pause [data-act="help"]');
  await expectPaint('pause help', 'ui');
  await afterTransition('#phone', false);
  await touch('close');
  await expectPaint('pause help close', 'hidden');
  await afterTransition('#pause', false);
  await tap('#pause [data-act="resume"]');
  await expectPaint('pause resume', 'foot');

  await page.setViewportSize({ width: 320, height: 568 });
  await touch('phone');
  await tap('#phone [data-a="trip"]');
  await tap('#phone [data-a="home"]');
  const phoneBody = page.locator('#phone .phone-body');
  const mapButton = page.locator('#phone button[data-a="map"]');
  for (const offset of [0, 120]) {
    const before = await phoneBody.evaluate((el, y) => {
      el.scrollTop = y;
      return el.scrollTop;
    }, offset);
    assert.equal(before, offset);
    const box = await mapButton.boundingBox();
    assert.ok(box);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await wait(() => window.game.maps.bigOpen && window.game.phone.isSuspended);
    await tap('#bigmap [data-map="close"]');
    await wait(() => window.game.phone.open && !window.game.maps.bigOpen);
    const after = await phoneBody.evaluate(el => el.scrollTop);
    const focused = await mapButton.evaluate(el => document.activeElement === el);
    console.log(`320 × 568 ${lang}: mapa, posun ${before} → ${after}, fokus ${focused}`);
    await shot(`320x568-mapa-navrat-${offset}`);
    assert.equal(after, before);
    assert.equal(focused, true);
  }
  await touch('close');
  await wait(() => !window.game.phone.open);

  for (const [width, height] of [[844, 390], [568, 320], [320, 240], [390, 844]]) {
    await page.setViewportSize({ width, height });
    // Připrav jen předchozí krok a prázdnou peněženku jízdenek. Samotný nákup i odměna proběhnou běžnou cestou.
    await page.evaluate(() => {
      const g = window.game;
      g.economy.tickets = [];
      g.photo.taken.add('orloj');
      g.trip.load({ done: ['orloj'] });
    });
    await touch('phone');
    await tap('#phone [data-a="trip"]');
    await tap('#phone [data-a="tickets"]');
    const before = await ticketView();
    console.log(`${width} × ${height} před`, JSON.stringify(before));
    await shot(`${width}x${height}-pred-nakupem`);
    assert.equal(before.marked, true);
    assert.deepEqual(before.order, ['30', '90', '24h']);
    if (!baseline) {
      assert.equal(before.rowVisible, true);
      assert.equal(before.tappable, true);
    }
    await tap('#phone [data-v="24h"]');
    await wait(() => window.game.trip.state.done.includes('ticket'));
    const after = await ticketView();
    console.log(`${width} × ${height} po`, JSON.stringify(after));
    await shot(`${width}x${height}-po-nakupu`);
    assert.equal(after.marked, false);
    assert.equal(after.tripButton, true);
    assert.deepEqual(after.prices, before.prices);
    if (!baseline) {
      assert.equal(after.scroll, 0);
      assert.equal(after.tripButtonVisible, true);
      assert.equal(after.statusVisible, true);
      assert.equal(after.noticeKind, 'good');
      assert.match(after.notice, lang === 'cs' ? /Jízdenka 24\s+h zakoupena \(140\s+Kč\)/ : /24-hour ticket bought \(CZK\s+140\)/);
    }
    await touch('close');
    await wait(() => !window.game.phone.open);
  }

  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => { window.game.economy.tickets = []; });
  await touch('phone');
  await tap('#phone [data-a="tickets"]');
  const normal = await ticketView();
  assert.equal(normal.marked, false);
  assert.equal(normal.scroll, 0);
  console.log('Jízdenky bez kroku Výletu', JSON.stringify(normal));
} finally {
  await browser.close();
}
