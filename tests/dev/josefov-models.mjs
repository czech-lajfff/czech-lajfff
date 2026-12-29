// Browser verification of new Josefov landmarks, Hebrew clock hands and a clean console.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(-285, -238, 0);
  });
  await page.evaluate(() => import('/src/world/landmarkRules.ts').then((m) => { window.__towers = m.TOWERS; }));
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-290, -250, 0)
      && window.__towers.filter((site) => ['pinkasSynagogue', 'klausSynagogue', 'maiselSynagogue', 'jewishTownHall'].includes(site.key))
        .every((site) => g.landmarks.towerOrigin(site.key) !== undefined);
  }, null, { timeout: 120000 });

  const result = await page.evaluate(async () => {
    const g = window.game;
    const { TOWERS, isHiddenBuilding } = await import('/src/world/landmarkRules.ts');
    const { decodeTile, unpackWorld } = await import('/src/data/worldCodec.mjs');
    const tile = decodeTile(await unpackWorld(await (await fetch('/data/world/t_-1_-1.bin')).arrayBuffer()));
    const keys = ['pinkasSynagogue', 'klausSynagogue', 'maiselSynagogue', 'jewishTownHall'];
    const models = keys.map((key) => {
      const site = TOWERS.find((q) => q.key === key);
      const entry = g.landmarks.batches.withLod.find((e) => Math.abs(e.matrix.elements[12] - site.c[0]) < 0.01
        && Math.abs(e.matrix.elements[14] - site.c[1]) < 0.01);
      return {
        key, levels: entry?.levels,
        hidden: site.ids.every((id) => isHiddenBuilding(tile.buildings.find((b) => b.id === id))),
        batched: !!entry && entry.slots.every((slot) => slot.inst.every((i) => !i || i.batch.mesh.name.startsWith('landmarks:'))),
      };
    });
    const town = TOWERS.find((q) => q.key === 'jewishTownHall');
    const entry = g.landmarks.batches.withLod.find((e) => Math.abs(e.matrix.elements[12] - town.c[0]) < 0.01
      && Math.abs(e.matrix.elements[14] - town.c[1]) < 0.01);
    const readPartMatrix = (name) => {
      const li = entry.parts.get(name)?.slots[0]?.inst[0];
      if (!li) return null;
      const matrix = { fromArray(values, offset) { this.elements = Array.from(values).slice(offset, offset + 16); return this; } };
      li.batch.mesh.getMatrixAt(li.id, matrix);
      return matrix.elements;
    };
    g.landmarks.update(0, 3.25, new Date(2026, 5, 15), g.player.pos);
    const minuteAtQuarterPast = readPartMatrix('hebrewMinuteHand');
    const romanHourAtQuarterPast = readPartMatrix('romanHourHand');
    const romanMinuteAtQuarterPast = readPartMatrix('romanMinuteHand');
    g.landmarks.update(0, 3.5, new Date(2026, 5, 15), g.player.pos);
    const minuteAtHalfPast = readPartMatrix('hebrewMinuteHand');
    const romanHourAtHalfPast = readPartMatrix('romanHourHand');
    const romanMinuteAtHalfPast = readPartMatrix('romanMinuteHand');
    return {
      models,
      hasBothClocks: ['hebrewHourHand', 'hebrewMinuteHand', 'romanHourHand', 'romanMinuteHand'].every((name) => entry.parts.has(name)),
      handMoves: minuteAtQuarterPast?.some((v, i) => Math.abs(v - minuteAtHalfPast[i]) > 1e-4) ?? false,
      romanHourMoves: romanHourAtQuarterPast?.some((v, i) => Math.abs(v - romanHourAtHalfPast[i]) > 1e-4) ?? false,
      romanMinuteMoves: romanMinuteAtQuarterPast?.some((v, i) => Math.abs(v - romanMinuteAtHalfPast[i]) > 1e-4) ?? false,
    };
  });
  for (const model of result.models) {
    assert.equal(model.levels, 3, `${model.key}: three LODs`);
    assert.ok(model.hidden, `${model.key}: OSM source hidden`);
    assert.ok(model.batched, `${model.key}: reused landmark batches`);
  }
  assert.ok(result.hasBothClocks, 'both clock faces have hour and minute hands');
  assert.ok(result.handMoves, 'Hebrew clock hand updates with game time');
  assert.ok(result.romanHourMoves && result.romanMinuteMoves, 'ordinary clock also updates with game time');
  assert.deepEqual(errors, []);
  console.table(result.models);
  console.log('✓ Josefov models, shared batches and Hebrew clock animation; console is clean');
} finally {
  await browser.close();
}
