// Akce podle stavu hráče (#217, #218): telefon z interiéru a z vozidla (taxi, letiště, směna tramvaje) odmítne cestu
// a nic nestrhne, fotka v interiéru nic nezapočítá a mapa tam ukazuje dům ve městě, opilý neplatí za odmítnutou jízdu,
// plyn letadla bez Ctrl (Ctrl+W zavírá kartu), dluh přežije načtení, selhání uložení se ohlásí.
// #219: kolize a vrstvy výstupu, streamování kol, E/F při přechodu a uložení za jízdy či letu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/state-guards.mjs
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run;
//           VIEWPORT=640x360 = menší obraz pro Mesu)
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { firefox, webkit } from '@playwright/test';
import { waitForSim } from '../lib/sim-wait.mjs';
import { checkRenderer, engine, launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 5 : 1;
const b = engine === 'firefox' ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } })
  : engine === 'webkit' ? await webkit.launch()
  : await launchBrowser();
console.log('prohlížeč:', engine, b.version());
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const page = await b.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [];
// obnovení stránky přeruší rozběhnutá stahování dlaždic, to není chyba hry
let reloading = false;
const err = (m) => { if (!(reloading && /Failed to fetch|NetworkError|aborted|Load failed|access control/i.test(m))) errs.push(m); };
page.on('pageerror', (e) => err(e.message));
page.on('console', (m) => { if (m.type() === 'error') err(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const waitSim = (s) => waitForSim(page, s, Math.max(10000, s * 3000) * T);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 * T });
const boot = async (beforeStart) => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await beforeStart?.();
  await startGame(page);
  await until(() => window.game?.started);
  await clearWeather(page);
  await ev(() => {
    const g = window.game;
    window.__notes = [];
    const n = g.hud.notify.bind(g.hud);
    g.hud.notify = (text, ...a) => { window.__notes.push(text); n(text, ...a); };
  });
};
const st = () => ev(() => {
  const g = window.game, p = g.player.pos;
  return { x: p.x, z: p.z, mode: g.player.mode, money: g.economy.money, inside: !!g.interiors.scene, dialog: g.hud.dialogOpen, tram: g.tramDriver.active, notes: window.__notes.splice(0) };
});
/** otevře telefon, klikne na aplikaci (a řádek v ní) a vrátí stav hry */
const phone = async (...sel) => {
  await st();
  await page.keyboard.press('KeyP');
  for (const s of sel) { await page.waitForSelector(`#phone:not(.hidden) ${s}`); await page.click(`#phone ${s}`); }
  await until(() => !window.game.fading);
  await waitSim(0.2);
  return st();
};
const OUTSIDE = /jen venku a pěšky/;
/** taxi, letiště a směna tramvaje z telefonu: odmítnuté s vysvětlením, peníze i poloha beze změny */
const refused = async (where) => {
  const s0 = await st();
  for (const [name, ...sel] of [['taxi', '[data-a="taxi"]', '[data-a="ride"]'], ['letiště', '[data-a="airport"]'], ['směna tramvaje', '[data-a="tramdriver"]']]) {
    const s = await phone(...sel);
    check(`${where}: ${name} se odmítne a nic nestrhne`, s.notes.some((n) => OUTSIDE.test(n)) && s.money === s0.money && !s.dialog && !s.tram && s.mode === s0.mode && Math.hypot(s.x - s0.x, s.z - s0.z) < 3,
      `${s.money} Kč, ${s.mode}, ${JSON.stringify(s.notes)}`);
  }
  await ev(() => { const g = window.game; g.tramDriver.start(g.tramDriver.lines()[0], 0); });
  await waitSim(0.5);
  check(`${where}: směnu nejde spustit ani z otevřeného dialogu`, !(await st()).tram);
};

await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await boot(async () => { await page.keyboard.press('Escape'); });
await checkRenderer(page);
await waitSim(0.5);
check('Esc na úvodní obrazovce hru nespustí pozastavenou', await ev(() => !window.game.paused));

