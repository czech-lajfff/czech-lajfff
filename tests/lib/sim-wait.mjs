import { beginWait, reportWaitFailure } from './wait-diagnostics.mjs';

const sleep = (page, ms) => (page.waitForTimeout ? page.waitForTimeout(ms) : new Promise((resolve) => setTimeout(resolve, ms)));

// Počítá se výhradně herní čas; limit ve skutečném čase je chyba testu, ne dokončený krok.
// Stav se čte dotazováním a příslib `waitSim` se přes protokol nedrží. Běh 15× starý a 15× nový
// pomocník s vynuceným úklidem paměti chybu „Promise was collected“ nevyvolal, takže není doložené,
// že ji tato změna odstraní.
export async function waitForSim(page, seconds, timeout) {
  const since = performance.now();
  let start;
  try {
    start = await page.evaluate(beginWait);
    const end = start + seconds;
    for (;;) {
      const now = await page.evaluate(() => window.game.simTime);
      if (now >= end) return;
      if (performance.now() - since >= timeout) {
        const error = Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
        throw error;
      }
      await sleep(page, 50);
    }
  } catch (error) {
    await reportWaitFailure(page, `waitForSim(${seconds})`, since, error);
    if (start === undefined || error.name !== 'TimeoutError') throw error;
    throw new Error(`Simulace nepokročila o ${seconds} s (od ${start.toFixed(2)} s, limit ${timeout / 1000} s)`, { cause: error });
  }
}

/**
 * Čeká na stav hry nejvýš `sim` sekund simulovaného času. Na pomalém stroji běží simulace pomaleji než
 * hodiny, pevná mez ve skutečném čase by proto skončila dřív, než hra stihne stav dokončit.
 * Vrací hodnotu podmínky, nebo `false` po uplynutí meze či když se simulace na `stall` ms zastaví.
 */
export async function waitInSim(page, condition, { sim, arg, stall = 60_000, polling = 100, now = Date.now } = {}) {
  const simTime = () => page.evaluate(() => window.game.simTime);
  const start = await simTime();
  let last = start, moved = now();
  for (;;) {
    const value = await page.evaluate(condition, arg);
    if (value) return value;
    const time = await simTime();
    if (time - start >= sim) return false;
    if (time !== last) { last = time; moved = now(); }
    else if (now() - moved >= stall) return false;
    await sleep(page, polling);
  }
}

let nextJob = 1;

/** Běží ve stránce: připraví slot úlohy, bez `eval` kvůli CSP. */
function installPageJobs() {
  if (window.__pageJob) return;
  window.__pageJob = {
    // Práce i její příslib zůstanou ve stránce. Do protokolu se vrátí jen undefined.
    run(id, work) {
      this.start(id);
      const pending = work();
      window.__pageJobs[id].pending = pending;
      pending.then(value => this.ok(id, value), error => this.fail(id, error));
    },
    start(id) { (window.__pageJobs ??= {})[id] = { done: false }; },
    ok(id, value) { if (window.__pageJobs[id]) window.__pageJobs[id] = { done: true, ok: true, value }; },
    fail(id, error) { if (window.__pageJobs[id]) window.__pageJobs[id] = { done: true, ok: false, error: String(error?.message ?? error) }; },
  };
}

/**
 * Spustí práci ve stránce a výsledek čte dotazováním. `start` musí být synchronní: uvnitř zavolá
 * `window.__pageJob.run(id, async () => …)`, které samo zapíše výsledek nebo chybu.
 * Playwright tak nedrží příslib přes protokol.
 */
export async function runInPage(page, start, arg, timeout = 180_000) {
  const id = nextJob++;
  const since = performance.now();
  try {
    await page.evaluate(installPageJobs);
    const payload = arg === undefined ? { id } : { ...arg, id };
    await page.evaluate(start, payload);
    for (;;) {
      const job = await page.evaluate((jobId) => {
        const state = window.__pageJobs?.[jobId];
        if (!state) throw new Error(`Úloha ${jobId} ve stránce chybí`);
        if (!state.done) return null;
        delete window.__pageJobs[jobId];
        return state;
      }, id);
      if (job) {
        if (!job.ok) throw new Error(job.error);
        return job.value;
      }
      if (performance.now() - since >= timeout) {
        throw Object.assign(new Error(`runInPage timed out after ${timeout} ms`), { name: 'TimeoutError' });
      }
      await sleep(page, 50);
    }
  } catch (error) {
    // Pozdní výsledek po vypršení nesmí slot obnovit ani překrýt původní chybu.
    void page.evaluate(jobId => { delete window.__pageJobs?.[jobId]; }, id).catch(() => {});
    await reportWaitFailure(page, 'runInPage', since, error);
    throw error;
  }
}
