// Dev server, vlastní klášter #333 a návraty #700 (na původní D5 povinně --pred).
// Jeden syntetický save na ulici. Po příchodu ke společnému vstupu jen v této
// stránce zkusíme jiný cíl téhož POI. Reload musí vrátit původní dveře.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, describe, checkRenderer, gameUrl } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { distance } from '../../tools/ipr-3d/strahov-muzeum.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const beforeFix = process.argv[2] === '--pred';
assert.equal(process.argv.length, beforeFix ? 3 : 2, 'Použití: node tests/dev/strahov-muzeum.mjs [--pred]');

async function start(page) {
  await startGame(page, { selector: '#start-btn[data-i18n="ui.continue"]:not(.hidden)' });
  await page.waitForFunction(() => window.game?.started);
  await waitForBudgetTiles(page);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 16);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
  });
}

// Řízení hráče, ne přesouvání po vzorcích. Na posledním metru ubrat.
async function walk(page, path) {
  const result = await page.evaluate(async path => {
    const g = window.game, p = g.player.pos, input = g.input;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let length = 0, maxStep = 0, frames = 0;
    try {
      for (const [x, z] of path) {
        const deadline = performance.now() + 90000;
        while (Math.hypot(x - p.x, z - p.z) > .18) {
          const a = p.x, b = p.z;
          g.rig.yaw = Math.atan2(x - a, z - b);
          input.setVirtual('KeyW', 1);
          input.setVirtual('ShiftLeft', Number(Math.hypot(x - a, z - b) > 1.5));
          await frame();
          const d = Math.hypot(p.x - a, p.z - b);
          if (d > .32 || !g.canTravel || !g.collision.freeSpot(p.x, p.z, .35, 0) || performance.now() > deadline)
            throw new Error('Přerušení chůze ' + JSON.stringify({ x, z, p, d }));
          length += d;
          maxStep = Math.max(maxStep, d);
          frames++;
        }
      }
    } finally {
      input.setVirtual('KeyW', 0);
      input.setVirtual('ShiftLeft', 0);
    }
    await g.waitSim(.5);
    return { length, frames, maxStep, at: [p.x, p.z] };
  }, path);
  console.log('Pěšky', result);
  assert.ok(distance(result.at, path.at(-1)) < .15);
}

async function outside(page) {
  return page.evaluate(() => {
    const g = window.game, { x, z } = g.player.pos;
    if (!g.canTravel) throw new Error('Hráč není venku pěšky');
    const offers = g.offers.filter(o => o.key === 'KeyE').map(({ label, dist }) => ({ label, dist }));
    return { at: [x, z], inside: g.collision.inside(x, z, g.player.pos.y + .5), free: !!g.collision.freeSpot(x, z, .35, 0), offers,
      prompt: document.querySelector('#hud-prompt.show')?.textContent ?? '' };
  });
}

function checkFree(point, expected) {
  assert.ok(point.free && !point.inside, 'Místo není volné: ' + point.at);
  if (expected) assert.ok(distance(point.at, expected) < .01, `Poloha ${point.at}, očekáváno ${expected}`);
}

async function restore(page, saved) {
  await page.reload();
  await start(page);
  const point = await outside(page);
  console.log('Pokračovat po obnovení', point);
  assert.ok(distance(point.at, saved) < .01);
  return point;
}

async function enter(page, type, from) {
  checkFree(from);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.interiors.current && !window.game.fading);
  const visit = await page.evaluate(() => {
    const g = window.game;
    if (!g.save(true)) throw new Error('Selhal zápis v interiéru');
    return { ...g.interiors.current, saved: g.constructor.loadSave().pos };
  });
  assert.equal(visit.type, type);
  assert.ok(distance(visit.saved, from.at) < .01);
  console.log('E a uložení', visit);
  return visit;
}

async function leave(page) {
  // Na spawnu v muzeu je blíž pokladna. Ustoupit k východu a teprve pak E.
  await page.keyboard.down('KeyS');
  try {
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  } finally {
    await page.keyboard.up('KeyS');
  }
  await page.waitForSelector('#hud-prompt.show:has-text("Odejít ven")', { timeout: 10000 });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.canTravel, null, { timeout: 30000 });
  await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  const result = await outside(page);
  console.log('Návrat', result);
  return result;
}

