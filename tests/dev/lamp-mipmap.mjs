// Studený start jako ve zlaté cestě, poté obě mapy lamp i po změně denní doby.
// PW_GL=mesa PW_BROWSER=firefox xvfb-run -a node tests/dev/lamp-mipmap.mjs [adresář snímků]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? `test-results/lamp-mipmap/${engine}`;
mkdirSync(out, { recursive: true });
const errors = [], counts = [];
const timeout = 60_000 * T;

// Vlastní čtecí FBO: readRenderTargetPixels v three r180 čte jen základní úroveň.
// V každé úrovni sledujeme texel obsahující tutéž patu lampy u Orloje.
function probe() {
  const { renderer, city: { lamps } } = window.game;
  const gl = renderer.getContext();
  const nearest = lamps.index.query(0, 0, 100).filter(l => l.light.fan)
    .sort((a, b) => Math.hypot(a.light.x, a.light.z) - Math.hypot(b.light.x, b.light.z))[0].light;
  const saved = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
  try {
    const maps = lamps.light.levels.map(({ rt, rect, px, fans }) => {
      const tex = renderer.properties.get(rt.texture).__webglTexture;
      const r = rect.value, pixel = new Float32Array(4), green = [];
      for (let mip = 0, size = px; size; mip++, size >>= 1) {
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, mip);
        if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          throw new Error(`${rt.texture.name}: neúplná úroveň ${mip}`);
        }
        const x = Math.floor((nearest.x - r.x) * r.z * size);
        const y = Math.floor((nearest.z - r.y) * r.z * size);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, pixel);
        green.push(pixel[1]);
      }
      return { name: rt.texture.name, green, shopMean: pixel[3],
        fills: fans.geometry.attributes.iLamp.version, generated: window.lampMips.get(tex) ?? 0 };
    });
    return { point: [nearest.x, nearest.z], maps, error: gl.getError() };
  } finally {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, saved);
    gl.deleteFramebuffer(fb);
  }
}

async function start(hour) {
  const browser = await launchBrowser();
  console.log(describe(browser), hour, 'h');
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
    collectDiagnostics(page, errors);
    await fixClock(page);
    await page.goto(gameUrl().href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout });
    await page.evaluate(h => {
      window.game.time.seconds = h * 3600;
      // Chromium předčasné generování nehlásí. Počítáme skutečná volání pro každou texturu.
      const gl = window.game.renderer.getContext(), generate = gl.generateMipmap;
      const mips = window.lampMips = new WeakMap();
      gl.generateMipmap = function (target) {
        if (target === gl.TEXTURE_2D) {
          const tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
          if (tex) mips.set(tex, (mips.get(tex) ?? 0) + 1);
        }
        return generate.call(this, target);
      };
    }, hour);
    await checkRenderer(page);
    await startGame(page);
    await clearWeather(page);
    // Jasno samo nesmaže předchozí sníh nebo mokrou dlažbu.
    await page.evaluate(() => {
      const w = window.game.city.weather;
      w.wet = w.snowCover = 0;
    });
    await waitGameProgress(page, { timeout });
    const pose = await page.evaluate(() => {
      const { player, landmarks, renderer, city } = window.game;
      const o = landmarks.orlojPos;
      return { distance: Math.hypot(player.pos.x - o.x, player.pos.z - o.z),
        lit: city.lamps.light.uniforms.uLampK.value.x, gl: renderer.getContext().getError() };
    });
    console.log('Start', pose);
    assert.ok(pose.distance < 60 && (hour === 9 ? pose.lit === 0 : pose.lit > 0));
    assert.equal(pose.gl, 0);
    const previous = new Map();
    const checkMaps = async label => {
      await page.waitForFunction(() => {
        const { lamps } = window.game.city;
        return lamps.light.uniforms.uLampK.value.x > 0 && !lamps.unlit?.length
          && lamps.light.levels.every(l => !l.dirty);
      }, null, { timeout });
      const result = await page.evaluate(probe);
      console.log(label, JSON.stringify(result));
      assert.equal(result.error, 0);
      assert.equal(result.maps.length, 2);
      for (const { name, green, shopMean, fills, generated } of result.maps) {
        assert.ok(fills > (previous.get(name) ?? 0), `${name}: chybí nové naplnění`);
        previous.set(name, fills);
        counts.push({ hour, label, name, fills, generated });
        assert.equal(green.length, 11);
        assert.ok(green.every(v => Number.isFinite(v) && v > 0), name);
        assert.ok(green[0] > 0.1 && green[0] > green.at(-1) && shopMean > 0, name);
      }
    };
    if (hour === 6.5) await checkMaps('První rozsvícení');
    // Pevná kamera pro A/B bez HUD a bez závislosti na době dosednutí hráče.
    const shot = await page.evaluate(() => {
      const { renderer, scene, camera } = window.game;
      const cam = camera.clone();
      cam.position.set(-30.293, 9.794, 5.562);
      cam.lookAt(-31.293, 9.539, 5.562);
      renderer.render(scene, cam);
      return renderer.domElement.toDataURL();
    });
    writeFileSync(`${out}/${hour}.png`, Buffer.from(shot.split(',')[1], 'base64'));

    if (hour === 9) {
      // Ve dne se mapy vůbec nekreslí. První alokace nastane až po setmění.
      assert.deepEqual(await page.evaluate(() => window.game.city.lamps.light.stats.map(s => s.lamps)), [0, 0]);
      console.log('Přechod z 9:00 na 21:00');
      await page.evaluate(() => { window.game.time.seconds = 21 * 3600; });
      await checkMaps('První rozsvícení');
    }
    await page.evaluate(() => window.game.city.lamps.light.invalidate());
    await checkMaps('Po zneplatnění');
    await page.evaluate(() => { window.game.time.seconds = 12 * 3600; });
    await page.waitForFunction(() => window.game.city.lamps.light.uniforms.uLampK.value.x === 0, null, { timeout });
    await page.evaluate(() => {
      window.game.city.lamps.light.invalidate();
      window.game.time.seconds = 22 * 3600;
    });
    await checkMaps('Po návratu noci');
  } finally {
    await browser.close();
  }
}

for (const hour of [6.5, 9]) await start(hour);
assert.deepEqual(errors, [], 'Chyby nebo varování v konzoli');
for (const { hour, label, name, fills, generated } of counts) {
  assert.equal(generated, fills, `${hour} h, ${label}, ${name}: právě jedno generování na naplnění`);
}
