// Převoz na nosítkách krok po kroku: GAME_URL=http://localhost:5174/ node tests/dev/stretcher-shots.mjs [složka] [--quality=ultra] [--hour=13] [--seed=1]
// Snímky: přeložení, obrubník (celek a kola zblízka), cesta zepředu a příjezd k zádi; kontroluje ruce obou na madlech a kola na zemi.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installEms } from './lib/ems-run.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/stretcher-shots';
const quality = arg('quality', 'ultra'), hour = Number(arg('hour', 13)), seed = Number(arg('seed', 1));
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.addStyleTag({ content: '#toasts, #hud, #minimap, .hud, #first-start, #first-start-night, #nav-panel { display: none !important }' });
  await setQuality(page, quality);
  await installEms(page);
  const path = await page.evaluate(async ([hour, seed]) => {
    const g = window.game;
    g.time.paused = true; g.time.seconds = hour * 3600;
    if (g.paused) g.setPaused(false);
    // Mezi snímky běží simulace po pevných krocích bez kreslení.
    const render = g.view.render.bind(g.view);
    g.view.render = () => {};
    let timer = setInterval(() => g.stepFrame(1000 / 30), 0);
    await window.ems.accept(await window.ems.find(true, seed));
    await window.ems.until('lift');
    // Překládat se dá, až kolega nosítka přiveze od sanitky.
    for (const end = g.simTime + 90; !g.ambulance.scene.bedReady;) {
      if (g.simTime > end) throw Error('Kolega nosítka nepřivezl');
      await g.waitSim(0.5);
    }
    await window.ems.until('push');
    clearInterval(timer);
    const { places: { loading }, ambulance } = g.ambulance.call, scene = g.ambulance.scene, bed = scene.bed;
    // Trasa obejde vůz: od pacienta za záď a po ose sanitky k ní.
    const back = { x: loading.x - 7 * Math.sin(ambulance.heading), z: loading.z - 7 * Math.cos(ambulance.heading) };
    const leg = (p, q) => ({ p, h: Math.atan2(q.x - p.x, q.z - p.z), length: Math.hypot(q.x - p.x, q.z - p.z) });
    const legs = [leg({ x: bed.x, z: bed.z }, back), leg(back, loading)], length = legs[0].length + legs[1].length;
    let h = legs[0].h;
    const along = d => { const l = d < legs[0].length ? legs[0] : legs[1], r = l === legs[0] ? d : d - legs[0].length; return { h: l.h, x: l.p.x + r * Math.sin(l.h), z: l.p.z + r * Math.cos(l.h) }; };
    const y = d => { const p = along(d); return g.roads.meshes.surface.at(p.x, p.z, g.collision.streetAt(p.x, p.z).y); };
    let kerb = null;
    for (let d = 0.7; d < length - 3 && kerb === null; d += 0.02) if (Math.abs(y(d + 0.02) - y(d)) > 0.05) kerb = d - 0.68;
    let at = -0.4, worst = 0;
    const V = bed.constructor;
    window.stretcher = {
      /** Dojde s nosítky do vzdálenosti `d` od místa přeložení a zapíše největší odchylku dlaní od madel. */
      walk(d) {
        while (at < d) {
          at = Math.min(d, at + 1.3 / 30);
          const p = along(at);
          h = p.h;
          g.player.pos.set(p.x - 1.45 * Math.sin(h), 0, p.z - 1.45 * Math.cos(h));
          g.player.pos.y = g.collision.streetAt(g.player.pos.x, g.player.pos.z).y;
          g.player.heading = h; g.player.speed = 1.3;
          g.stepFrame(1000 / 30);
        }
        const mesh = scene.stretcher; mesh.updateMatrixWorld(true);
        const gap = (a, end) => Math.max(...[0, 1].map(side => {
          const p = a.palmPoint(side);
          return Math.min(...[-1, 1].map(s => p.distanceTo(mesh.localToWorld(new V(0.21 * s, 0.95, end)))));
        }));
        const hands = [gap(g.player.avatar, -1), gap(scene.colleague, 1)];
        worst = Math.max(worst, ...hands);
        return { at: +at.toFixed(2), hands: hands.map(v => +v.toFixed(3)), holding: scene.holding, pitch: +mesh.rotation.x.toFixed(3), duty: [g.player.avatar.duty, scene.colleague.duty],
          straps: !!scene.straps,
          // nejnižší bod každého kola nad nakreslenou dlažbou
          wheels: [0, 1, 2, 3].map(k => {
            const p = mesh.geometry.attributes.position, v = new V();
            let low = Infinity;
            for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.21 && (p.getX(i) > 0) === !!(k & 1) && (p.getZ(i) > 0) === !!(k & 2)) {
              mesh.localToWorld(v.fromBufferAttribute(p, i));
              low = Math.min(low, v.y - g.roads.meshes.surface.at(v.x, v.z, g.collision.streetAt(v.x, v.z).y));
            }
            return +low.toFixed(3);
          }) };
      },
      view(name) {
        const p = scene.stretcher.position, base = p.y;
        const [ahead, side, up, lookAhead, lookUp] = { bok: [0.2, 3.6, 1.35, 0, 0.72], predek: [3.6, 2.6, 1.6, 0, 0.75], zada: [-3.4, 2.4, 1.6, 0.2, 0.75], kolo: [1.1, 1.5, 0.42, 0.5, 0.3] }[name];
        const spot = s => ({ x: p.x + ahead * Math.sin(h) + s * side * Math.cos(h), z: p.z + ahead * Math.cos(h) - s * side * Math.sin(h) });
        const van = g.ambulance.call.ambulance.pos;
        const best = [1, -1].map(s => ({ c: spot(s), free: g.collision.rayDistance(p.x, p.z, spot(s).x, spot(s).z, base + 1.2) + Math.min(3, Math.hypot(spot(s).x - van.x, spot(s).z - van.z)) })).sort((a, b) => b.free - a.free)[0].c;
        g.rig.update = () => { g.camera.position.set(best.x, Math.max(base, g.collision.streetAt(best.x, best.z).y) + up, best.z); g.camera.lookAt(p.x + lookAhead * Math.sin(h), base + lookUp, p.z + lookAhead * Math.cos(h)); };
        g.view.render = render;
        for (let i = 0; i < 4; i++) g.stepFrame(0.001);
        g.view.render = () => {};
        const { calls, triangles } = g.renderer.info.render;
        return { quality: g.settings.quality, calls, triangles };
      },
    };
    // Blíž než 2,2 m od zádi se nosítka naloží; když k ní trasa dojde dřív, dál se nejde.
    let end = 0;
    while (end < length && Math.hypot(along(end).x - loading.x, along(end).z - loading.z) > 2.35) end += 0.05;
    return { end, kind: g.ambulance.state.kind, street: g.ambulance.state.street, length, first: legs[0].length, kerb };
  }, [hour, seed]);
  console.log(JSON.stringify(path));
  const { end } = path, half = Math.min(path.first, end) * 0.55;
  const stops = [['1-prelozeno', 0.05, ['bok']], ...(path.kerb !== null && path.kerb < end ? [['2-obrubnik', path.kerb + 0.06, ['bok', 'kolo']]] : []), ['3-cesta', half, ['predek', 'bok', 'zada']], ['4-u-sanitky', end, ['predek']]].sort((a, b) => a[1] - b[1]);
  for (const [name, d, views] of stops) {
    const state = await page.evaluate(d => window.stretcher.walk(d), d);
    console.log(name, JSON.stringify(state));
    for (const view of views) {
      const info = await page.evaluate(view => window.stretcher.view(view), view);
      await page.screenshot({ path: `${dir}/${quality}-${hour}-${name}-${view}.png` });
      console.log(' ', view, JSON.stringify(info), 'chyby konzole:', errors.length ? errors.join(' | ') : 'žádné');
      assert.equal(info.quality, quality);
    }
    assert.deepEqual(state.duty, ['ems', 'ems'], 'Posádka nemá služební oděv');
    if (d > 0.3) {
      assert.ok(state.holding, 'Kolega nosítka nedrží');
      if (d > 1.5) assert.ok(state.straps, 'Pacient není připoutaný');
      assert.ok(Math.min(...state.wheels) > -0.02, 'Kolo je zapuštěné do dlažby: ' + state.wheels);
      assert.ok(Math.max(...state.hands) < 0.08, 'Ruce nejsou na madlech: ' + state.hands);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Nosítka: ruce na madlech, kola na zemi.');
} finally { await browser.close(); }