const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser), beforeFix ? '--pred: vyžaduji vadu D5' : 'vyžaduji opravu #700');
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(150000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  url.searchParams.set('lang', 'cs');
  await fixClock(page, [2026, 6, 16]);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('start568')) {
      sessionStorage.setItem('start568', '1');
      localStorage.setItem('prague-life-save', JSON.stringify({ v: 5, money: 1500, pos: [-2286.9, 3.3] }));
    }
  });
  await page.goto(url.href);
  await checkRenderer(page);
  await start(page);

  const base = await page.evaluate(async () => {
    const { hash01 } = await import('/src/core/util.ts');
    const { survey, probe, nearest, museum, cafe } = await import('/tools/ipr-3d/strahov-muzeum.mjs');
    const g = window.game, c = g.collision, tile = g.world.tiles.get('-5,0').data;
    const s = survey(tile), doors = g.places.doors;
    const seed = id => 1 + Math.floor(hash01(id) * 1e6);
    function door(id, type) {
      const match = doors.filter(d => d.tile === '-5,0' && d.seed === seed(id));
      if (match.length !== 1 || match[0].type !== type || tile.pois.filter(p => seed(p.id) === seed(id)).length !== 1)
        throw new Error('Nejednoznačné dveře ' + id);
      return match[0];
    }
    const d = door(museum, 'museum'), other = door(cafe, 'cafe');
    const list = doors.filter(o => o !== d && Math.hypot(o.x + 2171.65, o.z - 161.9) < 190);
    const library = g.attractions.doors.find(o => o.venue === 'strahov');
    return { s, d, other, library: [library.x, library.z],
      probe: probe([d.x, d.z], c, list), nearest: nearest([d.x, d.z], c), poi: nearest(s.origin, c) };
  });
  const { s, d, other } = base;
  console.log('Výchozí stav', base);
  assert.equal(d.name, 'Strahovská obrazárna');
  assert.ok(distance([d.x, d.z], s.marker) < 1e-6);
  // Původní OSM a vlastní křídla mají odlišné obrysy. Ani jedno nesmí
  // nabízet návrat do hmoty konventu v dosahu původní značky.
  assert.deepEqual(base.probe, beforeFix
    ? { inside: 2924, hit: 477, closer: 0, free: 0, usable: 0 }
    : { inside: 2944, hit: 456, closer: 0, free: 0, usable: 0 });
  assert.ok(Math.abs(base.nearest.distance - 5.542) < .001 && Math.abs(base.poi.distance - 4.354) < .001);
  assert.ok(distance((await outside(page)).at, s.street[0]) < .01);
  await walk(page, [...s.street, ...s.court.slice(1)]);
  const east = await outside(page);
  console.log('Severní stěna', east);
  assert.ok(east.free && !east.offers.some(o => o.label.includes(d.name)));
  // Volný vzorek na hraně není místo k zastavení hráče. Ověřit poslední
  // decimetry od skutečného příchodu k němu bez zápisu do pozice postavy.
  assert.ok(await page.evaluate(({ x, z }) => {
    const { player: { pos }, collision } = window.game;
    for (let i = 0; i <= 100; i++) {
      if (!collision.freeSpot(x + (pos.x - x) * i / 100, z + (pos.z - z) * i / 100, .35, 0)) return false;
    }
    return true;
  }, base.nearest));
  await walk(page, [...s.court.slice(0, -1).reverse(), ...s.common.slice(1)]);
  const before = await outside(page);
  console.log('Společný vstup', before);
  assert.ok(before.free && before.prompt.includes('Strahovská knihovna'));

  if (!beforeFix) {
    // Opravdový vstup i návrat na původní značku knihovny před pokusem s obrazárnou.
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.hud.dialogOpen);
    await page.keyboard.press('Digit1');
    await page.waitForFunction(() => window.game.interiors.current?.type === 'strahov' && !window.game.fading);
    checkFree(await leave(page), base.library);
  }
  await walk(page, [s.common.at(-2)]);

  // Jen v paměti jedné stránky: přeregistrovat právě jednu značku v mřížce Places.
  // Knihovna zůstává, stejně jako nabídky, pořadí vyhodnocení, návrat i kolize.
  await page.evaluate(({ d, approach: [x, z] }) => {
    const g = window.game, places = g.places;
    const old = places.doors.find(o => o.tile === d.tile && o.seed === d.seed);
    if (!old || !g.collision.freeSpot(x, z, .45, 0)) throw new Error('Neplatný pokus');
    const cell = places.grid.get(Math.floor(d.x / 40) + ',' + Math.floor(d.z / 40));
    if (!cell.includes(old)) throw new Error('Chybí původní značka');
    cell.splice(cell.indexOf(old), 1);
    places.doors.splice(places.doors.indexOf(old), 1);
    places.addDoor({ ...old, x, z });
    return g.waitSim(.2);
  }, { d, approach: s.approach });
  // Zastavit o čtvrt metru severněji, aby ani po doběhu nesplynulo E se značkou.
  await walk(page, [[s.approach[0], s.approach[1] - .25]]);
  const trial = await outside(page);
  console.log('Izolovaná zkouška', trial);
  assert.ok(trial.free && trial.prompt.includes(d.name) && trial.offers.some(o => o.label.includes('Strahovská knihovna')));
  assert.ok(distance(trial.at, s.approach) > .1);
  const visit = await enter(page, 'museum', trial);
  assert.equal(visit.name, d.name);
  const back = await leave(page);
  checkFree(back, beforeFix ? s.approach : trial.at);
  assert.ok(back.prompt.includes(d.name) && back.offers.some(o => o.label.includes('Strahovská knihovna')));
  const again = await enter(page, 'museum', back);
  assert.equal(again.name, d.name);
  const restored = await restore(page, again.saved);
  checkFree(restored, back.at);
  assert.ok(restored.prompt.includes('Strahovská knihovna'));
  assert.ok(await page.evaluate(d => window.game.places.doors.some(o =>
    o.tile === d.tile && o.seed === d.seed && o.x === d.x && o.z === d.z), d));

  // Vést trasu s rezervou kolem rohu 34686702 (−2256,1 / 15,9) v obou směrech.
  const cafePath = [s.court[0], [-2272.5, 64.5], [-2265, 61.3], [-2254, 56.4], [-2254.3, 25], [-2255.9, 13]];
  const toCourt = cafePath.slice(0, -1).reverse();
  const marker = [other.x, other.z];
  async function visitCafe() {
    const from = await outside(page);
    console.log('Kavárna', from);
    const dist = distance(from.at, marker);
    assert.ok(dist > 1 && dist < 2.2);
    assert.equal(from.offers.length, 1);
    assert.ok(Math.abs(from.offers[0].dist - dist) < .01);
    const visit = await enter(page, 'cafe', from);
    return { from, saved: visit.saved };
  }

  // Obnova zevnitř musí fungovat i před opravou. Cestu zpět zkusit dřív,
  // než na staré D5 skončíme po běžném odchodu ve zdi.
  await walk(page, [...s.common.slice(1, -1).reverse(), ...cafePath]);
  const first = await visitCafe();
  checkFree(await restore(page, first.saved), first.from.at);
  await walk(page, toCourt);

  // Po opravě vyžadovat průchod i hned po E, bez nové inicializace kolizí reloadem.
  if (!beforeFix) {
    await walk(page, cafePath.slice(1));
    const direct = await visitCafe();
    checkFree(await leave(page), direct.from.at);
    await walk(page, toCourt);
  }

  await walk(page, cafePath.slice(1));
  const { from } = await visitCafe();
  const exit = await leave(page);
  function checkExit(point) {
    if (beforeFix) {
      assert.ok(distance(point.at, marker) < .01 && point.inside && !point.free,
        'Na D5 očekávám návrat na značku uvnitř obrysu kavárny');
    } else {
      checkFree(point, from.at);
    }
  }
  checkExit(exit);
  const saved = await page.evaluate(() => {
    const g = window.game;
    if (!g.save(true)) throw new Error('Selhal zápis po odchodu z kavárny');
    return g.constructor.loadSave().pos;
  });
  assert.ok(distance(saved, exit.at) < .01);
  checkExit(await restore(page, saved));
  if (!beforeFix) await walk(page, toCourt);
  assert.deepEqual(errors, []);
  console.log(beforeFix ? 'D5: vada kavárny reprodukována i po obnovení.' : '#700: návraty i chůze na nádvoří prošly.');
} finally {
  await browser.close();
}
