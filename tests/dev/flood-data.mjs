// Historický katalog (#247, #553) a výškové kontroly na skutečném rastru terénu hry.
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await checkRenderer(page);
  const result = await page.evaluate(async () => {
    const { floodScenario } = await import('/src/data/scenarios/floodCatalog.ts');
    const { FLOOD_SECTIONS, riverReferenceAt } = await import('/src/data/scenarios/floodSections.ts');
    const { compareFloodControl2002 } = await import('/src/data/scenarios/floodSpatial.ts');
    const terrain = window.game.terrain;
    const hydro = [2002, 2013].map((year) => floodScenario(year).hydro.tsList.map(({ tsConID, tsData }) => {
      const values = tsData.data.values;
      return [tsConID, values.length, Math.max(...values.map(([, v]) => v))];
    }));
    const sections = FLOOD_SECTIONS.map(({ id, channel, poolId }) => ({ id, poolId, ref: riverReferenceAt(terrain, channel) }));
    const land = riverReferenceAt(terrain, FLOOD_SECTIONS[0].ends[1]);
    const controls = floodScenario(2002).spatial.controls.map((control) => ({
      id: control.id, expected: control.expected, ...compareFloodControl2002(control, terrain),
    }));
    const protections = [2002, 2013].map((year) => floodScenario(year).spatial.protectionsAvailable.map(({ id }) => id));
    return { hydro, sections, land, controls, protections };
  });
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  assert.deepEqual(result.hydro[0], [['QH', 336, 5160]]);
  assert.deepEqual(result.hydro[1].sort(), [['HH', 240, 544], ['QH', 240, 3040]]);
  assert.equal(result.land, null, 'Souš se nesmí splést s hladinou 0 m');
  const normalLevel = { modrany: 2.45, sitkov: 1.15, staromestsky: 0, stvanice: -4.4, troja: -9.45 };
  for (const { id, poolId, ref } of result.sections) {
    console.log(id, ref);
    assert.equal(ref?.poolId, poolId, `Úsek: ${id}`);
    assert.ok(Math.abs(ref.level - normalLevel[poolId]) < 0.001, `Klidová hladina: ${id}`);
  }
  assert.deepEqual(result.controls.map(({ expected }) => expected), ['wet', 'dry', 'wet', 'dry']);
  for (const { id, expected, gameAsl, gameStatus, dmrStatus } of result.controls) {
    console.log(id, gameAsl.toFixed(2), 'm Bpv', gameStatus);
    assert.equal(dmrStatus, expected, id);
    assert.equal(gameStatus, expected, id);
  }
  assert.deepEqual(result.protections, [
    ['stare-mesto-0001'],
    ['stare-mesto-0001', 'kampa-0002-11', 'kampa-0002-21', 'karlin-0003-21'],
  ]);
  console.log('✓ Oba archivy, šest klidových referencí, čtyři kontrolní body a časová platnost ochrany, bez chyb v konzoli');
} finally {
  await browser.close();
}
