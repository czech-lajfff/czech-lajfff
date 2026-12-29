// Skvrny na rovné dlažbě a asfaltu (#211): kde terén prorůstá povrchem silnic a chodníků. Vykreslí jen terén a silnice:
// průchod A bez terénu (maska silnic), průchod B s terénem obarveným purpurově; purpurové pixely v masce = terén nad
// silnici. Druhé měření: pás tramvajové trati, který místo něj zakryje vozovka (dřív pás ležel pod asfaltem a vykukoval
// z něj ve skvrnách). Jen do 60 m od kamery (dál kreslí terén hrubší úrovně clipmapy a ve hře ho zakrývají domy).
// Uloží obrázek: silnice šedě, prorůstající terén červeně, zakrytý pás trati žlutě.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ground-spots.mjs [výstup] [--max=0.002] [--max-tram=0.02];
// PW_SWIFTSHADER=1 → cloud
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const T = soft ? 4 : 1;
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/ground-spots';
const MAX = Number(process.argv.find((a) => a.startsWith('--max='))?.split('=')[1] ?? 0.002);
const MAX_TRAM = Number(process.argv.find((a) => a.startsWith('--max-tram='))?.split('=')[1] ?? 0.02);
mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 960, height: 540 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page, { buttonTimeout: 60000 * T });
await page.waitForTimeout(1500 * T);

