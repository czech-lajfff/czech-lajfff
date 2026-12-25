// Regrese směrování a plné křižovatky v Chromiu/Mese; stejný pevný krok jako traffic-sim.
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game?.roads?.graph, null, { timeout: 120_000 });
  const result = await page.evaluate(async () => {
    const { denseCycle, emptyRoute, lateCycle, movingExit, sharedExit } = await import('/tests/dev/lib/trafficCycleRig.ts');
    return [emptyRoute(), denseCycle(), lateCycle(), denseCycle(true), movingExit(), sharedExit()];
  });
  for (const line of result) console.log('✓', line);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
