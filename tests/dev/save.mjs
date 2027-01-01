// Uložení a návrat ke hře: uložení z telefonu i z vozidla (poloha = poslední místo pěšky venku, peníze, fotky,
// jízdenka; ruční uložení přidá odměnu výletu, proto se peníze porovnávají se save), obnovení stránky a „Pokračovat“; smazání uložené hry vydrží obnovení stránky (nová hra).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/save.mjs [--section=progress|--section=storage]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { readFile } from 'node:fs/promises';
import { launchBrowser, soft, checkRenderer, scenarioUrl } from '../lib/browser.mjs';
import { performance } from 'node:perf_hooks';
import { waitForSim } from '../lib/sim-wait.mjs';

// Bez --section proběhnou obě části ve stejném kontextu jako dosud.
const sections = process.argv.slice(2).filter(arg => arg.startsWith('--section'));
const section = sections.length ? sections[0].split('=')[1] : 'all';
if (sections.length > 1 || !['all', 'progress', 'storage'].includes(section)) {
  throw new Error('Použij nejvýš jeden přepínač --section=progress nebo --section=storage.');
}

const T = soft ? 5 : 1;
const b = await launchBrowser({ longRun: true });
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const context = await b.newContext({ viewport: { width, height }, locale: 'cs-CZ', reducedMotion: 'reduce' });
const page = await context.newPage();
const errs = [];
// obnovení stránky přeruší rozběhnutá stahování dlaždic („Failed to fetch“ ze staré stránky), to není chyba hry
let reloading = false;
const err = (t) => { if (!(reloading && /Failed to fetch|NetworkError|aborted/i.test(t))) errs.push(t); };
let dialogOpen = false;
page.on('dialog', () => { dialogOpen = true; });
await page.addInitScript(() => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + Number(sessionStorage.skew || 0);
});
page.on('pageerror', (e) => err(e.message));
page.on('console', (m) => { if (m.type() === 'error') err(m.text()); });
const reload = async () => { reloading = true; await page.reload(); await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T }); reloading = false; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const url = scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href;
/** načtení stránky a start (Hrát / Pokračovat), vrací text tlačítka a zda je nabídnuta nová hra */
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  const label = await page.textContent('#start-btn');
  const fresh = await page.$('#new-btn');
  try {
    await startGame(page);
    await waitGameProgress(page, { timeout: 60000 * T });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      const state = await ev(() => ({ readyState: document.readyState, loading: document.querySelector('#loading-text')?.textContent ?? null,
        started: window.game?.started ?? null, frames: window.game?.telemetry?.frames?.stats().frames ?? null }));
      console.error('Start hry vypršel:', JSON.stringify({ ...state, dialogOpen, errors: errs }));
    }
    throw error;
  }
  console.log(`hra běží ${Math.round(await ev(() => performance.now()) / 1000)} s od načtení stránky`);
  await ev(() => { window.notes = []; window.game.hud.notify = text => window.notes.push(text); });
  return { label, newOffered: !!fresh };
};
// Hra čte klávesy až v dalším snímku. Na pomalém stroji by čekající stisk otevřel nebo zavřel telefon
// až po následujícím kroku, proto po každém stisku počkat na výsledný stav.
const phoneKey = async (open) => {
  await page.keyboard.press('KeyP');
  await page.waitForFunction((open) => window.game.phone.open === open, open);
};
const savePhone = async () => {
  await phoneKey(true);
  await page.click('[data-a="save"]');
  await phoneKey(false);
};

const askReset = async () => {
  await ev(() => { window.notes = []; });
  await phoneKey(true);
  await page.click('[data-a="credits"]');
  await page.click('[data-a="reset"]');
};
const resetPhone = async () => {
  await askReset();
  await page.click('[data-a="resetYes"]');
  await phoneKey(false);
};
const heldSave = () => ev(() => localStorage.getItem('prague-life-save'));

