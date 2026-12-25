// Police patrol: a real signal-controlled junction, visible hand signals, priority over lights, mouse/keyboard/touch,
// and AI yielding. A/B screenshots use the same centre node before and during the control duty.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { EDGE } from '../../src/data/roadCodec.mjs';

const arg = (key, fallback) => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const shots = arg('shots', 'test-results/mission-police');
mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', hasTouch: true });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const check = (ok, message) => { console.log(`${ok ? '✓' : '✗'} ${message}`); if (!ok) failed = true; };
let failed = false;

try {
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/?title=0');
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.evaluate(() => { window.game.police.service = null; }); // hlídka z telefonu patří režimům bez placené služby; službu ověřuje service-duty.mjs
  await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 });
  const [x, z] = toLocal(50.0794, 14.4376);
  const target = await page.evaluate(async ({ x, z }) => {
    const g = window.game, traffic = g.roads.traffic;
    const junction = traffic.nearestSignalizedJunction(x, z, 220);
    if (!junction) throw new Error('V okolí pevné zkušební kamery není signální křižovatka.');
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 24, true);
    traffic.maxCars = 24;
    traffic.emergencyAt = Infinity;
    g.player.spawn(junction.x, junction.z, junction.heading);
    g.rig.yaw = junction.heading + Math.PI;
    g.rig.pitch = 0.2;
    g.rig.targetDistance = 10;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    for (let i = 0; i < 200 && !g.world.isAreaLoaded(junction.x, junction.z, 400); i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 1200));
    return junction;
  }, { x, z });
  check(target.nodes.length > 0, `křižovatka ${target.node} má ${target.nodes.length} řízených uzlů`);
  await page.waitForFunction(() => document.querySelectorAll('#hud-notify .notify').length === 0, null, { timeout: 10_000 }).catch(() => {});
  await page.screenshot({ path: `${shots}/before.png` });

  // Přijetí služby běžnou cestou přes telefon a policejní aplikaci.
  await page.keyboard.press('KeyP');
  await page.locator('#phone [data-a="police"]').click();
  await page.locator('#dialog .opts button').first().click();
  await page.keyboard.press('KeyP');
  await page.locator('#phone [data-a="police"]').click();
  await page.locator('#dialog .opts button').filter({ hasText: 'Převzít řízení křižovatky' }).click();
  await page.waitForFunction(() => !!window.game.police.intersection.assignment, null, { timeout: 10_000 });
  await page.waitForFunction(() => !!window.game.police.intersection.colleague, null, { timeout: 5_000 });
  check(await page.evaluate(() => {
    const g = window.game, colleague = g.police.intersection.colleague;
    return colleague.avatar.root.parent === g.scene && g.roads.traffic.manualControl?.node === colleague.control.node;
  }), 'při nahlášeném výpadku řídí dopravu viditelný kolega z NPC');
  // Cestu ke křižovatce smí hráč absolvovat služebním vozem; úkol se nástupem nezruší a převzít ho jde až pěšky.
  check(await page.evaluate(async () => {
    const g = window.game, p = g.police, car = p.patrolVehicle;
    const back = { x: g.player.pos.x, z: g.player.pos.z, h: g.player.heading };
    g.vehicles.enter(car);
    await g.waitSim(0.5);
    const kept = !!p.intersection.assignment && g.vehicles.current === car && !p.intersection.active;
    g.vehicles.tryExit();
    g.player.spawn(back.x, back.z, back.h);
    await g.waitSim(0.5);
    return kept && !!p.intersection.assignment && g.player.mode === 'foot';
  }), 'nástup do služebního vozu výjezd ke křižovatce nezruší');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('#hud-police-control:not([hidden])', { timeout: 10_000 });
  await page.waitForFunction(() => window.game.police.intersection.active && window.game.player.mode === 'cutscene', null, { timeout: 10_000 });
  const started = await page.evaluate(async () => {
    // Paže se zvedá v čase simulace; na pomalém stroji by skutečný čas nestačil.
    await window.game.waitSim(1);
    const g = window.game, control = g.roads.traffic.manualControl;
    const dark = g.roads.traffic.signalStops.filter(s => control.nodes.includes(s.node)).every(s => g.roads.traffic.colorOf(s) === 'off');
    return {
      control: control?.gesture,
      dark,
      lights: g.roads.traffic.signalStops.filter(s => control.nodes.includes(s.node)).length,
      rightArm: g.player.avatar.bones[6].rotation.z,
      uniform: g.player.avatar.shirtColor.getHexString(),
      cap: !!g.player.avatar.root.getObjectByName('police-cap'),
      baton: !!g.player.avatar.root.getObjectByName('traffic-baton'),
      panel: !document.getElementById('hud-police-control').hidden,
    };
  });
  check(started.control === 'caution' && started.dark && started.lights > 0, `výpadek semaforů: ${started.lights} čoček zhaslo`);
  check(started.rightArm < -2.4 && started.cap && started.baton && started.uniform !== 'ff0000', `postava má služební výstroj, směrovku a viditelné Pozor (${JSON.stringify({ paže: started.rightArm, čepice: started.cap, směrovka: started.baton, uniforma: started.uniform })})`);
  check(started.panel, 'ovládací panel je vidět');
  const steady = await page.evaluate(() => {
    const it = window.game.police.intersection, panel = document.getElementById('hud-police-control');
    const button = panel.querySelector('[data-control-command="stop"]'), before = panel.querySelector('.police-control-detail').textContent;
    button.focus();
    it.passages += 7; it.refreshPanel(true); it.passages -= 7;
    const changed = panel.querySelector('.police-control-detail').textContent !== before;
    const kept = button.isConnected && document.activeElement === button;
    button.blur();
    return { changed, kept };
  });
  check(steady.changed && steady.kept, 'průběžné údaje se mění bez výměny tlačítek a ztráty fokusu');
  const activeBudget = await page.evaluate(() => window.game.telemetry.snapshot());
  check(activeBudget.calls <= 150 && activeBudget.triangles <= 400_000,
    `aktivní řízení je v rozpočtu (${activeBudget.calls} draw, ${activeBudget.triangles} tr.)`);
  await page.waitForFunction(() => document.querySelectorAll('#hud-notify .notify').length === 0, null, { timeout: 10_000 }).catch(() => {});
  await page.screenshot({ path: `${shots}/after.png` });

  // Myš: Stůj. Klávesnice: Pozor. Dotyk: otočení těla při Pozor. Volno pustí nový směr až po vyklizení středu.
  await page.click('#hud-police-control [data-control-command="stop"]');
  await page.waitForFunction(() => window.game.roads.traffic.manualControl?.gesture === 'stop', null, { timeout: 15_000 });
  await page.keyboard.press('Digit2');
  await page.waitForFunction(() => window.game.roads.traffic.manualControl?.gesture === 'caution', null, { timeout: 5_000 });
  const turnButton = await page.locator('#hud-police-control [data-control-command="turnLeft"]').boundingBox();
  if (!turnButton) throw new Error('Tlačítko pro dotykové otočení není vidět.');
  const oldHeading = await page.evaluate(() => window.game.roads.traffic.manualControl.heading);
  await page.touchscreen.tap(turnButton.x + turnButton.width / 2, turnButton.y + turnButton.height / 2);
  const turned = await page.waitForFunction((h) => Math.abs(Math.abs(window.game.roads.traffic.manualControl.heading - h) - Math.PI / 2) < 0.15, oldHeading,
    { timeout: 5_000 }).then(() => true, () => false);
  check(turned, 'dotykové tlačítko otočí policistu do nové osy');
  await page.click('#hud-police-control [data-control-command="go"]');
  await page.waitForFunction(() => window.game.police.intersection.pending?.gesture === 'go' || window.game.roads.traffic.manualControl?.gesture === 'go', null, { timeout: 5_000 });
  // Když je prostor volný, Volno se nastaví hned; jinak Pozor zůstane až do odjezdu vozidel.
  await page.waitForFunction(() => window.game.roads.traffic.manualControl?.gesture === 'go', null, { timeout: 20_000 });
  check(await page.evaluate(() => window.game.roads.traffic.manualControl.gesture === 'go'), 'Volno následuje po bezpečném vyklizení středu');

  const walking = await page.evaluate(() => {
    const g = window.game, control = g.roads.traffic.manualControl;
    g.peds.transitNow = [];
    const mayStart = heading => g.peds.mayEnter({ y: g.player.pos.y }, {
      c: { node: control.node, ctrl: control.ctrl, x: control.x, z: control.z,
        ax: Math.sin(heading), az: Math.cos(heading), carStamp: -1, danger: false },
      pts: [], cum: [0], len: 8, speed: 1.3,
    }, null, null);
    const acrossStopped = mayStart(control.heading + Math.PI / 2);
    const acrossOpen = mayStart(control.heading);
    control.gesture = 'caution';
    const duringCaution = mayStart(control.heading + Math.PI / 2);
    control.gesture = 'go';
    return { acrossStopped, acrossOpen, duringCaution };
  });
  check(walking.acrossStopped && !walking.acrossOpen && !walking.duringCaution,
    'chodci vstoupí jen přes zastavenou osu a během Pozor čekají');

  // Place a live tram from a GTFS route that crosses this junction; it must brake before the police-held axis.
  const tram = await page.evaluate(async () => {
    const g = window.game, transit = g.transitSys, control = g.roads.traffic.manualControl;
    const line = transit.lines.filter(l => l.route.mode === 'tram').map(l => ({ line: l, ...l.track.project(control.x, control.z), heading: l.track.sample(l.track.project(control.x, control.z).s)[2] }))
      .filter(v => v.d <= control.radius + 5 && Math.abs(Math.sin(v.heading - control.heading)) < Math.sin(Math.PI / 4))
      .sort((a, b) => a.d - b.d)[0]?.line;
    if (!line) return { error: 'V dosahu světelné křižovatky není tramvajová trať.' };
    const car = transit.cars.find(c => c.kind === 'tram' && c.line.track === line.track);
    if (!car) return { error: `Není vytvořen spoj na tramvajové trati ${line.route.short}.` };
    const projection = line.track.project(control.x, control.z);
    const stopS = projection.s - control.radius - 1.5;
    const old = { line: car.line, s: car.s, speed: car.speed, dwell: car.dwell, next: car.next, temp: car.temp, stoppedAt: car.stoppedAt };
    car.line = line; car.s = stopS - 60; car.speed = 10; car.dwell = 0; car.next = line.stopS.findIndex(s => s > stopS);
    if (car.next < 0) car.next = line.stopS.length;
    car.temp = true; car.stoppedAt = -1;
    await g.waitSim(18);
    const result = { speed: car.speed, gap: stopS - car.s, line: line.route.short };
    Object.assign(car, old);
    await g.waitSim(0.1);
    return result;
  });
  if (tram.error) throw new Error(tram.error);
  check(tram.speed < 0.5 && tram.gap > -1.5 && tram.gap < 3, `tramvaj ${tram.line} zabrzdil před křižovatkou (${tram.speed.toFixed(2)} m/s)`);

  // Vlož dvě zkušební AI auta na příčné přístupy: vozidlo z čela/zad musí zastavit, boční směr má volno.
  const traffic = await page.evaluate(async (flags) => {
    const g = window.game, tr = g.roads.traffic, gr = g.roads.graph, control = tr.manualControl, d = gr.d;
    for (let i = tr.cars.length - 1; i >= 0; i--) {
      if (Math.hypot(tr.cars[i].x - control.x, tr.cars[i].z - control.z) < 90) tr.cars.splice(i, 1);
    }
    const candidates = [];
    const node = control.node;
    for (let e = 0; e < d.edges.a.length; e++) {
      const a = d.edges.a[e], b = d.edges.b[e], f = d.edges.flags[e], len = d.edges.len[e];
      if (b === node && f & flags.CAR_F) candidates.push({ edge: e, forward: true, heading: gr.pointAt(e, Math.max(0, len - 30), {}).h });
      if (a === node && f & flags.CAR_B) candidates.push({ edge: e, forward: false, heading: gr.pointAt(e, Math.min(len, 30), {}).h + Math.PI });
    }
    const diff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d <= -Math.PI) d += Math.PI * 2; return d; };
    const blocked = candidates.find(c => Math.min(Math.abs(diff(control.heading, c.heading)), Math.abs(Math.abs(diff(control.heading, c.heading)) - Math.PI)) < 0.42);
    const open = candidates.find(c => Math.abs(Math.abs(diff(control.heading, c.heading)) - Math.PI / 2) < 0.42);
    if (!blocked || !open) return { error: 'nejsou alespoň dva kolmé příjezdy', headings: candidates.map(c => c.heading) };
    const spawn = c => tr.spawnAt(c.edge, c.forward, d.edges.len[c.edge] - 50, 7, 0, 'car');
    const stopped = spawn(blocked), moving = spawn(open);
    await g.waitSim(18);
    return {
      stoppedSpeed: stopped?.v ?? -1,
      stoppedRemaining: d.edges.len[stopped.edge] - stopped.s,
      movingDistance: moving?.odo ?? -1,
      headingDifference: Math.abs(diff(control.heading, blocked.heading)),
    };
  }, EDGE);
  if (traffic.error) throw new Error(traffic.error);
  check(traffic.stoppedSpeed < 0.6 && traffic.stoppedRemaining > 3, `čelní příjezd stojí před stopčárou (${traffic.stoppedSpeed.toFixed(2)} m/s)`);
  check(traffic.movingDistance > 20, `boční příjezd projel na Volno (${traffic.movingDistance.toFixed(1)} m)`);

  await page.click('#hud-police-control [data-control-command="finish"]');
  await page.waitForFunction(() => !window.game.police.intersection.active && window.game.player.mode === 'foot', null, { timeout: 10_000 });
  check(await page.locator('#hud-notify .notify').filter({ hasText: 'Služba ukončena' }).count() > 0, 'služba zobrazí hodnocení plynulosti');
  check(await page.evaluate(() => window.game.roads.traffic.manualControl === null && document.getElementById('hud-police-control').hidden), 'po ukončení se semafory a běžné ovládání obnoví');
} catch (error) {
  failed = true;
  console.error('✗ výjimka:', error?.stack ?? error);
  await page.screenshot({ path: `${shots}/error.png` }).catch(() => {});
}

check(errors.length === 0, errors.length ? `chyby v konzoli: ${errors.join(' | ')}` : 'bez chyb v konzoli');
await browser.close();
process.exit(failed ? 1 : 0);
