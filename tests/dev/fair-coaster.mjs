// Matějská fair: generic roller coaster, ride fare, the real fair calendar, and seasonal model removal.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/fair-coaster.mjs [output directory]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message + '\n' + error.stack));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const url = process.env.GAME_URL ?? 'http://localhost:5173/';
console.log(`prohlížeč: ${describe(browser)}`);
await page.goto(url);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await page.evaluate(() => localStorage.removeItem('prague-life-save'));
await startGame(page);

const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => ev(([seconds, limit]) => Promise.race([
  window.game.waitSim(seconds), new Promise((resolve) => setTimeout(resolve, limit)),
]), [ms / 1000, Math.max(1000, ms * 3) * (soft ? 4 : 1)]);
const until = (fn, timeout = 90000) => page.waitForFunction(fn, null, { timeout, polling: 200 });
const go = (o) => ev((o) => {
  const game = window.game;
  if (o.date) game.time.setDate(...o.date);
  if (o.hour !== undefined) game.time.seconds = o.hour * 3600;
  game.player.mode = 'foot';
  game.player.spawn(o.x, o.z, o.heading ?? 0);
  game.rig.firstPerson = false;
  game.rig.yaw = o.yaw ?? Math.PI;
  game.rig.pitch = o.pitch ?? 0.12;
  game.rig.target.copy(game.player.pos);
  game.rig.snap();
}, o);
const check = (name, passed, details = '') => {
  console.log(`${passed ? '✓' : '✗'} ${name}${details ? ` — ${details}` : ''}`);
  if (!passed) failures.push(name);
};
const failures = [];

await ev(() => { window.game.economy.money = 5000; });
await go({ date: [2026, 3, 7], hour: 16, x: 400, z: -2185, yaw: Math.PI, pitch: 0.12 });
await until(() => window.game.attractions.fair.built);
const rideInfo = await ev(() => {
  const ride = window.game.attractions.fair.rides.find((entry) => entry.id === 'coaster');
  return ride && { x: ride.x, z: ride.z, price: ride.price };
});
await go({ x: rideInfo.x + 48, z: rideInfo.z + 18, yaw: -Math.PI / 2, pitch: 0.04 });
await wait(7000);
const coaster = await ev(() => {
  const game = window.game;
  const ride = game.attractions.fair.rides.find((entry) => entry.id === 'coaster');
  const train = game.scene.getObjectByName('coaster-train');
  return {
    ride: ride && { x: ride.x, z: ride.z, price: ride.price },
    fairOpen: game.attractions.fair.open,
    train: !!train,
    trainPos: train ? Array.from(train.instanceMatrix.array.slice(12, 15)) : null,
  };
});
check('Model horské dráhy je v sezoně vidět', coaster.train && coaster.fairOpen && coaster.ride?.price === 180, JSON.stringify(coaster));
await page.screenshot({ path: `${out}/fair-coaster.png` });
await wait(1500);
const trainMoved = await ev((before) => {
  const train = window.game.scene.getObjectByName('coaster-train');
  if (!train) return false;
  const now = Array.from(train.instanceMatrix.array.slice(12, 15));
  return Math.hypot(now[0] - before[0], now[1] - before[1], now[2] - before[2]) > 0.1;
}, coaster.trainPos);
check('Souprava jede během provozní doby', trainMoved);

await go({ x: coaster.ride.x, z: coaster.ride.z + 2.4, yaw: Math.PI / 2, pitch: 0.05 });
await wait(500);
const offer = await ev(() => window.game.offers.map((entry) => entry.label).find((label) => label.includes('Horská dráha')) ?? '');
check('Interakce nabízí lokalizovanou jízdu s cenou', offer.includes('180') && offer.includes('Horská dráha'), offer);
const moneyBefore = await ev(() => window.game.economy.money);
await page.keyboard.press('e');
await wait(1200);
const riding = await ev(() => ({
  active: window.game.attractions.fair.rideActive,
  mode: window.game.player.mode,
  firstPerson: window.game.rig.firstPerson,
  money: window.game.economy.money,
}));
check('E zahájí placenou jízdu z první osoby', riding.active && riding.mode === 'cutscene' && riding.firstPerson && riding.money === moneyBefore - 180, JSON.stringify(riding));
await page.screenshot({ path: `${out}/fair-coaster-ride.png` });
await until(() => !window.game.attractions.fair.rideActive, 80000 * (soft ? 4 : 1));
const returned = await ev(() => ({ mode: window.game.player.mode, firstPerson: window.game.rig.firstPerson, money: window.game.economy.money }));
check('Po okruhu se hráč vrátí na zem', returned.mode === 'foot' && !returned.firstPerson && returned.money === moneyBefore - 180, JSON.stringify(returned));

await ev(() => window.game.time.setDate(2026, 1, 1));
await until(() => !window.game.attractions.fair.built, 15000 * (soft ? 4 : 1));
const offSeason = await ev(() => ({ built: window.game.attractions.fair.built, model: !!window.game.scene.getObjectByName('matejska') }));
check('Mimo sezonu pouť i horská dráha zmizí', !offSeason.built && !offSeason.model, JSON.stringify(offSeason));

const telemetry = await ev(() => window.game.telemetry.snapshot());
console.log(`telemetrie ${JSON.stringify({ calls: telemetry.calls, triangles: telemetry.triangles })}`);
console.log(errors.length ? `CHYBY V KONZOLI (${errors.length}):\n${errors.join('\n')}` : 'bez chyb v konzoli');
await browser.close();
process.exit(failures.length || errors.length ? 1 : 0);
