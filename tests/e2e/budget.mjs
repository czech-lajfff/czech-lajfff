// Rozpočet scény (kvalita medium, 1280 × 720): absolutní stropy draw callů a trojúhelníků hlavního i stínového
// průchodu podle tabulky „Společné stropy“ v docs/PLAN-F5.md (tests/e2e/sceneBudget.mjs). Měřené body:
//  - centrum ve dne (Staroměstské, Malostranské a Václavské nám.), noc a déšť (deštníky) na Staroměstském nám.,
//  - Silvestr (31. 12. 23:30, dav z src/attractions/NewYear.ts) na Staroměstském nám. a na Karlově mostě,
//  - Petřínské sady v létě (21. 6. ve 12 h, plná zeleň, kamera po 10°),
//  - průlet letadlem 150, 250 a 600 m nad centrem a 500 m nad okolím z jihozápadu s pohledem na Prahu.
// Datum je pevné už od načtení stránky (hodiny prohlížeče) a herní čas stojí (výsledek nezávisí na dni spuštění): body mimo Silvestr a Petřín berou 10. 12. 2026,
// tedy sezónu vánočních trhů a kluziště (nejvíc objektů v centru). Počty nezávisí na GPU, proto běží i v CI
// se SwiftShaderem. Na zemi se kamera otočí dokola po 30°, bere se maximum. Doba snímku se tu neměří
// (tests/dev/perf.mjs). Stínový průchod: renderer.info se nuluje až po něm, počítá se z rozdílu kolem
// renderer.shadowMap.render (stejně jako perf.mjs). Postavy (`game.people`, chodci C2a): trojúhelníky hlavního průchodu
// ≤ 45k mimo Silvestr, nejvýš 24 v LOD0 a při průletu žádná postava v LOD0 ani LOD1.
// Použití: GAME_URL=http://localhost:5173/ node tests/e2e/budget.mjs [--only=center,night,rain,newYear,flight,petrin] [--date=RRRR-MM-DD] [--service-vehicle=ambulance]
//          (prohlížeč a WebGL podle PW_BROWSER a PW_GL, tests/lib/browser.mjs; --json=soubor.json uloží naměřené hodnoty)
//          --ipr-d4=present|absent a --ipr-d5=present|absent ověří hřebeny u Staroměstského náměstí.
//          --roof-detail=low|medium|high přepne detail střech IPR za běhu (na nízkém se ipr-d5 nevyžaduje).
import { prepareBudget, waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { checkQuality } from '../lib/start-game.mjs';
import { installDrawLayers } from '../lib/draw-layers.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { atLimit, describeSamplers, describeUniforms, keepShaders, mostUniforms, overLimit, SAMPLER_LIMIT, samplerReport, UNIFORM_LIMIT } from '../lib/samplers.mjs';
import { writeFileSync } from 'node:fs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';
import { capsFor, checkScene, formatCheck } from './sceneBudget.mjs';
import { checkRenderer, describe, launchBrowser, soft, T } from '../lib/browser.mjs';
import { runInPage } from '../lib/sim-wait.mjs';

const url = new URL(process.env.GAME_URL ?? process.argv.find((a) => /^https?:/.test(a)) ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
// Rozpočet měří scenérii po běžném startu hry. Skutečné kliknutí ověřuje smoke.mjs.
url.searchParams.set('title', '0');
url.searchParams.set('mode', 'real-life');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
// Volitelný zátěžový průchod: u pozemních bodů řídíme stojící služební vůz se zapnutým majákem.
const service = arg('service-vehicle');
if (service !== undefined) {
  if (!['ambulance', 'police', 'fire', 'responseVan'].includes(service)) throw new Error('Neplatný služební vůz: ' + service);
  url.searchParams.set('vehicle', service);
}
// Ověř výběr před startem prohlížeče, aby překlep nemohl projít s nulou měření.
const pointsPerGroup = new Map([['center', 3], ['night', 1], ['rain', 1], ['newYear', 2], ['flight', 4], ['petrin', 1]]);
const only = arg('only')?.split(',') ?? [...pointsPerGroup.keys()];
if (only.some((group) => !pointsPerGroup.has(group)) || new Set(only).size !== only.length) {
  throw new Error('Neplatný výběr --only: ' + only.join(','));
}
const expectedPoints = only.reduce((total, group) => total + pointsPerGroup.get(group), 0);
// Aktivní zakázka jen v silvestrovských bodech; ostatní zůstávají srovnatelné s main.
const occupiedTaxi = process.argv.includes('--occupied-taxi');
if (occupiedTaxi && !only.includes('newYear')) throw new Error('--occupied-taxi vyžaduje bod newYear');
const want = (k) => only.includes(k);
/** detail střech IPR (#886, src/world/roofDetail.ts): jiná úroveň než střední z presetu medium */
const roofDetail = arg('roof-detail');
if (roofDetail !== undefined && !['low', 'medium', 'high'].includes(roofDetail)) throw new Error('Neplatný detail střech: ' + roofDetail);
const iprChecks = [
  { flag: 'ipr-d4', tile: '-1,0', state: arg('ipr-d4') },
  { flag: 'ipr-d5', tile: '-2,-1', state: arg('ipr-d5') ?? (want('center') && roofDetail !== 'low' ? 'present' : undefined) },
].filter(({ state }) => state !== undefined);
for (const { flag, state } of iprChecks) {
  if (!['present', 'absent'].includes(state) || !want('center')) {
    throw new Error(`--${flag} vyžaduje hodnotu present nebo absent a bod center.`);
  }
}
const breakdown = process.argv.includes('--breakdown');
/** pevné datum bodů mimo Silvestr (vánoční trhy na Staroměstském a Václavském nám., kluziště); --date=2026-06-15 pro
 *  letní obraz (zahrádky kaváren, olistění) */
const DAY = (arg('date') ?? '2026-12-10').split('-').map(Number);
const NEW_YEAR = [2026, 12, 31];
const OLD_TOWN = [50.08745, 14.42095];
const CENTER = [
  ['center:old-town', 'Staroměstské nám.', ...OLD_TOWN],
  ['center:lesser-town', 'Malostranské nám.', 50.08830, 14.40430], // dolní část náměstí (dřív bod uvnitř kostela sv. Mikuláše, #40)
  ['center:wenceslas', 'Václavské nám.', 50.08105, 14.42795],
];
const CHARLES_BRIDGE = [50.08648, 14.41135];
const FLIGHTS = [150, 250, 600];
/** cesta v sadech pod rozhlednou: v létě nejvíc trojúhelníků ze země (stromy kolem a město až k obzoru) */
const PETRIN = toLatLon(-1631, 445), SUMMER = [2026, 6, 21];

// PW_BROWSER=firefox|webkit: jiný engine (Firefox nemá WEBGL_multi_draw, BatchedMesh tam kreslí po instancích)
const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
// Měří se jen počty. Pohled i LOD vycházejí z rozměrů okna v CSS pixelech, softwarové WebGL proto kreslí do plochy
// 320 × 180: počty jsou stejné a snímek trvá zhruba polovinu (#1383).
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: soft ? 0.25 : 1 });
await fixClock(page, DAY);
await keepShaders(page);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
// pád stránky (se SwiftShaderem roste paměť prohlížeče na jednotky GB): bez ukončení by page.evaluate čekal donekonečna
page.on('crash', () => { console.log('✗ stránka spadla (nejspíš nedostatek paměti)'); process.exit(1); });
let failed = false;
const results = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
/** dílčí stropy postav (docs/PLAN-F5.md, Společné stropy): chodci ≤ 45k trojúhelníků, LOD0 ≤ 24, z průletu bez LOD0/1 */
const PEOPLE_TRIS = 45_000, PEOPLE_LOD0 = 24;
const peopleCheck = (kind, m) => {
  const errs = [];
  if (kind !== 'newYear' && m.peopleTris > PEOPLE_TRIS) errs.push(`postavy ${m.peopleTris} > ${PEOPLE_TRIS} trojúhelníků`);
  if (m.lod0 > PEOPLE_LOD0) errs.push(`LOD0 ${m.lod0} > ${PEOPLE_LOD0}`);
  if ((kind === 'flight' || kind === 'high') && m.lodNear > 0) errs.push(`z průletu ${m.lodNear} postav v LOD0/LOD1`);
  return { ok: errs.length === 0, msg: `postavy ${m.peopleTris} tr., LOD0 ${m.lod0}, LOD0+1 ${m.lodNear}${errs.length ? ' ✗ ' + errs.join(', ') : ''}` };
};
/** kontrola bodu proti stropům jeho druhu; `extra` = další podmínka (např. dav je postavený) */
const report = (id, kind, name, m, extra = null) => {
  const res = checkScene(m, capsFor(kind, id));
  const pc = peopleCheck(kind, m);
  const reserve = service && kind === 'newYear'
    ? { ok: m.tris <= 395_000, msg: `rezerva do 400 000: ${400_000 - m.tris} tr. (potřeba ≥ 5 000)` }
    : null;
  const notes = [extra, reserve].filter(Boolean);
  console.log(`  dlaždice do 600 m: [${m.tiles.join('; ')}]; volitelný IPR: ${JSON.stringify(m.ipr)}`);
  const ok = res.ok && pc.ok && notes.every((n) => n.ok);
  const conditions = { ...scene, service: service ?? null, occupiedTaxi: occupiedTaxi && kind === 'newYear',
    roofDetail: roofDetail ?? null, cameraViews: kind === 'flight' || kind === 'high' ? 1 : id === 'petrin:sady' ? 36 : 12 };
  results.push({ id, kind, name, ...m, ok, conditions, notes: notes.map((n) => n.msg) });
  console.log(`  podmínky bodu: ${JSON.stringify(conditions)}`);
  if (m.layers) console.log('  rozpad snímku s nejvíc draw cally: ' + JSON.stringify(m.layers));
  check(ok, `${name}: ${formatCheck(res)}; ${pc.msg}${notes.map((n) => `; ${n.msg}`).join('')}`);
};
const t0 = Date.now();

