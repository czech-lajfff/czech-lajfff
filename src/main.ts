import { reloadPage } from './core/reloadPage';
import type { TransitData } from './data/types';
import { loadRiver } from './world/riverLoad';
import { dataPath as data } from './data/dataPath';
import { mergeTransitData } from './transit/transitData';
import { FORMAT_VERSION, decodeBase, decodeTerrain, unpackTerrain, unpackWorld } from './data/worldCodec.mjs';
import { iprDigest } from './data/iprDigest';
import { fitStartTerrain } from './world/startTerrain';
import { levelStreetGround } from './world/streetLevels';
import { peekMobileReturn, takeMobileReturn } from './core/mobileReturn';
import type { Game } from './core/Game';
import { finishStart } from './core/finishStart';
import { loadStartupModules } from './core/startupModules';
import { loadStart, startModule } from './core/startLoad';
import { startProgress } from './core/startProgress';
import { MapDownloadError, mapDownloadFailed, startErrorText } from './core/startError';
import { networkFailure, retryPlan } from './core/startRetry';
import { startFetchBuffer, startFetchJson, startManifest, startSupplements } from './core/startResources';
import { showMobileRecovery } from './ui/mobileRecovery';
import { WorldStream } from './world/WorldStream';
import { requestRoofHeights } from './world/roofHeights';
import { toLocal } from './geo/proj';
import { decodeUnlitPaths } from './city/unlitPaths';
import { crowdSpots as makeCrowdSpots } from './city/crowdPlaces';
import { parkingStops } from './vehicles/stopParking';
import { loadSettings } from './settings/Settings';
import { safeStorage } from './settings/device';
import { markWeatherNotice, weatherNoticeSeen } from './city/weatherNotice';
import { t, setLanguage, requestLanguage, getLanguage, ensureLanguage, applyI18n, onLanguageChange, type Lang } from './i18n';
import { detectLanguage, parseLangParam } from './i18n/core';

import { checkSlot, onSaveCleared, playUnsaved } from './save/saveGuard';
import { savedDateText, savedMoment } from './save/saveTime';
import { saveRecovery } from './save/saveGuardUi';
import { showTitle } from './ui/TitleScreen';
import { bindPausedTitle } from './ui/PausedTitle';
import { TramClearance } from './transit/tramClearance';
import { titleFlightAllowed } from './ui/titleTransition';
import { aliasMode, sessionMode, resolveMode, titleEntry } from './core/gameMode';
import { installKeyboardNavigation } from './ui/a11y';
import { chooseQuality } from './ui/QualityChoice';
import { deferUltra } from './core/slowNetwork';
import { endedRuns } from './settings/startRuns';
import { ultraMode } from './render/ultraMode';
import { watchErrors } from './core/diagnostics';
import { ask, trail } from './core/trail';
import { getBrowserSupport, showBrowserSupport } from './ui/browserSupportNotice';

declare global {
  interface Window {
    game: Game;
  }
}

watchErrors();
/** odkaz ?benchmark=1: po načtení se rovnou spustí průlet */
document.dispatchEvent(new Event('simulation-entry-started'));

