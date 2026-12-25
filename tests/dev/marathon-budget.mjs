// Trojúhelníky a draw cally startu, cíle a obou směrů v Podolí ve střední, tytéž kamery na několika verzích hry po sobě.
// Použití: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/marathon-budget.mjs [výstup]
//   --trees=main=http://localhost:5175/,maraton=http://localhost:5174/,brana=http://localhost:5173/
// První verze je základ. Verze neprojde, když má pohled přes STROP a zároveň je dražší než základ o víc než její brána
// se zábranami. Kdo je přes strop už v základu, vypíše se zvlášť.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { marathonWeather } from './lib/marathon-weather.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { marathonTrees } from './lib/marathon-trees.mjs';
import { pos } from './lib/fixed-views.mjs';

const CAP = 380_000, SAMPLES = 16, out = pos[0] ?? 'test-results/maraton-rozpocet';
const trees = marathonTrees(process.argv);
assert.ok(trees.length >= 2, 'chybí --trees=zaklad=URL,verze=URL');
/** pohled: hodina, kamera a cíl v místních souřadnicích brány (napříč, výška, podél trati) */
const VIEWS = {
  'prvni-vlna': [8 + 30 / 3600, [0, 1.75, -16], [0, 0.6, 0]],
  start: [8 + 6 / 60, [-1.6, 1.75, -11], [0, 2.9, 0]],
  cil: [11.5, [1.6, 1.75, 11], [0, 2.9, 0]],
  podoli: [10 + 23 / 60, [0, 1.75, 0], [0, 0.75, 18]],
};
mkdirSync(out, { recursive: true });
/** kamery ve světě z první verze, ostatní musí měřit totéž místo */
let origin = null, podoli = null;
const rows = [], errors = [];
const browser = await launchBrowser();
try {
  for (const [tree, url] of trees) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    page.on('pageerror', (e) => errors.push(`${tree}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tree}: ${m.text()}`); });
    await page.goto(new URL('?quality=medium&mode=god', url).href);
    await checkRenderer(page);
    // ?mode=god spouští simulaci přímo. Tlačítko může zmizet ještě před dotazem.
    await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
    await page.evaluate(async () => {
      const g = window.game;
      await g.roads.ready;
      g.time.setDate(2026, 5, 3);
      g.time.seconds = 8 * 3600 + 30;
      g.player.fallEmergencyProtected = true;
    });
    await page.evaluate(marathonWeather);
    await page.waitForFunction(() => window.game.attractions.marathon.positionAtKm(0), null, { timeout: 90_000 * T, polling: 250 });
    await page.evaluate(() => { const g = window.game, p = g.attractions.marathon.positionAtKm(0); g.player.mode = 'foot'; g.player.spawn(p.x, p.z, p.h); });
    await page.waitForFunction(() => {
      const g = window.game, p = g.attractions.marathon.positionAtKm(0);
      return g.scene.getObjectByName('marathon-start-finish') && g.world.measurementStatus(p.x, p.z, 400).ready;
    }, null, { timeout: 240_000 * T, polling: 500 });
    origin ??= await page.evaluate(() => { const o = window.game.scene.getObjectByName('marathon-start-finish'); return { ...o.userData.courseCenter, y: o.position.y }; });
    for (const [view, [hour, from, to]] of Object.entries(VIEWS)) {
      if (view === 'podoli') {
        const point = await page.evaluate((hour) => {
          const g = window.game, { x, z, h } = g.attractions.marathon.positionAtKm(21.1);
          g.time.seconds = hour * 3600;
          g.rig.clearRemoteView();
          g.player.spawn(x, z, h);
          return { x, z, h, y: g.terrain.heightAt(x, z) };
        }, hour);
        await page.waitForFunction(({ x, z }) => {
          const g = window.game;
          return g.attractions.marathon.runnerCount > 0 && g.world.measurementStatus(x, z, 400).ready;
        }, point, { timeout: 240_000 * T, polling: 500 });
        podoli ??= point;
      }
      await page.evaluate(([o, hour, from, to]) => {
        const g = window.game, at = ([u, , w]) => [o.x + Math.cos(o.h) * u + Math.sin(o.h) * w, o.z - Math.sin(o.h) * u + Math.cos(o.h) * w];
        const [ex, ez] = at(from), [tx, tz] = at(to);
        g.time.seconds = hour * 3600;
        g.player.spawn(ex, ez, Math.atan2(tx - ex, tz - ez));
        g.player.avatar.root.visible = false;
        g.rig.firstPerson = true;
        g.rig.setRemoteView({ x: ex, y: o.y + from[1], z: ez, yaw: Math.atan2(tx - ex, tz - ez), pitch: Math.atan2(from[1] - to[1], Math.hypot(tx - ex, tz - ez)) });
      }, [view === 'podoli' ? podoli : origin, hour, from, to]);
      await page.evaluate(marathonWeather);
      await page.waitForTimeout(6000 * T);
      const samples = [];
      for (let i = 0; i < SAMPLES; i++) {
        await page.waitForTimeout(700 * T);
        samples.push(await page.evaluate((hour) => {
          const g = window.game, i = g.renderer.info.render;
          g.time.seconds = hour * 3600;
          const { kind, wet, snowCover } = g.city.weather;
          if (kind !== 'clear' || wet || snowCover) throw Error(`Počasí se změnilo: ${kind}, mokro ${wet}, sníh ${snowCover}`);
          // vlastní díly: brána bez davu a všechny viditelné řady zábran (starší verze je nemají pojmenované, tam 0)
          let own = 0;
          const add = (o) => { if (o.isMesh && o.visible) own += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; };
          g.scene.traverse((o) => { if (/^marathon-(gate|fence)/.test(o.name)) add(o); });
          // Starší základ nemá vzdálenou vrstvu. Počítáme i dobíhající prolnutí,
          // i když už správa závodu předala postavu vykreslovači k odstranění.
          const { mesh, slots } = g.people;
          let shadows = 0, farTris = 0;
          for (const id of slots.distant ?? []) {
            if (slots.isCaster(id)) shadows++;
            farTris += mesh.getGeometryRangeAt(mesh.getGeometryIdAt(id)).count / 3;
          }
          const m = g.attractions.marathon;
          const near = [...m.runners.values()].filter((r) => !r.distant).length;
          return { calls: i.calls, triangles: i.triangles, runners: m.runnerCount, own,
            near, far: slots.distant?.size ?? 0, shadows, farTris };
        }, hour));
      }
      const mid = (k) => samples.map((s) => s[k]).sort((a, b) => a - b)[SAMPLES >> 1];
      const max = (k) => Math.max(...samples.map((s) => s[k]));
      const row = { tree, view, triangles: mid('triangles'), max: max('triangles'), calls: mid('calls'),
        runners: mid('runners'), own: mid('own'), maxNear: max('near'), withFade: max('far'),
        shadows: max('shadows'), maxFarTri: max('farTris') };
      rows.push(row);
      console.log(JSON.stringify(row));
      await page.screenshot({ path: `${out}/${view}-${tree}.jpg`, type: 'jpeg', quality: 85, timeout: 120_000 * T });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${out}/rozpocet.json`, JSON.stringify({ origin, podoli, rows, errors }, null, 2));
const base = trees[0][0], failed = [];
for (const r of rows) {
  const b = rows.find((q) => q.tree === base && q.view === r.view), more = r.triangles - b.triangles;
  const over = r.triangles > CAP, bad = r !== b && over && more > r.own;
  if (bad) failed.push(`${r.tree} ${r.view}: ${r.triangles}, o ${more} víc než ${base}, brána a zábrany mají ${r.own}`);
  console.log(`${bad ? '✘' : '✔'} ${r.view} ${r.tree}: ${r.triangles} trojúhelníků (nejvýš ${r.max}), ${r.calls} draw callů, ${r.runners} běžců${r === b ? '' : `, proti ${base} ${more >= 0 ? '+' : ''}${more}`}${over ? ', PŘES STROP' : ''}`);
}
assert.deepEqual(errors, [], 'chyby v konzoli');
assert.deepEqual(failed, [], 'pohled přes strop 380 tisíc kvůli změně');
