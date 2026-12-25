// Editor postavy hráče (#1603) v Ultra: záložky, záběry kamery, otáčení a přiblížení, fokus klávesnice, rozměry na telefonu
// (390×844 i 844×390), uvolnění paměti po zavření a tři vytvořené postavy v ulici. Snímky k posouzení vzhledu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/look-editor.mjs [--shots=test-results/look-editor] [--quality=ultra]
//   --only=zena|muz|senior|chovani|rysy|plet|stavba|telo|taska|telefon spustí jednu část; části na sobě nezávisí a v cloudu mohou běžet vedle sebe,
//   ulice (telo, taska a tři postavy) každá na vlastní obrazovce (xvfb-run -a): cizí okno převezme fokus a simulace se pozastaví.
import { appendFileSync, mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/look-editor', quality = arg('quality') ?? 'ultra';
const only = arg('only'), part = (name) => !only || only === name;
mkdirSync(out, { recursive: true });
// editor při zavření svůj kontext záměrně pouští a po rychlém otevření to vidí i hlídač; město proto kontroluje sám test
const browser = await launchBrowser({ allowContextLoss: part('chovani') });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);

/** tři různé postavy složené jen z voleb editoru: záložka, volba, hodnota (číslo v závorce = pořadí vzorku) */
const PEOPLE = {
  zena: [['body', 'body', 'woman'], ['face', 'eyes', [3]], ['hair', 'hair', 'ponytail'], ['hair', 'hairColor', [7]], ['clothes', 'kind', 'shirt'], ['clothes', 'top', [8]],
    ['clothes', 'pattern', 'stripe'], ['clothes', 'bottomKind', 'midi'], ['clothes', 'bottom', [1]], ['clothes', 'footwear', 'leather'], ['clothes', 'shoes', [2]],
    ['extras', 'glasses', 'round'], ['extras', 'bag', 'crossbody'], ['extras', 'bagColor', [4]]],
  muz: [['body', 'body', 'man-broad'], ['face', 'skin', [4]], ['face', 'beard', 'full'], ['hair', 'hair', 'crop'], ['hair', 'hairColor', [0]], ['clothes', 'kind', 'leather'],
    ['clothes', 'under', 'turtleneck'], ['clothes', 'underColor', [6]], ['clothes', 'bottomKind', 'jeans'], ['clothes', 'footwear', 'boot'], ['clothes', 'shoes', [2]], ['extras', 'head', 'beanie'],
    ['extras', 'bag', 'backpack']],
  senior: [['body', 'body', 'senior-man'], ['face', 'beard', 'moustache'], ['hair', 'hairColor', [8]], ['clothes', 'kind', 'coat'], ['clothes', 'top', [10]], ['clothes', 'front', 'closed'],
    ['clothes', 'bottomKind', 'chino'], ['clothes', 'footwear', 'leather'], ['extras', 'head', 'flatcap'], ['extras', 'glasses', 'wire'], ['extras', 'scarf', [4]], ['extras', 'gloves', [1]]],
};

/** chyby konzole podle stránky */
const consoleOf = new WeakMap();
/** snímek se skutečnou kvalitou před ním a chybami konzole po něm */
async function snap(page, name) {
  const real = await page.evaluate(() => window.game.settings.quality);
  await page.screenshot({ path: `${out}/${name}.png`, timeout: 90_000 });
  const errors = consoleOf.get(page) ?? [];
  const line = { name, quality: real, errors: [...errors] };
  appendFileSync(`${out}/snimky.jsonl`, JSON.stringify(line) + '\n');
  if (real !== quality || errors.length) check(false, `snímek ${name}: ${JSON.stringify(line)}`);
}