const params = new URLSearchParams(location.search);
const benchmark = params.has('benchmark');
installKeyboardNavigation();
const loading = document.getElementById('loading')!;
const fill = document.getElementById('loading-fill')!;
const progress = document.getElementById('loading-bar')!;
const percent = document.getElementById('loading-percent')!;
const announcement = document.getElementById('loading-announcement')!;
const text = document.getElementById('loading-text')!;
const btn = document.getElementById('start-btn') as HTMLButtonElement;
const retryBtn = document.getElementById('retry-btn') as HTMLButtonElement;
/** zpráva se drží jako funkce, aby se po přepnutí jazyka dala přeložit znovu */
let lastMsg: () => string = () => t('ui.loading');
let lastAnnouncement = lastMsg;
let darknessStep = 0;
let mapFailure: MapDownloadError | undefined;
function writeLoadingText(label: string): void {
  text.textContent = label;
  if (mapFailure) {
    const detail = document.createElement('small');
    detail.textContent = startErrorText(mapFailure.cause);
    text.append(document.createElement('br'), detail);
  }
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const showPercent = (amount: number) => { percent.textContent = t('ui.load.percent', { amount }); };
const setP = startProgress((p, msg, announce, working) => {
  lastMsg = msg;
  lastAnnouncement = announce;
  progress.classList.toggle('busy', working);
  const phase = announce();
  if (announcement.textContent !== phase) announcement.textContent = phase;
  const label = msg();
  if (gameRef && p > 0) gameRef.loadingStep = p < 1 ? label : null;
  if (p > 0 && p < 1) trail.add('load', label);
  const width = `${(p * 100).toFixed(2)}%`;
  fill.style.width = width;
  const step = Math.round(p * 10);
  if (darknessStep !== step) {
    darknessStep = step;
    loading.style.setProperty('--loading-darkness', String((10 - step) * 0.045));
  }
  const amount = String(Math.floor(p * 100));
  if (progress.getAttribute('aria-valuenow') !== amount) {
    showPercent(Number(amount));
    progress.setAttribute('aria-valuenow', amount);
  }
  if (text.textContent !== label || mapFailure) writeLoadingText(label);
}, () => reducedMotion.matches);

// jazyk ještě před načtením hry: uložené nastavení, jinak jazyk prohlížeče; ?lang= jen pro ladění
const browserLang = detectLanguage(typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []);
setLanguage(parseLangParam(location.search) ?? loadSettings(safeStorage(), 'high', null, browserLang).language);
applyI18n(document);
/** hra po vytvoření (přepínač jazyka na úvodní obrazovce ukládá do jejího nastavení) */
let gameRef: Game | null = null;
let pickedLanguage = false;
const languageButtons = (root: ParentNode) => root.querySelectorAll<HTMLButtonElement>('#lang-switch [data-lang]');
const markLang = (root: ParentNode) => languageButtons(root).forEach(b => {
  const active = b.dataset.lang === getLanguage();
  b.classList.toggle('on', active);
  b.setAttribute('aria-pressed', String(active));
});
const bindLanguage = (root: ParentNode) => {
  languageButtons(root).forEach(b => {
    b.onclick = () => {
      void requestLanguage(b.dataset.lang as Lang, () => {
        if (!gameRef) pickedLanguage = true;
      });
    };
  });
  markLang(root);
};
bindLanguage(document);
showPercent(0);
onLanguageChange.push(() => {
  markLang(document);
  if (!text.isConnected) return;
  writeLoadingText(lastMsg());
  announcement.textContent = lastAnnouncement();
  showPercent(Number(progress.getAttribute('aria-valuenow')));
});

const ensureStartLanguage = (lang: Lang) => loadStart(() => t('ui.load.file.language'), () => ensureLanguage(lang));

/** Po chybě načítání nabídne nový pokus; obnovení stránky zachová adresu, tedy i režim. */
function offerReload(): void {
  if (!text.isConnected) return;
  btn.classList.add('hidden');
  retryBtn.classList.remove('hidden');
  retryBtn.focus();
}
retryBtn.onclick = () => retryStart();

/** poslední chyba startu, dokud nabízíme nový pokus */
let failure: { error: unknown; network: boolean } | undefined;
function retryStart(): void {
  // reloadPage neodmítá (chybu vrací jako false) a tlačítko zůstává pro další pokus, proto jen void.
  if (!failure) { void reloadPage(); return; }
  const { error } = failure;
  const plan = retryPlan(error, !!gameRef, navigator.onLine !== false);
  if (plan === 'wait') { setP(0, () => t('ui.load.offline', { phase: startErrorText(error) })); return; }
  failure = undefined;
  if (plan === 'reload') { void reloadPage(); return; }
  mapFailure = undefined;
  retryBtn.classList.add('hidden');
  void boot();
}
// Vrátila se síť: start po síťové chybě se rozjede sám.
addEventListener('online', () => { if (failure?.network) retryStart(); });

function startFailed(error: unknown): void {
  failure = { error, network: networkFailure(error, navigator.onLine !== false) };
  text.hidden = false;
  loading.classList.add('title-show-status');
  console.error(error);
  document.getElementById('loading')?.classList.remove('hidden', 'title-flight', 'title-live', 'title-direct');
  document.getElementById('new-btn')?.remove();
  mapFailure = error instanceof MapDownloadError ? error : undefined;
  setP(0, () => startErrorText(error));
  offerReload();
}

/** Přímý start bez panoramatu nepustí obrázek přes první skutečný snímek. */
function leaveLoading(): void {
  if (loading.matches('.title-live, .hidden')) {
    loading.remove();
    return;
  }
  loading.inert = true;
  loading.classList.add('loading-exit');
  const observer = new MutationObserver(finish);
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  finish();

  function finish() {
    if (document.body.classList.contains('awaiting-frame')) return;
    observer.disconnect();
    if (reducedMotion.matches) {
      loading.remove();
      return;
    }
    const timer = setTimeout(() => loading.remove(), 600);
    loading.addEventListener('transitionend', event => {
      if (event.target !== loading || event.propertyName !== 'opacity') return;
      clearTimeout(timer);
      loading.remove();
    });
  }
}

async function boot() {
  try {
    const canvas = document.createElement('canvas');
    let context: WebGL2RenderingContext | null = null;
    // Tentýž kontext převezme renderer hry. Na Firefoxu by ztráta pomocného kontextu vyvolala varování.
    // alpha: false: stromy s alphaToCoverage by jinak nechaly v plátně alfu pod 1 a v uložených fotkách by zbělaly
    try { context = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' }); }
    catch { /* nedostupný kontext */ }
    // při novém pokusu na téže stránce už upozornění stojí
    if (document.getElementById('browser-support')?.hidden !== false) showBrowserSupport(getBrowserSupport(context));
    if (!context) return;
    const t0 = performance.now();
    setP(0.02, () => t('ui.load.download'));
    // malé soubory pro start; dlaždice světa se pak streamují podle pozice hráče
    const manifest = await startManifest(data, () => t('ui.load.file.index'), () => setP(0.02, () => t('ui.dataVersionRetry'))).catch(mapDownloadFailed);
    if (manifest.version !== FORMAT_VERSION) {
      setP(0, () => t('ui.dataVersion', { found: String(manifest.version ?? '?'), expected: FORMAT_VERSION }));
      offerReload();
      return;
    }
    // Kóty střech (#1419) nejsou pro start nutné: svět na ně čeká jen omezenou dobu, pak platí výšky z OSM.
    const roofHeights = requestRoofHeights(data);
    const required = Promise.all([
      startFetchBuffer(`${data}terrain.bin`, () => t('ui.load.file.terrain')).catch(mapDownloadFailed),
      startFetchBuffer(`${data}world/base.bin`, () => t('ui.load.file.base')).catch(mapDownloadFailed),
      startFetchJson<TransitData>(`${data}transit.json`, () => t('ui.load.file.transit')).catch(mapDownloadFailed),
      // úseky hladiny Vltavy mezi jezy (#31); při 404 nebo vadném souboru jedna hladina v y = 0
      loadRiver(`${data}river.json`, `${data}river-levels.json`, () => t('ui.load.file.river')).catch(mapDownloadFailed),
      startModule('Game', () => t('ui.load.file.game'), () => import('./core/Game'), '/src/core/Game.ts'),
      loadStartupModules(),
      startModule('ipr3dBridge', () => t('ui.load.file.iprBridge'), () => import('./data/ipr3dBridge'), '/src/data/ipr3dBridge.ts'),
      ensureStartLanguage(getLanguage()),
    ]);
    // doplňky: OSM k MHD, přívozy a parkové cesty bez osvětlení (bez nich by lampy stály i podél nich)
    const [[terrainBuf, rawBaseBuf, transitBase, river, { Game, SPAWN, libraryPlace, startHeading, startPitch }, modules, { loadHlavkuvIpr }], [transitOsm, transitFerries, unlit]] =
      await Promise.all([required,
        startSupplements([`${data}transit-osm.json`, `${data}transit-ferries.json`, `${data}unlit-paths.json`], required)]);
    await ensureStartLanguage(getLanguage());
    setP(0.1, () => t('ui.load.build'));
    const [rawTerrain, baseU8] = await Promise.all([unpackTerrain(terrainBuf), unpackWorld(rawBaseBuf)]);
    const baseBuf = baseU8.buffer;
    const terrain = decodeTerrain(rawTerrain);
    const base = decodeBase(baseBuf);
    const quays = fitStartTerrain(terrain, base);
    const terrainSha = await iprDigest(rawTerrain).catch(() => null);
    levelStreetGround(terrain);
    const hlavkuv = await loadHlavkuvIpr(data, terrain.waterLevelAsl, terrainSha, baseBuf);
    const transit = mergeTransitData(transitBase, transitOsm, transitFerries);
    const tramShapes = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape));
    const world = new WorldStream(manifest, base, baseBuf, terrain, data, terrainSha, river,
      makeCrowdSpots(transit.metroStations, transit.routes), roofHeights, tramShapes, parkingStops(transit.routes));
    world.tramClear = new TramClearance(tramShapes);
    world.unlitPaths = decodeUnlitPaths(unlit);
    const launch = resolveMode(location.search);
    const heroTrial = (aliasMode(location.search) ?? launch)?.rules.heroTrial ?? false;
    const gameMode = launch?.id === 'sports' || launch?.id === 'free-camera' || launch?.id === 'bird-view'
      || launch?.id === 'ride' ? launch.id : 'real-life';
    // Pomalé připojení: nejdřív základ, data Ultra až po něm.
    if (deferUltra(location.search, performance.getEntriesByType('resource') as PerformanceResourceTiming[])) ultraMode.hold();
    const ended = await endedRuns(safeStorage());
    const game = new Game(modules, world, terrain, quays, transit, document.getElementById('app')!, { canvas, context }, browserLang, river, hlavkuv,
      gameMode, heroTrial, ended);
    window.game = game;
    gameRef = game;
    // Prototyp společné procházky (#1226): bez ?spolu= se nic z něj nestáhne. Musí být hotový před startem, protože vypíná ukládání.
    const together = params.has('spolu');
    if (together) (await import('./multiplayer/client')).walkTogether(game);
    if (!heroTrial) bindPausedTitle(game, document.getElementById('loading')!, bindLanguage);
    if (pickedLanguage) game.setSettings(game.settings);
    onSaveCleared.push(ok => game.hud.notify(t(ok ? 'ui.deleteDone' : 'ui.deleteFailed'), ok ? 'info' : 'bad', 8000));
    // Pérákův prototyp je dočasná ukázka: běžný slot se ani nenačte, natož aby se přepsal.
    let save = heroTrial ? null : Game.loadSave();
    game.missions.ratings = save?.jobs.ratings ?? {};
    if (save) save = await game.prepareReturn(save, () => setP(0.1, () => t('auto.working')));
    let regionUnavailable = false;
    if (save && !game.airport.inCity(...save.pos)) {
      setP(0.1, () => t('air.loading'));
      if (!await game.airport.prepareArrival()) {
        // Hru lze spustit i bez dat okolí; zahodí se jen poloha a údaje vázané na ni.
        regionUnavailable = true;
        save = { ...save, pos: toLocal(SPAWN.lat, SPAWN.lon), heading: SPAWN.heading, height: undefined };
      }
    }
    const linkedPlace = !benchmark && !heroTrial && !together && (!launch || launch.id === 'real-life') && params.has('place')
      ? libraryPlace(params) : undefined;
    const clearPlace = linkedPlace ? () => {
      const address = new URL(location.href);
      address.searchParams.delete('place');
      history.replaceState(history.state, '', address);
    } : undefined;
    const linkedSlot = linkedPlace ? checkSlot() : null;
    let linkedStart = !save && !linkedSlot?.problem && linkedSlot?.raw === null && linkedSlot.courier === null ? linkedPlace : undefined;
    const [sx, sz] = save?.pos ?? (linkedStart ? [linkedStart.x, linkedStart.z] : toLocal(SPAWN.lat, SPAWN.lon));
    const normalEntry = titleEntry(location.search, navigator.webdriver);
    const discarded = (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
    const mode = sessionMode(location.search);
    // Značku spotřebujeme až po úspěšném načtení a opětovné kontrole slotu.
    const restoring = game.touch && save && peekMobileReturn(checkSlot(), mode, discarded);
    const panorama = !restoring && normalEntry === 'title';
    await game.preload(sx, sz, (p, msg) => setP(0.1 + 0.9 * p, msg), panorama);
    if (linkedStart) {
      const { x, z } = linkedStart;
      const tiles = game.world.measurementStatus(x, z, 2);
      const ground = game.collision.groundAt(x, z);
      if (!tiles.tiles.length || tiles.missing.length || tiles.placeholders.length || ground.water || ground.bridge ||
          game.collision.soffitAt(x, z, ground.y) !== undefined || game.collision.inside(x, z, ground.y + 0.5) ||
          game.collision.resolve(x, z, 0.35, ground.y, 1.8).hit) {
        linkedStart = undefined;
        const [x0, z0] = toLocal(SPAWN.lat, SPAWN.lon);
        await game.preload(x0, z0, (p, msg) => setP(0.1 + 0.9 * p, msg), panorama);
      }
    }
    game.loadStats.bootMs = performance.now() - t0;
    // na úvodní obrazovce už linka stojí; kdo klepne hned, má přednost a stahuje se až po prvních krocích
    setTimeout(() => { if (!game.started) ultraMode.release(); }, 3000);
    const slot = heroTrial ? null : checkSlot();
    const problem = slot?.problem ?? null;
    setP(1, () => {
      if (problem) return t(`ui.saveProblem.${problem}`);
      const moment = savedMoment(save);
      return moment === null ? t('ui.load.done') : t('ui.load.saved', { date: savedDateText(moment) });
    });
    // „Hotovo“ nepřináší v nové hře další informaci; u uložené hry a chyby zůstává datum či varování viditelné.
    if (!save && !problem) text.hidden = true;
    const restore = game.touch && slot && takeMobileReturn(slot, mode, discarded);
    const entry = restoring && restore ? 'direct' : normalEntry;
    // Oznámení o Open-Meteo předchází první dotaz: napoprvé dotazy čekají na spuštění, kdo je zná, má počasí už v nabídce.
    const store = safeStorage(), weatherNote = document.getElementById('weather-note')!;
    const announcesWeather = () => !weatherNoticeSeen(store) && game.city.realWeather;
    const showWeatherNote = () => { weatherNote.hidden = !announcesWeather(); };
    weatherNote.dataset.i18n = 'ui.weatherNotice';
    weatherNote.textContent = t('ui.weatherNotice');
    showWeatherNote();
    game.settingsChanged.push(showWeatherNote);
    if (weatherNoticeSeen(store)) game.city.allowWeatherRequests();
    const releaseWeather = () => {
      const first = announcesWeather();
      if (first) markWeatherNotice(store);
      // přímý odkaz do režimu nabídku přeskočí: oznámení je až v simulaci a dotaz počká, aby se dal ještě vypnout
      if (first && entry === 'direct') {
        game.hud.notify(t('ui.weatherNotice'), 'info', 12_000);
        setTimeout(() => game.city.allowWeatherRequests(), 12_000);
      } else game.city.allowWeatherRequests();
    };
    const flight = game.askQuality ? await chooseQuality(game) : benchmark;
    /** dialog volby po „Vyzkoušet“ kryje start, dokud se neukáže průlet */
    const dropChoice = (): void => {
      document.getElementById('quality-choice')?.remove();
      // průlet, který se nespustil, HUD zase ukáže; spuštěný si ho uklidí sám
      if (!game.director) document.body.classList.remove('benchmarking');
    };
    if (flight) document.body.classList.add('benchmarking');
    let titleScreen: ReturnType<typeof showTitle> | undefined;
    btn.classList.remove('hidden');
    const label = problem ? 'ui.playUnsaved' : save ? 'ui.continue' : 'ui.play';
    btn.dataset.i18n = label;
    btn.textContent = t(label);
    if (problem) {
      btn.after(saveRecovery(slot!, true));
    } else if (save) {
      const n = document.createElement('button');
      n.id = 'new-btn';
      n.dataset.i18n = 'ui.newGame';
      n.textContent = t('ui.newGame');
      btn.after(n);
      n.onclick = async () => {
        // nová hra začíná na Staroměstském náměstí: nejdřív načíst dlaždice tam
        if (entry === 'title' && !ask(t('title.overwrite'))) return;
        loading.classList.add('title-show-status');
        n.disabled = btn.disabled = true;
        const [nx, nz] = toLocal(SPAWN.lat, SPAWN.lon);
        try {
          await game.preload(nx, nz, (p, msg) => setP(0.1 + 0.9 * p, msg));
        } catch (error) {
          console.warn('Novou hru nelze připravit:', error);
          setP(1, () => t('ui.newGameLoadError'));
          n.disabled = btn.disabled = false;
          return;
        }
        await go(null);
      };
    }
    const go = (s: typeof save, fromLink = false) => finishStart(game, async () => {
      if (heroTrial) {
        titleScreen?.close();
        game.start(null);
        releaseWeather();
        return;
      }
      if (problem) playUnsaved(problem);
      const latestSlot = problem ? null : checkSlot();
      if (latestSlot?.problem) { clearPlace?.(); location.reload(); return; }
      if (entry === 'direct' && !problem && !titleScreen
        && titleFlightAllowed(game.settings.quality, matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        loading.classList.add('title-direct');
        titleScreen = showTitle(game, sessionMode(location.search));
      }
      btn.disabled = true;
      if (entry !== 'direct') releaseWeather();
      const start = fromLink && latestSlot?.raw === null && latestSlot.courier === null ? linkedStart : undefined;
      const [x, z] = s?.pos ?? (start ? [start.x, start.z] : toLocal(SPAWN.lat, SPAWN.lon));
      if (linkedStart && !start) await game.preload(x, z, (p, msg) => setP(0.1 + 0.9 * p, msg));
      if (!problem && titleScreen) await titleScreen.flyToPlayer({ x, z, heading: s?.heading ?? start?.heading ?? startHeading(innerWidth, innerHeight),
        height: s?.height, pitch: s ? undefined : start?.pitch ?? startPitch(innerWidth, innerHeight) });
      titleScreen?.close();
      titleScreen = undefined;
      // Jiná karta může zapsat postup i během průletu od úvodní nabídky.
      if (fromLink && linkedPlace && !problem && checkSlot().problem) { clearPlace?.(); location.reload(); return; }
      if (s && regionUnavailable) game.hud.notify(t('air.resumeFailed'), 'bad');
      game.start(s, start);
      if (linkedPlace && fromLink && s && !problem) game.offerLibraryPlace(linkedPlace);
      clearPlace?.();
      if (entry === 'direct') releaseWeather();
      if (gameMode === 'free-camera') game.god.openCamera(true);
      else if (!game.touch && entry !== 'direct') game.input.lock();
    }, { remove: leaveLoading }, error => {
      titleScreen?.close();
      startFailed(error);
    });
    if ((entry === 'direct' || flight) && !problem) {
      game.recovery?.defer();
      await go(save, true);
      if (flight) try { await game.runFlight(); } finally { dropChoice(); }
      return;
    }
    // s vadným uložením se průlet nespustí: dialog nesmí zůstat přes úvodní obrazovku a nastavení se má ukládat
    if (flight) { game.askQuality = false; dropChoice(); }
    if (entry === 'title') titleScreen = showTitle(game, sessionMode(location.search));
    if (game.recovery && !problem && !heroTrial) showMobileRecovery(btn, game.recovery.lower, game.recovery.keep);
    btn.onclick = () => { void go(save, true); };
    if (document.activeElement === document.body && !game.paused) btn.focus();
  } catch (e) {
    gameRef?.abortStart();
    startFailed(e);
  }
}
void boot();
