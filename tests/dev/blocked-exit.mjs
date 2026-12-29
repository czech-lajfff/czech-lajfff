// Ověření zablokovaných dveří ven (Interiors.leave() vrátí promise, ale nechá hráče uvnitř) pro 5 případů:
// divadlo, koncert, cvičení ÚRNA, prohlídka Obecního domu a pokoj po skončení nájmu.
// GAME_URL=http://localhost:5369/ PW_GL=mesa node tests/dev/blocked-exit.mjs [--cases=divadlo,koncert,urna,municipal,pokoj]
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const wanted = arg('cases', 'divadlo,koncert,urna,urna-entry,municipal,pokoj').split(',').filter(Boolean);
const baseUrl = new URL(process.env.GAME_URL ?? 'http://localhost:5369/');

const browser = await launchBrowser({ longRun: true });
const errors = [];
const results = [];

async function waitInside(page, type, timeoutMs = 45_000) {
  await page.waitForFunction(
    (t) => window.game?.interiors?.current?.type === t && !window.game.fading,
    type,
    { timeout: timeoutMs },
  );
}

async function waitOutside(page, timeoutMs = 45_000) {
  await page.waitForFunction(
    () => window.game?.interiors?.scene === null && window.game.outdoors && !window.game.fading,
    undefined,
    { timeout: timeoutMs },
  );
}

async function installProbes(page) {
  await page.evaluate(() => {
    const g = window.game;
    window.__be = { fades: 0, notifies: [], block: false, lastOffer: null, door: null };
    const origFade = g.fade.bind(g);
    g.fade = (...args) => { window.__be.fades++; return origFade(...args); };
    const origNotify = g.hud.notify.bind(g.hud);
    g.hud.notify = (msg, kind, ms) => { window.__be.notifies.push({ t: Date.now(), msg: String(msg), kind: kind ?? 'info' }); return origNotify(msg, kind, ms); };
    const origOffer = g.offerInteraction.bind(g);
    g.offerInteraction = (item) => { window.__be.lastOffer = item; return origOffer(item); };
    // Blokujeme stejně jako zaparkovaná auta přes `rig.cameraObstacles`, aby `doorExits` nezahodilo reálné body na chodníku.
    const origObs = g.rig.cameraObstacles?.bind(g.rig);
    g.rig.cameraObstacles = (x, z, r) => {
      const base = origObs ? origObs(x, z, r) : [];
      if (!window.__be.block || !window.__be.door) return base;
      const d = window.__be.door;
      return [...base, { x: d.x, z: d.z, bottom: d.y - 10, top: d.y + 10, heading: 0, width: 40, length: 40 }];
    };
  });
}

async function prepareBlockedDoor(page) {
  await page.evaluate(() => {
    const g = window.game;
    const x = g.interiors.exitPos?.x ?? g.player.pos.x;
    const z = g.interiors.exitPos?.z ?? g.player.pos.z;
    const y = g.collision.groundAt(x, z).y;
    const heading = g.interiors.exitPos?.heading ?? 0;
    g.interiors.exitPos = { x, z, heading, heightHint: y, door: { x, z } };
    g.interiors.outside = Promise.resolve([{ x, z, heightHint: y }]);
    window.__be.door = { x, z, y };
    window.__be.block = true;
    window.__be.fades = 0;
    window.__be.notifies = [];
  });
}