const freshStart = async () => {
  await page.bringToFront();
  await page.goto(url);
  await checkRenderer(page);
  await ev(() => localStorage.clear());
  await reload();
  return boot();
};
// Druhá karta stejného původu bez druhé herní smyčky. Založit před startem, aby se
// uprostřed hry nezrušil zámek ukazatele a nezapnula pauza.
const makePeer = async () => {
  const peer = await context.newPage();
  await peer.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await peer.goto(url);
  return peer;
};

async function checkProgress() {
  const s0 = await freshStart();
  check('nová hra: tlačítko Hrát, bez nabídky nové hry', !s0.newOffered, s0.label);

  // pěšky na Malostranském náměstí, pak do auta a 2,5 s jízdy; uložení z telefonu ve voze
  // zaparkovaná auta doplňuje streamParked po jednom až za běhu hry
  await page.waitForFunction(() => window.game.vehicles.vehicles.some((q) => q.kind === 'car'), null, { timeout: 30000 * T })
    .catch(async (cause) => {
      const state = await ev(() => { const v = window.game.vehicles; return { vehicles: v.vehicles.length, parkSpots: v.parkSpots.length }; });
      throw new Error(`Zaparkované auto se neobjevilo: ${JSON.stringify(state)}`, { cause });
    });
  await ev(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'car');
    g.economy.money = 4321;
    g.economy.buyTicket('24h');
    g.photo.taken.add('karluv-most');
    g.player.spawn(v.pos.x + 3, v.pos.z + 3, 0);
    return { x: v.pos.x + 3, z: v.pos.z + 3 };
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.outdoorsOnFoot && Math.hypot(g.safeSpot.x - g.player.pos.x, g.safeSpot.z - g.player.pos.z) < 0.1;
  });
  const foot = await ev(() => { const p = window.game.player.pos; return { x: p.x, z: p.z }; });
  await ev(() => { const g = window.game; g.vehicles.enter(g.vehicles.vehicles.find((q) => q.kind === 'car')); });
  await ev(() => window.game.input.setVirtual('KeyW', 1));
  try {
    await waitForSim(page, 2.5, 30000 * T);
  } finally {
    await ev(() => window.game.input.setVirtual('KeyW', 0));
  }
  const before = await ev(() => { const g = window.game, v = g.vehicles.current; return { inCar: !!v, car: v ? [v.pos.x, v.pos.z] : null, money: g.economy.money, tickets: g.economy.tickets, photos: [...g.photo.taken] }; });
  await savePhone();
  const saved = await ev(() => JSON.parse(localStorage.getItem('prague-life-save') ?? 'null'));
  check('uložení z auta zapíše save', !!saved && before.inCar, saved ? `poloha ${saved.pos.map((v) => v.toFixed(1)).join(', ')}` : 'save chybí');
  check('poloha v save = poslední místo pěšky venku (ne uprostřed jízdy)', !!saved && Math.hypot(saved.pos[0] - foot.x, saved.pos[1] - foot.z) < 1.5,
    saved ? `pěšky ${foot.x.toFixed(1)}, ${foot.z.toFixed(1)}; auto ${before.car?.map((v) => v.toFixed(1)).join(', ')}` : '');

  await reload();
  const s1 = await boot();
  const after = await ev(() => { const g = window.game, p = g.player.pos; return { x: p.x, z: p.z, mode: g.player.mode, money: g.economy.money, tickets: g.economy.tickets, photos: [...g.photo.taken] }; });
  check('po obnovení stránky Pokračovat a nabídka nové hry', s1.newOffered, s1.label);
  check('návrat: poloha, peníze, jízdenka a fotky', Math.hypot(after.x - foot.x, after.z - foot.z) < 2 && after.money === saved.money && before.tickets.length > 0 && JSON.stringify(after.tickets) === JSON.stringify(before.tickets) && after.photos.includes('karluv-most') && after.mode === 'foot',
    `poloha ${after.x.toFixed(1)}, ${after.z.toFixed(1)}, ${after.money} Kč, jízdenka ${after.tickets[0]?.kind}, fotek ${after.photos.length}`);

  // Stejně jako na konci golden.mjs: srovnat i platnost, fotopas a celý stav výletu.
  check('první ruční uložení přidalo právě 50 Kč', saved.money === before.money + 50 && saved.trip.done.includes('save'));
  await savePhone();
  await reload();
  await boot();
  check('druhé načtení: peníze, platná jízdenka, fotopas a výlet bez opakované odměny', await ev(s => {
    const g = window.game;
    return g.economy.money === s.money && g.economy.hasValidTicket() &&
      s.tickets.length > 0 && JSON.stringify(g.economy.tickets) === JSON.stringify(s.tickets) &&
      g.photo.taken.size === s.photos.length && s.photos.every(id => g.photo.taken.has(id)) &&
      s.trip.done.includes('ticket') && JSON.stringify(g.trip.serialize()) === JSON.stringify(s.trip);
  }, saved));

  // Stejné souřadnice u sochy: nejdřív mostovka s odměnou, potom pod mostem.
  const claim = () => ev(() => {
    const g = window.game, n = g.places.nepomuk;
    g.player.spawn(n.x, n.z);
    g.offers = [];
    g.places.update(0);
    const action = g.offers.find(o => o.label.includes('Nepomuckého'));
    const before = g.economy.money;
    action?.action();
    return g.economy.money - before;
  });
  check('první dotyk u sochy vyplatí 77 Kč', await claim() === 77);
  const deck = await ev(async () => {
    const { addDelivery } = await import('/src/save/courierStats.ts');
    const g = window.game;
    addDelivery(g.roads.courier.stats, 4, 321);
    g.save();
    return g.player.pos.y;
  });
  await reload();
  await boot();
  check('načtení na mostovce', Math.abs(await ev(() => window.game.player.pos.y) - deck) < 1);
  check('po načtení druhou odměnu získat nelze', await claim() === 0);
  check('historie kurýra přežila načtení', await ev(() => {
    const s = window.game.roads.courier.stats;
    return s.deliveries === 1 && s.ratingSum === 4 && s.earned === 321 && s.last?.stars === 4;
  }));
  await ev(() => {
    const g = window.game, n = g.places.nepomuk;
    g.player.spawn(n.x, n.z, 0, -Infinity);
    g.save();
  });
  await reload();
  await boot();
  check('načtení pod mostem, ne na mostovce', await ev(() => window.game.player.pos.y) < deck - 2);

  // smazání uložené hry: obnovení stránky už save nevrátí (dřív ho uložilo zavření stránky)
  // bez potvrzení se nesmaže nic: fokus má „Nechat uložené“, Enter tedy uložení zachová
  await askReset();
  const kept = await heldSave();
  check('otázka před smazáním: výchozí volba je nemazat', kept !== null && await ev(() => document.activeElement?.dataset.a === 'credits'));
  await page.keyboard.press('Enter');
  check('zrušení uložení zachová', await heldSave() === kept && !!await page.$('#phone [data-a="reset"]'));
  await phoneKey(false);
  check('gamepad: A na výchozí volbě nemaže, B se vrátí domů', await ev(async () => {
    const { padNavigate } = await import('/src/ui/a11y.ts');
    const g = window.game, el = document.querySelector('#phone'), before = localStorage.getItem('prague-life-save');
    const click = (a) => el.querySelector(`[data-a="${a}"]`).click();
    g.phone.toggle(true); click('credits'); click('reset'); padNavigate(el, 0);
    const cancelled = !!el.querySelector('[data-a="reset"]');
    click('reset'); padNavigate(el, 1);
    const home = el.classList.contains('at-home');
    g.phone.toggle(false);
    return cancelled && home && localStorage.getItem('prague-life-save') === before;
  }));
  await askReset();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await phoneKey(false);
  check('potvrzen úspěšný výmaz', await ev(() => window.notes.some(n => n.includes('postup smazán'))));
  await reload();
  const s2 = { label: await page.textContent('#start-btn'), saved: await ev(() => localStorage.getItem('prague-life-save')) };
  check('po smazání a obnovení stránky nová hra', s2.saved === null && !(await page.$('#new-btn')), `${s2.label}, save ${s2.saved ? 'zůstal' : 'není'}`);

  await boot();
  check('nová hra nemá statistiky ani štěstí', await ev(() => {
    const g = window.game, s = g.roads.courier.stats;
    return !g.places.lucky && s.deliveries === 0 && s.ratingSum === 0 && s.earned === 0 && s.last === null;
  }));

  // Návrat k postavě (#257): stejný interval 10 minut pěšky, v MHD a s uspanou kartou.
  // Po uložení a návratu o 30 minut později se dopočítá energie i časované nápoje.
  const returnScenario = await ev(() => {
    const g = window.game, p = g.player;
    const mark = Date.now(), interval = 10 * 60 * 1000;
    // Skutečné události karty: skrytí vyvolá visibilitychange (a uložení), návrat viditelnost vrátí.
    const setCard = (hidden) => {
      if (hidden) Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const measure = (mode, speed, hidden) => {
      g.energy = { level: 80, at: mark, rest: 'awake' };
      p.mode = mode; p.speed = speed; p.swimming = false;
      setCard(hidden);
      try {
        for (let t = 1000; t <= interval; t += 1000) g.tickEnergy(mark + t);
      } finally {
        setCard(false);
      }
      return +g.energy.level.toFixed(4);
    };
    const walk = measure('foot', 2, false);
    const mhd = measure('transit', 8, false);
    // Stejný pohyb (chůze) i stejné 1s kroky času, jen s kartou skrytou.
    const hiddenWalk = measure('foot', 2, true);
    const returnState = { hidden: document.hidden, paused: g.paused, sim: g.simTime };
    const now = Date.now();
    g.energy = { level: 50, at: now, rest: 'awake' };
    g.alcohol = { at: now, level: 0.6, doses: [] };
    g.caffeine = { profile: 1, events: [{ at: g.time.abs, caffeineMg: 70 }] };
    p.mode = 'foot'; p.speed = 0;
    const saved = g.save();
    // Návrat po 30 minutách nesmí před reloadem přepsat pagehide s posunutým časem.
    g.autoSaveOff = true;
    return { walk, mhd, hiddenWalk, returnState, saved, clock: now };
  });
  check('návrat: uložení stavu prošlo', returnScenario.saved);
  check('návrat: pěšky 10 min s viditelnou kartou ubere 1,67 % (6,25 %/h bdění + 3,75 %/h chůze)',
    Math.abs(returnScenario.walk - (80 - 10 / 6)) < 0.01, String(returnScenario.walk));
  check('návrat: stejná chůze 10 min s uspanou kartou ubere jen 1,04 % (bdění 6,25 %/h)',
    Math.abs(returnScenario.hiddenWalk - (80 - 6.25 / 6)) < 0.01 && returnScenario.hiddenWalk > returnScenario.walk,
    `viditelná ${returnScenario.walk}, skrytá ${returnScenario.hiddenWalk}`);
  check('návrat: v MHD 10 min ubere stejně jako skrytá karta 1,04 %',
    Math.abs(returnScenario.mhd - (80 - 6.25 / 6)) < 0.01,
    `MHD ${returnScenario.mhd}, skrytá karta ${returnScenario.hiddenWalk}`);
  const resumed = await page.waitForFunction(s => !document.hidden && !window.game.paused && window.game.simTime > s,
    returnScenario.returnState.sim, { timeout: 30000 }).then(() => true).catch(() => false);
  check('návrat: karta se přes visibilitychange vrátí viditelná a simulace běží',
    resumed && !returnScenario.returnState.hidden && !returnScenario.returnState.paused, JSON.stringify(returnScenario.returnState));
  await ev(() => { sessionStorage.skew = String(30 * 60 * 1000); });
  await reload();
  await boot();
  const returned = await ev((clock) => {
    const g = window.game, elapsedSec = (Date.now() - clock) / 1000;
    return { energy: +g.energy.level.toFixed(4),
      // od načtení postava bdí (−6,25 %/h) místo zdřímnutí (+6,25 %/h); jak dlouho, záleží na rychlosti startu
      awakeLoss: +(performance.now() / 3_600_000 * 12.5).toFixed(4), expectedEnergy: +(50 + Math.min(25, elapsedSec * 6.25 / 3600)).toFixed(4),
      caffeine: g.caffeine.events.length,
      alertness: Number(document.querySelector('#hud-alertness-meter')?.value ?? -1),
      // křivka jedné kávy roste od 15. do 45. minuty; pevná mez kolem 50 % by závisela na rychlosti startu
      expectedAlertness: Math.round((elapsedSec - 15 * 60) / (30 * 60) * 100),
      alcohol: +g.player.drunk.toFixed(4), expectedAlcohol: +Math.max(0, 0.6 - elapsedSec * 0.125 / 3600).toFixed(4) };
  }, returnScenario.clock);
  check('návrat po 30 min: energie 50 → 53,125 (půltempo spánku), alkohol 0,6 → 0,5375 a bdělost po kávě podle uplynulého času',
    returned.energy < returned.expectedEnergy + 0.03 && returned.energy > returned.expectedEnergy - returned.awakeLoss - 0.03 && returned.expectedEnergy > 53 &&
    returned.expectedEnergy < 54 && returned.caffeine === 1 &&
    returned.expectedAlertness >= 50 && Math.abs(returned.alertness - returned.expectedAlertness) <= 1 &&
    Math.abs(returned.alcohol - returned.expectedAlcohol) < 0.004,
    JSON.stringify(returned));
  await ev(() => { sessionStorage.skew = '0'; });

  return saved;
}