// --- interiér (Malá Strana, daleko od Staroměstského náměstí, kolem kterého leží souřadnice interiérů) ---
const door = await ev(() => { const g = window.game; g.player.spawn(-1200, 60, 0); g.economy.money = 5000; return { x: g.player.pos.x, z: g.player.pos.z }; });
await until(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; });
await waitSim(0.5);
await ev((d) => window.game.interiors.enter('pub', 'Test', d.x, d.z, 7), door);
await until(() => !!window.game.interiors.scene && !window.game.fading);
await waitSim(0.3);
await refused('interiér');
const photo = await ev(() => {
  const g = window.game, n = g.photo.taken.size, m = g.economy.money;
  for (let i = 0; i < 24; i++) { g.camera.rotation.set(0, (i * Math.PI) / 12, 0, 'YXZ'); g.camera.updateMatrixWorld(); g.photo.shoot(); }
  return { taken: g.photo.taken.size - n, money: g.economy.money - m, pos: [g.cityPos.x, g.cityPos.z] };
});
check('interiér: fotka do všech stran nic nezapočítá', photo.taken === 0 && photo.money === 0, JSON.stringify(photo));
check('interiér: mapa ukazuje dům ve městě', Math.hypot(photo.pos[0] - door.x, photo.pos[1] - door.z) < 5, photo.pos.map(Math.round).join(', '));
await ev(() => window.game.interiors.exit());
await until(() => !window.game.interiors.scene && !window.game.fading);

// --- vozidlo ---
const car = await ev(() => {
  const g = window.game, v = g.vehicles.vehicles.filter((q) => q.kind === 'taxi' || q.kind === 'ebike').find((q) => !q.paid && q.spec.fee > 0);
  g.player.spawn(v.pos.x + 2, v.pos.z); g.player.drunk = 1; const m = g.economy.money;
  const boat = g.vehicles.vehicles.find((q) => q.kind === 'boat' && !q.paid && q.spec.fee > 0);
  if (boat) g.vehicles.enter(boat);
  const drunk = { tried: boat?.kind, entered: !!g.vehicles.current, cost: m - g.economy.money };
  g.player.drunk = 0; g.vehicles.enter(v);
  return { drunk, kind: g.vehicles.current?.kind };
});
check('opilý za odmítnutou jízdu neplatí', !!car.drunk.tried && !car.drunk.entered && car.drunk.cost === 0, JSON.stringify(car.drunk));
await waitSim(0.3);
await refused(`vozidlo (${car.kind})`);
await ev(() => window.game.vehicles.tryExit());
await waitSim(0.3);

// --- pěšky venku telefon dál funguje ---
const s0 = await st();
const ride = await phone('[data-a="taxi"]', '[data-a="ride"]');
check('venku pěšky: taxi odveze a strhne jízdné', ride.money < s0.money && Math.hypot(ride.x - s0.x, ride.z - s0.z) > 100, `${s0.money} → ${ride.money} Kč`);
const air = await phone('[data-a="airport"]');
check('venku pěšky: nabídka letiště se otevře', air.dialog);
await page.keyboard.press('Escape');
await until(() => !window.game.hud.dialogOpen && window.game.phone.open);
await page.keyboard.press('Escape');
await until(() => !window.game.phone.open);
await waitSim(0.2);

// --- směna ukončená na výchozí zastávce ---
const beforeShift = await ev(() => {
  const g = window.game, money = g.economy.money;
  g.tramDriver.start(g.tramDriver.lines()[0], 0);
  return money;
});
await until(() => window.game.tramDriver.active && !window.game.fading);
const pay = await ev((money) => {
  const g = window.game;
  g.tramDriver.openDoors(g.tramDriver.shift); g.tramDriver.end('test');
  return { pay: g.economy.money - money, served: g.tramDriver.last.served };
}, beforeShift);
check('směna bez jízdy: žádná výplata', pay.served === 1 && pay.pay === 0, JSON.stringify(pay));
await page.keyboard.press('Escape');
await waitSim(0.3);