async function open(viewport, touch = false) {
  const context = await browser.newContext({ locale: 'cs-CZ', viewport, hasTouch: touch, isMobile: touch });
  const page = await context.newPage(), errors = [];
  consoleOf.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /Postava Ultra/.test(m.text())) errors.push(m.text().slice(0, 600)); });
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  const tab = (name) => page.click(`[data-tab="${name}"]`);
  const choose = async (name, key, value) => {
    if (await page.getAttribute(`[data-tab="${name}"]`, 'aria-selected') !== 'true') await tab(name);
    const option = page.locator(Array.isArray(value) ? `[data-k="${key}"]:not([data-v="-1"])` : `[data-k="${key}"][data-v="${value}"]`).nth(Array.isArray(value) ? value[0] : 0);
    await option.click();
  };
  /** poslední podoba je na scéně a kamera dojela */
  const settle = async () => {
    await page.waitForFunction((ultra) => { const p = window.game.lookMenu.preview; return p.shown === p.avatar && p.shown && (!ultra || p.shown.detailed); }, quality === 'ultra', { timeout: 90_000 * T });
    // klid = kamera se nehnula mezi dvěma vykreslenými snímky; na pomalém stroji může být snímek delší než dotaz
    await page.waitForFunction(() => {
      const p = window.game.lookMenu.preview, n = p.renderer.info.render.frame;
      if (n < (p.wasFrame ?? 0)) p.wasFrame = 0; // po novém otevření se počítá od nuly
      if (n < (p.wasFrame ?? 0) + 2) return false;
      const was = p.wasDist; p.wasFrame = n; p.wasDist = p.view.dist + p.view.at + p.yaw;
      // hned po přepnutí záložky se kamera ještě nerozjela, proto musí stát třikrát po sobě
      p.calm = Math.abs(p.wasDist - was) < 0.002 && Math.abs(p.yaw - p.yawTo) < 0.01 ? (p.calm ?? 0) + 1 : 0;
      if (p.calm < 3) return false;
      p.calm = 0;
      return true;
    }, null, { timeout: 30_000 * T, polling: 200 });
  };
  const shot = async (name) => { await settle(); await snap(page, `${name}`); };
  return { context, page, errors, tab, choose, settle, shot };
}

/** hráč ve vytvořené podobě na Staroměstském náměstí zepředu a zezadu */
async function street(page, name) {
  const [x, z] = toLocal(50.08745, 14.42095);
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
  await page.evaluate(({ x, z, month }) => {
    const g = window.game;
    g.time.setDate(2026, month, 10); g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z, 0); g.rig.follow = false; g.rig.yaw = g.player.heading + Math.PI - 0.5; g.rig.pitch = 0;
    // ze 3 m ve výšce očí, jak postavu vidí kolemjdoucí
    const eyes = g.player.avatar.height * 0.93; g.rig.setMode(3, eyes, false); g.rig.distance = 3; g.rig.target.copy(g.player.pos); g.rig.snap();
    for (const id of ['hud', 'minimap', 'hud-prompt', 'hud-notify']) document.getElementById(id)?.style.setProperty('visibility', 'hidden');
  }, { x, z, month: name === 'zena' ? 6 : 11 });
  // vzdálené domy se bez GPU staví minuty, u záběrů těla nejsou potřeba
  await page.waitForFunction(({ x, z, far }) => !window.game.world.missingAround(x, z).missing && (!far || !window.game.world.lodPending), { x, z, far: name !== 'telo' && name !== 'taska' }, { timeout: 120_000 * T });
  if (quality === 'ultra') await page.waitForFunction(() => window.game.player.avatar.detailed, null, { timeout: 90_000 * T });
  await page.waitForTimeout(1000 * T);
  await snap(page, `${name}-6-ulice`);
  await page.evaluate(() => { const g = window.game; g.rig.yaw = g.player.heading + 0.4; g.rig.snap(); });
  await page.waitForTimeout(400 * T);
  await snap(page, `${name}-7-ulice-zezadu`);
}

