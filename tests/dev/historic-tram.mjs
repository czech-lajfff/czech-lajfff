// Historická linka 41: modelované sezóny, zimní pauza, jízdní řád, nástup a zvláštní jízdné.
// HISTORIC_TRAM_BASE=1 pořídí stejný záběr bez linky 41 na main pro vizuální srovnání.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const base = process.env.HISTORIC_TRAM_BASE === '1';
const out = process.env.HISTORIC_TRAM_OUT ?? 'test-results/historic-tram';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
url.searchParams.set('lang', 'cs');
url.searchParams.set('mode', 'sports'); // ověřuje i herní víkend mimo doloženou sezonu
const [depotX, depotZ] = toLocal(50.0938847, 14.3898717);
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page, [2026, 9, 5]);
  await page.goto(url.href);
  await checkRenderer(page);
  // Dostupné režimy spouštějí hru přímo; čekáme na dokončení startu místo neexistujícího tlačítka.
  await page.waitForFunction(() => window.game && !document.getElementById('loading'), null, { timeout: 180_000 * T });
  await clearWeather(page);

  const setScene = async (date, seconds) => {
    await page.evaluate(({ date, seconds, planetX, planetZ }) => {
      const g = window.game;
      g.time.setDate(...date);
      g.time.seconds = seconds;
      g.time.paused = true;
      const line = g.transitSys.historicLine;
      const baseLine = g.transitSys.lines.find(l => l.route.short === '1' && l.variant.dir === 0);
      const baseStop = baseLine?.variant.stops.findIndex(s => s.name === 'Vozovna Střešovice') ?? -1;
      const basePoint = baseLine && baseStop >= 0 ? baseLine.track.sample(baseLine.stopS[baseStop]) : [planetX, planetZ, 0];
      const [x, z, h] = line ? line.track.sample(line.stopS[0]) : basePoint;
      const rightX = -Math.cos(h), rightZ = Math.sin(h);
      const forwardX = Math.sin(h), forwardZ = Math.cos(h);
      const viewX = x - forwardX * 8, viewZ = z - forwardZ * 8;
      g.player.spawn(x + rightX * 5, z + rightZ * 5, h);
      g.rig.update = () => {
        const vy = g.terrain.heightAt(viewX, viewZ);
        g.camera.position.set(viewX + rightX * 12 - forwardX * 5, vy + 5, viewZ + rightZ * 12 - forwardZ * 5);
        g.camera.lookAt(viewX, vy + 1.55, viewZ);
      };
      g.economy.money = 1000;
    }, { date, seconds, planetX: depotX, planetZ: depotZ });
    await page.waitForFunction(([x, z]) => {
      const g = window.game, p = g.player.pos;
      return Math.hypot(p.x - x, p.z - z) < 25 && g.world.isAreaLoaded(p.x, p.z, 450) && !g.world.lodPending && !g.world.pendingApply;
    }, [depotX, depotZ], { timeout: 120_000 * T });
    await waitForSim(page, 0.8, Math.max(30_000, (0.8) * 6000));
  };

  // Before and after: same viewpoint beside the Planetarium stop, which has no regular GTFS service.
  await setScene([2026, 9, 5], 10 * 3600 + 30 * 60);
  if (base) {
    await page.screenshot({ path: `${out}/historicka-tramvaj-pred.jpg`, quality: 92 });
    assert.deepEqual(errors, []);
    console.log('✓ Snímek main bez hratelné linky 41 uložen.');
  } else {
    const model = await page.evaluate(() => {
      const g = window.game, sys = g.transitSys, car = sys.cars.find(c => c.historic);
      if (!sys.historicLine || !car) throw Error('Linka 41 nebo její souprava v Transit chybí');
      return {
        dateState: sys.lineActive(sys.historicLine),
        carVisible: car.mesh.visible && car.extra?.some(m => m.visible),
        stop: sys.historicLine.variant.stops[car.stoppedAt]?.name,
        stops: sys.historicLine.variant.stops.length,
        parts: car.extra?.length,
        length: car.length,
      };
    });
    assert.equal(model.dateState, true);
    await page.waitForFunction(() => {
      const c = window.game.transitSys.cars.find(c => c.historic);
      return c?.mesh.visible && c.stoppedAt === 0 && c.dwell > 1;
    }, null, { timeout: 15_000 * T });
    assert.equal(model.stops, 27);
    assert.equal(model.parts, 1);
    assert.ok(model.length > 15 && model.length < 17, JSON.stringify(model));
    assert.ok(model.carVisible || await page.evaluate(() => window.game.transitSys.cars.find(c => c.historic)?.mesh.visible));
    await page.screenshot({ path: `${out}/historicka-tramvaj-po.jpg`, quality: 92 });

    // V zimní pauze jízdní řád nepřipisuje dopravci žádný konkrétní rok návratu.
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 12, 18); g.time.seconds = 12 * 3600; g.time.paused = true;
      g.transitSys.update(0.05);
      g.transitSys.openHistoricTimetable(0);
    });
    const winter = await page.locator('#dialog').innerText();
    assert.match(winter, /zimní přestávce/i);
    assert.doesNotMatch(winter, /2026|2027/);
    assert.match(winter.replace(/\u00a0/g, ' '), /150 Kč/);
    assert.match(winter, /PID ani Lítačka/);
    assert.equal(await page.evaluate(() => {
      const g = window.game, line = g.transitSys.historicLine, car = g.transitSys.cars.find(c => c.historic);
      return { active: g.transitSys.lineActive(line), visible: car.mesh.visible };
    }).then(v => v.active || v.visible), false);
    await page.screenshot({ path: `${out}/historicka-tramvaj-zima.jpg`, quality: 92 });
    await page.evaluate(() => {
      const g = window.game;
      g.hud.closeDialog();
      g.setSettings({ ...g.settings, language: 'en' });
      g.transitSys.openHistoricTimetable(0);
    });
    const winterEn = await page.locator('#dialog').innerText();
    assert.match(winterEn, /winter break/i);
    assert.doesNotMatch(winterEn, /2026|2027/);
    assert.match(winterEn, /Lítačka/);
    await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

    // Ve sportovním režimu je víkendová jízda dostupná i v zimě; na jaře se budoucí jízdní řád označí jako model.
    await page.evaluate(() => {
      const g = window.game;
      g.hud.closeDialog();
      g.time.setDate(2026, 12, 19); g.time.seconds = 10 * 3600 + 30 * 60; g.time.paused = true;
      g.transitSys.update(0.05);
    });
    assert.equal(await page.evaluate(() => window.game.transitSys.lineActive(window.game.transitSys.historicLine)), true);
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2027, 3, 27); g.time.seconds = 10 * 3600 + 30 * 60; g.time.paused = true;
      g.transitSys.update(0.05);
      g.transitSys.openHistoricTimetable(0);
    });
    const modeled = await page.locator('#dialog').innerText();
    assert.match(modeled, /modelový jízdní řád podle minulých let/i);
    assert.match(modeled, /10:30/);
    assert.match(modeled, /nikoli zveřejněný rozpis pro toto období/i);
    await page.evaluate(() => {
      const g = window.game;
      g.hud.closeDialog();
      g.setSettings({ ...g.settings, language: 'cs' });
      g.time.setDate(2026, 9, 5); g.time.seconds = 10 * 3600 + 30 * 60;
      g.setPaused(false);
    });

    // Nastoupit skutečným E na začátku odjezdu, zaplatit zvláštní cenu a odjet po trase.
    await page.evaluate(() => {
      const g = window.game, line = g.transitSys.historicLine, car = g.transitSys.cars.find(c => c.historic);
      g.time.setDate(2026, 9, 5); g.time.seconds = 10 * 3600 + 30 * 60; g.time.paused = true;
      car.historicRunStart = undefined;
      const [x, z, h] = line.track.sample(line.stopS[0]);
      const rx = -Math.cos(h), rz = Math.sin(h);
      g.player.spawn(x + rx * 2.7, z + rz * 2.7, h);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      window.__historicBells = 0;
      const bell = g.audio.tramBell.bind(g.audio);
      g.audio.tramBell = (...args) => { window.__historicBells++; return bell(...args); };
    });
    await page.waitForFunction(() => {
      const g = window.game, c = g.transitSys.cars.find(c => c.historic);
      return c?.mesh.visible && c.stoppedAt === 0 && c.dwell > 1 &&
        document.querySelector('#hud-prompt.show')?.textContent.includes('historickou tramvaj 41');
    }, null, { timeout: 40_000 * T });
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.game.transitSys.riding?.historic === true);
    assert.deepEqual(await page.evaluate(() => ({ money: window.game.economy.money, mode: window.game.player.mode })), { money: 850, mode: 'transit' });
    const ride = await page.evaluate(() => {
      const g = window.game, c = g.transitSys.riding;
      const s = c.s;
      g.time.advance(60);
      g.transitSys.update(0.05);
      return { moved: c.s - s, stop: c.stoppedAt, bells: window.__historicBells };
    });
    assert.ok(ride.moved > 20, JSON.stringify(ride));
    assert.equal(ride.stop, -1);
    assert.ok(ride.bells >= 2, JSON.stringify(ride)); // nástup i odjezd

    await page.evaluate(() => {
      const g = window.game;
      // Ruční nastavení hodin by při skoku času vynutilo výstup z vozu.
      g.time.advance(60);
      g.transitSys.update(0.05);
    });
    // Ruční krok MHD už vůz posunul, výzvu ale překreslí až hlavní smyčka.
    await page.waitForFunction(() => window.game.transitSys.riding?.stoppedAt === 1 &&
      document.querySelector('#hud-prompt.show')?.innerText.includes('Vystoupit: Brusnice'));
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.transitSys.riding);
    assert.equal(await page.evaluate(() => window.game.economy.money), 850);
    assert.deepEqual(errors, []);
    console.log('✓ Linka 41: pauza, jízdní řád, motorový vůz s vlekem, nástup, zvláštní jízdné, jízda, zvonec a výstup.');
  }
} finally {
  await browser.close();
}