// [název, odkud (lat, lon), kam (lat, lon), pitch, vzdálenost kamery]: místa z popisu #211 a Vinohradská
const VIEWS = [
  ['vinohradska', 50.07702, 14.4455, 50.07716, 14.4489, 0.15, 6],
  ['smetanovo-novotneho', 50.08452, 14.41362, 50.08560, 14.41340, 0.12, 4],
  ['narodni', 50.08172, 14.41690, 50.08229, 14.41885, 0.12, 4],
  ['bubny', 50.1038453, 14.438165, 50.10355, 14.43858, 0.48, 16],
  ['zitna', 50.0774714, 14.4217929, 50.0774780, 14.4216675, 0.30, 0.08],
  ['karlovo', 50.07665, 14.41935, 50.0742, 14.4187, 0.12, 6],
];
for (const [name, lat, lon, tLat, tLon, pitch, dist] of VIEWS) {
  const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon), yaw = Math.atan2(tx - x, tz - z);
  const closeRoad = name === 'zitna';
  await page.evaluate(([x, z, yaw, pitch, dist, closeRoad]) => {
    const g = window.game;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(el => { el.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = dist >= 1;
    g.time.paused = true;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
    g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
    g.rig.clearRemoteView();
    if (closeRoad) {
      // Původní krátká orbita mířila podél jízdních pruhů. Kolizní kamera
      // tak krátké rameno zvedá nad hlavu a sklopí ho téměř svisle k asfaltu.
      g.rig.setRemoteView({
        x: x - Math.sin(yaw) * Math.cos(pitch) * dist,
        y: g.player.pos.y + g.rig.height + Math.sin(pitch) * dist,
        z: z - Math.cos(yaw) * Math.cos(pitch) * dist,
        yaw, pitch,
      });
    }
  }, [x, z, yaw, pitch, dist, closeRoad]);
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && !g.terrain.uploading; }, null, { timeout: 90000 * T }).catch(() => {});
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000) * T);
  // I zblízka musí být pod šipkami měřitelný terén. Po skrytí vozovky
  // se musí objevit uvnitř její masky, jinak by nula průniků nic neověřila.
  const positiveControl = name === VIEWS[0][0] || closeRoad;
  const r = await page.evaluate(async (positiveControl) => {
    const g = window.game, rn = g.renderer, sc = g.scene, cam = g.camera;
    const threeUrl = performance.getEntriesByType('resource').find(entry => /\/deps\/three\.js(?:\?|$)/.test(entry.name))?.name;
    if (!threeUrl) throw new Error('V prohlížeči chybí načtený modul Three.js.');
    const { WebGLRenderTarget } = await import(threeUrl);
    const L = 7, mask0 = cam.layers.mask, bg = sc.background, fog = sc.fog, auto = rn.shadowMap.autoUpdate;
    const t = g.terrain.mesh, mat = t.material, col = mat.color.clone(), em = mat.emissive.clone();
    // světla nejsou ve vrstvě L: silnice i terén dostanou vlastní barvu přes emisi
    const rm = g.roads.meshes.material, rcol = rm.color.clone(), rem = rm.emissive.clone();
    rm.color.setRGB(0, 0, 0); rm.emissive.setRGB(0.6, 0.6, 0.6);
    t.layers.enable(L);
    g.roads.meshes.group.traverse((o) => o.layers.enable(L));
    // jen do 60 m od kamery (černá mlha; hloubková přesnost zůstane jako ve hře): dál kreslí terén hrubší úrovně
    // clipmapy a ve hře ho zakrývají domy
    const fogC = fog.color.clone(), fogN = fog.near, fogF = fog.far;
    fog.color.setRGB(0, 0, 0); fog.near = 59; fog.far = 60;
    cam.layers.set(L); sc.background = null; rn.shadowMap.autoUpdate = false;
    rn.setClearColor(0x000000, 1);
    const w = rn.domElement.width, h = rn.domElement.height;
    // Maska testuje pokrytí v jediném bodě pixelu. Ve vyhlazeném framebufferu
    // se na siluetě slije část šedé silnice s purpurovým terénem VEDLE ní:
    // obě podmínky níže platí, aniž by byl terén před povrchem. Neměnit práh ani neubírat okraje.
    const prevTarget = rn.getRenderTarget(), target = new WebGLRenderTarget(w, h, { samples: 0 });
    target.texture.colorSpace = rn.outputColorSpace;
    rn.setRenderTarget(target);
    const grab = () => { rn.render(sc, cam); const px = new Uint8Array(w * h * 4); rn.readRenderTargetPixels(target, 0, 0, w, h, px); return px; };
    t.visible = false;
    const a = grab();
    t.visible = true; mat.color.setRGB(0, 0, 0); mat.emissive.setRGB(1, 0, 1);
    const bb = grab();
    // Pozitivní kontrola stejné masky: bez vozovky se v jejím půdorysu skutečně objeví terén.
    const roads = g.roads.meshes.group;
    const wasVisible = roads.visible;
    if (positiveControl) roads.visible = false;
    const bare = positiveControl ? grab() : null;
    roads.visible = wasVisible;
    mat.color.copy(col); mat.emissive.copy(em); rm.color.copy(rcol); rm.emissive.copy(rem);
    // pás tramvajové trati: kde by byl vidět sám (průchod C) a kde ho ve skutečném pořadí vrstev zakryje
    // vozovka (průchod D: vozovka šedě, trať zeleně, ostatní modře; zvýšený chodník přes okraj pásu se nepočítá); terén skrytý
    t.visible = false;
    const ob = rm.onBeforeCompile, key = rm.customProgramCacheKey;
    const paint = (mode) => {
      rm.onBeforeCompile = (sh, r) => {
        ob.call(rm, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
{ int k = int(vRoad.w + 0.5) >> 8;
  if (distance(vRW, cameraPosition.xz) > 60.0) discard;
  ${mode === 'tram' ? 'if (k != 6) discard; gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0);' : 'gl_FragColor = k == 0 ? vec4(0.5, 0.5, 0.5, 1.0) : k == 6 ? vec4(0.0, 1.0, 0.0, 1.0) : k == 9 ? vec4(1.0, 0.0, 0.0, 1.0) : vec4(0.0, 0.0, 1.0, 1.0);'} }`);
      };
      rm.customProgramCacheKey = () => key.call(rm) + '|spots-' + mode;
      rm.needsUpdate = true;
    };
    paint('tram'); const tc = grab();
    paint('kinds'); const td = grab();
    rm.onBeforeCompile = ob; rm.customProgramCacheKey = key; rm.needsUpdate = true;
    t.visible = true;
    fog.color.copy(fogC); fog.near = fogN; fog.far = fogF;
    rn.setRenderTarget(prevTarget); target.dispose();
    cam.layers.mask = mask0; sc.background = bg; rn.shadowMap.autoUpdate = auto;
    const mag = (px, i) => px[i] > 110 && px[i + 2] > 110 && px[i + 1] < 70;
    let tram = 0, tramHid = 0, arrows = 0;
    for (let i = 0; i < tc.length; i += 4) {
      // Červené pixely v průchodu D = šipka viditelná přes ostatní povrchy silnice.
      if (td[i] > 200 && td[i + 1] < 60 && td[i + 2] < 60 && !mag(bb, i)) arrows++;
      if (!(tc[i + 1] > 200 && tc[i] < 60)) continue;
      tram++;
      if (td[i] > 100 && td[i + 1] > 100 && td[i + 1] < 200) tramHid++;
    }
    let road = 0, poke = 0, magenta = 0, controlHits = 0;
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4;
      const isRoad = a[i] + a[i + 1] + a[i + 2] > 24;
      const isMag = mag(bb, i);
      if (isMag) magenta++;
      if (isRoad) road++;
      const hit = isRoad && isMag;
      if (hit) poke++;
      if (bare && isRoad && mag(bare, i)) controlHits++;
      img.data[o] = hit ? 255 : isRoad ? a[i] : 0; img.data[o + 1] = hit ? 0 : isRoad ? a[i + 1] : 0;
      img.data[o + 2] = hit ? 0 : isRoad ? a[i + 2] : isMag ? 90 : 0; img.data[o + 3] = 255;
      // zakrytý pás trati žlutě
      if (tc[i + 1] > 200 && tc[i] < 60 && td[i] > 100 && td[i + 1] > 100 && td[i + 1] < 200) { img.data[o] = 255; img.data[o + 1] = 220; img.data[o + 2] = 0; }
    }
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(img, 0, 0);
    return { road, poke, magenta, tram, tramHid, controlHits, arrows, png: c.toDataURL('image/png').split(',')[1] };
  }, positiveControl);
  if (positiveControl) check(r.controlHits > 1000, `${name}: pozitivní kontrola: po skrytí vozovky terén odhalen na ${r.controlHits} px její masky`);
  if (name === 'zitna') check(r.arrows > 100, `Žitná: směrové šipky viditelné na ${r.arrows} px`);
  writeFileSync(`${out}/${name}.png`, Buffer.from(r.png, 'base64'));
  await page.screenshot({ path: `${out}/${name}-hra.jpg`, type: 'jpeg', quality: 85 });
  check(r.road > 1000, `${name}: maska obsahuje vozovku nebo chodník (${r.road} px)`);
  const share = r.road ? r.poke / r.road : 0;
  console.log(`${name}: silnice ${r.road} px, terén nad silnicí ${r.poke} px (${(share * 100).toFixed(2)} %), purpurový terén celkem ${r.magenta} px`);
  check(r.magenta > 1000, `${name}: obarvení terénu funguje (${r.magenta} px)`);
  check(share <= MAX, `${name}: terén prorůstá silnicí na ${(share * 100).toFixed(2)} % plochy silnic (nejvýš ${(MAX * 100).toFixed(2)} %)`);
  if (r.tram > 2000) {
    const hid = r.tramHid / r.tram;
    console.log(`${name}: pás trati ${r.tram} px, z toho zakrytý vozovkou ${r.tramHid} px (${(hid * 100).toFixed(2)} %)`);
    check(hid <= MAX_TRAM, `${name}: vozovka zakrývá pás trati na ${(hid * 100).toFixed(2)} % (nejvýš ${(MAX_TRAM * 100).toFixed(1)} %)`);
  }
}
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
