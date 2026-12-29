// Výlohy ve svátek: supermarket se 25. 12. nerozsvítí (zákaz prodeje, zákon č. 223/2016 Sb.), večerka ano.
// GAME_URL=http://localhost:5173/ node tests/dev/shop-holiday.mjs [složka snímků] [medium,ultra] [prodejen každého druhu]
// VIEW=800x450 = menší okno pro Ultra na softwarovém WebGL (první načtení tam trvá 7–12 minut)
// SHOPS=id,id = jen tyto prodejny (jinak nejbližší k centru, před kterými je místo)
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather, checkQuality } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/shop-holiday', levels = (process.argv[3] ?? 'medium,ultra').split(','), count = +(process.argv[4] ?? 1), T = +(process.env.TIMEOUT_SCALE ?? 1);
mkdirSync(out, { recursive: true });
const [vw, vh] = (process.env.VIEW ?? '1280x720').split('x').map(Number), view = { width: vw, height: vh };
const { shops } = JSON.parse(readFileSync(new URL('../../public/data/groceries.json', import.meta.url), 'utf8'));
const only = process.env.SHOPS?.split(',').map(Number);
const near = kind => shops.filter(s => s[3] === kind && (!only || only.includes(s[0])) && Math.hypot(s[1], s[2]) < 2500).sort((a, b) => Math.hypot(a[1], a[2]) - Math.hypot(b[1], b[2])).slice(0, 12);
const browser = await launchBrowser();
try {
  for (const quality of levels) {
    const page = await browser.newPage({ locale: 'cs-CZ', viewport: view });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page, [2026, 12, 23]);
    const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
    url.searchParams.set('quality', quality);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 240_000 * T });
    await checkQuality(page, quality);
    await clearWeather(page);
    /** hráč 9 m před stěnou prodejny čelem k ní; null = před prodejnou není místo */
    const stand = async ([, x, z]) => {
      await page.evaluate(([x, z]) => { window.game.player.spawn(x, z); }, [x, z]);
      await page.waitForFunction(([x, z]) => !window.game.world.missingAround(x, z).missing && !window.game.terrain.uploading, [x, z], { timeout: 120_000 * T });
      return page.evaluate(async ([x, z]) => {
        const g = window.game;
        let best = null;
        for (const s of g.collision.segmentsNear(x, z, 4)) {
          const dx = s.bx - s.ax, dz = s.bz - s.az, k = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
          const nx = x - s.ax - dx * k, nz = z - s.az - dz * k, d = Math.hypot(nx, nz);
          if (Math.hypot(dx, dz) > 3 && d > 0.1 && (!best || d < best.d)) best = { d, nx: nx / d, nz: nz / d };
        }
        if (!best) return null;
        const y = g.player.pos.y + 1;
        for (let r = 2; r <= 13; r++) if (g.collision.inside(x + best.nx * r, z + best.nz * r, y)) return null;
        const px = x + best.nx * 9, pz = z + best.nz * 9, yaw = Math.atan2(-best.nx, -best.nz);
        g.player.spawn(px, pz, yaw);
        g.rig.yaw = yaw; g.rig.pitch = 0.05; g.rig.targetDistance = g.rig.distance = 3; g.rig.snap();
        g.player.avatar.root.visible = false;
        await g.waitSim(0.3);
        return true;
      }, [x, z]);
    };
    /** jas výřezu přízemí uprostřed snímku (0–255) */
    const shot = async (name, day) => {
      await page.evaluate(d => { const g = window.game; g.time.setDate(2026, 12, d); g.time.seconds = 17.5 * 3600; }, day);
      await waitForSim(page, 0.5, 30_000);
      const buf = await page.screenshot({ path: `${out}/${quality}-${name}-${day}.jpg`, type: 'jpeg', quality: 88 });
      return page.evaluate(async ([src, w, h]) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = new OffscreenCanvas(640, 260), g = c.getContext('2d');
        g.drawImage(img, w * 0.25, h * 0.28, w * 0.5, h * 0.36, 0, 0, 640, 260);
        const { data } = g.getImageData(0, 0, 640, 260);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        return sum / (data.length / 4);
      }, [`data:image/jpeg;base64,${buf.toString('base64')}`, vw, vh]);
    };
    for (const [name, kind] of [['supermarket', 1], ['vecerka', 0]]) {
      let done = 0;
      for (const shop of near(kind)) {
        const free = await stand(shop);
        console.log(quality, name, shop[0], free ? 'místo před výlohou je' : 'bez místa');
        if (!free) continue;
        const before = await shot(`${name}-${shop[0]}`, 23), after = await shot(`${name}-${shop[0]}`, 25);
        console.log(quality, name, shop[0], `23. 12. ${before.toFixed(1)}, 25. 12. ${after.toFixed(1)}`);
        if (kind) assert.ok(after < before * 0.9, 'zavřený supermarket má být tmavší');
        else assert.ok(after > before * 0.9, 'večerka má svítit i ve svátek');
        if (++done === count) break;
      }
      assert.ok(done, `${name}: žádná prodejna s volným místem`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('✓ Výlohy ve svátek: v pořádku.');
} finally { await browser.close(); }