try {
  for (const [name, steps] of Object.entries(PEOPLE)) {
    if (!part(name)) continue;
    const { context, page, errors, tab, choose, shot } = await open({ width: 1600, height: 900 });
    await page.click('#look-btn');
    for (const [t, k, v] of steps) await choose(t, k, v);
    const look = await page.evaluate(() => window.game.player.look);
    for (const [i, id] of ['body', 'face', 'hair', 'clothes', 'extras'].entries()) { await tab(id); await shot(`${name}-${i + 1}-${id}`); }
    await page.keyboard.press('Escape');
    await street(page, name);
    check(await page.evaluate((l) => JSON.stringify(window.game.player.look) === l, JSON.stringify(look)), `${name}: v ulici stojí podoba z editoru`);
    check(errors.length === 0, `${name} bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  // chůze s taškou z obou boků: ruka jí nesmí procházet a popruh k ní musí vést; pak pohled dolů z první osoby
  if (part('taska')) {
    const { context, page, errors } = await open({ width: 1280, height: 720 });
    await street(page, 'taska');
    for (const bag of ['crossbody', 'shoulder']) {
      await page.evaluate((bag) => { const g = window.game, m = g.lookMenu; g.rig.firstPerson = false; m.set({ ...m.get(), body: 'woman', cut: 'skirt', hair: 'ponytail', head: undefined, bag }); }, bag);
      if (quality === 'ultra') await page.waitForFunction(() => window.game.player.avatar.detailed, null, { timeout: 90_000 * T });
      await page.keyboard.down('KeyW');
      for (let i = 1; i <= 4; i++) {
        await page.evaluate((side) => { const g = window.game; g.rig.yaw = g.player.heading + side; g.rig.snap(); }, i % 2 ? Math.PI / 2 : -Math.PI / 2);
        await snap(page, `taska-${bag}-${i}`);
      }
      await page.keyboard.up('KeyW');
      await page.evaluate(() => { const g = window.game; g.rig.firstPerson = true; g.rig.yaw = g.player.heading; g.rig.pitch = 1.1; g.rig.snap(); });
      await page.waitForTimeout(700); await snap(page, `taska-${bag}-prvni-osoba`);
      await page.evaluate(() => { const g = window.game; g.rig.pitch = 0; });
    }
    check(errors.length === 0, `taška bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  if (part('chovani')) {
    const { context, page, errors, tab, choose, settle, shot } = await open({ width: 1280, height: 720 });
    await page.click('#look-btn');
    await shot('01-vychozi');
    await choose('clothes', 'footwear', 'boot');
    await shot('02-boty');
    await choose('extras', 'bag', 'backpack');
    await shot('03-batoh-zezadu');

    // klávesnice: fokus zůstane na volbě i po překreslení
    await tab('hair');
    await page.focus('[data-k="hair"][data-v="bob"]');
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => document.activeElement?.dataset.v === 'bob' && document.activeElement.getAttribute('aria-pressed') === 'true'), 'fokus zůstal na zvolené volbě');

    // sady oblečení: uložit, převléct se a vrátit; postava zůstává
    await tab('clothes');
    const wearing = () => page.evaluate(() => window.game.player.look);
    const own = await wearing();
    await page.click('[data-store="work"]');
    check(await page.evaluate(() => !!JSON.parse(localStorage.getItem('prague-life-settings')).outfits?.work && document.querySelector('.look-stored').textContent !== ''), 'sada je v nastavení a editor to potvrdí');
    await page.click('[data-outfit="winter"]');
    const winter = await wearing();
    check(winter.fabric === 'puffer' && winter.hair === own.hair && winter.body === own.body, 'zimní sada změnila jen oblečení');
    await shot('05-sada-zima');
    await page.click('[data-outfit="work"]');
    check(JSON.stringify(Object.entries(await wearing()).sort()) === JSON.stringify(Object.entries(own).sort()), 'uložená sada vrátila původní oblečení');

    // otáčení a přiblížení
    await settle();
    const view = () => page.evaluate(() => { const p = window.game.lookMenu.preview; return { yaw: p.yaw, dist: p.view.dist }; });
    const before = await view(), box = await page.locator('.look-canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 4 }); await page.mouse.up();
    await page.mouse.wheel(0, -300);
    await settle();
    const after = await view();
    check(Math.abs(after.yaw - before.yaw) > 0.8 && after.dist < before.dist, `tažení otočí a kolečko přiblíží (${JSON.stringify([before, after])})`);

    // vrácení paměti: po zavření nekreslí a nedrží kontext, znovu otevřený editor postavu ukáže
    const state = () => page.evaluate(() => { const p = window.game.lookMenu.preview; return { raf: p.raf, lost: p.renderer.getContext().isContextLost(), canvas: !!document.querySelector('.look-canvas') }; });
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const s = await state();
      check(s.raf === 0 && s.lost && !s.canvas, `zavření ${i + 1}: ${JSON.stringify(s)}`);
      await page.click('#look-btn');
      await settle();
      check(!(await state()).lost, `otevření ${i + 2}: náhled kreslí`);
    }
    // zavření dřív, než se obnoví kontext: ani pozdní obnova ho nesmí nechat živý
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.evaluate(() => { const m = window.game.lookMenu; m.show(); m.close(); });
    await page.waitForTimeout(300);
    const early = await state();
    check(early.raf === 0 && early.lost, `otevření a hned zavření: ${JSON.stringify(early)}`);
    await page.click('#look-btn');
    await settle();
    // rychlé zavření a otevření, dokud se postava ještě připravuje
    await page.evaluate(() => { const m = window.game.lookMenu; m.close(); m.show(); m.close(); m.show(); });
    await shot('04-po-rychlem-otevreni');
    check(!(await state()).lost && await page.evaluate(() => !window.game.renderer.getContext().isContextLost()), 'po rychlém otevření kreslí náhled i město');
    const info = await page.evaluate(() => window.game.lookMenu.preview.renderer.info.memory);
    console.log('paměť náhledu', JSON.stringify(info));
    await page.keyboard.press('Escape');

    check(errors.length === 0, `chování bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  // krajní rysy zepředu a z profilu: hledají se vady sítě, ne hezká tvář
  if (part('rysy')) {
    const { context, page, errors, tab, shot } = await open({ width: 1280, height: 720 });
    await page.click('#look-btn');
    await tab('face');
    const faces = {
      min: { body: 'man', traits: 'a000000000000' }, max: { body: 'man', traits: 'akkkkkkkkkkaa' }, nos: { body: 'man', traits: 'aaaaaakkkk' }, propadle: { body: 'man', traits: 'aaa0a0' },
      zenaMin: { body: 'woman', traits: 'a000000000000' }, zenaMax: { body: 'woman', traits: 'akkkkkkkkkkaa' },
    };
    for (const [name, look] of Object.entries(faces)) {
      for (const [view, yaw] of [['zepredu', 0], ['profil', Math.PI / 2]]) {
        await page.evaluate(({ look, yaw }) => { const m = window.game.lookMenu; m.change({ ...m.history.saved, ...look }); m.preview.yaw = m.preview.yawTo = yaw; }, { look, yaw });
        await shot(`rysy-${name}-${view}`);
      }
    }
    // posuvník z klávesnice: hodnota se uloží, fokus zůstane a tažení je jeden krok zpět
    await page.evaluate(() => { const m = window.game.lookMenu; m.change({ ...m.history.saved, body: 'man', traits: 'aaaaaaaaaaa000a5' }); });
    const before = await page.evaluate(() => window.game.player.look.traits);
    await page.focus('input[data-k="jaw"]');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    const slid = await page.evaluate(() => ({ traits: window.game.player.look.traits, focus: document.activeElement?.dataset.k }));
    check(slid.traits !== before && slid.focus === 'jaw', `posuvník mění rys: ${JSON.stringify(slid)}`);
    // hned po posuvníku jiná volba: poslední pohyb se nesmí ztratit
    await page.evaluate(() => {
      const q = (s) => document.querySelector(s), chin = q('input[data-k="chin"]'); // Vrásky senioři nemají
      chin.value = '7'; chin.dispatchEvent(new Event('input'));
      q('[data-k="beard"][data-v="short"]').click();
    });
    check(await page.evaluate(async () => { const l = window.game.player.look; return l.beard === 'short' && (await import('/src/player/playerTraits.ts')).readTraits(l.traits).chin === 7; }), 'volba hned po posuvníku nechá oba kroky');
    await page.click('#look-menu [data-act="undo"]');
    await page.click('#look-menu [data-act="undo"]');
    await page.click('#look-menu [data-act="undo"]');
    check(await page.evaluate((b) => window.game.player.look.traits === b, before), 'Vrátit vrátí celé tažení najednou');
    check(errors.length === 0, `rysy bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  // dva nejtmavší odstíny pleti s vlasy a vousy; starší muž začíná šedý a barva očí je vždy vybraná
  if (part('plet')) {
    const { context, page, errors, tab, choose, settle, shot } = await open({ width: 1280, height: 720 });
    await page.click('#look-btn');
    const hair = () => page.evaluate(() => window.game.player.look.hairColor);
    const eyes = () => page.locator('[data-k="eyes"][aria-pressed="true"]').count();
    const first = await hair();
    await tab('face');
    check(await eyes() === 1, 'výchozí barva očí je zvýrazněná');
    await choose('body', 'body', 'senior-man');
    check(await hair() === 0xb8b8b4, 'starší muž začíná se šedými vlasy');
    await shot('plet-starsi-vychozi-telo');
    await tab('face'); await shot('plet-starsi-vychozi');
    await choose('body', 'body', 'man');
    check(await hair() === first, 'mladší muž má zase výchozí vlasy');
    check(await page.locator('#look-menu [data-k="recede"]').count() === 0, 'kouty se nenabízejí');
    const shades = await page.evaluate(async () => (await import('/src/player/playerLook.ts')).SKIN_TONES.length);
    for (const [name, body, cut, beard] of [['muz', 'man', 'short', 'full'], ['zena', 'woman', 'long', null], ['starsi', 'senior-man', 'crop', 'short']]) for (const n of [2, 1]) {
      await choose('body', 'body', body);
      await choose('hair', 'hair', cut);
      await choose('hair', 'hairColor', body === 'senior-man' ? [8] : [0]);
      await choose('face', 'skin', [shades - n]);
      if (beard) await choose('face', 'beard', beard);
      check(await eyes() === 1, `${name}: barva očí je zvýrazněná`);
      for (const [view, yaw] of [['zepredu', 0], ['bok', 1.1]]) {
        await settle();
        await page.evaluate((yaw) => { const p = window.game.lookMenu.preview; p.yaw = p.yawTo = yaw; }, yaw);
        await shot(`plet-${name}-${shades - n + 1}-${view}`);
      }
    }
    await choose('body', 'body', 'man');
    check(await hair() === 0xb8b8b4, 'ručně vybraná barva vlasů po změně těla zůstala');
    check(errors.length === 0, `pleť bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  // štíhlá a silná postava v různém oblečení: hledá se kůže procházející látkou a ruce v břiše
  if (part('stavba')) {
    const { context, page, errors, settle, shot } = await open({ width: 1280, height: 720 });
    await page.click('#look-btn');
    const bodies = {
      muzTricko: { body: 'man', cut: 'casual', head: 'none' }, muzBunda: { body: 'man', cut: 'jacket', head: 'none', bag: 'backpack', scarf: 0xb03030 },
      zenaSukne: { body: 'woman', cut: 'skirt', head: 'none', bag: 'crossbody' }, zenaKabat: { body: 'woman', cut: 'coat', head: 'none' }, senior: { body: 'senior-man', cut: 'casual', head: 'none' },
    };
    for (const [name, look] of Object.entries(bodies)) for (const [size, build] of [['stihla', '0'], ['silna', 'k']]) {
      await page.evaluate(({ look, build }) => { const m = window.game.lookMenu; m.change({ ...m.history.saved, ...look, traits: `aaaaaaaaaaa000a${build}` }); m.preview.focus('body'); m.preview.yaw = m.preview.yawTo = 0.6; }, { look, build });
      await shot(`stavba-${name}-${size}`);
    }
    // tažení přes celý rozsah (změna se kreslí se zpožděním, proto pauzy) nesmí nechat na GPU každou vyzkoušenou stavbu
    const count = () => page.evaluate(() => window.game.lookMenu.preview.renderer.info.memory.geometries);
    const drag = async () => { for (let v = -10; v <= 10; v += 2) { await page.evaluate((v) => { const i = document.querySelector('input[data-k="build"]'); i.value = String(v); i.dispatchEvent(new Event('input')); }, v); await page.waitForTimeout(300); await settle(); } await page.waitForTimeout(700); };
    await drag(); const first = await count(); await drag(); const second = await count();
    check(second <= first, `geometrie po druhém tažení nepřibyly (${first} → ${second})`);
    check(errors.length === 0, `stavba bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  // nejmenší, běžně vysoká (179 cm) a nejvyšší postava za volantem, v pohledu řidiče a na kole
  if (part('telo')) {
    const { context, page, errors } = await open({ width: 1280, height: 720 });
    await street(page, 'telo');
    for (const [name, look] of [['nejvyssi', { body: 'man', traits: 'k', head: 'beanie', fabric: 'puffer', cut: 'jacket', bag: 'backpack' }], ['bezny', { body: 'man', traits: undefined }], ['nejmensi', { body: 'senior-woman', hair: 'bun', traits: '0' }]]) {
      await page.evaluate((look) => { const m = window.game.lookMenu; m.set({ ...m.get(), head: undefined, bag: undefined, fabric: undefined, cut: 'casual', ...look }); }, look);
      if (quality === 'ultra') await page.waitForFunction(() => window.game.player.avatar.detailed, null, { timeout: 90_000 * T });
      // kupé má střechu nejníž, vysoká postava ho musí zvládnout zvenku i z kabiny
      for (const [id, kind] of [...(name === 'nejmensi' ? [] : [['kupe', 'car']]), ['auto', 'car'], ['kolo', 'ebike']]) {
        await page.evaluate(({ id, kind }) => {
          const g = window.game, p = g.player.pos.clone(), found = g.vehicles.vehicles.find((c) => c.kind === kind && !c.occupied && !c.queueOnly && c.carSpec?.body !== 'coupe');
          const v = id === 'kupe' ? new found.constructor('car', p.x + 2, p.z, found.heading, '#8a2430', true, 'coupe') : found;
          if (v !== found) g.vehicles.addVehicle(v);
          if (kind === 'car') v.heading = Math.atan2(g.sky.sunDir.x, g.sky.sunDir.z); // čelem ke Slunci, přes přední sklo je pak vidět dovnitř
          v.pos.set(p.x + (kind === 'car' ? 2 : -4), p.y, p.z); v.paid = true;
          g.vehicles.place(v); g.vehicles.enter(v);
          if (g.vehicles.current !== v) throw new Error(`nejde nasednout: ${kind}`);
          g.rig.firstPerson = false; g.rig.follow = false; g.rig.yaw = v.heading + Math.PI - 0.7; g.rig.pitch = 0.12; g.rig.setMode(kind === 'car' ? 4.2 : 3, 1.1, false); g.rig.distance = g.rig.targetDistance; g.rig.snap();
        }, { id, kind });
        // nasedání běží v simulovaném čase, na pomalém stroji trvá mnohem déle než podle hodin
        // bez GPU prohlížeč mezi snímky obrazovky skoro nekreslí, proto čas posouvají ony
        const sim = async (t) => {
          const from = await page.evaluate(() => window.game.simTime), end = Date.now() + 180_000;
          for (let now = from, n = 0; now < from + t; n++) {
            if (Date.now() > end) throw new Error(`simulace stojí: ${now - from} s po ${n} snímcích`);
            await page.screenshot({ timeout: 90_000 }); now = await page.evaluate(() => window.game.simTime);
          }
        };
        await sim(0.3);
        const seat = await page.evaluate(() => { const g = window.game, a = g.player.avatar, V = a.root.position.constructor; return { root: a.root.position.y - g.vehicles.current.pos.y, roof: g.vehicles.current.carSpec?.shape.roof, vyska: a.height, hlavy: a.bones.map((b) => +(b.getWorldPosition(new V()).y - g.vehicles.current.pos.y).toFixed(2)) }; });
        console.log(`${name} ${id}: ${JSON.stringify(seat)}`);
        await snap(page, `telo-${name}-${id}`);
        if (kind === 'car') {
          await page.evaluate(() => { const g = window.game; g.rig.firstPerson = true; g.rig.yaw = g.vehicles.current.heading; g.rig.pitch = -0.1; g.rig.snap(); });
          await sim(0.15); await snap(page, `telo-${name}-${id}-pohled-ridice`);
        }
        // odstavené vozidlo by překáželo kameře u dalšího snímku
        await page.evaluate(() => { const g = window.game, v = g.vehicles.current; g.vehicles.tryExit(); v.pos.x += 60; g.vehicles.place(v); });
        await page.waitForTimeout(300);
      }
    }
    check(errors.length === 0, `tělo bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
  if (part('telefon')) for (const [name, viewport] of [['na-vysku', { width: 390, height: 844 }], ['na-sirku', { width: 844, height: 390 }]]) {
    const { context, page, errors, tab, shot } = await open(viewport, true);
    await page.click('#look-btn');
    for (const id of ['body', 'face', 'clothes', 'extras']) {
      await tab(id);
      await shot(`telefon-${name}-${id}`);
      const bad = await page.evaluate(() => {
        const small = [...document.querySelectorAll('#look-menu button')].filter((b) => b.getClientRects().length && Math.min(b.offsetWidth, b.offsetHeight) < 44).map((b) => b.textContent || b.ariaLabel);
        const panel = document.querySelector('.look-panel').getBoundingClientRect(), box = document.querySelector('.look-controls'), tabs = document.querySelector('.look-tabs'), view = document.querySelector('.look-canvas');
        return { small, out: panel.right > innerWidth + 1 || panel.bottom > innerHeight + 1, wide: box.scrollWidth > box.clientWidth + 1 || tabs.scrollWidth > tabs.clientWidth + 1, controls: box.clientHeight, view: view.clientHeight };
      });
      check(!bad.small.length && !bad.out && !bad.wide && bad.controls >= 120 && bad.view >= 120, `telefon ${name}, ${id}: ${JSON.stringify(bad)}`);
    }
    check(errors.length === 0, `telefon ${name} bez chyb (${errors.join(' | ')})`);
    await context.close();
  }
} catch (e) {
  check(false, 'výjimka: ' + (e?.stack ?? e));
} finally {
  await browser.close();
  process.exit(failed ? 1 : 0);
}