// --- #219: stejné vstupy vždy ve stejném snímku, nezávisle na rychlosti softwarového WebGL ---
const duringFade = await ev(async () => {
  const g = window.game, vm = g.vehicles;
  const v = vm.vehicles.find((v) => v.kind === 'ebike' && v.persistent);
  g.player.spawn(v.pos.x, v.pos.z); vm.enter(v);
  const fade = g.fade(() => {});
  for (let i = 0; i < 3; i++) {
    g.offers = [];
    g.input.press('KeyF'); g.input.press('KeyE');
    vm.update(0); g.resolveInteractions(); g.input.endFrame();
  }
  const stayed = vm.current === v;
  await fade;
  vm.tryExit();
  return stayed;
});
check('F a E během zatmívání nepřeruší jízdu', duringFade);

const simultaneous = await ev(async () => {
  const g = window.game, vm = g.vehicles;
  const v = vm.vehicles.find((v) => v.kind === 'ebike' && !v.paid);
  g.player.spawn(v.pos.x, v.pos.z);
  const m = g.economy.money, line = g.tramDriver.lines()[0];
  g.offers = [];
  g.offerInteraction({ key: 'KeyE', label: '', dist: 0, action: () => g.tramDriver.start(line) });
  vm.update(0);
  g.input.press('KeyE'); g.input.press('KeyF');
  g.resolveInteractions(); g.input.endFrame();
  const charged = m !== g.economy.money;
  while (g.fading) await new Promise((resolve) => setTimeout(resolve, 50));
  const ok = g.tramDriver.active && g.player.mode === 'transit' && !vm.current && !charged;
  // Na main mohou směna i kolo běžet současně. Napřed ukliď vozidlo, pak otestuj výstup řidiče.
  if (vm.current) {
    vm.tryExit();
    g.player.mode = 'transit';
  }
  const sh = g.tramDriver.shift;
  if (!sh) return { ok, charged };
  const saveOk = g.save();
  const saved = JSON.parse(localStorage.getItem('prague-life-save'));
  const saveOnFoot = saveOk && saved.pos[0] === g.safeSpot.x && saved.pos[1] === g.safeSpot.z && saved.height === g.safeSpot.y;
  g.time.setDate(2026, 12, 31); g.time.seconds = 23.5 * 3600;
  for (let i = 0; i < 3; i++) {
    g.offers = []; g.tramDriver.update(0.05);
    g.input.press('KeyE'); g.resolveInteractions(); g.input.endFrame();
  }
  const tram = sh.doors && sh.served === 1 && [sh.s, sh.speed, ...sh.mesh.position].every(Number.isFinite);
  const c = g.collision, groundAt = c.groundAt, resolve = c.resolve, inside = c.inside;
  const { x, y, z } = sh.mesh.position, h = sh.mesh.rotation.y;
  const blocked = (px, pz) => (px - x) * Math.cos(h) - (pz - z) * Math.sin(h) < 0;
  c.groundAt = () => ({ y, level: y, bridge: false, water: false });
  c.resolve = (x, z) => ({ x, z, hit: blocked(x, z), nx: 0, nz: 0 });
  c.inside = blocked;
  let exit;
  try {
    g.tramDriver.end('test');
    exit = !g.tramDriver.active && g.player.mode === 'foot' && !blocked(g.player.pos.x, g.player.pos.z);
  } finally { c.groundAt = groundAt; c.resolve = resolve; c.inside = inside; }
  g.hud.closeDialog();
  return { ok, charged, tram, exit, saveOnFoot };
});
check('E + F v jednom snímku: běží jen zahájení směny, bez půjčovného', simultaneous.ok, JSON.stringify(simultaneous));
check('tramvaj: po skoku času konečná poloha a opakované E nepočítá zastávku dvakrát', simultaneous.tram);
check('tramvaj: hráč vystoupí mimo blokovanou stranu', simultaneous.exit);
check('uložení řidiče tramvaje používá poslední venkovní pěší polohu', simultaneous.saveOnFoot);

