import { captureScreenshot } from '../lib/screenshot.mjs';
// Zlatá cesta (docs/PLAN.md, akceptační scénář vertical slice) jako nový hráč, pokud možno skutečnými vstupy hráče:
//  1. čistý localStorage, nová hra (#start-btn), spawn na Staroměstském náměstí u orloje, vánoční trh podle data;
//  2. telefon (P) → Jízdenky → koupě kliknutím na tlačítko, odečtení peněz a platnost;
//  3. Královská cesta pěšky (Prašná brána → Celetná → Staroměstské nám. → Karlova → Karlův most přes Staroměstskou
//     mosteckou věž → Malostranská mostecká věž), chůze po snímcích 1/60 s po bodech ulic z OSM, fotky památek (C);
//  4. tramvaj z Malostranského náměstí na Újezd (nástup a výstup E), revizor s platnou jízdenkou bez pokuty;
//  5. lanovka Újezd → Petřín, chůze k rozhledně, fotka rozhledny, výstup na vyhlídku (E), fotka z vyhlídky;
//  6. taxi z telefonu zpět na Staroměstské náměstí, pivo v hospodě (E u výčepu, volba 1);
//  7. uložení z telefonu, reload, „Pokračovat“, shoda pozice (do 2 m), peněz, fotek, jízdenky a data hry;
//  8. bez chyb a varování v konzoli po celou dobu (pageerror, console.error, console.warn).
// Teleport se nepoužívá: úseky na sebe navazují (mezi nimi jen jízda MHD, lanovkou a taxi, které hra přesune sama).
// Míření fotoaparátu nastavuje natočení kamery (rig.yaw/pitch) místo pohybu myší (pointer lock v automatizovaném
// prohlížeči nejde spolehlivě použít); spoušť, vstupy do vozidel a telefon jsou klávesy a kliky jako u hráče.
// Herní hodiny: fixClock nastaví datum. Výlet začíná před otevřením lanovky podle GTFS;
// u dolní stanice posuneme ruční hodiny na začátek provozu. Za jízdy hodiny běží s fyzikou.
// Chůze ve smyčce posune herní čas. Po načtení save hra opět čte pražský čas z hodin prohlížeče.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/golden.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run;
//           VIEWPORT=640x360 = menší obraz pro Mesu)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRenderer, describe, launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { withoutRendering } from '../lib/without-rendering.mjs';
import { PETRIN_TOWER_PRICE, landmarkTarget, placedOrloj } from '../lib/golden-catalog.mjs';
import { loadSourceModule } from '../lib/source.mjs';

const { addDays, isOpenAt, petrinTowerHours } = await loadSourceModule(
  "export { addDays, isOpenAt, petrinTowerHours } from './src/attractions/calendar.ts';", { virtual: true });
const { groceryStatus, readShopOpenings } = await loadSourceModule(
  "export { groceryStatus } from './src/activities/groceryHours.ts'; export { readShopOpenings } from './src/data/shopOpenings.ts';", { virtual: true });
const openings = readShopOpenings(JSON.parse(readFileSync(new URL('../../public/data/shop-openings.json', import.meta.url), 'utf8')));

// --section=start|transit|finish spustí samostatný úsek. Pozdější úseky mají
// výchozí save ve fixtures/golden; --checkpoint-dir dovolí vlastní adresář.
// Celý průchod s --write-checkpoints vytvoří po úspěšných krocích čerstvé save.
const args = process.argv.slice(2);
const option = name => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = args.find(arg => !arg.startsWith('--')) ?? 'test-results/golden';
const sections = { start: [1, 3], transit: [4, 5], finish: [6, 7] };
const section = option('section');
if (section && !Object.hasOwn(sections, section)) throw new Error(`Neznámý úsek: ${section}`);
const [firstStep, lastStep] = section ? sections[section] : [1, 7];
const fixtures = fileURLToPath(new URL('../fixtures/golden/', import.meta.url));
const checkpointDir = option('checkpoint-dir');
const writeCheckpoints = args.includes('--write-checkpoints');
const checkpointPath = (dir, step) => join(dir, `golden-po-${step}.json`);
const checkpoint = firstStep === 1 ? null
  : JSON.parse(readFileSync(checkpointPath(checkpointDir ?? fixtures, firstStep - 1), 'utf8'));
if (checkpoint && (checkpoint.step !== firstStep - 1 || !checkpoint.save?.pos || !Number.isFinite(checkpoint.seconds) ||
    !Number.isFinite(checkpoint.opening))) throw new Error('Neplatný výchozí stav zlaté cesty');