async function checkStorage(peer, saved) {
  if (!saved) await freshStart();

  // Rozhoduje obsah obou klíčů, ne jen deserializovaný zůstatek.
  const key = 'prague-life-save', courier = 'prague-life-courier';
  const read = () => ev(k => localStorage.getItem(k), key);
  const minute = async () => {
    // Přeskočit čekání, nikoliv obsluhu 60s intervalu v Game.frame.
    await ev(() => { window.game.autosave = 60; });
    await page.waitForFunction(() => window.game.autosave < 1);
  };
  const hide = () => ev(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  const pagehide = () => ev(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  const unchanged = async (label, original) => {
    const same = async step => check(label + ': ' + step, await read() === original);
    await same('před pokusy');
    await minute();
    await same('automatické uložení po minutě');
    await hide();
    await same('skrytí');
    await pagehide();
    await same('pagehide');
    await ev(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await same('návrat');
    check(label + ': ruční pokus bez odměny', await ev(() => {
      const g = window.game, before = g.economy.money;
      return !g.save(true) && g.economy.money === before && !g.trip.state.done.includes('save');
    }));
    await same('ruční uložení');
  };
  await minute();
  check('prázdný slot: automatické uložení funguje', JSON.parse(await read())?.money === 1500);
  await ev(() => { window.game.economy.money = 1800; });
  await hide();
  check('platná hra: skrytí uloží změnu', JSON.parse(await read())?.money === 1800);
  await ev(() => { window.game.economy.money = 2100; });
  await pagehide();
  check('platná hra: pagehide uloží změnu', JSON.parse(await read())?.money === 2100);
  // Samostatná část vezme skutečný zápis z právě spuštěné simulace.
  const sample = saved ?? JSON.parse(await read());
  const valid = JSON.stringify({ ...sample, money: 33900 });
  const newer = '  ' + JSON.stringify({ ...sample, money: 33900, v: sample.v + 1, extra: 'výlet' }) + '\n';
  const broken = valid.slice(0, -1);
  const replace = async (raw, k = key) => {
    await peer.evaluate(([k, value]) => localStorage.setItem(k, value), [k, raw]);
    // Karty mohou být v různých procesech. Nejdřív doložit přenos výchozí hodnoty,
    // po jednotlivých pokusech o zápis pak stav kontrolovat okamžitě.
    await page.waitForFunction(([k, value]) => localStorage.getItem(k) === value, [k, raw]);
  };
  await replace(valid);
  await unchanged('stará karta proti podporované pozici s 33 900 Kč', valid);
  await replace(newer);
  await unchanged('stará karta proti novější verzi s 33 900 Kč', newer);
  await ev(() => window.game.setPaused(true));
  check('pauza po konfliktu nabízí export místo přepsání', await page.isVisible('#pause [data-i18n="ui.saveExport"]') && !await page.$('#pause [data-act="save"]'));

  for (const [label, raw, warning] of [['novější verze s 33 900 Kč', newer, 'novější'], ['přerušený JSON', broken, 'přečíst']]) {
    await replace(raw);
    await reload();
    check(label + ': upozornění před hrou', (await page.textContent('#loading-text')).includes(warning) && await page.textContent('#start-btn') === 'Pokračovat bez ukládání');
    const more = page.locator('[aria-controls="title-more-actions"]');
    if (await more.isVisible() && await more.getAttribute('aria-expanded') === 'false') await more.click();
    await page.click('#lang-switch [data-lang=en]');
    check(label + ': anglická nabídka', await page.textContent('#start-btn') === 'Continue without saving');
    await page.click('#lang-switch [data-lang=cs]');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#loading [data-i18n="ui.saveExport"]', { noWaitAfter: true })]);
    check(label + ': export původních bajtů', (await readFile(await file.path())).equals(Buffer.from(raw)));
    page.once('dialog', async d => { try { await d.dismiss(); } finally { dialogOpen = false; } });
    await page.click('#new-btn');
    await boot();
    await unchanged(label, raw);
  }

  // Chyba čtení jen při startu; po obnovení přístupu nesmí náhradní hra získat právo zápisu.
  await replace(valid);
  await page.addInitScript(k => {
    if (sessionStorage.getItem('failRead') !== '1') return;
    sessionStorage.removeItem('failRead');
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === k) throw new DOMException('Nedostupné', 'SecurityError');
      return get.call(this, key);
    };
    window.restoreRead = () => { Storage.prototype.getItem = get; };
  }, key);
  await ev(() => sessionStorage.setItem('failRead', '1'));
  await reload();
  check('chyba čtení: upozornění bez výmazu či prázdného exportu', (await page.textContent('#loading-text')).includes('není dostupné') &&
    !await page.$('#new-btn, #loading [data-i18n="ui.saveExport"]'));
  await ev(() => window.restoreRead());
  await boot();
  await unchanged('návrat přístupu k úložišti', valid);
  await ev(() => window.game.setPaused(true));
  await replace('{"deliveries":3}', courier);
  page.once('dialog', async d => { try { await d.accept(); } finally { dialogOpen = false; } });
  reloading = true;
  await page.click('#pause [data-i18n="ui.saveRetry"]');
  await page.waitForSelector('#loading.title-ready', { timeout: 180000 * T });
  reloading = false;
  await boot();
  check('obnova přes pauzu: načten skutečný zůstatek', await ev(() => window.game.economy.money === 33900));
  await peer.close();

  for (const fail of [key, courier]) {
    await ev(fail => {
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key) {
        if (key === fail) throw new DOMException('Nelze smazat', 'SecurityError');
        remove.call(this, key);
      };
    }, fail);
    await resetPhone();
    const notes = await ev(() => window.notes);
    check('chyba výmazu ' + fail + ': bez falešného potvrzení', notes.some(n => n.includes('Smazání všech dat se nepodařilo')) && !notes.some(n => n.includes('postup smazán')));
    await reload();
    check('po chybě výmazu ' + fail + ' a obnovení stránky', await read() === (fail === key ? valid : null) &&
      await ev(k => localStorage.getItem(k), courier) === '{"deliveries":3}' && !!await page.$('#new-btn') === (fail === key));
    if (fail === key) await boot();
  }
}

const started = performance.now();
try {
  const peer = section === 'progress' ? null : await makePeer();
  const saved = section === 'storage' ? undefined : await checkProgress();
  if (peer) await checkStorage(peer, saved);
  check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
} finally {
  await b.close();
  console.log(`save ${section}: ${((performance.now() - started) / 1000).toFixed(1)} s`);
}
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