const shore = await ev(() => {
  const g = window.game, vm = g.vehicles, c = g.collision, p = g.player;
  const v = vm.vehicles.find((v) => v.kind === 'boat');
  const pos = v.pos.clone(), heading = v.heading;
  const groundAt = c.groundAt, resolve = c.resolve, inside = c.inside;
  p.spawn(0, 0); vm.enter(v);
  v.pos.set(0, 0, 0); v.heading = 0;
  // Molo na západě, na severu most 8 m nad řekou, na východě břeh uvnitř pilíře.
  c.groundAt = (x, z, hint = Infinity) => z > 1 && hint >= 6.8 ? { y: 8, level: 8, bridge: true, water: false }
    : x < -1 || x > 1 ? { y: 0.6, level: 0.6, bridge: false, water: false }
    : { y: -3, level: 0, bridge: false, water: true };
  c.resolve = (x, z) => ({ x, z, hit: x > 1, nx: 0, nz: 0 });
  c.inside = (x) => x > 1;
  try {
    vm.tryExit();
    return { ok: !vm.current && p.pos.x < -1 && Math.abs(p.pos.y - 0.65) < 0.01, pos: p.pos.toArray() };
  } finally {
    c.groundAt = groundAt; c.resolve = resolve; c.inside = inside;
    v.pos.copy(pos); v.heading = heading; vm.place(v);
    if (vm.current) vm.tryExit();
    p.spawn(0, 0);
  }
});
check('výstup z lodě pod mostem: na volné molo, ne na mostovku ani do pilíře', shore.ok, JSON.stringify(shore));

const ramp = await ev(() => {
  const g = window.game, vm = g.vehicles, c = g.collision, p = g.player;
  const v = vm.vehicles.find((v) => v.kind === 'ebike');
  const pos = v.pos.clone(), heading = v.heading;
  const groundAt = c.groundAt, resolve = c.resolve;
  p.spawn(0, 0); vm.enter(v);
  v.pos.set(0, 0, 0); v.heading = 0; v.speed = 8;
  c.resolve = (x, z) => ({ x, z, hit: false, nx: 0, nz: 0 });
  c.groundAt = (_x, z) => ({ y: z * 0.5, level: z * 0.5, bridge: true, water: false });
  try {
    vm.drive(v, 0.05);
    const depth = c.groundAt(v.pos.x, v.pos.z).y - v.pos.y;
    return { depth, z: v.pos.z };
  } finally {
    c.groundAt = groundAt; c.resolve = resolve;
    v.pos.copy(pos); v.heading = heading; v.speed = 0; vm.tryExit(); vm.place(v);
    p.spawn(0, 0);
  }
});
check('kolo na nájezdu nejede pod povrchem', ramp.z > 0 && ramp.depth <= 1e-6, JSON.stringify(ramp));

const acrossWall = await ev(async () => {
  const { Collision } = await import('/src/world/Collision.ts');
  const { vehicleExit } = await import('/src/vehicles/vehicleExit.ts');
  const c = new Collision({ bbox: window.game.terrain.bbox }, { walls: [] });
  c.groundAt = () => ({ y: 7, level: 7, water: false, bridge: false });
  c.addSegs('test:exit-path', [{ ax: 1.2, az: -4, bx: 1.2, bz: 4, base: 6, top: 11, id: -1 }]);
  return { targetFree: !c.resolve(2, 0, 0.4, 7).hit, exit: vehicleExit(c, { x: 0, y: 7, z: 0 }, 0, 1, false) };
});
check('výstup: volný cíl za zdí není dosažitelný, použije se opačná strana',
  acrossWall.targetFree && acrossWall.exit?.x === -2, JSON.stringify(acrossWall));

