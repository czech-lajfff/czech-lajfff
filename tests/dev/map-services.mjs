import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const before = process.env.BASELINE === '1', browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL);
  await page.waitForFunction(() => window.game?.terrain.overview, null, { timeout: 180000 });
  await clearWeather(page);
  await page.evaluate(() => window.game.maps.toggleBig(true));
  if (!before) await page.waitForFunction(() => document.querySelector('#bigmap-legend').textContent.includes('Hasičská stanice'));
  const img = await page.evaluate(() => {
    const m = window.game.maps;
    m.pan = { x: -5100, z: 800 }; m.zoom = 4; m.drawBig();
    return document.querySelector('#bigmap-canvas').toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  if (process.env.MAP_SHOT) writeFileSync(process.env.MAP_SHOT, Buffer.from(img, 'base64'));
  if (!before) {
    const result = await page.evaluate(async () => {
      const m = window.game.maps;
      const site = (await window.game.loadServices()).sites.find(s => s.kind === 'fire');
      const c = document.querySelector('#bigmap-canvas'), r = c.getBoundingClientRect();
      // Klepnutí bez tažení vyhodnocuje onBigClick (pointerup od #346).
      const click = () => m.onBigClick(new MouseEvent('click', {
        // Plátno může být zmenšené stylem, klik se přepočítává na jeho pixely.
        clientX: r.left + (c.width / 2 + (site.door[0] - m.pan.x) * m.scaleBig()) * r.width / c.width,
        clientY: r.top + (c.height / 2 + (site.door[1] - m.pan.z) * m.scaleBig()) * r.height / c.height,
      }));
      const mission = { x: 0, z: 0, label: 'Taxi' };
      m.setMissionPoint('test', mission);
      click();
      assertMissionPriority();
      m.setMissionPoint('test', null);
      const cs = m.waypoint?.label;
      const { setLanguage } = await import('/src/i18n/index.ts');
      setLanguage('en'); m.drawBig();
      const summary = [cs, m.waypoint?.label, m.waypoint?.x === site.drive.x && m.waypoint?.z === site.drive.z,
        document.querySelector('#bigmap-legend').textContent];
      m.setMissionPoint('test', mission);
      click();
      assertMissionPriority();
      m.setMissionPoint('test', null);
      return [...summary, m.waypoint === null];

      function assertMissionPriority() {
        if (m.waypoint !== mission || m.missionPoint !== mission) throw new Error('Značka služby přepsala cíl mise.');
      }
    });
    assert.deepEqual(result.slice(0, 3), ['Hasičská stanice', 'Fire station', true]);
    assert.match(result[3], /Hospital.*Fire station.*Police station/);
    assert.equal(result[4], true, 'Druhý klik na službu zruší osobní cíl i za běžící mise.');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
