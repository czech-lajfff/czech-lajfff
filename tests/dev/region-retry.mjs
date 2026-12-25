// #582: matice výpadků cesty město ↔ letiště pro jízdenku, Airport Express a taxi.
// PW_GL=mesa PW_BROWSER=chromium xvfb-run -a node tests/dev/region-retry.mjs (též PW_BROWSER=firefox)
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-12-10T11:00:00Z') });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (/^okolí Prahy se nenačetlo: Error: ((terrain\.bin|airport\.json): HTTP 503|Vypršel čas na načtení okolí)$/.test(m.text())
      || m.text() === 'Error: okolí se nenačetlo') {
      console.log('Očekávaná chyba:', m.text());
    } else errors.push(m.text());
  });
  await page.goto(gameUrl().href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await checkRenderer(page);
  await startGame(page);
  await page.waitForFunction(() => window.game.started);

  const city = toLocal(50.08745, 14.42095);
  const terminal = toLocal(50.106087, 14.271953);
  await page.evaluate(async ([x, z]) => {
    const g = window.game;
    await g.waitSim(0.3);
    // V testu konzole zachová i typ výjimky (Firefox jinak vypíše jen „Error“).
    const report = console.error.bind(console);
    console.error = (...args) => report(...args.map(x => x instanceof Error ? String(x) : x));
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.trip.load({ done: ['ticket', 'orloj', 'bridge', 'tram', 'funicular', 'petrin', 'treat', 'save'] });
    g.player.spawn(x, z, 0);
    g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    const test = window.retry = {
      attempt: 0, mode: '', dir: '', requests: [], responses: [], workers: 0, stops: 0,
      ready: 0, done: false, failRegion: false, delayTerrainHeaders: false, delayAirportBody: false,
      failCity: false, cityChecks: 0,
    };
    g.airport.region.onReady.push(() => test.ready++);
    const onRegion = g.airport.onRegion.bind(g.airport);
    // Po prvním úspěchu necháme funkční terminál na místě. Opakování
    // sítě v dalších případech nemá znovu přidat stejné kolize a grafiku.
    g.airport.onRegion = () => { if (!g.airport.airport) onRegion(); };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (msg, ...args) {
      if (msg?.pngUrl?.endsWith('/region/landcover.png')) {
        test.workers++;
        const stop = this.terminate.bind(this);
        this.terminate = () => { test.stops++; stop(); };
      }
      return post.call(this, msg, ...args);
    };
    const ready = g.world.travelReady.bind(g.world);
    g.world.travelReady = (...args) => {
      if (test.failCity) { test.cityChecks++; return false; }
      return ready(...args);
    };
    const get = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const file = String(input).match(/\/region\/(terrain\.bin|airport\.json)$/)?.[1];
      if (!file) return get(input, init);
      test.requests.push(file);
      if (test.failRegion) {
        test.responses.push({ file, status: 503 });
        return new Response(null, { status: 503 });
      }
      if (test.delayTerrainHeaders && file === 'terrain.bin') {
        // Přenos ignoruje abort, aby šlo doručit pozdní hlavičky po úspěšném opakování.
        const response = await get(input);
        return new Promise(resolve => {
          test.releaseHeaders = () => resolve(response);
        });
      }
      if (test.delayAirportBody && file === 'airport.json') {
        // Hlavičky i první bajt dorazí, zbytek až po vypršení časového limitu.
        const response = await get(input, init);
        test.responses.push({ file, status: response.status });
        const bytes = new Uint8Array(await response.arrayBuffer());
        return new Response(new ReadableStream({
          start(c) {
            c.enqueue(bytes.slice(0, 1));
            test.release = () => { c.enqueue(bytes.slice(1)); c.close(); };
          },
        }));
      }
      const response = await get(input, init);
      test.responses.push({ file, status: response.status });
      return response;
    };
  }, city);

  /** Spustí jediný přesun a vrátí pozorovaný stav, bez opětovného načítání hry. */
  async function travel(mode, dir, { failRegion = false, delayTerrainHeaders = false, delayAirportBody = false, failCity = false } = {}) {
    if (failCity) await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await page.evaluate(({ mode, dir, failRegion, delayTerrainHeaders, delayAirportBody, failCity }) => {
      const g = window.game, t = window.retry;
      t.attempt++;
      t.mode = mode; t.dir = dir;
      t.requests = []; t.responses = [];
      t.failRegion = failRegion; t.delayTerrainHeaders = delayTerrainHeaders; t.delayAirportBody = delayAirportBody;
      t.failCity = failCity; t.cityChecks = 0; t.done = false;
      t.start = { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, heading: g.player.heading, bore: g.player.bore };
      g.airport.travel(mode, dir).then(() => { t.done = true; });
    }, { mode, dir, failRegion, delayTerrainHeaders, delayAirportBody, failCity });

    if (failCity) {
      // Po jedné 30ms prodlevě přeskoč do konce limitu 10 s; hra se jinak řídí stejným čekáním.
      await page.clock.runFor(1);
      await page.clock.fastForward(10_050);
      await page.clock.runFor(1);
      await page.clock.resume();
    } else if (delayAirportBody || delayTerrainHeaders) {
      await page.waitForFunction(key => typeof window.retry[key] === 'function',
        delayTerrainHeaders ? 'releaseHeaders' : 'release', { timeout: 10_000 });
      await page.clock.fastForward(15_001);
      await page.clock.fastForward(1);
    }
    await page.waitForFunction(() => window.retry.done && !document.querySelector('#fade').classList.contains('on'),
      null, { timeout: 30_000 });

    const result = await page.evaluate(() => {
      const g = window.game, t = window.retry, a = g.airport, p = g.player.pos;
      return {
        state: a.region.state, city: a.inCity(p.x, p.z), near: !!a.airport?.near(p.x, p.z, 100),
        canTravel: g.canTravel && !a.busy && !g.input.uiOpen,
        distance: Math.hypot(p.x - t.start.x, p.z - t.start.z),
        ready: t.ready, texture: a.region.textureReady,
        requests: t.requests.sort(), responses: t.responses.sort((a, b) => a.file.localeCompare(b.file)),
        workers: t.workers, stops: t.stops, cityChecks: t.cityChecks,
        start: t.start,
        money: g.economy.money, tickets: g.economy.tickets.map(tk => ({ ...tk })),
        log: g.economy.log.map(entry => ({ ...entry })),
      };
    });
    console.log(`${mode} ${dir === 'city' ? 'návrat' : 'letiště'}`, result);
    assert.ok(result.canTravel, 'Po přesunu se musí uvolnit ovládání a fade');
    assert.deepEqual(result.requests, dir === 'city' ? [] : ['airport.json', 'terrain.bin']);
    return result;
  }

  const snapshot = async () => page.evaluate(() => {
    const e = window.game.economy;
    return { money: e.money, tickets: e.tickets.map(tk => ({ ...tk })), log: e.log.map(entry => ({ ...entry })) };
  });
  const unchanged = (got, expected, label) => {
    assert.equal(got.money, expected.money, `${label}: peníze se změnily`);
    assert.deepEqual(got.tickets, expected.tickets, `${label}: změnily se jízdenky`);
    assert.deepEqual(got.log, expected.log, `${label}: změnil se účetní deník`);
  };
  async function checkControlsAndRestore(position, label) {
    const moved = await page.evaluate(async () => {
      const g = window.game, p = g.player.pos.clone();
      g.input.setVirtual('KeyW', 1);
      await g.waitSim(0.4);
      g.input.setVirtual('KeyW', 0);
      await g.waitSim(0.3);
      return Math.hypot(g.player.pos.x - p.x, g.player.pos.z - p.z);
    });
    assert.ok(moved > 0.2, `${label}: hráč musí jít ovládat`);
    await page.evaluate(p => {
      const g = window.game;
      g.player.spawn(p.x, p.z, p.heading, p.y, p.bore);
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, position);
  }

  async function visitTerminal(label) {
    const stop = await page.evaluate(() => {
      const g = window.game, d = g.airport.airport.doors.city;
      const { x, y, z } = g.player.pos;
      const heading = g.player.heading;
      // Pěší trasu po odbavovací ploše pokrývá airport.mjs. Zde ověřujeme
      // interakci u veřejného vchodu po úspěšném opakování přenosu dat.
      g.player.spawn(d.sx + d.nx, d.sz + d.nz, Math.atan2(-d.nx, -d.nz));
      g.rig.target.copy(g.player.pos); g.rig.snap();
      return { x, y, z, heading };
    });
    await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyE' &&
      /Vstoupit do terminálu|Enter the terminal/.test(o.label)));
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => {
      const g = window.game;
      return g.interiors.current?.type === 'airport-terminal' && !g.fading;
    });
    await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyE' &&
      /Východ k MHD|Exit to public transport/.test(o.label)));
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos, d = g.airport.airport.doors.city;
      return g.canTravel && !g.interiors.scene && Math.hypot(p.x - d.sx, p.z - d.sz) < 5;
    });
    // Vlastní pěší přesun mezi dveřmi a zastávkou je v airport.mjs.
    await page.evaluate(p => {
      const g = window.game;
      g.player.spawn(p.x, p.z, p.heading, p.y);
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, stop);
    console.log(`✓ ${label}: průchod terminálem a východ k MHD`);
  }

  const modes = [
    { name: 'taxi', mode: 'taxi', ticket: false, delayedBody: true },
    { name: 'trolejbus 59 s platnou jízdenkou', mode: 'bus', ticket: true },
    { name: 'trolejbus 59 bez jízdenky', mode: 'bus', ticket: false },
    { name: 'Airport Express', mode: 'ae', ticket: false },
  ];
  let firstSuccess = true;
  for (const scenario of modes) {
    // Další cestu začínáme ze stejného místa a s čistým účetním stavem. Úspěšně načtené
    // výšky v Terrain zůstávají; Region zde znovu provede pouze stejné síťové načtení.
    await page.evaluate(({ city, ticket }) => {
      const g = window.game, e = g.economy, r = g.airport.region;
      g.player.spawn(city[0], city[1], 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      e.money = 100_000; e.tickets = ticket ? [{ kind: '90', until: e.now + 3600 }] : []; e.log.length = 0;
      r.state = 'idle'; r.promise = null; r.heights = null; r.airport = null; r.textureReady = false;
      window.retry.attempt = 0; window.retry.release = null; window.retry.releaseHeaders = null;
    }, { city, ticket: scenario.ticket });

    const readyBefore = await page.evaluate(() => window.retry.ready);
    const beforeOut = await snapshot();
    for (let attempt = 1; attempt <= 2; attempt++) {
      const delayTerrainHeaders = scenario.delayedBody && attempt === 1;
      const delayAirportBody = scenario.delayedBody && attempt === 2;
      const failed = await travel(scenario.mode, 'airport', {
        failRegion: !scenario.delayedBody, delayTerrainHeaders, delayAirportBody,
      });
      assert.equal(failed.state, 'error', `${scenario.name}, pokus ${attempt}: očekáván výpadek dat`);
      assert.ok(failed.city && failed.distance < 1 && !failed.texture && failed.ready === readyBefore,
        `${scenario.name}, pokus ${attempt}: hráč musí zůstat ve městě`);
      assert.deepEqual(failed.responses, delayTerrainHeaders ? [{ file: 'airport.json', status: 200 }]
        : delayAirportBody ? [{ file: 'airport.json', status: 200 }, { file: 'terrain.bin', status: 200 }]
          : [{ file: 'airport.json', status: 503 }, { file: 'terrain.bin', status: 503 }]);
      unchanged(failed, beforeOut, `${scenario.name}, výpadek ${attempt}`);
      await checkControlsAndRestore(failed.start, `${scenario.name}, výpadek ${attempt}`);
    }

    const arrived = await travel(scenario.mode, 'airport');
    assert.ok(arrived.near && !arrived.city && arrived.state === 'ready' && arrived.ready === readyBefore + 1,
      `${scenario.name}: třetí pokus musí dorazit k terminálu`);
    assert.deepEqual(arrived.responses, [{ file: 'airport.json', status: 200 }, { file: 'terrain.bin', status: 200 }]);
    if (firstSuccess) {
      await page.waitForFunction(() => window.game.airport.region.textureReady, null, { timeout: 35_000 });
      const late = await page.evaluate(async () => {
        const g = window.game, r = g.airport.region;
        const { heights, airport } = r, map = g.terrain.regionMap;
        window.retry.releaseHeaders();
        window.retry.release();
        await g.waitSim(0.3);
        return heights === r.heights && airport === r.airport && map && map === g.terrain.regionMap;
      });
      assert.ok(late, 'Pozdní hlavičky ani tělo nesmí změnit data již načteného okolí');
      firstSuccess = false;
    }

    const outboundFare = scenario.mode === 'bus'
      ? scenario.ticket ? 0 : 46
      : scenario.mode === 'ae' ? 200
        : Math.round(60 + 36 * Math.hypot(terminal[0] - city[0], terminal[1] - city[1]) * 1.3 / 1000);
    assert.equal(beforeOut.money - arrived.money, outboundFare, `${scenario.name}: cena za úspěšnou cestu tam`);
    assert.equal(arrived.log.length, outboundFare ? 1 : 0, `${scenario.name}: přesně jedna platba za cestu tam`);
    if (outboundFare) assert.equal(arrived.log[0].amount, -outboundFare);
    if (scenario.mode === 'bus' && !scenario.ticket) assert.deepEqual(arrived.tickets.map(tk => tk.kind), ['90']);
    else assert.deepEqual(arrived.tickets, beforeOut.tickets);

    await visitTerminal(scenario.name);
    const beforeBack = await snapshot();
    unchanged(beforeBack, arrived, `${scenario.name}: průchod terminálem`);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const failed = await travel(scenario.mode, 'city', { failCity: true });
      assert.ok(!failed.city && failed.near && failed.distance < 1 && failed.state === 'ready',
        `${scenario.name}, návrat ${attempt}: hráč musí zůstat u letiště`);
      assert.ok(failed.cityChecks > 0, 'Měl být ověřen neúspěšný požadavek na kolizní dlaždice města');
      unchanged(failed, beforeBack, `${scenario.name}, neúspěšný návrat ${attempt}`);
      await checkControlsAndRestore(failed.start, `${scenario.name}, neúspěšný návrat ${attempt}`);
    }

    const back = await travel(scenario.mode, 'city');
    assert.ok(back.city && back.state === 'ready', `${scenario.name}: třetí návrat do města musí projít`);
    const returnFare = scenario.mode === 'bus' ? 0 : scenario.mode === 'ae' ? 200 : 60 + 36 * 17;
    assert.equal(beforeBack.money - back.money, returnFare, `${scenario.name}: cena za úspěšný návrat`);
    assert.equal(back.log.length, beforeBack.log.length + (returnFare ? 1 : 0), `${scenario.name}: přesně jedna platba za návrat`);
    if (returnFare) assert.equal(back.log[0].amount, -returnFare);
    assert.deepEqual(back.tickets, beforeBack.tickets, `${scenario.name}: návrat nesmí koupit druhou jízdenku`);
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, city);
  }

  assert.deepEqual(errors, []);
  console.log('OK: matice jízdného (trolejbus 59 s/bez jízdenky, AE, taxi), výpadek dvakrát a úspěch potřetí tam i zpět.');
} finally {
  await browser.close();
}
