// Kamery 06 a 10 z denního auditu. Bez přestavby města: náhled mění jen výšky tří záznamů,
// převzaté z malého buildu fixture. Bez úprav souborů v public/data.
import { startGame } from '../lib/start-game.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, encodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/vysky-front';
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(path.join(tmpdir(), 'pl-front-shots-'));
const views = [
  ['06-nerudova', 50.08855, 14.39724, 50.08847, 14.39900, 't_-4_-1.bin', [182671128, 182671131]],
  ['10-stefanikova', 50.07442, 14.40392, 50.07486, 14.40371, 't_-3_2.bin', [30657276]],
];
const ids = views.flatMap(v => v[6]);
const overrides = new Map();
const { entries: roofSurvey } = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json', 'utf8'));
const { waterLevelAsl } = decodeTerrain(readFileSync('public/data/terrain.bin'));

try {
  execFileSync(process.execPath, ['tools/build-world.mjs', '--osm=tests/fixtures/pipeline/osm-building-fronts.json', `--out=${dir}`]);
  for (const [file, decode, encode, records] of [
    ...views.map(v => [v[5], decodeTile, encodeTile, t => t.buildings]),
    ['lod.bin', decodeLod, encodeLod, l => l.tiles.flatMap(t => t.buildings)],
  ]) {
    const changed = records(decode(readFileSync(path.join(dir, 'world', file))));
    const src = readFileSync(path.join('public/data/world', file));
    const data = decode(src);
    const old = records(data);
    for (const b of old) {
      if (!ids.includes(b.id)) continue;
      const rec = changed.find(x => x.id === b.id);
      if (!rec || b.p.some((xy, i) => xy !== rec.p[i]) || b.p.length !== rec.p.length) {
        throw new Error(`Fixture nemá stejný obrys jako herní data: ${file} / ${b.id}`);
      }
      b.h = rec.h;
    }
    const patched = Buffer.from(encode(data));
    if (unpackWorldSync(patched).length !== unpackWorldSync(src).length) throw new Error(`Jiná velikost ${file}`);
    overrides.set(file, patched);
  }

  const browser = await launchBrowser();
  try {
    for (const variant of ['main', 'navrh']) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      if (variant === 'navrh') await ctx.route('**/data/world/*.bin', async route => {
        const name = new URL(route.request().url()).pathname.split('/').pop();
        const body = overrides.get(name);
        if (body) await route.fulfill({ contentType: 'application/octet-stream', body });
        else await route.continue();
      });
      await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
      const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
      if (variant === 'main') url.searchParams.set('mode', 'real-life');
      else url.searchParams.set('title', '0');
      url.searchParams.set('quality', 'medium');
      await page.goto(url.href);
      await checkRenderer(page);
      if (variant === 'navrh') {
        await page.locator('#start-btn').waitFor({ timeout: 120000 * T });
        await page.evaluate(async () => {
          const { setLanguage } = await import('/src/i18n/index.ts');
          const titles = document.querySelector('[data-i18n-html="ui.credits"]');
          for (const [lang, attribution] of [['cs', 'datový podklad © IPR Praha'], ['en', 'data base © IPR Praha']]) {
            setLanguage(lang);
            if (!titles?.textContent.includes(attribution)) throw new Error(`Chybí atribuce výšek v titulcích: ${lang}`);
          }
          setLanguage('cs');
        });
        await startGame(page);
      }
      await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
      await page.evaluate(() => {
        const g = window.game;
        g.city.weather.force('clear', 24, true);
        g.city.weather.snowCover = 0;
        g.city.weather.wet = 0;
        document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
        g.player.avatar.root.visible = false;
      });
      for (const [name, lat, lon, targetLat, targetLon, file, targetIds] of views) {
        const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(targetLat, targetLon);
        await page.evaluate(([x, z, tx, tz]) => {
          const g = window.game;
          g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
          g.rig.update = () => {
            const y = g.collision.groundAt(x, z).y + 1.65;
            g.camera.position.set(x, y, z);
            g.camera.lookAt(tx, y, tz);
          };
        }, [x, z, tx, tz]);
        await page.waitForFunction(() => {
          const g = window.game, p = g.player.pos;
          return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
        }, null, { timeout: 60000 * T });
        const actual = await page.evaluate(async (ids) => {
          const g = window.game;
          await g.waitSim(2);
          const hits = [];
          g.world.forEachTile(t => {
            for (const { rec, top } of t.infos) if (ids.includes(rec.id)) hits.push([rec.id, rec.h, top]);
          });
          return { hits, calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
        }, targetIds);
        const expected = decodeTile(variant === 'main'
          ? readFileSync(path.join('public/data/world', file))
          : overrides.get(file)).buildings;
        for (const id of targetIds) {
          const hit = actual.hits.find(h => h[0] === id);
          if (!hit || hit[1] !== expected.find(b => b.id === id)?.h) {
            throw new Error(`Worker nepostavil očekávanou výšku: ${variant} / ${id}`);
          }
          if (variant === 'navrh' && Math.abs(hit[2] + waterLevelAsl - roofSurvey[id].roofAsl) > 0.06) {
            throw new Error(`Worker nezachoval absolutní kótu: ${id}`);
          }
        }
        await page.screenshot({ path: path.join(out, `${name}-${variant}.jpg`), type: 'jpeg', quality: 87 });
        console.log(name, variant, JSON.stringify(actual));
      }
      if (variant === 'navrh') await page.evaluate(async () => {
        const { setLanguage } = await import('/src/i18n/index.ts');
        const canvas = document.getElementById('bigmap-canvas');
        const g = canvas.getContext('2d');
        const original = g.fillText;
        const drawn = [];
        g.fillText = function (text, ...args) {
          drawn.push(text);
          return original.call(this, text, ...args);
        };
        try {
          for (const [lang, attribution] of [['cs', 'datový podklad © IPR Praha'], ['en', 'data base © IPR Praha']]) {
            setLanguage(lang);
            drawn.length = 0;
            window.game.maps.drawBig();
            if (!drawn.some(line => line.includes(attribution))) {
              throw new Error(`Chybí atribuce výšek na mapě: ${lang}`);
            }
          }
        } finally {
          g.fillText = original;
          setLanguage('cs');
        }
      });
      if (errors.length) throw new Error(errors.join('\n'));
      await ctx.close();
    }
    console.log('Bez chyb v konzoli.');
  } finally {
    await browser.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
