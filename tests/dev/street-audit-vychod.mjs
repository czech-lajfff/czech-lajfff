// Oční obchůzka ulic a veřejných prostranství východní Prahy pro #209.
// Kamery jsou pevné, HUD skrytý a oko je 1,7 m nad místním povrchem. Snímáme den i noc.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/street-audit-vychod.mjs test-results/street-audit-vychod
// Druhý poziční argument filtruje prefixy ID: .../po 01,06,14.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { toLocal, BBOX } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// [ID, čtvrť · místo, šířka, délka, azimut od severu]. V tabulce lze místa doplňovat bez
// zásahu do měření; OSM odkazy a souřadnice jsou současně v docs/visuals/street-audit-vychod.md.
const places = [
  ['01-jeronymova', 'Žižkov · Jeronýmova', 50.0863702, 14.4483396, 215],
  ['02-tachovske-namesti', 'Žižkov · Tachovské náměstí', 50.0877007, 14.4531564, 95],
  ['03-jeseniova', 'Žižkov · Jeseniova', 50.0919513, 14.4828507, 260],
  ['04-bratri-synku', 'Nusle · náměstí Bratří Synků', 50.0643605, 14.4408977, 95],
  ['05-nuselska', 'Nusle · Nuselská', 50.0556573, 14.4515750, 0],
  ['06-druzstevni-ochoz', 'Nusle · Družstevní ochoz', 50.0574924, 14.4452495, 315],
  ['07-podolske-nabrezi', 'Podolí · Podolské nábřeží', 50.0582380, 14.4194907, 0],
  ['08-podolska', 'Podolí · Podolská ulice', 50.0555092, 14.4203811, 90],
  ['09-dvorce', 'Podolí · zastávka Dvorce', 50.0468838, 14.4148690, 165],
  ['10-rohanske-nabrezi', 'Karlín · Rohanské nábřeží', 50.0946213, 14.4500724, 90],
  ['11-kaizlovy-sady', 'Karlín · Kaizlovy sady', 50.0949737, 14.4595378, 180],
  ['12-elsnicovo-namesti', 'Libeň · Elsnicovo náměstí', 50.1067509, 14.4716600, 265],
  ['13-palmovka', 'Libeň · Palmovka', 50.1039200, 14.4743404, 0],
  ['14-libensky-svah', 'Libeň · svah u Libeňského zámku', 50.1071800, 14.4721200, 220],
  ['15-kobylisy', 'Kobylisy · sídliště u Střelničné', 50.1255639, 14.4577621, 150],
  ['16-ladvi', 'Kobylisy · Ládví, veřejné prostranství u stanice', 50.1265890, 14.4698764, 180],
  ['17-nadrazi-vysocany', 'Vysočany · nádraží Vysočany', 50.1101078, 14.4985986, 90],
  ['18-freyova', 'Vysočany · Freyova', 50.1047206, 14.5028148, 180],
  ['19-starostrasnicka', 'Strašnice · Starostrašnická', 50.0748556, 14.4901444, 180],
  ['20-prubezna-gutovka', 'Strašnice · zastávka Průběžná / park Gutovka', 50.0714201, 14.4856974, 225],
];

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/street-audit-vychod';
const filter = process.argv.slice(2).find(a => !a.startsWith('--') && a !== out);
const active = places.filter(([id]) => !filter || filter.split(',').some(prefix => id.startsWith(prefix)));
if (!active.length) throw new Error('Filtr nevybral žádné místo.');
mkdirSync(out, { recursive: true });
const date = '2026-12-18';
const states = [{ label: 'den', hour: 12 }, { label: 'noc', hour: 21 }];
const metricsFile = `${out}/metrics.json`;
let metrics = [];
try {
  const previous = JSON.parse(readFileSync(metricsFile, 'utf8'));
  if (previous.date === date && Array.isArray(previous.metrics)) metrics = previous.metrics;
} catch { /* první běh pro tento výstup */ }
// Kreslicí kontext se po pěti stanovištích obnoví: uvolní se GPU paměť a skript zůstane
// spolehlivý i při opakovaném načítání velké mapy v dlouhém softwarovém běhu.
for (let start = 0; start < active.length; start += 5) {
  const browser = await launchBrowser({ longRun: true });
  try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date(`${date}T12:00:00+01:00`));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = 0;
    g.city.weather.wet = 0;
  });

  for (const [id, label, lat, lon, azimuth] of active.slice(start, start + 5)) {
    if (lat < BBOX.south || lat > BBOX.north || lon < BBOX.west || lon > BBOX.east) {
      throw new Error(`${id}: souřadnice jsou mimo herní výřez Prahy.`);
    }
    const [x, z] = toLocal(lat, lon);
    const yaw = (180 - azimuth) * Math.PI / 180;
    for (const state of states) {
      console.log(`Stanoviště: ${label}, ${state.label}`);
      await page.evaluate(({ x, z, yaw, state, date }) => {
        const g = window.game;
        g.time.setDate(...date.split('-').map(Number));
        g.time.seconds = state.hour * 3600;
        g.time.paused = true;
        g.city.weather.force('clear', 999, true);
        g.city.weather.snowCover = 0;
        g.city.weather.wet = 0;
        g.player.spawn(x, z, yaw);
        g.player.avatar.root.visible = false;
        g.rig.update = () => {
          const eyeY = g.collision.groundAt(x, z).y + 1.7;
          g.camera.position.set(x, eyeY, z);
          g.camera.lookAt(x + Math.sin(yaw) * 20, eyeY, z + Math.cos(yaw) * 20);
        };
      }, { x, z, yaw, state, date });
      await page.waitForFunction(() => {
        const g = window.game, p = g.player.pos;
        return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 &&
          g.world.pendingApply === 0 && !g.terrain.uploading && !g.detail.busy;
      }, null, { timeout: 90000 * T });
      await page.evaluate(({ x, z, id }) => {
        const g = window.game, ground = g.collision.groundAt(x, z);
        if (ground.water || g.collision.inside(x, z, ground.y + 0.5)) {
          throw new Error(`${id}: oko by bylo ve vodě nebo uvnitř budovy; opravte souřadnice kamery.`);
        }
      }, { x, z, id });
      await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
      const sample = await page.evaluate(({ state, date }) => {
        const g = window.game, r = g.renderer;
        if (g.time.today.y !== Number(date.slice(0, 4)) || g.time.today.m !== Number(date.slice(5, 7)) ||
            g.time.today.d !== Number(date.slice(8, 10)) || g.time.hour !== state.hour) {
          throw new Error('Nesouhlasí datum nebo denní/noční hodina auditu.');
        }
        if (g.camera.position.distanceTo(g.player.pos) > 0.001 && g.player.avatar.root.visible) throw new Error('Hráč zakrývá pevný záběr.');
        if ([...document.querySelectorAll('#hud, #minimap, .hud')].some(e => getComputedStyle(e).visibility !== 'hidden')) {
          throw new Error('HUD není skrytý.');
        }
        const oldAuto = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false;
        r.info.autoReset = true;
        r.render(g.scene, g.camera);
        const result = { calls: r.info.render.calls, triangles: r.info.render.triangles,
          eyeHeight: +(g.camera.position.y - g.collision.groundAt(g.player.pos.x, g.player.pos.z).y).toFixed(2) };
        r.shadowMap.autoUpdate = oldAuto;
        if (result.eyeHeight < 1.69 || result.eyeHeight > 1.71) throw new Error(`Oko není 1,7 m nad povrchem: ${result.eyeHeight} m.`);
        if (result.calls > 150 || result.triangles > 400000) throw new Error(`Překročen rozpočet: ${JSON.stringify(result)}`);
        const pedestrians = g.city.peds.peds.filter(p => Math.hypot(p.x - g.camera.position.x, p.z - g.camera.position.z) < 70);
        result.pedestrians = pedestrians.length;
        result.maxPedSurfaceError = 0;
        for (const p of pedestrians) {
          const feet = g.collision.feetAt(p.x, p.z, p.path.bridge ? Infinity : g.terrain.heightAt(p.x, p.z) + 0.5);
          result.maxPedSurfaceError = Math.max(result.maxPedSurfaceError, Math.abs(p.y - feet));
        }
        if (result.maxPedSurfaceError > 0.035) throw new Error(`Chodec nesedí na vykresleném chodníku/přechodu: ${result.maxPedSurfaceError.toFixed(3)} m.`);
        return result;
      }, { state, date });
      const file = `${out}/${id}-${state.label}.jpg`;
      await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
      const metric = { id, place: label, state: state.label, ...sample, file };
      const existing = metrics.findIndex(item => item.id === id && item.state === state.label);
      if (existing < 0) metrics.push(metric); else metrics[existing] = metric;
      writeFileSync(metricsFile, JSON.stringify({ date, states, metrics, errors: [] }, null, 2) + '\n');
      console.log(`${id} ${state.label}: ${sample.calls} draw callů, ${sample.triangles} trojúhelníků, ${sample.pedestrians} chodců, odchylka povrchu ${sample.maxPedSurfaceError.toFixed(3)} m`);
      if (errors.length) throw new Error(`Chyby v konzoli po ${id} ${state.label}:\n${errors.join('\n')}`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  } finally {
    await browser.close();
  }
}
if (!metrics.some(sample => sample.pedestrians > 0)) throw new Error('Audit neobsahoval žádného chodce pro kontrolu výšky chodníku.');
console.log('✓ Všechny pevné kamery jsou ve výřezu, oči 1,7 m, rozpočty splněny a konzole čistá.');
