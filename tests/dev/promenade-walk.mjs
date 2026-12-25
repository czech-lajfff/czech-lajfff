// Po načtení Rašínova nábřeží projdeme korunu, podestu, schody a rampu stejnými dotazy
// groundAt/resolve, jaké používá hráč. Kontrolujeme i krok z podesty přes linii zábradlí.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await page.evaluate(() => window.game.player.spawn(-494, 2020, 0));
  await page.waitForFunction(() => window.game.world.missingAround(-494, 2020).missing === 0, null, {
    timeout: 120000,
  });
  const summary = await page.evaluate(async () => {
    const { promenadeTiles } = await import('/src/world/promenades.ts');
    const { shoreSpans } = await import('/src/world/embankment.ts');
    const g = window.game,
      col = g.collision;
    const river = g.world.base.water.find((w) => w.id === 19221);
    const spans = [...promenadeTiles(river, shoreSpans, () => false).values()]
      .flat()
      .filter((s) => s.access && s.a.x > -550 && s.a.x < -440 && s.a.z > 1700);
    return [...new Set(spans.map((s) => s.access.head))].map((head) => {
      const path = spans.filter((s) => s.access.head === head),
        { toe, steps } = path[0].access;
      const at = (station, inset) => {
        const { a, b, width } = path.find((s) => s.a.s <= station && s.b.s >= station);
        const t = (station - a.s) / (b.s - a.s);
        return ['x', 'z'].map(
          (k) => a[k] + (b[k] - a[k]) * t + (width + inset) * (a['n' + k] + (b['n' + k] - a['n' + k]) * t)
        );
      };
      const start = head + 1.5 * Math.sign(head - toe);
      let prev,
        top,
        maxDelta = 0,
        blocked = 0;
      const sample = (p) => {
        const ground = col.groundAt(...p, prev);
        if (ground.water || col.crownAt(...p, prev ?? Infinity) === undefined)
          throw Error('Chybí pochozí plocha: ' + p);
        if (col.resolve(...p, 0.35, ground.y).hit) blocked++;
        if (prev !== undefined) maxDelta = Math.max(maxDelta, Math.abs(ground.y - prev));
        else top = ground.y;
        prev = ground.y;
      };
      for (let d = 1; d >= -1; d -= 0.25) sample(at(start, d));
      const n = Math.ceil(Math.abs(toe - start) * 4);
      for (let i = 1; i <= n; i++) sample(at(start + ((toe - start) * i) / (n + 0.01), -1));
      return { steps, descent: top - prev, maxDelta, blocked };
    });
  });
  assert(summary.some((s) => s.steps === 0) && summary.some((s) => s.steps > 0));
  console.table(summary);
  for (const s of summary) {
    assert(s.descent > 0.4);
    assert(s.maxDelta < 0.65);
    assert.equal(s.blocked, 0);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