const wallExit = await ev(() => {
  const g = window.game, c = g.collision, vm = g.vehicles, p = g.player;
  const v = vm.vehicles.find((v) => v.kind === 'ebike');
  const pos = v.pos.clone(), heading = v.heading;
  p.spawn(0, 0); vm.enter(v);
  v.pos.copy(p.pos); v.heading = 0;
  // Vozidlo už je uvnitř překážky (např. po pozdním načtení stěny); náraz s nulovým odstupem.
  const y = v.pos.y, key = 'test:vehicle-wall';
  c.addSegs(key, [{ ax: 0, az: -4, bx: 0, bz: 4, base: y - 1, top: y + 4, id: -1 }]);
  try {
    const r = c.resolve(0, 0, v.spec.radius, y);
    vm.tryExit();
    return { hit: r.hit, push: Math.hypot(r.x, r.z), safe: !vm.current && !c.resolve(p.pos.x, p.pos.z, 0.4, p.pos.y).hit };
  } finally { c.removeTile(key); v.pos.copy(pos); v.heading = heading; vm.place(v); p.spawn(0, 0); }
});
check('výstup z kola stojícího na ose zdi je mimo překážku', wallExit.hit && wallExit.safe, JSON.stringify(wallExit));

const streamBike = await ev(() => {
  const g = window.game, vm = g.vehicles;
  // Posluchač streamování se stejnou rental POI jako při návratu skutečné dlaždice.
  const tile = { tx: 0, tz: 0, key: 'test:bike', data: { pois: [{ k: 'bicycle_rental', x: 0, z: 0 }], roads: [], trees: new Float32Array(), treeInfo: new Float32Array() } };
  vm.addTile(tile);
  const [original] = vm.tileBikes.get(tile.key);
  g.player.spawn(0, 0); vm.enter(original);
  original.pos.x += 8;
  vm.tryExit(); vm.removeTile(tile);
  const parked = vm.vehicles.includes(original);
  vm.addTile(tile);
  const [v] = vm.tileBikes.get(tile.key);
  vm.enter(v);
  vm.removeTile(tile); vm.addTile(tile);
  const count = vm.vehicles.filter((b) => b.kind === 'ebike' && b.home.x === 0 && b.home.z === 0).length;
  const active = vm.current === v && vm.vehicles.includes(v);
  vm.tryExit(); vm.removeTile(tile);
  g.player.spawn(800, 0); vm.streamParked();
  const pruned = !vm.vehicles.includes(v);
  for (const bike of [...vm.vehicles]) if (bike.kind === 'ebike' && bike.home.x === 0 && bike.home.z === 0) vm.removeVehicle(bike);
  g.player.spawn(0, 0);
  return { active, parked, pruned, count };
});
check('kolo přežije odstreamování zdroje, po návratu zdroje není klon', streamBike.active && streamBike.parked && streamBike.pruned && streamBike.count === 1, JSON.stringify(streamBike));

// --- cíl kurýra a závodu nemaže a nehlásí hra ---
const wp = await ev(async () => {
  const g = window.game, p = g.player.pos;
  window.__notes.length = 0;
  g.setWaypoint({ x: p.x + 5, z: p.z, label: 'kurýr', keep: true });
  await g.waitSim(0.5);
  const kept = !!g.maps.waypoint;
  g.setWaypoint({ x: p.x + 5, z: p.z, label: 'mapa' });
  await g.waitSim(0.5);
  return { kept, plain: !g.maps.waypoint, notes: window.__notes };
});
check('cíl kurýra zůstává a příjezd se nehlásí, cíl z mapy se zruší jednou', wp.kept && wp.plain && wp.notes.filter((n) => /kurýr/.test(n)).length === 0 && wp.notes.filter((n) => /mapa/.test(n)).length === 1, JSON.stringify(wp));