async function runCase(name) {
  const url = new URL(baseUrl.href);
  url.searchParams.set('quality', 'medium');
  if (name === 'urna' || name === 'urna-entry') url.searchParams.set('mode', 'sports');
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  const caseErrors = [];
  page.on('pageerror', (e) => caseErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') caseErrors.push(`console: ${m.text()}`); });

  try {
    await page.goto(url.href);
    await checkRenderer(page);
    if (name === 'urna' || name === 'urna-entry') {
      await page.waitForFunction(() => window.game?.started && window.game.urnaExercise, undefined, { timeout: 240_000 });
    } else {
      await startGame(page, { buttonTimeout: 240_000 });
    }
    await installProbes(page);

    const door = await page.evaluate(() => {
      const g = window.game;
      return { x: g.player.pos.x, z: g.player.pos.z };
    });

    if (name === 'divadlo' || name === 'koncert') {
      await page.evaluate(({ name, door }) => {
        const g = window.game;
        g.interiors.enter('theatre', 'Divadlo', door.x, door.z, 1);
      }, { name, door });
      await waitInside(page, 'theatre');
      await prepareBlockedDoor(page);
      const moneyBefore = await page.evaluate(() => window.game.economy.money);
      await page.evaluate((name) => {
        const g = window.game, scene = g.interiors.scene;
        const past = g.time.abs - 20_000;
        if (name === 'divadlo') {
          g.interiors.performance.start(scene, 'theatre', { x: 0, y: 0.5, z: 0, pitch: -0.1 }, () => {}, undefined, past);
        } else {
          g.interiors.startConcert(scene, { x: 0, y: 0.5, z: 0, pitch: -0.1 }, past);
        }
      }, name);
      await page.waitForTimeout(10_000);
      const mid = await page.evaluate(() => ({
        inside: window.game.interiors.current?.type === 'theatre',
        perfActive: window.game.interiors.performance.active,
        fades: window.__be.fades,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      // Uvolnit a zkusit znovu přes nabídku E (stejný kanál jako hráč).
      await page.evaluate(() => { window.__be.block = false; });
      const retried = await page.evaluate(() => {
        const offer = window.__be.lastOffer;
        if (offer?.action) { offer.action(); return 'offer'; }
        window.game.interiors.performance.leave(true);
        return 'leave';
      });
      await waitOutside(page).catch(() => {});
      const end = await page.evaluate(() => ({
        outside: window.game.interiors.scene === null && window.game.outdoors,
        perfActive: window.game.interiors.performance.active,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      const noExitCount = mid.notifies.filter((m) => /Tady není bezpečné místo|no safe place/i.test(m)).length;
      const falseEnd = mid.notifies.some((m) => /Představení skončilo|Předčasný odchod z představení|show is over|left before the end/i.test(m));
      const ok = mid.inside && mid.perfActive && mid.fades <= 2 && !falseEnd && end.outside && !end.perfActive
        && end.money === moneyBefore && mid.money === moneyBefore && caseErrors.length === 0 && noExitCount === 1;
      return { name, ok, mid, retried, end, moneyBefore, noExitCount, falseEnd, errors: caseErrors };
    }

    if (name === 'urna') {
      await page.evaluate(() => {
        const g = window.game, u = g.urnaExercise;
        for (const a of ['entry', 'roomA', 'corridor', 'roomB', 'exit', 'handover']) u.app.act('urna:area', a);
        u.app.act('urna:confirm');
      });
      await waitInside(page, 'urna-training');
      await prepareBlockedDoor(page);
      const moneyBefore = await page.evaluate(() => window.game.economy.money);
      await page.evaluate(() => window.game.urnaExercise.cancel());
      await page.waitForTimeout(10_000);
      const mid = await page.evaluate(() => ({
        inside: window.game.interiors.current?.type === 'urna-training',
        phase: window.game.urnaExercise.state.phase,
        hasFigure: !!window.game.urnaExercise.figure,
        fades: window.__be.fades,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      await page.evaluate(() => { window.__be.block = false; window.game.urnaExercise.cancel(); });
      await waitOutside(page).catch(() => {});
      const end = await page.evaluate(() => ({
        outside: window.game.interiors.scene === null && window.game.outdoors,
        phase: window.game.urnaExercise.state.phase,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      const noExitCount = mid.notifies.filter((m) => /Tady není bezpečné místo|no safe place/i.test(m)).length;
      const falseEnd = mid.notifies.some((m) => /Cvičení bylo bezpečně ukončeno|exercise ended safely/i.test(m));
      const ok = mid.inside && mid.phase === 'inside' && mid.hasFigure && mid.fades <= 2 && !falseEnd
        && end.outside && end.phase === 'idle' && end.money === moneyBefore && caseErrors.length === 0 && noExitCount === 1;
      return { name, ok, mid, end, moneyBefore, noExitCount, falseEnd, errors: caseErrors };
    }

    if (name === 'urna-entry') {
      const moneyBefore = await page.evaluate(() => window.game.economy.money);
      await page.evaluate((door) => {
        const g = window.game, u = g.urnaExercise, y = g.collision.groundAt(door.x, door.z).y;
        window.__be.door = { x: door.x, z: door.z, y };
        window.__be.block = true;
        window.__be.fades = 0;
        window.__be.notifies = [];
        // Po skončení vstupu vynutíme zablokované `outside` (stejně jako při vstupu skutečnými dveřmi).
        const origOnChange = g.interiors.onChange;
        g.interiors.onChange = (scene) => {
          origOnChange?.(scene);
          if (scene && g.interiors.current?.type === 'urna-training') {
            g.interiors.exitPos = { x: door.x, z: door.z, heading: 0, heightHint: y, door: { x: door.x, z: door.z } };
            g.interiors.outside = Promise.resolve([{ x: door.x, z: door.z, heightHint: y }]);
            g.interiors.onChange = origOnChange;
          }
        };
        for (const a of ['entry', 'roomA', 'corridor', 'roomB', 'exit', 'handover']) u.app.act('urna:area', a);
        u.app.act('urna:confirm');
        // Zrušit okamžitě ještě během zatmívání vstupu.
        u.cancel();
      }, door);
      await waitInside(page, 'urna-training');
      await page.waitForTimeout(10_000);
      const mid = await page.evaluate(() => ({
        inside: window.game.interiors.current?.type === 'urna-training',
        phase: window.game.urnaExercise.state.phase,
        fades: window.__be.fades,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      await page.evaluate(() => { window.__be.block = false; window.game.urnaExercise.cancel(); });
      await waitOutside(page).catch(() => {});
      const end = await page.evaluate(() => ({
        outside: window.game.interiors.scene === null && window.game.outdoors,
        phase: window.game.urnaExercise.state.phase,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      const noExitCount = mid.notifies.filter((m) => /Tady není bezpečné místo|no safe place/i.test(m)).length;
      const ok = mid.inside && mid.phase === 'idle' && mid.fades <= 2
        && end.outside && end.phase === 'idle' && end.money === moneyBefore && caseErrors.length === 0 && noExitCount === 1;
      return { name, ok, mid, end, moneyBefore, noExitCount, errors: caseErrors };
    }

    if (name === 'municipal') {
      await page.evaluate(() => {
        const g = window.game, mv = g.interiors.municipal;
        const start = g.time.abs - 600;
        mv.ticket = { start, minute: 600, language: 'cs', admitted: true };
        mv.enter();
      });
      await waitInside(page, 'municipal-house');
      await prepareBlockedDoor(page);
      const moneyBefore = await page.evaluate(() => window.game.economy.money);
      // Posunout začátek vstupenky do minulosti, aby `municipal.update()` vyhlásil konec prohlídky.
      await page.evaluate(() => {
        const mv = window.game.interiors.municipal;
        mv.ticket = { ...mv.ticket, start: window.game.time.abs - 20_000 };
      });
      await page.waitForTimeout(10_000);
      const mid = await page.evaluate(() => ({
        inside: window.game.interiors.current?.type === 'municipal-house',
        hasTicket: !!window.game.interiors.municipal.serialize(),
        fades: window.__be.fades,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      await page.evaluate(() => {
        window.__be.block = false;
        window.game.interiors.municipal.close(false);
      });
      await waitOutside(page).catch(() => {});
      const end = await page.evaluate(() => ({
        outside: window.game.interiors.scene === null && window.game.outdoors,
        hasTicket: !!window.game.interiors.municipal.serialize(),
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      const noExitCount = mid.notifies.filter((m) => /Tady není bezpečné místo|no safe place/i.test(m)).length;
      const falseEnd = mid.notifies.some((m) => /Prohlídka skončila|Předčasný odchod z prohlídky|tour has ended|left the tour/i.test(m));
      const ok = mid.inside && mid.hasTicket && mid.fades <= 2 && !falseEnd && end.outside && !end.hasTicket
        && end.money === moneyBefore && caseErrors.length === 0 && noExitCount === 1;
      return { name, ok, mid, end, moneyBefore, noExitCount, falseEnd, errors: caseErrors };
    }

    if (name === 'pokoj') {
      await page.evaluate(() => {
        const g = window.game, { y, m, d } = g.time.today;
        const today = Date.UTC(y, m - 1, d) / 86400000;
        const stay = { v: 2, id: 1, day: today, nights: 2, paid: true, kind: 'hotel', hotelStars: 3, inside: false, entrance: { x: g.player.pos.x, z: g.player.pos.z } };
        g.lodging.load(stay);
        g.lodging.enterHome();
      });
      await page.waitForFunction(() => window.game.lodging.inRoom && !window.game.fading, undefined, { timeout: 45_000 });
      await prepareBlockedDoor(page);
      const moneyBefore = await page.evaluate(() => window.game.economy.money);
      // Vypršet pobyt tak, aby `homeKey === false` a smyčka v Game.ts zkusila odchod z pokoje.
      await page.evaluate(() => {
        const g = window.game, { y, m, d } = g.time.today;
        const today = Date.UTC(y, m - 1, d) / 86400000;
        g.lodging.stay.day = today - 10;
        g.lodging.stay.nights = 1;
        g.energy.at = 0;
        g.alcohol.at = 0;
      });
      await page.waitForTimeout(10_000);
      const mid = await page.evaluate(() => ({
        inside: window.game.lodging.inRoom && window.game.interiors.scene !== null,
        fades: window.__be.fades,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      await page.evaluate(() => {
        window.__be.block = false;
        void window.game.interiors.exit();
      });
      await waitOutside(page).catch(() => {});
      const end = await page.evaluate(() => ({
        outside: window.game.interiors.scene === null && window.game.outdoors,
        notifies: window.__be.notifies.map((n) => n.msg),
        money: window.game.economy.money,
      }));
      const noExitCount = mid.notifies.filter((m) => /Tady není bezpečné místo|no safe place/i.test(m)).length;
      const ok = mid.inside && mid.fades <= 2 && end.outside && end.money === moneyBefore
        && caseErrors.length === 0 && noExitCount === 1;
      return { name, ok, mid, end, moneyBefore, noExitCount, errors: caseErrors };
    }

    throw new Error(`Neznámý případ: ${name}`);
  } finally {
    await context.close();
  }
}

try {
  for (const name of wanted) {
    const res = await runCase(name);
    results.push(res);
    console.log(JSON.stringify(res));
    if (!res.ok) errors.push(`${name}: selhalo`);
  }
} finally {
  await browser.close();
}

console.log(`SOUHRN: ${results.filter((r) => r.ok).length}/${results.length} OK`);
process.exitCode = errors.length ? 1 : 0;
