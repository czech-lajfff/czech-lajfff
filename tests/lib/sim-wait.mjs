import { beginWait, reportWaitFailure } from './wait-diagnostics.mjs';
// Počítá se výhradně herní čas; limit ve skutečném čase je chyba testu, ne dokončený krok.
export async function waitForSim(page, seconds, timeout) {
  const since = performance.now();
  let start;
  try {
    start = await page.evaluate(beginWait);
    const reached = await page.waitForFunction(
      (end) => window.game.simTime >= end,
      start + seconds,
      { timeout },
    );
    await reached.dispose();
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
    await page.waitForTimeout(polling);
  }
}