// počká `s` sekund simulovaného času (LOD, mlha a culling po teleportu). Čekání na hodiny nestačí: se SwiftShaderem
// dalo 3,2 s skutečného času jen ~0,2 s simulace (4 snímky) a na pomalém runneru CI ještě méně, takže se vzorek
// občas vzal před ustálením LOD (průlet 150 m: 406k místo ~355k trojúhelníků). Pojistka je SCENE_WAIT skutečného času.
const SCENE_WAIT = 240_000; // nejpomalejší stroje CI jsou 3–6× pomalejší; nedokončená scéna je vždy chyba, ne tichý vzorek
const settle = async (s, label) => {
  const end = await page.evaluate((s) => window.game.simTime + s, s);
  await page.waitForFunction((end) => window.game.simTime >= end, end, { timeout: SCENE_WAIT })
    .catch(error => { throw new Error(`${label}: simulace nedosáhla cílového času do ${SCENE_WAIT / 1000} s`, { cause: error }); });
};
/** nejdelší čekání na lidi u pultů na jednom bodu (ms); kontroluje se mezi snímky, jeden dlouhý snímek (první noční) ho může přetáhnout */
const STALLS_WAIT = 8000;
let stallsWaited = 0;
/**
 * Lidé u pultů vánočního trhu přibývají po snímcích. Vzorek se vezme, až se jejich počet 20 snímků nezmění, nejpozději po
 * `STALLS_WAIT`; počet je ve výpisu, aby bylo poznat měření neúplného náměstí.
 */
