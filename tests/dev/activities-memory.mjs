// Paměť aktivit (#1214): 10× zopakuje začátek a konec každého zaměstnání, tří sportů a tří atrakcí se scénou.
// Po každém kole zapíše geometrie, textury, živé WebGL buffery, paměť JS po window.gc(), počty objektů scény,
// posluchačů a interakcí. Po třech zahřívacích kolech nesmí žádná hodnota trvale růst.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=swiftshader node tests/dev/activities-memory.mjs
//          [--rounds=10] [--only=id1,id2] [--out=test-results/activities-memory]
//          (PW_GL=mesa vyžaduje xvfb-run -a -s "-screen 0 1400x900x24")
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const ROUNDS = Number(opt('rounds', '10'));
const ONLY = opt('only', '').split(',').filter(Boolean);
const OUT = opt('out', 'test-results/activities-memory');
const WARMUP = 3;
if (!Number.isInteger(ROUNDS) || ROUNDS <= WARMUP) throw new Error(`Neplatné --rounds=${ROUNDS}`);
mkdirSync(OUT, { recursive: true });

const xy = (lat, lon) => { const [x, z] = toLocal(lat, lon); return { x, z }; };
const SPOTS = {
  home: { x: 0, z: 0 },
  waste: { x: -174.3, z: -10.1 },
  maintenance: xy(50.07824, 14.41452),
  tow: (() => { const p = xy(50.115384248986906, 14.447886399681433); return { x: p.x + 0.6, z: p.z - 8 - 2.6 }; })(),
  table: xy(50.1095461, 14.4205578),
  wallEntry: { x: -2161.24, z: 751.25 },
  water: xy(50.0968, 14.4430),
  bungee: { x: 400, z: -2235 },
  bungeeControl: { x: 395, z: -2230.8 },
  kiosk: xy(50.07905, 14.41175),
  dock: { x: 80.8, z: -2904.2 },
  house: { x: -120, z: 7 },
};

const ITEMS = [
  { id: 'jobs-stall', kind: 'zaměstnání' },
  { id: 'jobs-windows', kind: 'zaměstnání' },
  { id: 'jobs-leaflets', kind: 'zaměstnání' },
  { id: 'jobs-upkeep', kind: 'zaměstnání' },
  { id: 'taxi', kind: 'zaměstnání' },
  { id: 'courier', kind: 'zaměstnání' },
  { id: 'tram', kind: 'zaměstnání' },
  { id: 'ambulance', kind: 'zaměstnání' },
  { id: 'waste', kind: 'zaměstnání' },
  { id: 'fire-car', kind: 'zaměstnání' },
  { id: 'fire-house', kind: 'zaměstnání' },
  { id: 'maintenance', kind: 'zaměstnání' },
  { id: 'technical', kind: 'zaměstnání' },
  { id: 'guide', kind: 'zaměstnání' },
  { id: 'tow', kind: 'zaměstnání' },
  { id: 'police', kind: 'zaměstnání' },
  { id: 'table-tennis', kind: 'sport' },
  { id: 'climbing', kind: 'sport' },
  { id: 'water-sports', kind: 'sport' },
  { id: 'bungee', kind: 'atrakce' },
  { id: 'boat-race', kind: 'atrakce' },
  { id: 'troja-slalom', kind: 'atrakce' },
].filter((item) => !ONLY.length || ONLY.includes(item.id));

