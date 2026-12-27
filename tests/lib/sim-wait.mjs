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