const settleStalls = async (label) => {
  const r = await page.evaluate((limit) => new Promise((done) => {
    const { peds } = window.game, from = performance.now();
    let last = peds.reserved, same = 0;
    const frame = () => {
      same = peds.reserved === last ? same + 1 : 0; last = peds.reserved;
      const ms = performance.now() - from;
      if (same >= 20 || ms >= limit) done({ n: last, ms, settled: same >= 20 }); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), STALLS_WAIT);
  stallsWaited += r.ms;
  console.log(`  ${label}: lidí u pultů ${r.n}, čekání ${(r.ms / 1000).toFixed(1)} s${r.settled ? '' : ' (počet se ještě měnil)'}`);
};
let scene;
/** datum, hodina a počasí; herní čas stojí */
const setScene = async (date, hour, weather) => {
  scene = { date: date.join('-'), hour, weather };
  await page.evaluate(({ date, hour, weather }) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force(weather, 48, true);
  }, { date, hour, weather });
};

const exitVehicle = () => {
  const m = window.game.vehicles, v = m.current;
  if (v) { v.vel.set(0, 0, 0); v.speed = 0; v.airborne = false; m.tryExit(); }
};

/** Hráč pěšky nebo ve stojícím služebním voze; počká na dlaždice a LOD okolí. */
const placeAt = async (lat, lon) => {
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(exitVehicle);
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.player.spawn(x, z, 0); g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z });
  await waitForBudgetTiles(page);
  // Služební vůz nejprve potvrď stavem majáku a pozemní scénu dokončením fronty lamp.
  if (service) {
    await page.evaluate(({ x, z, service }) => {
      const g = window.game, m = g.vehicles, v = m.vehicles.find(v => v.kind === service);
      if (!v) throw new Error('Chybí služební vůz: ' + service);
      v.pos.set(x, g.collision.groundAt(x, z, 1e4).y, z);
      m.enter(v);
      if (m.current !== v) throw new Error('Nepodařilo se nastoupit do služebního vozu');
      g.input.press('KeyJ');
    }, { x, z, service });
    await page.evaluate(() => import('/src/vehicles/beacons.ts').then((m) => { window.__playerBeacon = m.playerBeacon; }));
    await page.waitForFunction(() => window.game.vehicles.current?.beacons && window.__playerBeacon.value.w > 0, null, { timeout: 15_000 * T });
  }
  // Ve hře se lampy rozmisťují po krocích, v přetíženém snímku jen po jednom, a každá nová dlaždice přepočítá i sousední.
  // Na pomalém stroji CI to trvalo přes čtyři minuty. Rozpočet měří hotovou scénu, proto frontu dokončí najednou.
  await page.waitForFunction(() => {
    const { lamps } = window.game.city;
    lamps.pump(Infinity);
    return lamps.pending === 0;
  }, null, { timeout: SCENE_WAIT })
    .catch(async error => { throw new Error(`Fronta lamp se nedokončila do ${SCENE_WAIT / 1000} s, zbývá ${await page.evaluate(() => window.game.city.lamps.pending)}`, { cause: error }); });
  // značky, parkování, dav, LOD a mlha se dostavují ještě po načtení dlaždic
  await settle(1, 'Ustálení scény');
};