if (writeCheckpoints) mkdirSync(checkpointDir ?? out, { recursive: true });
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = await launchBrowser({ longRun: true });
console.log('prohlížeč:', describe(b));
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const page = await b.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [];
collectDiagnostics(page, errs);
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const log = (msg) => console.log(`  · ${msg}`);
const shot = (n) => captureScreenshot(page, { path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
const SAVE_KEY = 'prague-life-save';
const r1 = (v) => Math.round(v * 10) / 10;

/** počká `s` sekund simulovaného času podle game.simTime, s limitem ve skutečném čase */
const waitSim = (s) => waitForSim(page, s, Math.max(10000, s * 3000) * T);
/**
 * Čeká na výzvu MHD přímo ve snímcích hry. Na softwarovém WebGL stojí většinu času kreslení:
 * mezi kontrolními body použijeme běžný nejvýš 50ms krok Game.frame a vykreslíme každý desátý
 * krok. Ani jediný krok fyziky, zastávku nebo odbavení tím nepřeskočíme. Klávesy i snímky
 * pořizujeme až po návratu k normálnímu tempu. Denní tramvaje v GTFS mají jen span, ne
 * jednotlivé odjezdy; jejich polohu změna hodin nepřepočítá.
 */
const waitTransit = async (target) => {
  await ensureRunning();
  const start = await ev((faster) => {
    const g = window.game;
    if (faster) {
      const render = g.renderer.render, delta = g.clock.getDelta;
      let frame = 0;
      g.renderer.render = function (...args) { if (frame % 10 === 0) render.apply(this, args); };
      g.clock.getDelta = function () { delta.call(this); frame++; return 0.05; };
      window.__restoreTransitPace = () => { g.renderer.render = render; g.clock.getDelta = delta; };
    }
    return g.simTime;
  }, soft);
  try {
    const result = await page.waitForFunction(({ kind, from, to, start }) => {
      const g = window.game, sys = g.transitSys;
      const waited = g.simTime - start;
      if (waited >= 600) return { expired: true, waited };
      if (!from) {
        const c = sys.riding;
        if (!c) return { early: true, waited };
        const at = c.line.variant.stops[c.stoppedAt]?.name;
        return at === to && c.dwell > 0.5 && { waited, prompt: g.hud.lastPrompt };
      }
      const c = sys.cars.find((c) => {
        if (c.kind !== kind || c.dwell <= 1) return false;
        const { stops, headsign } = c.line.variant;
        const label = kind === 'tram' ? `${c.line.route.short} → ${headsign}` : `→ ${headsign}`;
        return stops[c.stoppedAt]?.name === from
          && stops.slice(c.stoppedAt + 1).some((s) => s.name === to)
          && g.hud.lastPrompt.includes(label);
      });
      return c && { waited };
    }, { ...target, start }, { timeout: 600_000 });
    try { return await result.jsonValue(); } finally { await result.dispose(); }
  } finally {
    await ev(() => { window.__restoreTransitPace?.(); delete window.__restoreTransitPace; });
  }
};
/** stisk klávesy jako hráč (keydown/keyup) a pár snímků na zpracování */
const key = async (code) => { await page.keyboard.press(code); await waitSim(0.15); };
/** pauza vzniklá ztrátou pointer locku (artefakt automatizace): Esc v pauze hru pustí */
const ensureRunning = async () => {
  for (let i = 0; i < 3 && await ev(() => window.game.paused); i++) {
    log('hra v pauze (ztráta pointer locku), Esc');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
};
/** záznam hlášek HUD (texty pro hráče) */
const hookNotes = () => ev(() => {
  const g = window.game;
  window.__notes = [];
  const n = g.hud.notify.bind(g.hud);
  g.hud.notify = (t, k, ms) => { window.__notes.push(String(t)); n(t, k, ms); };
});
const notesSince = (i) => ev((i) => window.__notes.slice(i), i);
const noteCount = () => ev(() => window.__notes.length);
const settle = async (extra = 0) => {
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 60000 * T });
  await waitSim(0.3 + extra);
};
const state = () => ev(() => {
  const g = window.game, p = g.player.pos;
  // own = peníze bez odměn Výletu po Praze (kroky výletu se plní souběžně s fotkami, jízdou a pivem)
  const trip = g.economy.log.filter((e) => e.label === 'Výlet po Praze').reduce((a, e) => a + e.amount, 0);
  return { x: p.x, z: p.z, y: p.y, mode: g.player.mode, money: g.economy.money, own: g.economy.money - trip, trip: [...g.trip.state.done], photos: [...g.photo.taken], tickets: g.economy.tickets, valid: g.economy.hasValidTicket(), ticketLabel: g.economy.ticketLabel(), date: g.time.date.toDateString() };
});

/**
 * Chůze po bodech (x, z) po snímcích 1/60 s jako hráč s klávesou W (p.update s natočením kamery k dalšímu bodu).
 * Trasa se jde po kusech ~120 m; před každým kusem hra běží, dokud nejsou načtené dlaždice kolem hráče (kolize).
 * Herní čas se posune o dobu chůze. Vrací dosažené body, místo zaseknutí a snímky plavání.
 */
const walk = async (pts, name) => {
  let reached = 0, frames = 0, swim = 0, stuck = null;
  let i = 0;
  while (i < pts.length && !stuck) {
    await settle();
    const r = await ev(([pts, i0]) => {
      const g = window.game, p = g.player;
      g.input.setVirtual('KeyW', 1);
      let i = i0, frames = 0, swim = 0, len = 0, stuck = null;
      while (i < pts.length && len < 120) {
        const [x, z] = pts[i];
        const d0 = Math.hypot(x - p.pos.x, z - p.pos.z);
        const limit = Math.ceil((d0 / 2.4) * 60 * 2 + 600);
        let n = 0, best = d0, bestAt = 0;
        for (; n < limit && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.8; n++) {
          const yaw = Math.atan2(x - p.pos.x, z - p.pos.z);
          g.rig.yaw = yaw;
          p.update(1 / 60, yaw);
          g.trip.update(1 / 60); // Výlet sleduje souvislou chůzi i v ručně řízených snímcích.
          if (p.swimming) swim++;
          const d = Math.hypot(x - p.pos.x, z - p.pos.z);
          if (d < best - 0.05) { best = d; bestAt = n; }
          // 3 s bez přiblížení = zaseknutí
          if (n - bestAt > 180) break;
        }
        frames += n;
        const d = Math.hypot(x - p.pos.x, z - p.pos.z);
        if (d > 0.8) { stuck = { i, to: [x, z], at: [Math.round(p.pos.x * 10) / 10, Math.round(p.pos.z * 10) / 10], d: Math.round(d * 10) / 10, y: Math.round(p.pos.y * 10) / 10 }; break; }
        len += d0;
        i++;
      }
      g.input.setVirtual('KeyW', 0);
      p.vel.set(0, 0, 0);
      g.rig.target.copy(p.pos); g.rig.snap();
      g.time.advance(frames / 60);
      return { i, frames, swim, stuck };
    }, [pts, i]);
    reached += r.i - i;
    i = r.i; frames += r.frames; swim += r.swim; stuck = r.stuck;
  }
  const res = { name, reached, of: pts.length, sec: Math.round(frames / 60), swim, stuck };
  return res;
};
const walkCheck = async (pts, name) => {
  const w = await walk(pts, name);
  check(`${name}: hráč dojde bez zaseknutí`, w.reached === w.of && !w.swim, `${w.reached}/${w.of} bodů, ${w.sec} s chůze${w.swim ? `, ${w.swim} snímků ve vodě` : ''}${w.stuck ? `, zaseknutí u bodu ${w.stuck.i} ${JSON.stringify(w.stuck.to)}: stojí v ${JSON.stringify(w.stuck.at)} (${w.stuck.d} m), y ${w.stuck.y}` : ''}`);
  return w;
};

/**
 * Fotka památky: C (fotoaparát), zamířit na památku (u orloje střed ciferníku, jinde +12 m), C (spoušť), Esc.
 * Vrací přírůstek peněz a nové fotky ve fotopasu.
 */
const photo = async (id, label = id) => {
  await ensureRunning();
  const before = await state();
  const n0 = await noteCount();
  const pos = id === 'orloj' ? (await placedOrloj(page)).pos : landmarkTarget(id).pos;
  await key('KeyC');
  const aim = () => ev(([x, z, dialY]) => {
    const g = window.game;
    const y = dialY ?? g.collision.groundAt(x, z).y + 12;
    const c = g.camera.position, t = g.rig.target;
    // pohled kamery míří ve směru yaw; sklon pohledu = −pitch (třetí osoba: kamera za hráčem nad jeho očima,
    // vlastní pohled: lookAt pod oči o sin(pitch))
    g.rig.yaw = Math.atan2(x - t.x, z - t.z);
    g.rig.pitch = Math.max(-0.9, Math.min(1.35, -Math.atan2(y - c.y, Math.hypot(x - c.x, z - c.z))));
    return { d: Math.hypot(x - c.x, y - c.y, z - c.z) };
  }, pos);
  const err = () => ev(([x, z, dialY]) => {
    const g = window.game, THREE = g.camera.position.constructor;
    const to = new THREE(x, dialY ?? g.collision.groundAt(x, z).y + 12, z).sub(g.camera.position);
    const fwd = new THREE(); g.camera.getWorldDirection(fwd);
    return { ang: fwd.angleTo(to.normalize()), d: to.length ? 0 : 0 };
  }, pos);
  await aim(); await waitSim(0.3); await aim(); await waitSim(0.3);
  const e = await err();
  await shot(`photo-${label}`);
  await key('KeyC');
  await waitSim(0.3);
  const after = await state();
  const notes = await notesSince(n0);
  await page.keyboard.press('Escape');
  await waitSim(0.2);
  await ensureRunning();
  const gained = after.photos.filter((p) => !before.photos.includes(p));
  return { gained, money: after.own - before.own, ang: r1(e.ang * 57.3), notes: notes.filter((n) => !n.startsWith('Foťák')).slice(-2) };
};
const photoCheck = async (id, name, label = id) => {
  const r = await photo(id, label);
  const exp = landmarkTarget(id).photo ?? 100;
  check(`fotka: ${name}`, r.gained.length === 1 && r.gained[0] === id && r.money === exp, `nové ${JSON.stringify(r.gained)}, +${r.money} Kč (čeká se ${exp}), odchylka záměru ${r.ang}°, hláška ${JSON.stringify(r.notes)}`);
  return r;
};
/** text výzvy E/F v HUD (co vidí hráč) */
const prompt = () => ev(() => document.querySelector('#hud-prompt.show')?.textContent ?? '');

async function newGame() {
  await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  const startText = await page.textContent('#start-btn');
  check('1. nová hra: prázdný localStorage, tlačítko „Spustit“', (await ev((k) => localStorage.getItem(k), SAVE_KEY)) === null && startText.trim() === 'Spustit' && !(await page.$('#new-btn')), `tlačítko „${startText.trim()}“`);
  // Máme přibližně 20 min herní chůze a jízdy. Čas nastavíme před Hrát, aby se
  // vozy lanovky nerozjely ani v prvním snímku. Provozní okno čteme z varianty GTFS.
  opening = await ev(() => {
    const g = window.game;
    const line = g.transitSys.lines.find((l) => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Újezd');
    const first = line?.variant.span?.[0];
    if (!Number.isFinite(first) || first < 1800) throw new Error('Chybí ranní začátek provozu lanovky v GTFS');
    g.time.seconds = first - 1800;
    return first;
  });
  await checkRenderer(page);
  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  await hookNotes();
  const startInfo = await ev(() => {
    const g = window.game;
    const p = g.player.pos, o = g.landmarks.orlojPos;
    return { d: Math.hypot(p.x - o.x, p.z - o.z), date: `${g.time.date.getFullYear()}-${String(g.time.date.getMonth() + 1).padStart(2, '0')}-${String(g.time.date.getDate()).padStart(2, '0')}`, xmas: g.time.christmasSeason, money: g.economy.money, tickets: g.economy.tickets, photos: g.photo.taken.size, xmasNote: [...document.querySelectorAll('#notify *, .notify, .toast')].map((e) => e.textContent).join(' | ') };
  });
  // usazení po spawnu je jen čekání; bez kreslení postoupí simulace stejně, snímek pro fotku se vykreslí potom
  await withoutRendering(page, () => settle(2));
  await waitSim(0.05);
  await shot('01-spawn');
  check('1. spawn na Staroměstském náměstí u orloje (do 60 m)', startInfo.d < 60, `${r1(startInfo.d)} m od orloje`);
  check('1. nová hra: 1 500 Kč, bez jízdenky a fotek', startInfo.money === 1500 && !startInfo.tickets.length && startInfo.photos === 0, `${startInfo.money} Kč`);
  log(`vánoční trh: datum ${startInfo.date}, sezóna trhů ${startInfo.xmas ? 'ano' : 'ne'}${startInfo.xmas ? ', hláška o trzích ' + ((await notesSince(0)).some((n) => n.includes('vánoční trhy')) ? 'zobrazena' : 'chybí (hlášky před hookem se nezaznamenají)') : ''}`);
  check('1. stav vánočního trhu odpovídá datu (28. 11. – 6. 1.)', startInfo.xmas === (() => { const d = new Date(startInfo.date); const m = d.getMonth(), dd = d.getDate(); return (m === 10 && dd >= 28) || m === 11 || (m === 0 && dd <= 6); })(), `trh ${startInfo.xmas ? 'stojí' : 'nestojí'} (${startInfo.date})`);

  // zlatá cesta začíná u orloje: fotka ze spawnu na náměstí
  await photoCheck('orloj', 'Staroměstský orloj');
}

async function ticket() {
  await ensureRunning();
  const m0 = (await state()).own;
  await key('KeyP');
  const phoneOpen = await ev(() => !document.getElementById('phone').classList.contains('hidden'));
  check('2. telefon se otevře klávesou P', phoneOpen);
  await page.click('#phone [data-a="tickets"]');
  await waitSim(0.2);
  const ticketRows = await page.$$eval('#phone button[data-a="buy"]', (bs) => bs.map((b) => `${b.dataset.v}:${b.textContent}`));
  log(`nabídka jízdenek: ${ticketRows.join(', ')}`);
  // 24h: vydrží celý výlet, jak radí nápověda kroku
  await page.click('#phone button[data-a="buy"][data-v="24h"]');
  await waitSim(0.2);
  await shot('02-phone-ticket');
  const phoneLabel = await ev(() => document.querySelector('#phone p')?.textContent ?? '');
  await key('KeyP');
  const t2 = await state();
  check('2. koupě jízdenky 24 h kliknutím: odečteno 140 Kč, jízdenka platí', m0 - t2.own === 140 && t2.valid && t2.tickets[0]?.kind === '24h', `${m0} → ${t2.own} Kč bez odměn výletu, ${JSON.stringify(t2.tickets)}, v telefonu „${phoneLabel}“`);
  check('2. telefon se zavře klávesou P', await ev(() => document.getElementById('phone').classList.contains('hidden') && !window.game.input.uiOpen));
}

async function royalRoute() {
  // body ulic z OSM (dlaždice public/data/world, x = východ, z = jih, m od Staroměstského náměstí)
  const CELETNA_E = [[33, 28], [60, 25], [62, 25], [91, 23], [111, 27], [126, 30], [147, 35], [162, 37], [175, 39], [188, 39], [219, 38], [233, 38], [283, 38], [303, 37], [318, 34], [328, 33], [354, 31], [373, 30], [382, 29], [425, 24], [440, 24], [448, 25], [455, 27], [466, 30], [469, 31], [482, 35], [486, 36], [500, 37]];
  const spawnPos = await state();
  // cesta na začátek Královské cesty: od orloje přes náměstí a Celetnou k Prašné bráně (průchod branou, OSM building_passage)
  await walkCheck([[spawnPos.x + 1, spawnPos.z], [-16, 52], [-6, 46], ...CELETNA_E], '3a. ze spawnu Celetnou k Prašné bráně');
  await shot('03-prasna');
  await photoCheck('prasna', 'Prašná brána');
  // Královská cesta: Prašná brána → Celetná → Staroměstské náměstí
  await walkCheck([...CELETNA_E].reverse().slice(1).concat([[-6, 46], [-16, 52]]), '3b. Prašná brána → Celetná → Staroměstské náměstí');
  await shot('03-square');
  await photoCheck('tyn', 'Týnský chrám');
  // Staroměstské náměstí → Malé náměstí → Karlova → Křižovnické náměstí
  const KARLOVA = [[-53, 73], [-84, 93], [-99, 104], [-106, 108], [-112, 110], [-137, 119], [-145, 125], [-148, 125], [-159, 125], [-162, 126], [-163, 128], [-168, 155], [-193, 155], [-201, 156], [-214, 159], [-229, 164], [-232, 165], [-240, 151], [-244, 152], [-265, 161], [-281, 165], [-295, 166], [-303, 166], [-311, 165], [-319, 163], [-325, 161], [-326, 155], [-337, 155], [-360, 153], [-365, 153], [-372, 153], [-384, 155], [-391, 157], [-399, 161], [-423, 167], [-430, 167], [-465, 166], [-482, 164], [-488, 162], [-495, 160], [-499, 159]];
  await walkCheck(KARLOVA, '3c. Staroměstské náměstí → Malé náměstí → Karlova → Křižovnické náměstí');
  await shot('03-karlova');
  await photoCheck('stm-vez', 'Staroměstská mostecká věž');
  // Staroměstskou mosteckou věží (průchod) na Karlův most a k Malostranské mostecké věži
  const BRIDGE = [[-506, 158], [-524, 153], [-534, 151], [-545, 149], [-556, 146], [-557, 146], [-639, 126], [-731, 109]];
  const w3d = await walkCheck(BRIDGE, '3d. Staroměstskou mosteckou věží na Karlův most');
  const deck = await ev(() => { const g = window.game, p = g.player.pos; return { y: p.y, water: g.terrain.isWater(p.x, p.z) ? g.terrain.waterLevelAt(p.x, p.z) : null }; });
  check('3d. hráč je na desce mostu (nad hladinou)', deck.water !== null && deck.y - deck.water > 8, `výška ${r1(deck.y)} m, hladina ${deck.water === null ? '–' : r1(deck.water)} m`);
  await shot('03-bridge');
  await photoCheck('karluv-most', 'Karlův most');
  await walkCheck([[-823, 93], [-866, 83], [-898, 73], [-971, 52], [-992, 44], [-1012, 37], [-1013, 36], [-1017, 35], [-1023, 33], [-1029, 31], [-1039, 30], [-1047, 28]], '3e. Karlův most → Malostranská mostecká věž');
  await waitSim(1.5);
  {
    const s = await state(), dx = s.x + 1033.8, dz = s.z - 21.41;
    check('3e. Výlet: krok „Karlův most“ splněný u Malostranské mostecké věže', s.trip.includes('bridge'), `${Math.round(Math.hypot(dx, dz))} m od věže, ${s.mode}, kroky ${s.trip.join(', ')}`);
  }
  await shot('03-malostranska');
  const ph3 = await state();
  check('3. fotopas: aspoň 2 památky s odměnou', ph3.photos.length >= 2, `${ph3.photos.length} fotek (${ph3.photos.join(', ')})`);
  void w3d;
}

async function tram() {
  // zastávka Malostranské náměstí ve směru Újezd: místo na nástupišti vpravo od koleje u čela soupravy
  const tramStop = await ev(() => {
    const g = window.game;
    const lines = g.transitSys.lines.filter((l) => l.route.mode === 'tram').map((l) => {
      const n = l.variant.stops.map((s) => s.name), i = n.indexOf('Malostranské náměstí'), j = n.indexOf('Újezd');
      return { l, i, j };
    }).filter((q) => q.i >= 0 && q.j > q.i);
    if (!lines.length) return null;
    const { l, i } = lines.find((q) => q.l.route.short === '22') ?? lines[0];
    const [x, z, h] = l.track.sample(l.stopS[i] - 10);
    return { x: x - Math.cos(h) * 3.2, z: z + Math.sin(h) * 3.2, lines: [...new Set(lines.map((q) => q.l.route.short))] };
  });
  check('4. zastávka Malostranské náměstí ve směru Újezd v datech', !!tramStop, tramStop ? `linky ${tramStop.lines.join(', ')}` : '');
  if (tramStop) {
    await walkCheck([[-1084, 20], [-1134, 6], [-1175, -7], [-1190, -11], [-1209, -21], [tramStop.x, tramStop.z]], '4a. Mostecká → zastávka Malostranské náměstí');
    await shot('04-stop');
    // Revizor je náhodný. Zafixujeme los jen uvnitř updateRide, nikoli náhodu celé scény.
    await ev(() => {
      const sys = window.game.transitSys, updateRide = sys.updateRide;
      sys.updateRide = function (...args) {
        const random = Math.random;
        Math.random = () => 0;
        try { return updateRide.apply(this, args); } finally { Math.random = random; }
      };
      window.__restoreInspector = () => { sys.updateRide = updateRide; };
    });
    const before = await state();
    const n0 = await noteCount();
    const arrival = await waitTransit({ kind: 'tram', from: 'Malostranské náměstí', to: 'Újezd' });
    if (!arrival.expired) await key('KeyE');
    const boarded = await ev(() => {
      const g = window.game, c = g.transitSys.riding;
      return c?.kind === 'tram' && c.line.variant.stops[c.stoppedAt]?.name === 'Malostranské náměstí'
        && { line: c.line.route.short, headsign: c.line.variant.headsign, mode: g.player.mode };
    });
    const waited = r1(arrival.waited);
    check('4b. nástup do tramvaje směr Újezd (E)', !!boarded && boarded.mode === 'transit', boarded ? `linka ${boarded.line} → ${boarded.headsign} po ${waited} s čekání` : `za ${waited} s nic, výzva „${await prompt()}“`);
    if (boarded) {
      await waitSim(4);
      await shot('04-tram');
      const off = await waitTransit({ to: 'Újezd' });
      if (off.prompt) await key('KeyE');
      const tr = await state();
      const notes = await notesSince(n0);
      const insp = await ev(() => window.game.transitSys.inspected);
      check('4c. výstup na Újezdě (E)', !!off.prompt && tr.mode === 'foot', off.prompt ? `výzva „${off.prompt ?? ''}“, hráč ${tr.mode} v [${Math.round(tr.x)}, ${Math.round(tr.z)}]` : 'zastávka Újezd nedosažena');
      const fine = notes.some((n) => n.includes('pokuta'));
      check('4d. revizor zkontroloval, s platnou jízdenkou bez pokuty', insp && !fine && before.own === tr.own && notes.some((n) => n.includes('jízdenka v pořádku')), `kontrola ${insp ? 'ano' : 'ne'}, peníze ${before.money} → ${tr.money} Kč, hlášky ${JSON.stringify(notes.filter((n) => /kontrol|Revizor|pokut/i.test(n)))}`);
    }
    await ev(() => { window.__restoreInspector(); delete window.__restoreInspector; });
  }
}

async function funicular() {
  const funi = await ev(() => {
    const g = window.game;
    const l = g.transitSys.lines.find((l) => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Újezd');
    if (!l) return null;
    return { stops: l.variant.stops.map((s) => s.name) };
  });
  check('5. lanovka Újezd → Petřín v datech', !!funi, funi ? funi.stops.join(' → ') : '');
  if (funi) {
    // z tramvajové zastávky ulicí Újezd a U Lanové dráhy k dolní stanici (poslední bod: nástupiště u vozu)
    const here = await state();
    await walkCheck([[here.x, here.z - 4], [-1209, 640], [-1212, 601], [-1212, 589], [-1211, 580], [-1207, 566], [-1205, 561], [-1206, 525], [-1214, 525], [-1218, 525], [-1243, 525], [-1268, 531], [-1283, 533.5]], '5a. Újezd → dolní stanice lanovky');
    await shot('05-funicular-station');
    const jump = await ev((first) => {
      const g = window.game;
      if (g.time.live || g.player.mode !== 'foot' || g.transitSys.riding || g.time.seconds >= first) {
        throw new Error('Posun na začátek provozu lze provést jen pěšky u lanovky před otevřením s ručními hodinami');
      }
      const skipped = first - g.time.seconds;
      g.time.advance(skipped);
      return skipped;
    }, opening);
    log(`začátek provozu lanovky podle GTFS, přeskočeno ${r1(jump)} s čekání`);
    const arrival = await waitTransit({ kind: 'funicular', from: 'Újezd', to: 'Petřín' });
    if (!arrival.expired) await key('KeyE');
    const boarded = await ev(() => {
      const c = window.game.transitSys.riding;
      return c?.kind === 'funicular' && c.line.variant.stops[c.stoppedAt]?.name === 'Újezd' && c.line.variant.headsign === 'Petřín';
    });
    const waited = r1(arrival.waited);
    check('5b. nástup do lanovky (E)', !!boarded, boarded ? `→ Petřín po ${waited} s čekání` : `za ${waited} s nic, výzva „${await prompt()}“`);
    if (boarded) {
      await waitSim(10);
      await shot('05-funicular');
      const off = await waitTransit({ to: 'Petřín' });
      if (off.prompt) await key('KeyE');
      const s5 = await state();
      check('5c. výstup na Petříně (E)', !!off.prompt && s5.mode === 'foot', off.prompt ? `výzva „${off.prompt ?? ''}“, hráč v [${Math.round(s5.x)}, ${Math.round(s5.z)}], výška ${r1(s5.y)} m` : 'stanice Petřín nedosažena');
      // horní stanice → Hladová zeď → křížová cesta → rozhledna
      const tower = landmarkTarget('petrin').pos;
      // Výstup ze stanice i průchod pod Hladovou zdí musí být průchozí bez teleportu.
      // Stanice je dutá hala s jedněmi dveřmi v severní stěně: po nástupišti nahoru za kolej, dveřmi ven. Přímo přes kolej to nejde.
      const [doorOut, doorIn] = await ev(([x, z]) => {
        const hall = window.game.transitSys.halls.find((h) => h.spec.portal === 'bottom'), door = hall.spec.doors[0], d = (door.a + door.b) / 2;
        const gap = (side) => { const [px, pz] = hall.world(side * 2.3, d); return Math.hypot(px - x, pz - z); }, side = gap(1) < gap(-1) ? 1 : -1;
        const out = [2.3 * side, 2.5 * door.side, 4.8 * door.side].map((u) => hall.world(u, d));
        return [out, [out[2], out[1], hall.world(2.3 * door.side, 1.3)]];
      }, [s5.x, s5.z]);
      await walkCheck([[s5.x, s5.z], ...doorOut, [-1762, 630], [-1771, 636]], '5d. výstup z horní stanice lanovky ven');
      await walkCheck([[-1762, 630], ...doorIn], '5d. z ulice dveřmi zpátky na nástupiště');
      await walkCheck([doorOut[1], doorOut[2], [-1762, 630], [-1771, 636]], '5d. znovu ven ze stanice');
      await walkCheck([[-1771, 636], [-1773, 626], [-1776, 613], [-1778, 602], [-1781, 588], [-1780, 585], [-1774, 574], [-1762, 556], [-1758, 550], [-1750, 544]], '5d. od horní stanice k Hladové zdi');
      await walkCheck([[-1747, 542], [-1739, 537]], '5d. průchod Hladovou zdí');
      await walkCheck([[-1739, 537], [-1773, 479], [-1782, 466], [-1788, 464], [-1793, 463], [-1808, 472], [-1836, 470], [-1844, 470]], '5d. křížovou cestou k rozhledně');
      await photoCheck('petrin', 'Petřínská rozhledna');
      // ke vchodu (výzva do 12 m od bodu rozhledny), co nejblíž, zastaví stěna
      await walk([[-1877, 467], [tower[0], tower[1]]], 'k rozhledně');
      await settle(0.5);
      let { day, seconds } = await ev(() => ({ day: window.game.time.today, seconds: window.game.time.seconds }));
      let towerWait = 0;
      while (!isOpenAt(petrinTowerHours(day), seconds / 3600) && towerWait < 2 * 86400) {
        seconds += 60;
        towerWait += 60;
        if (seconds >= 86400) {
          seconds -= 86400;
          day = addDays(day, 1);
        }
      }
      if (towerWait) await ev(wait => window.game.time.advance(wait), towerWait);
      if (towerWait) log(`pokladna rozhledny je při příchodu zavřená, ruční herní čas posunut o ${Math.round(towerWait / 60)} min do otevírací doby`);
      const pr = await prompt();
      const m5 = (await state()).money;
      await key('KeyE');
      await waitSim(1.5);
      const vp = await ev(() => ({ in: window.game.places.inViewpoint, y: window.game.camera.position.y, ground: window.game.terrain.heightAt(window.game.camera.position.x, window.game.camera.position.z) }));
      const m5b = (await state()).money;
      const petrinFee = PETRIN_TOWER_PRICE;
      check(`5e. výstup na rozhlednu (E, vstupné ${petrinFee} Kč)`, vp.in && m5 - m5b === petrinFee, `výzva „${pr}“, kamera ${r1(vp.y - vp.ground)} m nad terénem, ${m5} → ${m5b} Kč`);
      if (vp.in) {
        await ev(() => { window.game.rig.pitch = 0.1; });
        await waitSim(1);
        await shot('05-viewpoint');
        // Z vyhlídky platí delší dosah fotopasu: musí přibýt katedrála a její odměna.
        await photoCheck('vit', 'Katedrála sv. Víta z vyhlídky', 'vyhlidka');
        const prd = await prompt();
        await key('KeyE');
        await waitSim(1.5);
        const down = await state();
        check('5g. sestup z rozhledny (E)', down.mode === 'foot' && !(await ev(() => window.game.places.inViewpoint)), `výzva „${prd}“, hráč ${down.mode}`);
      }
    }
  }
}

async function pubAndTaxi() {
  await ensureRunning();
  const m6 = (await state()).money;
  await key('KeyP');
  await page.click('#phone [data-a="taxi"]');
  await waitSim(0.2);
  const fareText = await page.textContent('#phone button[data-a="ride"][data-v="orloj"]').catch(() => null);
  await shot('06-phone-taxi');
  if (fareText) {
    await page.click('#phone button[data-a="ride"][data-v="orloj"]');
    await page.waitForFunction(() => !window.game.fading, null, { timeout: 65_000 });
  }
  const taxiNotice = await page.locator('#hud-notify').innerText();
  await waitSim(2);
  await settle(1);
  const s6 = await state();
  const orloj = await ev(() => { const o = window.game.landmarks.orlojPos, p = window.game.player.pos, t = window.game.terrain; return { d: Math.hypot(p.x - o.x, p.z - o.z), above: p.y - t.heightAt(p.x, p.z) }; });
  const fare = Number((fareText ?? '').replace(/\D/g, ''));
  check('6a. taxi z telefonu na Staroměstské náměstí', !!fareText && m6 - s6.money === fare && orloj.d < 30, `tarif ${fareText ?? '–'}, ${m6} → ${s6.money} Kč, ${r1(orloj.d)} m od orloje, oznámení: ${taxiNotice || '–'}`);
  check('6a. po jízdě taxi stojí hráč na zemi (ne na střeše)', s6.mode === 'foot' && orloj.above < 1.5, `${r1(orloj.above)} m nad terénem`);
  // po jízdě jde hráč ovládat: 1 s klávesy W (skutečný vstup) ho posune
  const canWalk = async () => {
    const a = await state();
    await page.keyboard.down('KeyW'); await waitSim(1); await page.keyboard.up('KeyW'); await waitSim(0.3);
    const c = await state();
    return { moved: Math.hypot(c.x - a.x, c.z - a.z), uiOpen: await ev(() => window.game.input.uiOpen), back: [a.x, a.z] };
  };
  const cw = await canWalk();
  check('6a. po jízdě taxi jde hráč ovládat (W ho posune)', cw.moved > 1 && !cw.uiOpen, `posun ${r1(cw.moved)} m, input.uiOpen ${cw.uiOpen}`);
  if (cw.moved > 1) await walk([cw.back], 'zpět');
  else if (cw.uiOpen) {
    // obejití chyby jako hráč: telefon otevřít a zavřít (P, P) obnoví stav vstupu
    log('OBEJITÍ CHYBY: P, P (otevřít a zavřít telefon)');
    await key('KeyP'); await key('KeyP');
    const cw2 = await canWalk();
    log(`po P, P: posun ${r1(cw2.moved)} m, input.uiOpen ${cw2.uiOpen}`);
    if (cw2.moved > 1) await walk([cw2.back], 'zpět');
  }
  await shot('06-taxi-arrived');
  // Denní i noční varianta předchozí trasy pokračuje k výčepu během otevírací doby.
  await ev(() => { window.game.time.seconds = 12 * 3600; });
  // nejbližší hospoda (dveře z OSM POI), která má podle OSM v poledne otevřeno: první dosažitelné dveře
  const today = await ev(() => window.game.time.today);
  const pubs = (await ev(() => { const g = window.game, p = g.player.pos; return g.places.doors.filter((d) => d.type === 'pub').map((d) => ({ x: d.x, z: d.z, poi: d.poi, name: d.name, dist: Math.hypot(d.x - p.x, d.z - p.z) })).sort((a, c) => a.dist - c.dist); }))
    .filter((d) => groceryStatus(openings.get(d.poi), today, 12 * 3600, 'pub').status.open).slice(0, 6);
  let pub = null;
  for (const d of pubs) {
    const start = await state();
    // Od orloje po pěší ploše náměstí, pak podél průčelí k portálu.
    const via = d.poi === 1977821262 ? [[-23, 59], [-16, 60], [-12, 63]] : [];
    const w = await walk([...via, [d.x, d.z]], 'hospoda');
    // dveře leží 0,9 m před stěnou: stačí dojít na dosah výzvy (2,2 m)
    if (!w.stuck || (w.reached === via.length && w.stuck.d < 2)) {
      // Po ručních krocích HUD ještě nabízí vyhlídku u orloje. Počkej na skutečnou výzvu E.
      try {
        await page.locator('#hud-prompt.show').filter({ hasText: 'Vstoupit' }).waitFor({ timeout: 10000 * T });
        pub = d;
        break;
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
      }
    }
    log(`hospoda ${d.poi} z [${r1(start.x)}, ${r1(start.z)}] ke dveřím [${r1(d.x)}, ${r1(d.z)}]: ${w.stuck ? JSON.stringify(w.stuck) : 'bez výzvy ke vstupu'}`);
    // zpět na výchozí místo (ze slepé cesty)
    await walk([...via.slice(0, w.reached).reverse(), [start.x, start.z]], 'zpět');
  }
  check('6b. hospoda nablízku dosažitelná pěšky', !!pub, pub ? `${pub.name ?? 'hospoda'} ${Math.round(pub.dist)} m` : `zkoušeno ${pubs.length} dveří`);
  if (pub) {
    await key('KeyE');
    await page.waitForFunction(() => !!window.game.interiors.scene && !window.game.fading, null, { timeout: 15000 * T }).catch(() => {});
    await waitSim(0.5);
    const inside = await ev(() => ({ in: !!window.game.interiors.scene, spots: window.game.interiors.spots.map((s) => ({ x: s.x, z: s.z, label: typeof s.label === 'function' ? s.label() : s.label })) }));
    const bar = inside.spots.find((s) => s.label.includes('výčepu'));
    check('6c. vstup do hospody (E)', inside.in && !!bar, `místa ${JSON.stringify(inside.spots.map((s) => s.label))}`);
    if (bar) {
      await walk([[bar.x, bar.z]], 'výčep');
      await waitSim(0.3);
      const m6b = (await state()).own;
      await key('KeyE');
      const dlg = await ev(() => window.game.hud.dialogOpen);
      await shot('06-pub');
      await key('Digit1');
      const after = await state();
      const absorbing = await ev(() => window.game.alcohol.doses.length);
      check('6d. pivo u výčepu (E, volba 1): utracený výdělek', dlg && m6b - after.own === 65 && absorbing > 0, `${m6b} → ${after.own} Kč bez odměn výletu, vstřebávané dávky: ${absorbing}`);
      check('6d. alkoholické pivo nesplní krok občerstvení', !after.trip.includes('treat'), after.trip.join(', '));
      // efekt piva: kymácení při chůzi; bez vstupu má hráč stát (Player.update přičítá výkyv k ose A/D)
      const sway = await ev(async () => {
        const g = window.game, p = g.player.pos, a = [p.x, p.z];
        let max = 0;
        for (let i = 0; i < 6; i++) { await g.waitSim(0.5); max = Math.max(max, Math.hypot(p.x - a[0], p.z - a[1])); }
        return { max, speed: g.player.speed };
      });
      check('6d. po pivu stojí hráč bez vstupu na místě', sway.max < 0.5, `za 3 s bez kláves posun až ${r1(sway.max)} m`);
      // Alkoholický nákup úmyslně nedává odměnu Výletu (#331); k dokončení kroku kupujeme nealko pivo.
      await key('KeyE');
      const nonAlcDlg = await ev(() => window.game.hud.dialogOpen);
      await key('Digit2');
      const afterNonAlc = await state();
      check('6d. nákup nealkoholického piva splní krok občerstvení', nonAlcDlg && after.own - afterNonAlc.own === 55 && afterNonAlc.trip.includes('treat'), `${after.own} → ${afterNonAlc.own} Kč, kroky ${afterNonAlc.trip.join(', ')}`);
      const exit = inside.spots.find((s) => s.label.includes('Odejít') || s.label.includes('ven') || s.label.includes('Ven'));
      if (exit) await walk([[exit.x, exit.z]], 'východ');
      await waitSim(0.3);
      await key('KeyE');
      await page.waitForFunction(() => !window.game.interiors.scene && !window.game.fading, null, { timeout: 15000 * T }).catch(() => {});
      await waitSim(1);
      const outside = await state();
      check('6e. odchod z hospody ven ke dveřím', outside.mode === 'foot' && Math.hypot(outside.x - pub.x, outside.z - pub.z) < 4 && !(await ev(() => !!window.game.interiors.scene)), `${r1(Math.hypot(outside.x - pub.x, outside.z - pub.z))} m ode dveří`);
    }
  }
}

async function saveAndReload() {
  await ensureRunning();
  await settle(0.5);
  const savedAt0 = await ev((k) => JSON.parse(localStorage.getItem(k) ?? '{}').savedAt ?? '', SAVE_KEY);
  await page.waitForTimeout(1100);
  await key('KeyP');
  await page.click('#phone [data-a="save"]');
  // stav hned po kliknutí (opilý hráč se i bez vstupu posouvá, viz 6d)
  const atSave = await state();
  const sv = await ev((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), SAVE_KEY);
  await key('KeyP');
  check('7a. uložení z telefonu zapíše save', !!sv && sv.savedAt !== savedAt0 && Math.hypot(sv.pos[0] - atSave.x, sv.pos[1] - atSave.z) < 1 && sv.money === atSave.money && sv.photos.length === atSave.photos.length && JSON.stringify(sv.tickets) === JSON.stringify(atSave.tickets), sv ? `pozice [${r1(sv.pos[0])}, ${r1(sv.pos[1])}] (hráč ${r1(Math.hypot(sv.pos[0] - atSave.x, sv.pos[1] - atSave.z))} m od ní), ${sv.money} Kč, fotky ${sv.photos.length}, jízdenka ${JSON.stringify(sv.tickets)}` : 'save chybí');
  // reload: hra při beforeunload uloží znovu (Game.ts, autosave), pozice po načtení se tedy porovná se stavem těsně
  // před reloadem, peníze, fotky a jízdenka se save z telefonu
  const atUnload = await state();
  log(`posun mezi uložením z telefonu a reloadem ${r1(Math.hypot(atUnload.x - sv.pos[0], atUnload.z - sv.pos[1]))} m`);
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  const contText = (await page.textContent('#start-btn')).trim();
  check('7b. po reloadu tlačítko „Pokračovat“ a „Nový začátek“', contText === 'Pokračovat' && !!(await page.$('#new-btn')), `„${contText}“`);
  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  await hookNotes();
  await settle(1);
  await shot('07-continued');
  const loaded = await state();
  const dPos = Math.hypot(loaded.x - atUnload.x, loaded.z - atUnload.z);
  check('7c. pozice po načtení (do 2 m)', dPos < 2, `${r1(dPos)} m, [${r1(loaded.x)}, ${r1(loaded.z)}]`);
  check('7c. peníze po načtení', loaded.money === sv.money, `${sv.money} → ${loaded.money} Kč`);
  check('7c. fotky po načtení', loaded.photos.length === sv.photos.length && sv.photos.every((p) => loaded.photos.includes(p)), `${loaded.photos.length}/${sv.photos.length} (${loaded.photos.join(', ')})`);
  check('7c. jízdenka po načtení platí', JSON.stringify(loaded.tickets) === JSON.stringify(sv.tickets) && loaded.valid, `${JSON.stringify(loaded.tickets)}, ${loaded.ticketLabel}`);
  // po načtení hra zase běží ve skutečném pražském čase
  const prague = await ev(() => ({ game: window.game.time.seconds, live: window.game.time.live, real: new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Prague' }) }));
  const [ph, pm, ps] = prague.real.split(':').map(Number);
  check('7c. po načtení ukazují hodiny skutečný pražský čas', prague.live && Math.abs(prague.game - (ph * 3600 + pm * 60 + ps)) < 5, `hra ${r1(prague.game)} s, Praha ${prague.real}`);
  check('7d. Výlet po Praze v telefonu splněný celý (i po načtení)', loaded.trip.length === 8, loaded.trip.join(', '));
}

let opening;
async function restoreCheckpoint() {
  const started = performance.now();
  // addInitScript se spouští i po reloadu. Značka zabrání přepsání novějšího save.
  await page.addInitScript(({ save, key }) => {
    if (sessionStorage.getItem('golden-restored')) return;
    localStorage.setItem(key, JSON.stringify(save));
    sessionStorage.setItem('golden-restored', '1');
  }, { save: checkpoint.save, key: SAVE_KEY });
  await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await checkRenderer(page);
  if ((await page.textContent('#start-btn')).trim() !== 'Pokračovat') throw new Error('Příprava úseku nenačetla save');
  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  await ev(seconds => { window.game.time.seconds = seconds; }, checkpoint.seconds);
  opening = checkpoint.opening;
  await hookNotes();
  // první snímky po obnovení Mesa teprve připravuje a trvají i desítky sekund; mez settle má platit až pro běžící hru
  const restored = await ev(() => window.game.simTime);
  await page.waitForFunction((from) => window.game.simTime >= from + 0.15, restored, { timeout: 60000 * T });
  await settle(0.5);
  log(`příprava úseku ${section}: ${Math.round(performance.now() - started)} ms`);
}

async function writeCheckpoint(step) {
  const snapshot = await ev(key => {
    const g = window.game;
    if (g.player.mode !== 'foot' || !g.outdoors || !g.save()) throw new Error('Kontrolní uložení vyžaduje hráče venku pěšky');
    return { save: JSON.parse(localStorage.getItem(key)), seconds: g.time.seconds };
  }, SAVE_KEY);
  writeFileSync(checkpointPath(checkpointDir ?? out, step),
    JSON.stringify({ step, opening, ...snapshot }, null, 2) + '\n');
}

const steps = [
  ['nová hra', newGame],
  ['jízdenka v telefonu', ticket],
  ['Královská cesta pěšky', royalRoute],
  ['tramvaj na Újezd', tram],
  ['lanovka a Petřínská rozhledna', funicular],
  ['taxi zpět a hospoda', pubAndTaxi],
  ['uložení, reload, Pokračovat', saveAndReload]
];
try {
  if (checkpoint) await restoreCheckpoint();
  for (let step = firstStep; step <= lastStep; step++) {
    const [label, run] = steps[step - 1];
    const start = performance.now();
    try {
      await run();
    } finally {
      console.log(`ČAS ${step}. ${label}: ${Math.round(performance.now() - start)} ms`);
    }
    if (writeCheckpoints && (step === 3 || step === 5) && !fails.length && !errs.length) await writeCheckpoint(step);
  }
  check('8. bez chyb a varování v konzoli', errs.length === 0, errs.join(' | '));
  if (fails.length) {
    console.log('SELHALO:', fails.join(', '));
    process.exitCode = 1;
  }
} finally {
  await b.close();
}
