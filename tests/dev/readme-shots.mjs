// Screenshoty do README: node tests/dev/readme-shots.mjs [výstupní složka] [filtr]
// Vyžaduje běžící `npm run dev` a Chrome s GPU (README: UHD 630). PW_SWIFTSHADER=1 = softwarový WebGL (cloud,
// kontrolní snímky; čekání 5× delší a před snímkem dotažení dlaždic).
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'docs/screenshots';
const only = process.argv[3];
const T = soft ? 5 : 1;
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }); // české texty (jazyk podle prohlížeče)
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
// jasno: snímky porovnatelné mezi běhy (hra jinak bere reálné počasí v Praze)
await page.evaluate(() => { const g = window.game; g.economy.money = 100000; g.hud.notify = () => {}; g.city.weather.force('clear', 48, true); });
await page.waitForTimeout(1500);
// vzdálené bloky a zástupci věží na obzoru se staví na pozadí až po startu
await page.waitForFunction(() => { const g = window.game; return g.world.stats.farMs > 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 60000 * T });
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms * T);
const key = async (code, ms) => { await page.keyboard.down(code); await wait(ms); await page.keyboard.up(code); };
const want = (n) => !only || n.startsWith(only);
const shot = async (n) => {
  // softwarové WebGL: dlaždice kolem hráče se načítají pomaleji
  if (soft) await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 120000 }).catch(() => {});
  if (await ev(() => window.game.paused)) throw new Error(`${n}: hra je v pauze`);
  await ev(() => { document.getElementById('hud-notify').innerHTML = ''; });
  await page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 82 });
  console.log('✓', n);
};
const hour = (h) => ev((h) => { window.game.time.seconds = h * 3600; }, h);
// jasno až po snímku s novým datem: platnost `force` se počítá od hodiny posledního snímku a po skoku data by hned vypršela
const clearSky = () => ev(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.game.city.weather.force('clear', 48, true);
});
const view = (lat, lon, yaw, pitch, dist) => {
  const [x, z] = toLocal(lat, lon);
  return ev(([x, z, yaw, pitch, dist]) => {
    const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
    g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, yaw, pitch, dist]);
};
const reset = () => ev(() => {
  const g = window.game;
  if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.current.airborne = false; g.vehicles.tryExit(); }
  if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding);
  if (g.interiors.scene) g.interiors.exit();
  g.maps.toggleBig(false);
  if (g.paused) g.setPaused(false); // otevřený dialog nebo pauza nesmí přejít do dalšího záběru
});

