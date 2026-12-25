// Start bez volitelných úseků Vltavy (#582). Proti Vite, PW_GL=mesa xvfb-run -a node tests/dev/river-timeout.mjs
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const url = gameUrl();
url.searchParams.set('quality', 'low');
const river = readFileSync(new URL('../../public/data/river.json', import.meta.url));

// Opravdový přenos: bez hlaviček nebo zastavený po 256 B. Pozdní tělo doposíláme až za hry.
const browser = await launchBrowser();
console.log(describe(browser));
async function run(steps) {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors = [];
  collectDiagnostics(page, errors);
  const closed = [];
  let release;
  const server = createServer((req, res) => {
    const start = performance.now();
    res.on('close', () => closed.push(Math.round(performance.now() - start)));
    if (req.url === '/headers') return;
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Content-Length': river.length,
    });
    res.write(river.subarray(0, 256));
    if (req.url === '/late') release = () => { if (!res.destroyed) res.end(river.subarray(256)); };
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await fixClock(page);
    await page.addInitScript(({ steps, origin }) => {
      const original = window.fetch;
      const calls = window.riverCalls = [];
      window.fetch = async (input, init) => {
        if (!String(input).endsWith('/river.json')) return original(input, init);
        const step = steps[calls.length];
        const call = { step, start: performance.now() };
        calls.push(call);
        init.signal.addEventListener('abort', () => { call.aborted = performance.now(); });
        // HTTP stavy vkládáme na hranici fetch; diagnostika konzole zůstává bez výjimek.
        if (typeof step === 'number' && step !== 200) {
          call.end = performance.now();
          return new Response(null, { status: step });
        }
        // Pouze pozdní tělo ignoruje signál, úspěch čte skutečnou cestu hry.
        const res = await original(step === 200 ? input : origin + '/' + step, step === 'late' ? undefined : init);
        call.reading = true;
        const source = res.body?.getReader();
        if (!source) return res;
        const tracked = new ReadableStream({
          async pull(controller) {
            const { done, value } = await source.read();
            if (done) {
              call.end = performance.now();
              controller.close();
            } else controller.enqueue(value);
          },
          cancel(reason) {
            call.cancelled = performance.now();
            return source.cancel(reason);
          },
        });
        return new Response(tracked, { status: res.status, statusText: res.statusText, headers: res.headers });
      };
    }, { steps, origin: 'http://127.0.0.1:' + server.address().port });

    await page.goto(url.href);
    await checkRenderer(page);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60_000 });
    const boot = await page.evaluate(() => Math.round(window.game.loadStats.bootMs));
    await startGame(page);
    await page.waitForFunction(() => window.game.simTime > 0.1);
    const levels = () => page.evaluate(() => {
      const t = window.game.terrain;
      // Staroměstský jez protíná x = −700 přibližně v z = 290.
      return [330, 250].map(z => [t.water.pools[t.water.pool(-700, z) - 1]?.id, t.waterLevelAt(-700, z)]);
    });
    const expected = steps.at(-1) === 200
      ? [['sitkov', Math.fround(1.15)], ['staromestsky', 0]] : [['vltava', 0], ['vltava', 0]];
    assert.deepEqual(await levels(), expected);
    if (steps.includes('late')) {
      release();
      await page.waitForFunction(() => (window.riverCalls[0].end ?? window.riverCalls[0].cancelled) > 0);
    }
    await page.keyboard.press('KeyM');
    await page.waitForFunction(() => window.game.maps.bigOpen);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.game.maps.bigOpen);
    assert.deepEqual(await levels(), expected);
    const { calls, tiles, missing, failures } = await page.evaluate(() => {
      const w = window.game.world;
      return { calls: window.riverCalls, tiles: [...w.tiles.keys()], missing: w.placeholders.size, failures: w.stats.errors };
    });
    assert.deepEqual(calls.map(c => c.step), steps);
    assert.equal(closed.length, steps.filter(s => typeof s === 'string').length);
    for (const c of calls) {
      if (typeof c.step !== 'string') continue;
      assert.equal(!!c.reading, c.step !== 'headers');
      const ms = c.aborted - c.start;
      assert(ms >= 2950 && ms < 4000, JSON.stringify(c));
    }
    assert(tiles.length > 0 && !missing && !failures);
    assert.deepEqual(errors, []);
    const last = calls.at(-1);
    const riverMs = Math.round((last.end ?? last.aborted) - calls[0].start);
    console.log(`✓ ${steps.join(' → ')}: ${calls.length}×, řeka ${riverMs} ms, start ${boot} ms, uzavření HTTP [${closed}] ms, hladiny ${expected.map(e => e[1].toFixed(2))}, dlaždice ${tiles.sort().join(' ')}`);
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}

try {
  for (const steps of [[200], [503, 200], [404], [503, 503], ['headers', 200], ['body', 200], ['body', 'headers'], ['late', 404]]) {
    await run(steps);
  }
} finally {
  await browser.close();
}