async function boardTaxi() {
  await runInPage(page, ({ id }) => {
    window.__pageJob.start(id);
    (async () => {
      try {
        const g = window.game;
        const graph = await g.roads.ready;
        if (!graph) throw Error('Chybí silniční graf');
        const p = g.player.pos, v = g.vehicles.vehicles.find(v => v.kind === 'taxi' && !v.queueOnly);
        const { LANDMARKS } = await import('/src/data/landmarks.ts');
        const pos = v.pos.clone(), heading = v.heading;
        window.__returnTaxi = () => {
          v.speed = 0; v.vel.set(0, 0, 0);
          g.vehicles.tryExit();
          v.pos.copy(pos); v.heading = heading;
        };
        v.pos.copy(p); v.heading = 0; v.speed = 0; v.vel.set(0, 0, 0);
        g.vehicles.enter(v);
        // Pevné stanoviště benchmarku, ale nástup a vznik pasažéra zajišťuje běžný adaptér taxi.
        g.taxi.accept({ pickup: { x: p.x + 2.5, z: p.z - .6 },
          stops: [{ x: p.x + 500, z: p.z, lm: LANDMARKS[0] }], metres: 800 }, v);
        window.__pageJob.ok(id, true);
      } catch (error) { window.__pageJob.fail(id, error); }
    })();
  }, undefined, 60_000 * T);
  await page.waitForFunction(() => {
    const g = window.game;
    return g.missions.current?.kind === 'taxi' && g.missions.current.step === 1 && g.taxi.customer?.state === 4;
  }, null, { timeout: 40_000 * T });
}

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.loadStats.bootMs > 0, null, { timeout: 300_000, polling: 100 });
  await page.waitForFunction(() => window.game.telemetry.frames.stats().frames > 5, null, { timeout: 30_000 * T });
  await checkQuality(page);
  if (roofDetail) {
    // Přepnutí za běhu: worker vymění dotčené dlaždice po dvou, počkat, až výměny ustanou.
    await page.evaluate((level) => { const g = window.game; g.setSettings({ ...g.settings, roofDetail: level }); }, roofDetail);
    await page.waitForFunction(() => {
      const w = window.game.world, n = w.stats.iprUpgrades, now = performance.now();
      const s = window.__roofWait ??= { n, at: now };
      if (s.n !== n || w.iprQueue.size || w.lodPending) { s.n = n; s.at = now; return false; }
      return now - s.at > 2000;
    }, null, { timeout: 120_000 * T, polling: 250 });
    console.log(`detail střech ${roofDetail}: ${await page.evaluate(() => window.game.world.stats.iprUpgrades)} výměn IPR`);
  }
  const sample = await prepareBudget(page);
  if (breakdown) {
    await page.evaluate(installDrawLayers);
    console.log('náhrada multi_draw:', await page.evaluate(() => window.game.multiDrawFallback.active));
  }
  await setScene(DAY, 12, 'clear');

  if (want('center')) {
    for (const [id, name, lat, lon] of CENTER) {
      await placeAt(lat, lon);
      if (id === 'center:old-town') await settleStalls(name);
      const far = await page.evaluate(() => window.game.roads.nightTraffic.points.visible);
      const m = await sample(12);
      report(id, 'center', name, m, { ok: !far, msg: far ? 'vzdálený provoz ve dne viditelný ✗' : 'vzdálený provoz ve dne skrytý' });
      if (id === 'center:old-town') for (const { flag, tile, state } of iprChecks) {
        const { lod, near } = m.ipr.roofs[tile];
        const expected = state === 'present';
        check(m.tiles.includes(tile) && near === expected && lod === expected, `${flag} (${state}): LOD0 ${near}, LOD1 ${lod}`);
      }
    }
  }
  // noc a déšť na Staroměstském nám.: stejné místo, mění se jen čas a počasí
  if (want('night') || want('rain')) await placeAt(...OLD_TOWN);
  if (want('night')) {
    await setScene(DAY, 22, 'clear');
    // vzdálený provoz v noci (F5 A4): výšky úseků se dopočítávají po snímcích po načtení grafu; noc z oblohy dostane
    // o snímek později (sky.update běží po roads.update) a se SwiftShaderem v CI trvá snímek i několik sekund
    await page.waitForFunction(() => { const n = window.game.roads.nightTraffic; return n.ready && n.points.visible && n.perf.selected > 0; }, null, { timeout: 60_000 * T });
    const far = await page.evaluate(() => { const n = window.game.roads.nightTraffic; return { on: n.points.visible, sel: n.perf.selected }; });
    await settleStalls('Noc');
    report('night:old-town', 'night', 'Noc, Staroměstské nám. (22:00)', await sample(12), { ok: far.on && far.sel > 0, msg: `vzdálený provoz ${far.on ? `${far.sel} vrcholů` : 'skrytý ✗'}` });
  }
  if (want('rain')) {
    await setScene(DAY, 12, 'rain');
    // deštníky se ukážou, jakmile chodci dostanou déšť od CityLife (do snímku)
    await page.waitForFunction(() => (window.game.city.peds.view?.umbrellas?.count ?? 0) > 0, null, { timeout: 30_000 * T });
    const umbrellas = await page.evaluate(() => window.game.city.peds.view?.umbrellas?.count ?? -1);
    await settleStalls('Déšť');
    report('rain:old-town', 'rain', 'Déšť, Staroměstské nám. (poledne)', await sample(12), { ok: umbrellas > 0, msg: `deštníků ${umbrellas}` });
  }
  if (want('newYear')) {
    await setScene(NEW_YEAR, 23.5, 'clear');
    for (const [id, name, lat, lon] of [['newYear:old-town', 'Silvestr, Staroměstské nám. (23:30)', ...OLD_TOWN], ['newYear:charles-bridge', 'Silvestr, Karlův most (23:30)', ...CHARLES_BRIDGE]]) {
      await placeAt(lat, lon);
      // dav se peče po kouscích v každém snímku (BAKE_MS), se SwiftShaderem v CI při 3–8 FPS i přes dvě minuty
      await page.waitForFunction(() => window.game.attractions.newYear.crowdsBuilt, null, { timeout: 75_000 * T });
      if (id === 'newYear:old-town') await settleStalls('Silvestr');
      if (occupiedTaxi) await boardTaxi();
      const m = await sample(12);
      const reserve = capsFor('newYear', id).tris - m.tris;
      const seated = occupiedTaxi && await page.evaluate(() => {
        const g = window.game, seated = g.missions.current?.kind === 'taxi' && g.taxi.customer?.state === 4;
        window.__returnTaxi();
        return seated;
      });
      report(id, 'newYear', name, m, { ok: !occupiedTaxi || (seated && reserve >= 5000),
        msg: 'dav postavený'
          + (occupiedTaxi ? `; ${seated ? 'obsazené taxi' : 'cestující chybí'}, rezerva ${reserve} troj.` : '') });
    }
    await setScene(DAY, 12, 'clear');
  }

  // před průlety: z letadla ve vzduchu se vystoupit nedá a měřil by se dál pohled z něj
  if (want('petrin')) {
    await setScene(SUMMER, 12, 'clear');
    await placeAt(...PETRIN);
    const m = await sample(36);
    const off = await page.evaluate(([x, z]) => { const g = window.game, c = g.camera.position; return Math.hypot(c.x - x, c.z - z); }, toLocal(...PETRIN));
    report('petrin:sady', 'center', 'Petřín v létě', m, { ok: off < 30, msg: `kamera ${off.toFixed(0)} m od bodu` });
    await setScene(DAY, 12, 'clear');
  }

  if (want('flight')) {
    if (service) await page.evaluate(exitVehicle);
    for (const alt of FLIGHTS) {
      const [x, z] = toLocal(50.0975, 14.42);
      await page.evaluate(({ x, z, alt }) => {
        const g = window.game;
        const v = g.vehicles.current ?? g.vehicles.vehicles.find((v) => v.kind === 'plane');
        if (!g.vehicles.current) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
        v.heading = 0; v.pos.set(x, alt, z); v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
        v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0; g.rig.target.copy(v.pos); g.rig.snap();
      }, { x, z, alt });
      // letadlo se nehýbe (simulace by ho za pomalého softwarového WebGL odnesla); jen LOD, mlha a culling
      await page.evaluate(() => { const v = window.game.vehicles.current; window.__hold = setInterval(() => { v.vel.set(0, 0, 0); }, 0); });
      await settle(1.5, `Průlet ${alt} m`);
      const r = await sample(1);
      await page.evaluate(() => clearInterval(window.__hold));
      report(`flight:${alt}`, alt < 600 ? 'flight' : 'high', `Průlet ${alt} m`, r);
    }
    // nad okolím z jihozápadu (Hostivice, Řepy) k jihovýchodu: zástavba okolí + bloky města v pohledu na Prahu
    await page.evaluate(() => {
      const g = window.game, a = g.airport.airport, h = Math.PI * 0.75;
      const v = g.vehicles.current ?? g.vehicles.vehicles.find((v) => v.kind === 'plane');
      if (!g.vehicles.current) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
      const x = a.arrival.x + 2000, z = a.arrival.z + 5500, y = g.collision.groundAt(x, z, 1e4).y + 500;
      v.pos.set(x, y, z); v.heading = h; v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, h);
      v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0; g.rig.target.copy(v.pos); g.rig.snap();
      const p = v.pos.clone(); window.__hold = setInterval(() => { v.pos.copy(p); v.vel.set(0, 0, 0); }, 0);
    });
    await page.waitForFunction(() => window.game.airport.buildings?.state === 'ready', null, { timeout: 60_000 * T });
    await settle(1.5, 'Průlet nad okolím');
    const r = await sample(1);
    const st = await page.evaluate(() => { clearInterval(window.__hold); return window.game.airport.buildings?.state; });
    report('flight:region', 'high', 'Průlet nad okolím (JZ)', r, { ok: st === 'ready', msg: `zástavba okolí ${st}` });
  }
  // běžná karta dovolí jen 16 textur na shader, softwarové WebGL 32; Ultra prochází tests/dev/samplers.mjs
  const { limits, programs } = await samplerReport(page), over = overLimit(programs);
  check(!over.length, `textury v shaderech (mez prohlížeče ${limits.fragment}, naše ${SAMPLER_LIMIT}): nejvíc ${describeSamplers(programs[0])}${over.map((p) => '\n  přes mez nebo nesestavený: ' + describeSamplers(p)).join('')}`);
  console.log(`uniformy (mez prohlížeče ${limits.fragmentUniforms}/${limits.vertexUniforms}, WebGL 2 zaručuje ${UNIFORM_LIMIT}):\n  ${mostUniforms(programs).map(describeUniforms).join('\n  ')}`);
  for (const p of atLimit(programs)) console.log(`⚠ varování, přesně na mezi ${SAMPLER_LIMIT}: ${describeSamplers(p)}`);
} catch (e) {
  check(false, 'výjimka: ' + e.message);
}
check(results.length === expectedPoints, `změřeno ${results.length}/${expectedPoints} bodů`);
check(errors.length === 0, errors.length ? 'chyby v konzoli:\n  ' + errors.slice(0, 20).join('\n  ') : 'bez chyb v konzoli');
if (stallsWaited) console.log(`čekání na lidi u pultů celkem ${(stallsWaited / 1000).toFixed(1)} s`);
console.log(`doba běhu ${((Date.now() - t0) / 1000).toFixed(0)} s`);
const json = arg('json');
if (json) writeFileSync(json, JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed ? 1 : 0);