const browser = await launchBrowser({ longRun: true, args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] });
const report = { rounds: ROUNDS, warmup: WARMUP, items: [], errors: [] };
let exitCode = 1;
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => { errors.push(`pageerror: ${e.message}`); console.error('CHYBA pageerror:', e.message); });
  page.on('console', (m) => {
    if (m.type() === 'error') { errors.push(`console: ${m.text()}`); console.error('CHYBA console.error:', m.text()); }
  });
  await fixClock(page, [2026, 6, 15, 11]);
  await page.addInitScript(() => {
    // Skutečně registrované DOM posluchače (včetně EventTargetů mimo window/document).
    const active = new WeakMap();
    const keyOf = (opts) => !!(typeof opts === 'boolean' ? opts : opts && opts.capture);
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    window.__listeners = { count: 0 };
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (listener) {
        let byKey = active.get(this);
        if (!byKey) active.set(this, byKey = new Map());
        const key = `${type}:${keyOf(options) ? 1 : 0}`;
        let set = byKey.get(key);
        if (!set) byKey.set(key, set = new Set());
        if (!set.has(listener)) { set.add(listener); window.__listeners.count++; }
      }
      return add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      if (listener) {
        const byKey = active.get(this), key = `${type}:${keyOf(options) ? 1 : 0}`;
        const set = byKey?.get(key);
        if (set?.delete(listener)) window.__listeners.count--;
      }
      return remove.call(this, type, listener, options);
    };
    // Živé WebGL buffery a textury: renderer.info.memory nepozná instance a některé dočasné buffery.
    const proto = (window.WebGL2RenderingContext || window.WebGLRenderingContext)?.prototype;
    if (!proto) return;
    const live = { buffers: new Set(), textures: new Set() };
    window.__glLive = live;
    for (const [createName, deleteName, key] of [
      ['createBuffer', 'deleteBuffer', 'buffers'],
      ['createTexture', 'deleteTexture', 'textures'],
    ]) {
      const make = proto[createName], drop = proto[deleteName];
      if (typeof make !== 'function' || typeof drop !== 'function') continue;
      proto[createName] = function (...a) { const out = make.apply(this, a); if (out) live[key].add(out); return out; };
      proto[deleteName] = function (out) { if (out) live[key].delete(out); return drop.call(this, out); };
    }
  });

  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'low');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  console.log('prohlížeč:', describe(browser));
  await page.waitForFunction(() => !!window.game, null, { timeout: 240_000, polling: 50 });
  // ready: false = nečekat na snímky rAF (SwiftShader kreslí první snímky pomalu); hned první evaluate
  // zavolá stepFrame, které animační smyčku zastaví a svět se dál posouvá ručně.
  await startGame(page, { buttonTimeout: 240_000, ready: false });
  await page.waitForFunction(() => !!window.game.roads?.graph, null, { timeout: 240_000, polling: 50 });
  await installFire(page);
  await page.evaluate(async ({ spots, rounds }) => {
    const g = window.game;
    if (!g.started) throw new Error('Hra po stisku Hrát nezačala');
    g.renderer.setPixelRatio(1);
    g.renderer.setSize(160, 90, false);
    g.stepFrame(16); // zastaví rAF a přepne na ruční snímky
    g.audio.muted = true;
    g.hud.notify = () => {};
    g.input.onLockLost = () => {}; // ruční snímky v testu nemají řešit ztrátu pointer locku pauzou
    const i18n = await import('/src/i18n/index.ts');
    const guideStops = (await import('/src/missions/guideLogic.ts')).GUIDE_STOPS;
    const wallRoutes = (await import('/src/sports/climbingLogic.ts')).WALL_CLIMB_ROUTES;
    g.rig.update = () => {};
    const realRender = g.renderer.render.bind(g.renderer);
    const noopRender = () => {};
    // Při načítání okolí se nemá co kreslit: SwiftShader je při každém snímku řádově pomalejší
    // a world.update stačí spouštět bez renderu. Aktivní snímek v každém kole zavolá renderActive().
    g.renderer.render = noopRender;
    const yieldTask = () => new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
      ch.port2.postMessage(0);
    });
    const mem = {
      spots, rounds, offerCalls: 0,
      cameras: { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 },
      setCamera(x, y, z, tx, ty, tz) {
        const cam = g.camera;
        cam.position.set(x, y, z);
        cam.lookAt(tx, ty, tz);
        cam.updateMatrixWorld(true);
        this.cameras = { x, y, z, tx, ty, tz };
      },
      lookAround(x, y, z, d = 8, h = 5) {
        this.setCamera(x + d, y + h, z + d, x, y + 1, z);
      },
      renderActive() {
        g.renderer.render = realRender;
        try {
          g.scene.updateMatrixWorld(true);
          realRender(g.scene, g.camera);
        } finally {
          g.renderer.render = noopRender;
        }
      },
      has(...names) { return names.every((name) => !!g[name]); },
      alive(value) { return value !== undefined && value !== null; },
    };
    window.__mem = mem;

    const origOffer = g.offerInteraction.bind(g);
    g.offerInteraction = (interaction) => { mem.offerCalls++; return origOffer(interaction); };

    mem.resetBase = () => {
      g.gameMode = 'real-life';
      g.time.paused = true;
      g.city.realWeather = false;
      g.city.weather.force('clear', 999, true);
      g.city.weather.wet = 0;
      g.city.weather.snowCover = 0;
      g.roads.traffic.enabled = false;
      g.roads.traffic.maxCars = 0;
      g.player.godMode = false;
      g.player.mode = 'foot';
      g.player.setVisible(true);
      g.player.swimming = false;
      g.player.skating = false;
      g.player.onGround = true;
      g.hud.closeDialog();
      if (g.phone?.open) g.phone.toggle(false);
      if (g.pauseMenu?.open || g.settingsMenu?.open || g.lookMenu?.open) g.setPaused(false);
      g.offers.length = 0;
    };
    mem.exitVehicle = () => {
      if (!g.vehicles.current) return;
      const v = g.vehicles.current;
      v.speed = 0;
      g.vehicles.tryExit();
      if (g.vehicles.current) {
        throw new Error(`Nelze vystoupit z vozidla ${v.kind} na ${v.pos.x.toFixed(1)},${v.pos.z.toFixed(1)}`);
      }
      g.player.mode = 'foot';
      g.player.setVisible(true);
    };
    mem.waitFor = async (fn, ms, label) => {
      const until = performance.now() + ms;
      while (performance.now() < until) {
        if (fn()) return;
        await yieldTask();
      }
      throw new Error(`Časový limit: ${label}`);
    };
    mem.settleLoop = async (spot, radius, extraFrames = 3) => {
      const until = performance.now() + 90_000;
      let frames = 0;
      let status = null;
      while (performance.now() < until) {
        if (g.crashed) throw new Error('Hra spadla při čekání na okolí (crash screen)');
        if (g.pauseMenu?.open || g.settingsMenu?.open || g.lookMenu?.open) g.setPaused(false);
        if (!Number.isFinite(g.player.pos.x + g.player.pos.y + g.player.pos.z + g.rig.yaw)) {
          throw new Error(`Neplatná pozice hráče před krokem (${g.player.pos.x},${g.player.pos.y},${g.player.pos.z}, yaw ${g.rig.yaw})`);
        }
        g.stepFrame(16);
        if (!Number.isFinite(g.player.pos.x + g.player.pos.y + g.player.pos.z + g.rig.yaw)) {
          throw new Error(`Neplatná pozice hráče po kroku ${frames} (${g.player.pos.x},${g.player.pos.y},${g.player.pos.z}, yaw ${g.rig.yaw})`);
        }
        frames++;
        if (g.terrain.uploading) g.terrain.pumpUploads(g.renderer, 64 << 20);
        status = g.world.measurementStatus(spot.x, spot.z, radius);
        if (!status.missing.length && !status.placeholders.length && status.pendingApply === 0 && !g.terrain.uploading) {
          for (let k = 0; k < extraFrames; k++) {
            g.stepFrame(16);
            if (g.terrain.uploading) g.terrain.pumpUploads(g.renderer, 64 << 20);
          }
          return frames;
        }
        await yieldTask();
      }
      const a = g.world.applying[0];
      throw new Error(`Nenačetlo se okolí ${spot.x.toFixed(1)},${spot.z.toFixed(1)} r=${radius} (chybí ${status?.missing.length}, náhrady ${status?.placeholders.length}, pending ${g.world.pendingApply}, upload ${g.terrain.uploading}, snímků ${frames}, pauza ${g.paused}, foto ${g.photoMode?.active}, interiér ${!!g.interiors?.scene}, metro ${!!g.metro?.scene}, apply ${a ? `${a.tile.key}:${a.next}/${g.world.onTileLoaded.length}` : '-'}, ready ${g.world.ready?.length}, fetching ${g.world.fetching?.size})`);
    };

    mem.prepare = async (id) => {
      mem.exitVehicle();
      mem.resetBase();
      if (g.missions.current) g.missions.interrupt();
      g.sport.cancel(true);
      g.attractions.bungee.cancel();
      if (g.attractions.slalom?.state !== 'idle') {
        if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
        g.attractions.slalom.update(0);
      }
      g.maps.personalPoint = null;
      g.maps.service = null;
      g.maps.tripPoint = null;
      g.offers.length = 0;
      mem.offerCalls = 0;

      let spot = spots.home, radius = 80, date = [2026, 6, 15], hour = 13, wet = 0, heading = 0;
      switch (id) {
        case 'jobs-stall': case 'jobs-windows': case 'jobs-leaflets': case 'jobs-upkeep':
          date = [2026, 6, 13]; hour = 10.5; break;
        case 'waste': spot = spots.waste; radius = 100; break;
        case 'maintenance': spot = spots.maintenance; radius = 100; hour = 8; wet = 0.4; heading = 0; break;
        case 'tow': spot = spots.tow; radius = 100; break;
        case 'fire-house': spot = spots.house; radius = 100; break;
        case 'guide': {
          const s = guideStops[0]; spot = { x: s.x, z: s.z }; radius = 80; break;
        }
        case 'table-tennis': spot = spots.table; radius = 100; break;
        case 'climbing': spot = spots.wallEntry; radius = 100; break;
        case 'water-sports': {
          const b = g.waterSports.boardPoint; spot = { x: b.x, z: b.z + 5.48 }; radius = 220; break;
        }
        case 'bungee': spot = spots.bungeeControl; radius = 120; break;
        case 'boat-race': case 'police': spot = spots.kiosk; radius = 120; break;
        case 'troja-slalom': spot = spots.dock; radius = 450; hour = 12; break;
      }
      g.time.setDate(date[0], date[1], date[2]);
      g.time.seconds = hour * 3600;
      g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      g.city.weather.wet = wet;
      g.city.weather.snowCover = 0;
      g.player.spawn(spot.x, spot.z, heading);
      g.player.mode = 'foot';
      g.player.setVisible(true);
      const gy = g.collision.groundAt(spot.x, spot.z).y;
      mem.lookAround(spot.x, gy, spot.z, 8, 5);
      const frames = await mem.settleLoop(spot, radius);
      if (id === 'table-tennis') {
        const until = performance.now() + 20_000;
        while (performance.now() < until && !(g.tableTennis && g.tableTennis.tables.size > 0)) {
          g.stepFrame(16);
          await yieldTask();
        }
        if (!g.tableTennis || !g.tableTennis.tables.size) throw new Error('Stolní tenis se nenačetl');
      }
      if (id === 'tow') {
        const until = performance.now() + 20_000;
        while (performance.now() < until && !g.tow.truck) {
          g.stepFrame(16);
          await yieldTask();
        }
        if (!g.tow.truck) throw new Error('Odtahové vozidlo se nevytvořilo');
      }
      return { frames, spot };
    };

    mem.snapshot = async () => {
      const gcFn = window.gc;
      if (!gcFn) throw new Error('window.gc není k dispozici (chybí --js-flags=--expose-gc)');
      for (let i = 0; i < 3; i++) { gcFn(); await yieldTask(); }
      const info = g.renderer.info;
      let objects = 0, meshes = 0, lights = 0, instanced = 0;
      g.scene.traverse((o) => {
        objects++;
        if (o.isMesh) meshes++;
        if (o.isInstancedMesh) instanced++;
        if (o.isLight) lights++;
      });
      const arrays = {
        worldLoaded: g.world.onTileLoaded.length,
        worldUnloaded: g.world.onTileUnloaded.length,
        worldParking: g.world.onParkingChanged?.length ?? 0,
        timeHour: g.time.onHour.length,
        timeDay: g.time.onDay.length,
        economy: g.economy.onChange.length,
        settings: g.settingsChanged.length,
        i18n: i18n.onLanguageChange.length,
        impact: g.vehicles.onImpact.length,
        enter: g.vehicles.onEnter.length,
        exit: g.vehicles.onExit.length,
        exitAttempt: g.vehicles.onExitAttempt.length,
        transitRide: g.transitSys.onRide.length,
        collisionAdded: g.collision.onAdded?.length ?? 0,
        photoHandlers: g.photo.handlers.length,
        phoneApps: g.phone.extraApps.length,
      };
      const gameListeners = Object.values(arrays).reduce((sum, n) => sum + n, 0);
      const domListeners = window.__listeners.count;
      const gl = window.__glLive;
      return {
        heap: performance.memory?.usedJSHeapSize ?? -1,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
        glBuffers: gl?.buffers.size ?? -1,
        glTextures: gl?.textures.size ?? -1,
        sceneObjects: objects,
        sceneChildren: g.scene.children.length,
        meshes, instanced, lights,
        listeners: domListeners + gameListeners,
        domListeners, gameListeners, listenerArrays: arrays,
        interactions: g.offers.length,
        offerCalls: mem.offerCalls,
        waypoints: (g.maps.waypoint ? 1 : 0) + (g.maps.missionPoint ? 1 : 0),
        missionPoints: (g.maps.missionPoint ? 1 : 0),
        sportSurfaces: g.collision.sportSurfaces?.length ?? 0,
        missionActive: g.missions.current ? 1 : 0,
        dialogOpen: g.hud.dialogOpen ? 1 : 0,
        phoneOpen: g.phone.open ? 1 : 0,
      };
    };

    const clearCycle = () => {
      g.hud.closeDialog();
      if (g.phone?.open) g.phone.toggle(false);
      if (g.missions.radio?.queue) g.missions.radio.queue.length = 0;
    };

    mem.one = async (id, round) => {
      mem.offerCalls = 0;
      g.offers.length = 0;
      g.hud.closeDialog();
      if (g.phone?.open) g.phone.toggle(false);
      const s = spots;

      switch (id) {
        case 'jobs-stall': case 'jobs-windows': case 'jobs-leaflets': case 'jobs-upkeep': {
          const job = id.slice('jobs-'.length);
          g.maps.personalPoint = null;
          g.jobs.act('jobs-start', job);
          if (!g.jobs.shift) throw new Error(`Směna ${job} nezačala`);
          const p = g.player.pos;
          mem.lookAround(p.x, p.y, p.z, 6, 4);
          mem.renderActive();
          g.jobs.act('jobs-end');
          if (g.jobs.shift) throw new Error(`Směna ${job} neskončila`);
          break;
        }
        case 'taxi': {
          let taxi = g.vehicles.current?.kind === 'taxi' ? g.vehicles.current : null;
          if (!taxi) {
            taxi = g.vehicles.vehicles.find((v) => v.kind === 'taxi' && !v.queueOnly && !v.occupied);
            if (!taxi) throw new Error('Chybí volné taxi');
            g.vehicles.enter(taxi);
          }
          if (g.vehicles.current !== taxi) throw new Error('Nenastoupeno do taxi');
          g.taxi.duty.permitUntil = g.time.abs + 86400 * 365; // průkaz řidiče taxi (#198)
          g.taxi.rnd = () => 0.1;
          const offer = g.taxi.makeOffer(taxi, { x: taxi.pos.x, z: taxi.pos.z });
          if (!offer) throw new Error('Taxi nemá nabídku');
          g.taxi.accept(offer, taxi);
          if (g.missions.current?.kind !== 'taxi') throw new Error('Mise taxi nezačala');
          mem.lookAround(taxi.pos.x, taxi.pos.y, taxi.pos.z, 7, 4);
          mem.renderActive();
          g.missions.interrupt();
          if (g.missions.current) throw new Error('Mise taxi neskončila');
          break;
        }
        case 'courier': {
          if (g.vehicles.current) mem.exitVehicle();
          const c = g.roads.courier;
          g.player.spawn(0, 0, 0);
          g.player.mode = 'foot';
          c.makeOffers();
          const offer = c.offers.find((o) => !o.groceries) ?? c.offers[0];
          if (!offer) throw new Error('Kurýr nemá nabídku');
          c.accept(offer);
          if (g.missions.current?.kind !== 'courier' || !c.order) throw new Error('Kurýr nezačal');
          const shop = c.order.shop;
          g.player.pos.set(shop.x, g.collision.groundAt(shop.x, shop.z, g.player.pos.y).y, shop.z);
          g.player.sync();
          c.update(g.missions.current, 0.01);
          if (c.pickupCrew.length < 1) throw new Error('Kurýr nevytvořil posádku výdeje');
          mem.lookAround(g.player.pos.x, g.player.pos.y, g.player.pos.z, 5, 4);
          mem.renderActive();
          c.cancel();
          if (g.missions.current || c.order || c.pickupCrew.length || c.pickupPacks.length) throw new Error('Kurýr zůstal aktivní');
          break;
        }
        case 'tram': {
          if (g.vehicles.current) mem.exitVehicle();
          const d = g.tramDriver;
          if (d.active) d.end('test');
          g.player.spawn(0, 0, 0);
          g.player.mode = 'foot';
          const line = d.lines().sort((a, b) => a.variant.stops.length - b.variant.stops.length)[0];
          if (!line) throw new Error('Chybí tramvajová linka');
          d.start(line, 0);
          await mem.waitFor(() => d.active && d.shift && !g.fading, 5000, 'start tramvaje');
          if (!d.active || !d.shift) throw new Error('Směna tramvaje nezačala');
          const m = d.shift.mesh;
          mem.lookAround(m.position.x, m.position.y, m.position.z, 8, 4);
          mem.renderActive();
          d.end('pamet');
          g.hud.closeDialog();
          await mem.waitFor(() => !d.active && !g.fading, 5000, 'konec tramvaje');
          if (g.transitSys.ghost) throw new Error('Po tramvaji zůstal ghost');
          break;
        }
        case 'ambulance': {
          let v = g.vehicles.current;
          if (!v || v.kind !== 'ambulance') {
            if (v) mem.exitVehicle();
            v = g.vehicles.vehicles.find((x) => x.kind === 'ambulance');
            if (!v) throw new Error('Chybí sanitka');
            g.vehicles.enter(v);
          }
          if (g.vehicles.current !== v) throw new Error('Nenastoupeno do sanitky');
          // Každé kolo ze stejného místa, jinak by se střídaly ulice a s nimi načtené dlaždice.
          mem.emsHome ??= { x: v.pos.x, z: v.pos.z };
          v.pos.set(mem.emsHome.x, g.collision.groundAt(mem.emsHome.x, mem.emsHome.z, Infinity).y, mem.emsHome.z);
          v.speed = 0;
          g.ambulance.seedNext(1);
          await g.ambulance.accept();
          if (g.missions.current?.kind !== 'ambulance') throw new Error('Výjezd sanitky nezačal');
          let p = g.maps.missionPoint;
          if (!p) throw new Error('Sanitka nemá cíl');
          v.pos.set(p.x, g.collision.groundAt(p.x, p.z, Infinity).y, p.z);
          v.speed = 0;
          g.missions.update(0.05);
          if (g.missions.current?.step !== 1) throw new Error(`Sanitka nepostoupila k pacientovi: ${g.missions.current?.step}`);
          const call = g.ambulance.call;
          // Smyčka stojí, okolí pacienta proto načte až krokování snímků.
          await mem.settleLoop(call.site, 60);
          await mem.waitFor(() => { g.ambulance.update(0.05); return !!call.patient; }, 5000, 'místo pacienta');
          p = g.maps.missionPoint;
          const py = g.collision.groundAt(p.x, p.z, v.pos.y).y;
          mem.lookAround(p.x, py, p.z, 5, 3);
          mem.renderActive();
          if (!g.ambulance.scene?.active) throw new Error('Scéna sanitky se neukázala');
          g.missions.cancel(g.missions.current.id);
          if (g.missions.current || g.ambulance.scene?.active) throw new Error('Scéna sanitky zůstala');
          break;
        }
        case 'waste': {
          if (g.vehicles.current) mem.exitVehicle();
          const job = g.waste;
          g.player.spawn(s.waste.x, s.waste.z, 0);
          g.player.mode = 'foot';
          job.district = 'oldTown';
          if (job.shift) job.act('ap:waste:end');
          if (!job.start(false)) throw new Error('Svoz nezačal');
          const shift = job.shift, truck = shift.truck;
          const ty = g.collision.groundAt(truck.pos.x, truck.pos.z, truck.pos.y).y;
          mem.lookAround(truck.pos.x, ty, truck.pos.z, 7, 4);
          mem.renderActive();
          const bx = shift.bin.position.x, by = shift.bin.position.y, bz = shift.bin.position.z;
          mem.lookAround(bx, by, bz, 4, 3);
          mem.renderActive();
          job.act('ap:waste:end');
          if (job.shift || g.vehicles.vehicles.includes(truck) || truck.model.root.parent) throw new Error('Svoz zůstal ve scéně');
          break;
        }
        case 'fire-car': {
          const f = g.fireCall;
          if (g.vehicles.current) mem.exitVehicle();
          if (f.truck) f.act('fire:cancel');
          window.startFire('car');
          if (!f.active || f.burning !== 'car') throw new Error('Požár auta nezačal');
          const y = g.terrain.heightAt(-8, 8);
          mem.setCamera(0, y + 8, 30, -8, y + 1, 8);
          mem.renderActive();
          f.act('fire:cancel');
          if (f.active || f.hydrant || f.carRoot.parent) throw new Error('Požár auta zůstal');
          break;
        }
        case 'fire-house': {
          const f = g.fireCall;
          if (g.vehicles.current) mem.exitVehicle();
          if (f.truck) f.act('fire:cancel');
          window.startFire('house');
          if (!f.active || f.burning !== 'house' || !f.housePlan) throw new Error('Požár domu nezačal');
          if (f.support) f.support.root.visible = true;
          const plan = f.housePlan;
          const gy = g.collision.groundAt(plan.approach.x, plan.approach.z).y;
          mem.setCamera(plan.approach.x + 10, gy + 5, plan.approach.z + 10, plan.approach.x, gy + 1.4, plan.approach.z);
          mem.renderActive();
          f.act('fire:cancel');
          if (f.active || f.support || f.hydrant) throw new Error('Požár domu zůstal');
          break;
        }
        case 'maintenance': {
          const app = g.phone.extraApps.find((a) => a.id === 'maintenance');
          const m = g.roads.maintenance;
          if (g.vehicles.current) mem.exitVehicle();
          if (m.work) app.act('ap:maintenance:cancel');
          g.player.spawn(s.maintenance.x, s.maintenance.z, 0);
          g.player.mode = 'foot';
          app.open();
          if (!m.offer) throw new Error('Údržba nemá nabídku');
          app.act('ap:maintenance:accept');
          if (!m.work) throw new Error('Údržba nezačala');
          const v = m.work.truck;
          mem.lookAround(v.pos.x, v.pos.y, v.pos.z, 8, 4);
          mem.renderActive();
          app.act('ap:maintenance:cancel');
          if (m.work || g.vehicles.vehicles.includes(v) || v.model.root.parent) throw new Error('Údržba zůstala');
          break;
        }
        case 'technical': {
          const app = g.phone.extraApps.find((a) => a.id === 'technicalHelp');
          const t = g.technical;
          if (g.vehicles.current) mem.exitVehicle();
          if (t.active) app.act('technical:cancel');
          t.seedNext(1);
          app.act('technical:oil');
          if (!t.active) throw new Error('Technická pomoc nezačala');
          const target = t.call.target;
          const y = g.terrain.heightAt(target.x, target.z);
          mem.setCamera(target.x + 5, y + 3, target.z + 5, target.x, y + 0.5, target.z);
          mem.renderActive();
          app.act('technical:cancel');
          if (t.active || g.roads.traffic.closedEdge !== -1) throw new Error('Technická pomoc zůstala');
          break;
        }
        case 'guide': {
          const gd = g.guide;
          if (g.vehicles.current) mem.exitVehicle();
          if (gd.active) gd.app.act('guide-cancel');
          const stop = guideStops[0];
          g.player.spawn(stop.x, stop.z, 0);
          g.player.mode = 'foot';
          g.maps.personalPoint = null;
          gd.start();
          if (!gd.active || gd.group.size !== 4) throw new Error('Prohlídka nezačala');
          mem.lookAround(g.player.pos.x, g.player.pos.y, g.player.pos.z, 5, 4);
          mem.renderActive();
          gd.app.act('guide-cancel');
          if (gd.active || gd.group.size) throw new Error('Prohlídka zůstala aktivní');
          break;
        }
        case 'tow': {
          const t = g.tow;
          if (t.mission) t.act('tow-cancel');
          if (!t.truck) throw new Error('Chybí odtahové vozidlo');
          if (g.vehicles.current !== t.truck) {
            if (g.vehicles.current) mem.exitVehicle();
            g.vehicles.enter(t.truck);
          }
          if (g.vehicles.current !== t.truck) throw new Error('Nenastoupeno do odtahu');
          t.accept();
          if (!t.mission) throw new Error('Odtah nezačal');
          t.update(0.016);
          mem.lookAround(t.truck.pos.x, t.truck.pos.y, t.truck.pos.z, 8, 4);
          mem.renderActive();
          t.act('tow-cancel');
          if (t.mission) throw new Error('Odtah neskončil');
          break;
        }
        case 'police': {
          const p = g.police;
          if (g.vehicles.current) mem.exitVehicle();
          if (p.duty) p.endDuty();
          p.beginDuty();
          if (!p.duty) throw new Error('Hlídka nezačala');
          const car = p.patrolVehicle;
          if (car) {
            mem.lookAround(car.pos.x, car.pos.y, car.pos.z, 7, 4);
            mem.renderActive();
          }
          p.endDuty();
          if (p.duty || p.patrolVehicle) throw new Error('Hlídka neskončila');
          p.intersection.dispatch();
          if (!p.intersection.busy) throw new Error(`Řízení křižovatky nezačalo (body=${p.intersection.busy}, mission=${g.maps.missionPoint ? 'ano' : 'ne'}, outdoors=${g.outdoors}, travel=${g.canTravel}, stops=${g.roads.traffic.signalStops.length}, target=${!!g.roads.traffic.nearestSignalizedJunction(g.player.pos.x, g.player.pos.z)})`);
          const col = p.intersection.colleague;
          if (!col) throw new Error('Chybí kolega na křižovatce');
          const cp = col.avatar.root.position;
          mem.lookAround(cp.x, cp.y, cp.z, 5, 3);
          mem.renderActive();
          p.intersection.cancel();
          if (p.intersection.busy) throw new Error('Křižovatka neskončila');
          break;
        }
        case 'table-tennis': {
          const tt = g.tableTennis;
          if (!tt) throw new Error('Stolní tenis není načten');
          if (tt.active) tt.finish('cancelled', false);
          if (g.vehicles.current) mem.exitVehicle();
          const table = tt.tables.values().next().value;
          if (!table) throw new Error('Chybí stůl');
          tt.start(table, 'easy');
          if (!tt.active) throw new Error('Zápas stolního tenisu nezačal');
          mem.lookAround(table.x, table.y, table.z, 4, 3);
          mem.renderActive();
          tt.finish('cancelled', false);
          if (tt.active) throw new Error('Zápas neskončil');
          break;
        }
        case 'climbing': {
          const c = g.climbing;
          if (g.vehicles.current) mem.exitVehicle();
          if (c.active) c.clearSession();
          const entry = s.wallEntry;
          g.player.spawn(entry.x, entry.z, Math.PI);
          g.player.mode = 'foot';
          c.startRoute('wall', wallRoutes[0]);
          if (!c.active || g.player.mode !== 'climbing') throw new Error('Lezení nezačalo');
          const pos = g.player.pos;
          mem.lookAround(pos.x, pos.y, pos.z, 6, 4);
          mem.renderActive();
          c.clearSession();
          if (c.active || g.player.mode !== 'foot') throw new Error('Lezení neskončilo');
          break;
        }
        case 'water-sports': {
          const ws = g.waterSports;
          if (g.vehicles.current) mem.exitVehicle();
          if (g.sport.active) g.sport.cancel(true);
          const siteX = spots.water.x, siteZ = spots.water.z;
          // Nejprve místo uvolni, pak znovu postav, spusť závod a znovu uvolni.
          g.player.pos.set(siteX + 900, g.player.pos.y, siteZ);
          ws.update(0.016);
          if (ws.site.obj) throw new Error('Místo vodních sportů se neuvolnilo');
          const rp = ws.raceStartPoint;
          g.player.spawn(rp.x, rp.z, Math.PI / 2);
          g.player.mode = 'foot';
          g.player.swimming = true;
          g.player.onGround = false;
          ws.update(0.016);
          if (!ws.site.obj) throw new Error('Místo vodních sportů se nepostavilo');
          ws.startRace();
          if (!ws.isRacing) throw new Error('Závod ve vodě nezačal');
          ws.update(0.016);
          const bp = ws.boardPoint;
          const level = g.collision.groundAt(rp.x, rp.z, -Infinity).level;
          mem.setCamera(bp.x + 10, level + 5, bp.z + 10, bp.x, level + 0.5, bp.z - 3);
          mem.renderActive();
          g.sport.cancel();
          ws.update(0.016);
          if (ws.isRacing) throw new Error('Závod ve vodě neskončil');
          g.player.pos.set(siteX + 900, g.player.pos.y, siteZ);
          ws.update(0.016);
          if (ws.site.obj) throw new Error('Místo vodních sportů zůstalo');
          g.player.spawn(bp.x, bp.z + 5.48, 0);
          break;
        }
        case 'bungee': {
          const b = g.attractions.bungee;
          if (g.vehicles.current) mem.exitVehicle();
          if (b.built) b.disposeCrane();
          const ctrl = b.controlPoint;
          g.player.spawn(ctrl.x, ctrl.z + 1.2, Math.PI / 2);
          g.player.mode = 'foot';
          const gy = g.collision.groundAt(s.bungee.x, s.bungee.z).y;
          mem.setCamera(s.bungee.x + 8, gy + 10, s.bungee.z + 16, s.bungee.x, gy + 5, s.bungee.z);
          g.time.setDate(2026, 7, 4);
          g.time.seconds = 13 * 3600;
          g.gameMode = 'sports';
          b.update(0.016);
          if (!b.built) throw new Error('Bungee se nepostavilo');
          const crowd = g.scene.getObjectByName('bungee-spectators');
          if (!crowd) throw new Error('Bungee nemá dav diváků');
          // Dav peče varianty diváků průběžně (BAKE_MS = 2,5 ms na update). Při studeném posedCache
          // první aktualizace stihne jen část variant, takže by se první kolo lišilo od dalších;
          // před měřením/snímkem proto počkej na dokončení pečení (Crowd.ready).
          for (let i = 0; i < 1000 && !crowd.ready; i++) g.attractions.tickCrowd(crowd, 0.016);
          if (!crowd.ready) throw new Error('Dav bungee se neupekl');
          mem.renderActive();
          g.gameMode = 'real-life';
          g.time.setDate(2026, 6, 15);
          g.time.seconds = 13 * 3600;
          b.update(0.016);
          if (b.built) throw new Error('Bungee se neuvolnilo');
          break;
        }
        case 'boat-race': {
          const r = g.attractions.race;
          if (g.vehicles.current) mem.exitVehicle();
          if (r.state !== 'idle') throw new Error(`Závod nezačíná v klidu: ${r.state}`);
          g.economy.money = 100000;
          g.player.spawn(s.kiosk.x, s.kiosk.z, 0);
          g.player.mode = 'foot';
          if (!r.start()) throw new Error('Závod člunů nešlo spustit');
          await mem.waitFor(() => r.state === 'countdown' && g.vehicles.current === r.playerBoat && !g.fading, 5000, 'start závodu člunů');
          const c0 = r.course[0];
          const level = r.level;
          mem.setCamera(c0.x + 10, level + 5, c0.z - 35, c0.x, level + 1, c0.z - 5);
          mem.renderActive();
          const boat = g.vehicles.current;
          if (boat) { boat.speed = 0; g.vehicles.tryExit(); }
          if (g.vehicles.current) throw new Error('Nelze vystoupit ze závodního člunu');
          r.update(0);
          if (r.state !== 'idle' || r.playerBoat) throw new Error('Závod člunů zůstal');
          break;
        }
        case 'troja-slalom': {
          const sl = g.attractions.slalom;
          if (g.vehicles.current) mem.exitVehicle();
          if (sl.state !== 'idle') {
            const b = g.vehicles.current;
            if (b) { b.speed = 0; g.vehicles.tryExit(); }
            sl.update(0);
          }
          // Uvolni staré vizuály (hráč daleko), pak je znovu postav (hráč u loděnice).
          g.player.pos.set(s.dock.x + 1000, g.player.pos.y, s.dock.z - 200);
          sl.update(0);
          if (sl.sceneGroup) throw new Error('Vizuály slalomu se neuvolnily');
          g.player.spawn(s.dock.x, s.dock.z, 0);
          g.player.mode = 'foot';
          g.economy.money = 100000;
          sl.update(0);
          if (!sl.sceneGroup) throw new Error('Vizuály slalomu se nepostavily');
          if (!sl.start()) throw new Error('Slalom nešlo spustit');
          await mem.waitFor(() => sl.state === 'countdown' && g.vehicles.current?.kind === 'kayak' && !g.fading, 5000, 'start slalomu');
          const line = sl.line;
          const [cx, cz] = line.sample(140);
          const wl = g.collision.groundAt(cx, cz, -Infinity).level;
          mem.setCamera(cx, wl + 25, cz + 45, cx, wl, cz);
          mem.renderActive();
          const boat = g.vehicles.current;
          if (boat) { boat.speed = 0; g.vehicles.tryExit(); }
          if (g.vehicles.current) throw new Error('Nelze vystoupit z kajaku');
          sl.update(0);
          if (sl.state !== 'idle' || sl.currentBoat) throw new Error('Slalom zůstal aktivní');
          g.player.pos.set(s.dock.x + 1000, g.player.pos.y, s.dock.z - 200);
          sl.update(0);
          if (sl.sceneGroup) throw new Error('Vizuály slalomu zůstaly');
          g.player.spawn(s.dock.x, s.dock.z, 0);
          break;
        }
        default:
          throw new Error(`Neznámá položka ${id}`);
      }
      clearCycle();
      return mem.snapshot();
    };
  }, { spots: SPOTS, rounds: ROUNDS });

  const metricKeys = ['geometries', 'textures', 'glBuffers', 'glTextures', 'sceneObjects', 'listeners', 'interactions', 'heap'];
  const labels = {
    geometries: 'geometrie', textures: 'textury', glBuffers: 'GL buffery', glTextures: 'GL textury',
    sceneObjects: 'objekty scény', listeners: 'posluchače', interactions: 'interakce', heap: 'JS paměť',
  };
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  };
  let failed = 0;

  for (const item of ITEMS) {
    console.log(`\n--- ${item.id} (${item.kind}) ---`);
    const prepared = await page.evaluate((id) => window.__mem.prepare(id), item.id);
    const rows = [];
    for (let round = 1; round <= ROUNDS; round++) {
      let snap;
      try {
        snap = await page.evaluate(([id, round]) => window.__mem.one(id, round), [item.id, round]);
      } catch (error) {
        console.error(`SELHALO ${item.id} kolo ${round}: ${error.message}`);
        report.items.push({ id: item.id, kind: item.kind, error: error.message, rows });
        throw error;
      }
      rows.push(snap);
      const mb = snap.heap > 0 ? `${(snap.heap / 1048576).toFixed(2)} MiB` : '?';
      console.log(
        `${item.id} ${round}/${ROUNDS}: geo=${snap.geometries} tex=${snap.textures} ` +
        `GL=${snap.glBuffers}/${snap.glTextures} ${mb} obj=${snap.sceneObjects} ` +
        `posl=${snap.listeners} (${snap.domListeners}+${snap.gameListeners}) inter=${snap.interactions}/${snap.offerCalls}`,
      );
    }
    const failures = [];
    const summary = {};
    for (const key of metricKeys) {
      const values = rows.map((r) => r[key]);
      const first = values.slice(0, WARMUP);
      const tail = values.slice(-4);
      const base = key === 'heap' ? Math.max(...first) : median(first);
      const last = median(values.slice(-4));
      const maxFirst = Math.max(...first);
      const rises = tail.slice(1).filter((v, i) => v > tail[i]).length;
      let tolerance;
      if (key === 'heap') tolerance = Math.max(Math.abs(base) * 0.10, 1_048_576);
      else if (key === 'listeners' || key === 'interactions') tolerance = Math.max(1, Math.ceil(Math.abs(base) * 0.01));
      else tolerance = Math.max(2, Math.ceil(Math.abs(base) * 0.01));
      const sustained = key === 'heap'
        ? last > base * 1.10 + 1_048_576
        : last > maxFirst + tolerance && rises >= 3;
      summary[key] = { first, base, last, tolerance, rises, sustained, values };
      if (sustained) failures.push(key);
    }
    const bad = failures.length > 0;
    if (bad) failed++;
    console.log(
      `${bad ? 'SELHALO' : '✓'} ${item.id}: ${bad ? failures.join(', ') : 'po 3 kolech bez trvalého růstu'}; ` +
      metricKeys.map((k) => `${labels[k]} ${rows[0][k]}→${rows[ROUNDS - 1][k]}`).join(', '),
    );
    if (bad) {
      for (const key of failures) {
        const s = summary[key];
        console.log(`  ${key}: ${s.values.join(',')} (první ${s.base} / poslední ${s.last}, práh ${s.tolerance})`);
      }
    }
    report.items.push({ id: item.id, kind: item.kind, prepared, rows, summary, failures });
  }

  report.errors = errors;
  report.browser = describe(browser);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nSOUHRN ${JSON.stringify({ items: ITEMS.length, rounds: ROUNDS, failed, errors: errors.length })}`);
  if (errors.length) console.error(`Chyby v konzoli (${errors.length}): ${errors.slice(0, 5).join(' | ')}`);
  exitCode = failed || errors.length ? 1 : 0;
} finally {
  await browser.close();
}
process.exitCode = exitCode;