// --- letadlo: plyn a opuštění stránky ---
const fly = () => ev(async () => {
  const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'plane');
  v.paid = true; g.player.spawn(v.pos.x + 3, v.pos.z);
  await g.waitSim(0.2); // uložit poslední pěší polohu ještě před nástupem
  const onFoot = { ...g.safeSpot };
  g.vehicles.enter(v); v.pos.y += 250; v.airborne = true;
  v.vel.set(Math.sin(v.heading) * 50, 0, Math.cos(v.heading) * 50); v.throttle = 0.8;
  return onFoot;
});
await fly();
await ev(() => { const g = window.game; g.time.setDate(2027, 1, 1); g.time.seconds = 7 * 3600; });
await waitSim(0.3);
check('letadlo: po skoku data a hodiny je fyzika konečná', await ev(() => {
  const v = window.game.vehicles.current;
  return v?.airborne && [...v.pos, ...v.vel, ...v.quat, v.speed].every(Number.isFinite);
}));
const thr = () => ev(() => window.game.vehicles.current?.throttle ?? -1);
await page.keyboard.down('ControlLeft'); await waitSim(0.5); await page.keyboard.up('ControlLeft');
const t1 = await thr();
await page.keyboard.down('KeyX'); await waitSim(0.5); await page.keyboard.up('KeyX');
const t2 = await thr();
check('letadlo: plyn ubírá X, ne Ctrl', t1 === 0.8 && t2 >= 0 && t2 < 0.7, `Ctrl ${t1}, X ${t2.toFixed(2)}`);
const leave = () => ev(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
check('za letu se prohlížeč před opuštěním stránky zeptá', await leave());
await ev(() => {
  const g = window.game, v = g.vehicles.current;
  const { x, z } = v.home;
  // Simulované dosednutí na plochu, ne jen přepnutí příznaku 250 m nad zemí.
  v.pos.set(x, g.collision.groundAt(x, z).y, z);
  v.airborne = false; v.vel.set(0, 0, 0); g.vehicles.tryExit(); g.player.spawn(-1200, 60, 0);
});
await waitSim(0.3);
check('pěšky stránku opustí bez dotazu', !(await leave()));

// --- uložení ---
const onFoot = await fly();
const hidden = await ev(() => { const g = window.game; g.economy.money = -700; window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem('prague-life-save')); });
check('odchod ze stránky (pagehide) za letu uloží stav pěšky, nikoli výšku letu',
  hidden.money === -700 && hidden.pos[0] === onFoot.x && hidden.pos[1] === onFoot.z && hidden.height === onFoot.y);
page.on('dialog', (d) => d.accept()); // případná ochrana před odchodem z letu při reloadu
reloading = true;
await page.reload();
await boot();
reloading = false;
const restored = await st();
check('dluh a poslední pěší poloha přežijí načtení za letu',
  restored.money === -700 && restored.mode === 'foot' && Math.hypot(restored.x - onFoot.x, restored.z - onFoot.z) < 2);
check('načtení nezačne v letadle ani neobnoví plyn', await ev(() => {
  const g = window.game;
  return !g.vehicles.current && g.vehicles.vehicles.filter((v) => v.kind === 'plane').every((v) => !v.airborne && v.throttle === 0);
}));
await ev(() => { Storage.prototype.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('plno', 'QuotaExceededError'); }; });
const bad = await phone('[data-a="save"]');
check('selhání uložení se ohlásí', bad.notes.some((n) => /nepodařilo uložit/.test(n)) && !bad.notes.some((n) => /^Postup uložen/.test(n)) && bad.money === -700, JSON.stringify(bad.notes));
await page.keyboard.press('KeyP');
await ev(() => { Storage.prototype.setItem = Storage.prototype.__set; });
await waitSim(0.2);
const good = await phone('[data-a="save"]');
check('další uložení projde', good.notes.some((n) => /^Postup uložen/.test(n)), JSON.stringify(good.notes));

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
console.log(fails.length ? `SELHALO ${fails.length}: ${fails.join('; ')}` : 'VŠE OK');
process.exit(fails.length ? 1 : 0);
