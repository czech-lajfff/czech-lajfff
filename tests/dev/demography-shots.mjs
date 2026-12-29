// Složení postav: stejných 60 semínek na Staroměstském náměstí, u tramvaje a na sídlišti, stejné kamery ve vysoké úrovni.
// Spuštěné na verzi před změnou a po ní ukáže jen rozdíl v pleti, vlasech a očích; draw cally a trojúhelníky musí být shodné.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/demography-shots.mjs [--shots=složka] [--only=namesti,tramvaj,sidliste]
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/demography', only = arg('only')?.split(',');
mkdirSync(out, { recursive: true });
const SHOTS = {
  namesti: { at: [50.08745, 14.4210], yaw: 1.2, origin: 'centre', n: 60, seed: 4100 },
  // krok semínek jako v kabině MHD
  tramvaj: { stop: 'Národní divadlo', origin: 'local', n: 60, seed: 4100, step: 8191 },
  // panelové domy na Invalidovně
  sidliste: { at: [50.0975, 14.4625], origin: 'local', n: 60, seed: 9000 },
};
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], report = {};
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start { visibility: hidden !important; }' });
for (const [name, s] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  const [x, z] = s.at ? toLocal(...s.at) : await page.evaluate((stop) => {
    for (const r of window.game.transit.routes) if (r.mode === 'tram') for (const v of r.variants) for (const p of v.stops) if ((p.n ?? p.name) === stop) return [p.x, p.z];
    throw new Error(`zastávka ${stop} chybí`);
  }, s.stop);
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    g.time.setDate(2026, 5, 20); g.time.seconds = 13 * 3600; g.time.paused = true; g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z, 0); g.rig.snap();
  }, { x, z });
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 180_000 * T });
  await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
  report[name] = await page.evaluate(async ({ s, x, z }) => {
    const g = window.game, S = g.people.slots, { generatePerson } = await import('/src/people/generator.ts');
    g.renderer.setAnimationLoop(null);
    // jen vlastní skupina: náhodní chodci by se v každém běhu lišili, proto po dobu snímku zmizí pod zem
    const others = Array.from(S.ids.slice(0, S.n)).map((id) => [id, S.x[id], S.y[id], S.z[id], S.heading[id]]);
    for (const [id, a, , c, h] of others) g.people.setTransform(id, a, -900, c, h);
    const ground = (a, b) => g.collision.groundAt(a, b).y, y = ground(x, z), tones = {}, own = [];
    // bez zadaného směru tam, kde je před kamerou nejvíc volné rovné plochy
    let yaw = s.yaw, best = -1;
    for (let k = 0; s.yaw === undefined && k < 24; k++) {
      let free = 0;
      for (let d = 2; d < 17; d += 1.5) for (let q = -4; q <= 4; q++) {
        const a = k / 24 * Math.PI * 2, px = x + Math.sin(a) * d + Math.cos(a) * q * d / 14, pz = z + Math.cos(a) * d - Math.sin(a) * q * d / 14, h = ground(px, pz);
        if (Math.abs(h - y) < 0.4 && !g.collision.inside(px, pz, h + 0.5) && !g.collision.resolve(px, pz, 0.4, h).hit) free++;
      }
      if (free > best) { best = free; yaw = k / 24 * Math.PI * 2; }
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let i = 0;
    for (let row = 0; i < s.n && row < 12; row++) for (let col = 0; col < 4 + row && i < s.n; col++) {
      const seed = s.seed + i * (s.step ?? 1), h = Math.sin(seed * 12.9898) * 43758.5453, j = h - Math.floor(h);
      const side = (col - (3 + row) / 2) * 0.95 + (j - 0.5) * 0.4, ahead = 3.6 + row * 1.25 + (j - 0.5) * 0.5, px = x + sin * ahead + cos * side, pz = z + cos * ahead - sin * side;
      const look = generatePerson(seed, { temp: 17, month: 5 }, undefined, s.origin);
      const id = g.people.add(look, px, ground(px, pz), pz, yaw + Math.PI + (j - 0.5) * 1.6, 0);
      own.push(id);
      tones[look.palette[0]] = (tones[look.palette[0]] ?? 0) + 1; i++;
    }
    g.camera.position.set(x, y + 2, z); g.camera.lookAt(x + sin * 8, y + 1, z + cos * 8);
    g.camera.fov = 50; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(true);
    g.player.avatar.root.visible = false;
    g.people.update(1e-4, g.camera);
    g.view.render(g.scene, g.camera); g.view.render(g.scene, g.camera);
    window.__clean = () => { for (const id of own) g.people.remove(id); for (const [id, a, b, c, h] of others) g.people.setTransform(id, a, b, c, h); };
    return { people: i, tones, png: g.renderer.domElement.toDataURL('image/png') };
  }, { s, x, z });
  writeFileSync(`${out}/${name}.png`, Buffer.from(report[name].png.split(',')[1], 'base64')); delete report[name].png;
  // samotní lidé: počty nezávislé na provozu a mracích
  Object.assign(report[name], await page.evaluate(() => {
    const g = window.game, keep = g.scene.children.map((c) => [c, c.visible]);
    for (const [c] of keep) c.visible = c === g.people.mesh;
    g.renderer.info.reset(); g.renderer.info.autoReset = false; g.renderer.render(g.scene, g.camera);
    const r = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
    g.renderer.info.autoReset = true; for (const [c, v] of keep) c.visible = v;
    window.__clean();
    return r;
  }));
  console.log(name, JSON.stringify(report[name]));
}
writeFileSync(`${out}/pocty.json`, JSON.stringify(report, null, 2));
console.log(errors.length ? `✗ chyby: ${errors.slice(0, 3).join(' | ')}` : '✓ bez chyb');
await browser.close();
process.exit(errors.length ? 1 : 0);