if (want('charles-bridge')) { await hour(12.5); await view(50.08642, 14.41200, -Math.PI / 2 - 0.15, 0.08, 9); await wait(2500); await shot('charles-bridge'); }
// gotické věže (#45): hráč v lokálních souřadnicích (x, z) a pohled na střed věže z TOWERS (src/world/landmarkRules.ts)
const lookAt = (x, z, tx, tz, pitch, dist, off = 0) => ev(([x, z, yaw, pitch, dist]) => {
  const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
  g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
}, [x, z, Math.atan2(tx - x, tz - z) + off, pitch, dist]);
if (want('bridge-tower')) { await hour(14.5); await ev(() => window.game.city.weather.force('clear', 6, true)); await lookAt(-656.8, 119.4, -550.56, 147.88, -0.02, 7, 0.16); await wait(3000); await shot('bridge-tower'); }
if (want('powder-tower')) { await hour(13); await ev(() => window.game.city.weather.force('clear', 6, true)); await lookAt(362, 29.5, 462.04, 28.31, -0.1, 7, -0.12); await wait(3000); await shot('powder-tower'); }
// památky F5 (#60): Týnský chrám přes Staroměstské náměstí s pomníkem mistra Jana Husa a vánočním stromem, orloj při
// průvodu apoštolů (odbití ve 12 h, asi 11 s po něm jsou apoštolové v okénkách) s Týnem v pozadí
if (want('tyn')) { await hour(13); await ev(() => window.game.city.weather.force('clear', 48, true)); await lookAt(-30, 10, 80.5, -17.5, -0.3, 7, 0.15); await wait(3000); await shot('tyn'); }
// fasády zblízka: štuk, štít a arkýř na jižní straně Staroměstského náměstí, sgrafita domu U Minuty
if (want('facades')) { await hour(13); await ev(() => window.game.city.weather.force('clear', 48, true)); await lookAt(14, 32, 34, 66, -0.25, 4, 0.22); await wait(3000); await shot('facades'); }
if (want('sgraffito')) { await hour(13); await ev(() => window.game.city.weather.force('clear', 48, true)); await lookAt(-76, 79, -92, 84, -0.3, 3, -0.25); await wait(3000); await shot('sgraffito'); }
// Hladová zeď na svahu Petřína (world/cityWalls.ts)
if (want('hunger-wall')) { await hour(12.5); await ev(() => window.game.city.weather.force('clear', 48, true)); await lookAt(-1352, 768, -1300, 752, 0.12, 6, 0); await wait(4000); await shot('hunger-wall'); }
// Hrad s katedrálou přes Vltavu ze Smetanova nábřeží
if (want('castle')) { await hour(11); await ev(() => window.game.city.weather.force('clear', 48, true)); await lookAt(-579, 392, -1500, -250, -0.02, 4, 0.2); await wait(4000); await shot('castle'); }
if (want('orloj')) {
  const orlojView = () => ev(() => {
    const g = window.game, p = g.landmarks.orlojPos;
    g.player.spawn(p.x - 4, p.z + 10, 0);
    g.rig.yaw = Math.atan2(p.x - g.player.pos.x, p.z - g.player.pos.z) - 0.3; g.rig.pitch = -0.3;
    g.rig.targetDistance = 4; g.rig.distance = 4; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await orlojView(); await wait(3000);
  await ev(() => { const g = window.game; g.time.seconds = 12 * 3600 - 2; g.time.advance(3); g.city.weather.force('clear', 48, true); });
  await wait(8000); await orlojView(); await wait(700);
  await shot('orloj');
}
if (want('aerial')) { await hour(12.5); await view(50.08500, 14.41500, -Math.PI / 2, 0.75, 400); await wait(3000); await shot('aerial'); }
if (want('oldtown')) { await hour(13); await view(50.08745, 14.42095, Math.PI / 2 + 0.3, 0.22, 24); await wait(2500); await shot('oldtown'); }
if (want('night')) { await hour(18.5); await view(50.08642, 14.41200, -Math.PI / 2 - 0.15, 0.1, 10); await wait(3000); await shot('night'); await hour(12.5); }

if (want('tram')) {
  await hour(11);
  await ev(async () => {
    const g = window.game;
    for (let i = 0; i < 200; i++) {
      const car = g.transitSys.cars.find((c) => c.kind === 'tram' && c.dwell > 3);
      if (car) { g.player.spawn(car.mesh.position.x, car.mesh.position.z); g.transitSys.board(car); return; }
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  await wait(12000);
  await ev(() => { const r = window.game.rig; r.targetDistance = 22; r.pitch = 0.32; });
  await wait(2500);
  await shot('tram'); await reset();
}
if (want('plane')) {
  await hour(14);
  await ev(() => { const g = window.game; const v = g.vehicles.vehicles.find((v) => v.kind === 'plane'); g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); v.throttle = 1; });
  await wait(2000); await page.keyboard.down('KeyS'); await wait(2000); await page.keyboard.up('KeyS'); await wait(4000);
  await shot('plane'); await reset();
}
if (want('boat')) {
  await hour(15);
  // loď uprostřed Vltavy nad Karlovým mostem, příď na jih k mostu
  const [bx, bz] = toLocal(50.0885, 14.4128);
  await ev(([bx, bz]) => { const g = window.game; const v = g.vehicles.vehicles.find((v) => v.kind === 'boat'); v.pos.x = bx; v.pos.z = bz; v.heading = 0.15; g.player.spawn(bx + 2, bz); g.vehicles.enter(v); }, [bx, bz]);
  await key('KeyW', 1500);
  await ev(() => { const r = window.game.rig; r.targetDistance = 14; r.pitch = 0.2; });
  await wait(1500);
  await shot('boat'); await reset();
}
if (want('metro')) {
  await ev(async () => {
    const g = window.game; const st = g.transit.metroStations;
    const a = st.find((s) => s.name === 'Staroměstská'), z = st.find((s) => s.name === 'Muzeum');
    g.player.spawn(a.entrances[0].x, a.entrances[0].z);
    g.metro.start(a, z, { minutes: 6, stops: ['Můstek', 'Muzeum'] });
  });
  await wait(2500); await shot('metro'); await wait(9000);
}
if (want('interior')) {
  await ev(async () => {
    const g = window.game; const d = g.places.doors.find((d) => d.type === 'pub') ?? g.places.doors[0];
    g.player.spawn(d.x, d.z); g.interiors.enter(d.type, d.name ?? 'Hospoda', d.x, d.z, d.seed); // jako Places: dveře bez jména z OSM mají obecné jméno
  });
  await wait(1200); await key('KeyW', 900); await wait(500);
  await shot('interior'); await reset();
}
if (want('zoo')) {
  // Údolí slonů v Zoo Praha (sobota dopoledne)
  await ev(() => { const g = window.game; g.time.setDate(2026, 12, 5); g.time.seconds = 11 * 3600; g.attractions.buyTicket('zoo', 330, 'Zoo Praha'); g.player.spawn(-1085, -3480, 0); });
  await clearSky();
  await page.waitForFunction(() => { const g = window.game; if (Math.hypot(g.player.pos.x + 1085, g.player.pos.z + 3480) > 200) g.player.spawn(-1085, -3480, 0); return g.attractions.zoo.built; }, null, { timeout: 90000, polling: 500 });
  await wait(1500);
  await ev(() => {
    const g = window.game, an = g.attractions.zoo.animals.find((a) => a.sp === 'elephant');
    const px = an.enc.x + 15, pz = an.enc.z + 4;
    g.player.spawn(px, pz, 0);
    g.rig.yaw = Math.atan2(an.enc.x - px, an.enc.z - pz) + 0.3; g.rig.pitch = 0.2;
    g.rig.targetDistance = 7; g.rig.distance = 7; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await wait(2500); await shot('zoo');
  await ev(() => window.game.time.setDate(2026, 12, 1));
}
if (want('traffic')) {
  // Karlovo náměstí: auta u stop čáry před semaforem a navigační pás k cíli
  await hour(12.3);
  const [kx, kz] = toLocal(50.0776, 14.4196), muz = toLocal(50.0790, 14.4310);
  await ev(async ({ kx, kz, muz }) => {
    const g = window.game, tr = g.roads.traffic, gr = g.roads.graph;
    g.city.weather.force('clear', 6, true);
    tr.maxCars = 70; tr.density = 2.5; // hustší provoz jen pro snímek
    g.player.spawn(kx + 30, kz + 30);
    await new Promise((r) => setTimeout(r, 1500));
    const dist = (s) => Math.hypot(s.x - kx, s.z - kz);
    const st = tr.stops.filter((s) => dist(s) < 600 && (s.forward ? s.s : gr.d.edges.len[s.edge] - s.s) > 50).sort((a, b) => dist(a) - dist(b))[0];
    window.__stop = st;
    g.player.spawn(st.x + 14, st.z + 14);
    g.setWaypoint({ x: muz[0], z: muz[1], label: 'Národní muzeum' });
  }, { kx, kz, muz });
  await wait(18000);
  await ev(() => {
    const g = window.game, st = window.__stop;
    g.rig.yaw = Math.atan2(st.x - g.player.pos.x, st.z - g.player.pos.z) - 0.25; g.rig.pitch = 0.42;
    g.rig.targetDistance = 26; g.rig.distance = 26; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await wait(1200); await shot('traffic');
  await ev(() => { const g = window.game; g.setWaypoint(null); g.roads.traffic.maxCars = 28; g.roads.traffic.density = 1; });
}
if (want('trolleybus')) {
  await ev(() => window.game.time.setDate(2026, 12, 7));
  await hour(12); await clearSky();
  // vůz linky 53 kousek před třetí zastávkou, do které dojede a zastaví sám
  await ev(() => {
    const g = window.game, c = window.__tb = g.transitSys.cars.find((c) => c.line.route.short === '53');
    c.next = 2; c.s = c.line.stopS[2] - 40; c.speed = 4; c.dwell = 0; c.stoppedAt = -1;
    const [x, z] = c.line.track.sample(c.line.stopS[2]);
    g.player.spawn(x + 4, z + 4); g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.waitForFunction(() => window.__tb.dwell > 5 && window.__tb.mesh.visible, null, { timeout: 60000 * T });
  // hráč na chodníku šikmo před vozem
  await ev(() => {
    const g = window.game, p = window.__tb.mesh.position, f = window.__tb.mesh.getWorldDirection(new p.constructor());
    g.player.spawn(p.x + f.x * 14 - f.z * 2, p.z + f.z * 14 + f.x * 2);
    g.rig.yaw = Math.atan2(p.x - g.player.pos.x, p.z - g.player.pos.z) - 0.25; g.rig.pitch = 0.12;
    g.rig.targetDistance = 6; g.rig.distance = 6; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await wait(400); await shot('trolleybus');
}
if (want('fountain')) {
  // Křižíkova fontána: večerní show po pronájmu (léto)
  const fb = await ev(() => { const g = window.game; g.time.setDate(2027, 7, 15); g.time.seconds = 21.8 * 3600; return g.attractions.fountain.booth; });
  await clearSky();
  await ev((fb) => window.game.player.spawn(fb.x, fb.z + 1), fb);
  await page.waitForFunction(() => window.game.attractions.fountain.built, null, { timeout: 90000 });
  await wait(500);
  await ev(() => window.game.attractions.fountain.rent()); await wait(300);
  await page.keyboard.press('Digit1'); await wait(400);
  // pohled z jihovýchodní strany přes bazén k hledišti (tribuna stojí na severozápadě a zezadu by bazén zakryla);
  // u, v = souřadnice v rámci bazénu (u podél, v napříč, ROT = −0,27 jako v src/attractions/Fountain.ts)
  await ev(([u, v, pitch]) => {
    const g = window.game, fc = g.attractions.fountain.center, c = Math.cos(-0.27), s = Math.sin(-0.27);
    g.player.spawn(fc.x + u * c - v * s, fc.z + u * s + v * c, 0);
    g.rig.yaw = Math.atan2(fc.x - g.player.pos.x, fc.z - g.player.pos.z) + 0.12; g.rig.pitch = pitch;
    g.rig.targetDistance = 6; g.rig.distance = 6; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [4, 17, 0.14]);
  // choreografie se mění: počkat na crescendo, kdy hlavní trysky stříkají vysoko nad tribunu
  await page.waitForFunction(() => Math.max(...window.game.attractions.fountain.uniforms.uH.value) > 15, null, { timeout: 80000, polling: 100 });
  await shot('fountain');
  await ev(() => { const g = window.game; g.attractions.fountain.stopShow(); if (g.paused) g.setPaused(false); g.time.setDate(2026, 12, 1); g.time.seconds = 12 * 3600; });
}
if (want('airport')) {
  // večerní přiblížení na dráhu 24 Letiště Václava Havla (PAPI, světla dráhy, vodítko ILS)
  await hour(16.4); await clearSky(); // po západu Slunce (1. 12. v 16:01)
  await ev(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'plane');
    g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v);
    v.pos.y += 600; v.airborne = true; v.throttle = 0.6; v.gearDown = true;
  });
  await page.waitForFunction(() => window.game.airport.region.state === 'ready' && window.game.airport.airport, null, { timeout: 120000 });
  const setApproach = () => ev(() => {
    const g = window.game, v = g.vehicles.current, a = g.airport.airport;
    const rw = a.data.runways.find((r) => r.ref === '06/24'), end = rw.ends[1];
    const ux = Math.sin(end.course), uz = -Math.cos(end.course), d = 1800, thrY = a.height(end.x, end.z);
    v.pos.set(end.x - ux * d, thrY + Math.tan(3 * Math.PI / 180) * (d + 300), end.z - uz * d);
    const E = v.model.root.rotation.constructor;
    v.quat.setFromEuler(new E(0.03, Math.atan2(ux, uz), 0, 'YXZ'));
    v.vel.set(ux * 25, -1.3, uz * 25); v.flaps = 2; v.gearDown = true; v.throttle = 0.45; v.airborne = true;
    g.rig.yaw = Math.atan2(ux, uz); g.rig.pitch = 0.12; g.rig.targetDistance = 16; g.rig.distance = 16;
  });
  await setApproach(); await wait(6000); // dlaždice letiště a okolí
  await setApproach(); await wait(1800);
  await shot('airport'); await reset();
}
if (want('map')) {
  await view(50.08745, 14.42095, 0, 0.1, 8);
  await ev(() => window.game.maps.toggleBig(true)); await wait(800);
  await shot('map'); await reset();
}
console.log(errs.length ? 'CHYBY: ' + errs.slice(0, 5).join(' | ') : 'bez chyb');
await b.close();
