// Společná procházka (#1226): dvě okna se ve městě vidí při chůzi i jízdě s umělým zpožděním 100 a 250 ms, bez přepínače se nic nestáhne
// a vlastní uložený postup se nezmění ani nesmaže. Správce pozve odkazem a člověka odebere, hodiny a počasí jsou společné. Změří, kolik zpoždění dělá
// síť a kolik vyrovnávací paměť. Bez spojení nabídne návrat k uloženému postupu, další pozvánka funguje i v téže kartě. Server si skript spouští sám; předtím `npm ci --prefix server/spolu`.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/spolu.mjs [výstup]
//   VIDEO=1 nahraje obě okna do složky výstupu (spolu-100-A.webm, spolu-100-B.webm…); LARGE=1 kreslí i bez GPU 960 × 540, na snímky, ne na měření
import { mkdirSync, writeFileSync } from 'node:fs';
import { collectDiagnostics } from '../lib/console.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, soft, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const { startServer } = await import('../../server/spolu/server.mjs').catch((e) => {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  console.error('Chybí balíček ws: spusť `npm ci --prefix server/spolu`.');
  process.exit(1);
});
const out = process.argv[2] ?? 'test-results/spolu';
mkdirSync(out, { recursive: true });
const video = !!process.env.VIDEO, large = !soft || !!process.env.LARGE;
const viewport = !large ? { width: 640, height: 360 } : { width: 960, height: 540 };
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };

// obě okna musí kreslit, i když je jedno zakryté druhým
const browser = await launchBrowser({ args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
console.log('prohlížeč:', describe(browser));
const errors = [];

async function open(label, params, hash = '', more = {}) {
  const context = await browser.newContext({ viewport, locale: 'cs-CZ', deviceScaleFactor: large ? 1 : 0.5, ...(video ? { recordVideo: { dir: out, size: viewport } } : {}), ...more });
  const page = await context.newPage();
  await fixClock(page);
  await page.addInitScript(() => {
    // zámek myši má jen jedno okno: druhé by ho prvnímu vzalo, a to by se zastavilo v pauze
    Element.prototype.requestPointerLock = () => Promise.resolve();
    // uložený postup při otevření stránky: ta předchozí ho ještě ukládá při odchodu
    window.savedAtStart = JSON.stringify(Object.entries(localStorage).filter(([k]) => k.includes('save')).sort());
  });
  collectDiagnostics(page, errors);
  const modules = [];
  page.on('request', (r) => { if (/multiplayer\/|\/client-[\w-]+\.js/.test(r.url())) modules.push(r.url()); });
  await load(page, params, hash);
  return { label, page, context, modules };
}
async function load(page, params, hash = '') {
  const url = gameUrl();
  if (soft) url.searchParams.set('quality', 'low');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.hash = hash;
  await page.goto(url.href);
  await checkRenderer(page);
  // ve skupině se počasí nevynucuje, musí se domluvit samo
  await enter(page, !('spolu' in params));
}
async function enter(page, clear = true) {
  await startGame(page, { force: true, input: 'mouse', buttonTimeout: 300_000 });
  if (clear) await clearWeather(page);
}
const place = (p, x, z, heading) => p.page.evaluate(([a, b, h]) => { const g = window.game; g.player.spawn(a, b, h); g.rig.yaw = h; }, [x, z, heading]);
/** zavře okno; nahrávka dostane jméno podle něj */
async function close(p, name) {
  await p.context.close();
  await p.page.video()?.saveAs(`${out}/${name}.webm`);
  await p.page.video()?.delete();
}
/** panel skupiny se zapnutou navigací nesmí zakrýt nic z orientace ani z dotykového ovládání; vrátí, s čím se kříží */
const covered = (p) => p.page.evaluate(() => {
  const nav = document.getElementById('nav-panel'), before = [nav.hidden, nav.style.display, nav.innerHTML];
  nav.hidden = false; nav.style.display = 'flex';
  nav.innerHTML = '<span class="nav-turn">↰</span><div><b>Za 250 m vlevo do ulice Dlouhá</b><br><small>1,2 km · 16 min</small></div>';
  const rect = (el) => el.getBoundingClientRect(), a = rect(document.getElementById('spolu'));
  const parts = ['#nav-panel', '#minimap', '#hud-top-left', '#hud-vitals', '#hud-help', '#hud-speedometer', '.touch-stick-base', '.touch-pad', '.touch-top'];
  const hit = parts.filter((s) => { const el = document.querySelector(s), b = el && rect(el); return b?.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; });
  if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight || !a.width) hit.push('okraj obrazovky');
  [nav.hidden, nav.style.display, nav.innerHTML] = before;
  return hit;
});
const saved = (p) => p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.includes('save')).sort()));

/** podíl neprůhledných bodů uprostřed jmenovky, čtený z textury nahrané do WebGL, a celá textura jako PNG */
const tagDrawn = (p) => p.page.evaluate(() => {
  const { renderer } = window.game, gl = renderer.getContext(), map = [...window.spolu.people.values()][0].tag.sprite.material.map;
  const texture = renderer.properties.get(map).__webglTexture, before = gl.getParameter(gl.FRAMEBUFFER_BINDING), px = new Uint8Array(512 * 96 * 4);
  if (!texture) return { drawn: 0 };
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.readPixels(0, 0, 512, 96, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, before);
  gl.deleteFramebuffer(buffer);
  let drawn = 0;
  for (let y = 28; y < 68; y++) for (let x = 206; x < 306; x++) if (px[(y * 512 + x) * 4 + 3] > 150) drawn++;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), 512, 96), 0, 0);
  return { drawn: drawn / 4000, png: canvas.toDataURL() };
});

/** `ms` sleduje zobrazenou polohu druhého; vrátí plynulost a poslední polohy obou stran */
async function follow(watcher, mover, ms) {
  // obě okna jsou na jednom stroji, jejich hodiny performance se dají převést na společné
  const origin = await mover.page.evaluate(() => performance.timeOrigin);
  await watcher.page.evaluate((from) => {
    const rows = window.__rows = [];
    const tick = () => {
      const p = [...window.spolu.people.values()][0];
      if (p?.pose) rows.push([performance.now(), p.pose.x, p.pose.z, p.pose.vehicle, p.track.delay, p.track.starved,
        performance.timeOrigin + performance.now() - from - p.track.play, p.track.shown.moving, p.track.shown.guessed]);
      if (window.__rows === rows) requestAnimationFrame(tick);
    };
    tick();
  }, origin);
  // poloha se posílá nejvýš jednou za snímek, proto vyrovnávací paměť závisí i na snímcích toho, kdo jde
  const fps = await mover.page.evaluate((ms) => new Promise((done) => {
    const from = performance.now();
    let n = 0;
    const tick = () => { const t = performance.now() - from; if (t >= ms) done((1000 * n) / t); else { n++; requestAnimationFrame(tick); } };
    requestAnimationFrame(tick);
  }), ms);
  const rows = await watcher.page.evaluate(() => { const r = window.__rows; window.__rows = null; return r; });
  let path = 0, back = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = Math.hypot(rows[i][1] - rows[i - 1][1], rows[i][2] - rows[i - 1][2]);
    path += d;
    if (i > 1) {
      const dot = (rows[i][1] - rows[i - 1][1]) * (rows[i - 1][1] - rows[i - 2][1]) + (rows[i][2] - rows[i - 1][2]) * (rows[i - 1][2] - rows[i - 2][2]);
      if (dot < -0.01) back++;
    }
  }
  const last = rows.at(-1) ?? [], first = rows[0] ?? [];
  const median = (i) => rows.map((r) => r[i]).sort((p, q) => p - q)[rows.length >> 1], total = median(6), buffer = median(4);
  const lag = `obraz pozadu ${total?.toFixed(0)} ms: síť a rozesílka ${(total - buffer).toFixed(0)}, vyrovnávací paměť ${buffer?.toFixed(0)}; domýšleno ${((100 * (last[8] - first[8])) / Math.max(1, last[7] - first[7])).toFixed(1)} % pohybu; odesílatel ${fps.toFixed(1)} snímku/s`;
  return { lag, frames: rows.length, path, back, vehicle: last[3], delay: last[4], starved: last[5] };
}
const settled = async (watcher, mover) => {
  // nejdřív doběhne ten, kdo šel (na pomalém stroji simulace zaostává za hodinami), pak obraz u druhého
  await waitForSim(mover.page, 1, Math.max(30_000, (1) * 6000));
  await mover.page.waitForTimeout(1500);
  const at = await mover.page.evaluate(() => window.game.player.pos.toArray());
  const seen = await watcher.page.evaluate(() => { const p = [...window.spolu.people.values()][0]?.pose; return p && [p.x, p.y, p.z]; });
  return seen ? Math.hypot(...at.map((v, i) => v - seen[i])) : Infinity;
};

try {
  const solo = await open('sám', {});
  check(!solo.modules.length && await solo.page.evaluate(() => !window.spolu && !document.getElementById('spolu')), 'bez přepínače se modul nestáhne a nic se nezobrazí');
  // bez spojení: nic se neztratí potichu a tlačítko vrátí poslední uložený postup
  const money = await solo.page.evaluate(() => { const g = window.game; g.economy.money = 4321; return g.save(true) ? g.economy.money : null; });
  const gone = await startServer({ port: 0 });
  await gone.close();
  await load(solo.page, { spolu: 'nova', server: `ws://localhost:${gone.port}` });
  await solo.page.locator('#spolu button').waitFor({ timeout: 20_000 * T });
  check(/chodíte sami/.test(await solo.page.locator('#spolu').innerText()), 'bez spojení je vidět, že chodíte sami a neukládá se');
  await solo.page.screenshot({ path: `${out}/spolu-sam.png` });
  check(await saved(solo) === await solo.page.evaluate(() => window.savedAtStart), 'pokus o připojení uložený postup nezměnil');
  const overlap = await covered(solo);
  check(!overlap.length, `panel s nejdelším textem nic nezakrývá${overlap.length ? `: ${overlap}` : ''}`);
  await solo.page.evaluate(() => { window.game.economy.money = 1; window.game.setPaused(true); });
  await solo.page.screenshot({ path: `${out}/spolu-sam-pauza.png` });
  await Promise.all([solo.page.waitForEvent('load', { timeout: 60_000 * T }), solo.page.locator('#pause [data-act="leave"]').click()]);
  await enter(solo.page);
  check(await solo.page.evaluate((m) => !window.spolu && window.game.economy.money === m && window.game.save(true), money), 'tlačítko otevře uložený postup a ukládání zase funguje');
  await close(solo, 'spolu-sam');

  // telefon na šířku i na výšku: panel mimo joystick, tlačítka, mapku a navigaci, návrat k ukládání nabízí pauza
  const phone = await open('telefon', { spolu: 'nova', server: `ws://localhost:${gone.port}` }, '', { viewport: { width: 844, height: 390 }, hasTouch: true });
  await phone.page.waitForFunction(() => window.spolu.alone && document.body.classList.contains('touch'), null, { timeout: 20_000 * T });
  for (const [width, height] of [[844, 390], [390, 844]]) {
    await phone.page.setViewportSize({ width, height });
    await phone.page.waitForTimeout(1000);
    const hit = await covered(phone);
    check(!hit.length && !await phone.page.locator('#spolu button').isVisible(), `telefon ${width} × ${height}: panel nic nezakrývá${hit.length ? `: ${hit}` : ''}`);
    const sign = await phone.page.evaluate(() => { const el = document.getElementById('hud-place'), v = el.hidden; el.hidden = false; const h = el.getBoundingClientRect().height; el.hidden = v; return h; });
    check(sign < 80, `telefon ${width} × ${height}: tabulka s názvem místa má výšku ${sign.toFixed(0)} px`);
    await phone.page.screenshot({ path: `${out}/spolu-telefon-${width}.png` });
  }
  await close(phone, 'spolu-telefon');

  for (const delay of [100, 250]) {
    // hodiny stránek posouvá fixClock, server musí jít s nimi
    const shift = Date.UTC(2026, 11, 10, 11) - Date.now();
    const server = await startServer({ port: 0, delay, clock: () => Date.now() + shift });
    const address = { server: `ws://localhost:${server.port}` };
    const a = await open('A', { ...address, spolu: 'nova', jmeno: 'Adam' });
    await a.page.waitForFunction(() => window.spolu?.phase === 'online', null, { timeout: 20_000 * T });
    const code = await a.page.evaluate(() => window.spolu.room);
    const b = await open('B', { ...address, spolu: '', jmeno: 'Bára' }, `skupina=${code}`);
    check(!await b.page.evaluate((c) => location.href.includes(c), code), 'pozvánka nezůstane v adrese');
    // napodobenina uloženého postupu: nesmí se přepsat ani smazat
    await a.page.evaluate(() => localStorage.setItem('prague-life-save', '{"zkouska":1}'));
    const before = await saved(a);
    for (const p of [a, b]) await p.page.waitForFunction(() => window.spolu?.people.size === 1, null, { timeout: 20_000 * T });
    const same = await b.page.waitForFunction(() => window.game.city.sharedWeather, null, { timeout: 20_000 * T }).then(() => true, () => false);
    const seen = await Promise.all([a, b].map((p) => p.page.evaluate(() => { const { weather } = window.game.city; return { temp: weather.temp, kind: weather.kind }; })));
    check(same && Math.abs(seen[0].temp - seen[1].temp) < 0.3 && seen[0].kind === seen[1].kind, `počasí bez stažených dat je společné: ${seen.map((w) => `${w.temp.toFixed(1)} °C ${w.kind}`).join(', ')}`);
    const coats = await a.page.evaluate(() => [window.game.player.avatar, [...window.spolu.people.values()][0].avatar].map((v) => v.lookHex.join()));
    const mine = await b.page.evaluate(() => window.game.player.avatar.lookHex.join());
    check(coats[0] !== coats[1] && coats[1] === mine, 'dva lidé ve výchozím vzhledu mají jiné oblečení a Bára se vidí stejně jako ji vidí Adam');
    // převlečení během procházky: jiné tělo i barva, tedy i výměna sítě a kostry
    const changed = await b.page.evaluate(() => { const { player } = window.game; player.setLook({ ...player.look, body: 'woman', top: 0x2a8a5a }); return player.avatar.lookHex.join(); });
    const redressed = await a.page.waitForFunction((want) => [...window.spolu.people.values()][0].avatar.lookHex.join() === want, changed, { timeout: 20_000 * T }).then(() => true, () => false);
    check(changed !== mine && redressed, 'převlečení během procházky je vidět i ve druhém okně');
    const online = await covered(a);
    check(!online.length, `panel se seznamem lidí nic nezakrývá${online.length ? `: ${online}` : ''}`);
    check(await a.page.evaluate(() => { const g = window.game; g.setPaused(true); const n = document.querySelectorAll('#pause [data-act="onboarding"]').length; g.setPaused(false); return !n && document.getElementById('first-start').hidden; }), 'průvodce prvním spuštěním se ve skupině nenabízí');
    const [x, z] = await a.page.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
    await place(b, x + 8, z, -Math.PI / 2);
    await place(a, x, z, 0);
    check(await settled(b, a) < 0.05, `${delay} ms: stojícího člověka vidí druhý přesně`);
    for (const p of [a, b]) await p.page.screenshot({ path: `${out}/spolu-${delay}-stani-${p.label}.png` });

    await a.page.bringToFront();
    await a.page.keyboard.down('KeyW');
    const walk = await follow(b, a, 5000 * T);
    await b.page.screenshot({ path: `${out}/spolu-${delay}-chuze.png` });
    await a.page.keyboard.up('KeyW');
    check(walk.path > 3 && walk.back <= 2, `${delay} ms: chůze ${walk.path.toFixed(1)} m, ${walk.back}× zpět, rezerva ${walk.delay?.toFixed(0)} ms, domýšleno ${walk.starved}×, ${walk.frames} snímků`);
    console.log(`  ${delay} ms, chůze: ${walk.lag}`);
    check(await settled(b, a) < 0.1, `${delay} ms: po zastavení stejné místo`);

    // vedle sebe, oba jdou
    await place(a, x, z, 0);
    await place(b, x + 1.3, z, 0);
    await settled(b, a);
    for (const p of [a, b]) await p.page.keyboard.down('KeyW');
    const side = await follow(b, a, 6000 * T);
    for (const p of [a, b]) await p.page.screenshot({ path: `${out}/spolu-${delay}-vedle-${p.label}.png` });
    for (const p of [a, b]) await p.page.keyboard.up('KeyW');
    const tags = [await tagDrawn(a), await tagDrawn(b)];
    check(tags.every((v) => v.drawn > 0.95), `${delay} ms: jmenovky v obou oknech jsou celé (${tags.map((v) => v.drawn.toFixed(2)).join(', ')})`);
    for (const [i, tag] of tags.entries()) if (tag.drawn <= 0.95) {
      if (tag.png) writeFileSync(`${out}/spolu-${delay}-jmenovka-${i}.png`, Buffer.from(tag.png.split(',')[1], 'base64'));
      await [a, b][i].page.screenshot({ path: `${out}/spolu-${delay}-jmenovka-${i}-okno.png` });
    }
    check(side.path > 3 && side.back <= 2, `${delay} ms: vedle sebe ${side.path.toFixed(1)} m, ${side.back}× zpět`);
    console.log(`  ${delay} ms, vedle sebe: ${side.lag}`);

    const entered = await a.page.evaluate(() => {
      const g = window.game, v = g.vehicles.vehicles.find((c) => c.carSpec && c.kind === 'car' && !c.queueOnly);
      if (!v) return false;
      g.economy.money += 1000;
      g.player.spawn(v.pos.x + 2.5, v.pos.z);
      g.vehicles.enter(v);
      return g.vehicles.current === v;
    });
    check(entered, 'nastoupení do auta');
    const [cx, cz] = await a.page.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
    // místo aspoň 1,2 m od všeho, co má kolizi: skok na pevnou souřadnici mohl skončit uvnitř zaparkovaného auta
    const spot = await b.page.evaluate(([px, pz]) => {
      const c = window.game.collision, y = c.groundAt(px, pz).y;
      return { blocked: c.resolve(px, pz, 1.2, y).hit, ...c.freeSpot(px, pz, 1.2) };
    }, [cx + 7, cz + 4]);
    console.log(`  místo u auta: původní ${spot.blocked ? 'v překážce' : 'volné'}, posun ${Math.hypot(spot.x - cx - 7, spot.z - cz - 4).toFixed(1)} m`);
    await place(b, spot.x, spot.z, Math.atan2(cx - spot.x, cz - spot.z));
    await a.page.keyboard.down('KeyW');
    const drive = await follow(b, a, 4000 * T);
    await b.page.screenshot({ path: `${out}/spolu-${delay}-jizda.png` });
    await a.page.keyboard.up('KeyW');
    check(drive.path > 5 && drive.vehicle === 1 && drive.back <= 2, `${delay} ms: jízda ${drive.path.toFixed(1)} m, ${drive.back}× zpět, rezerva ${drive.delay?.toFixed(0)} ms`);

    check(await a.page.evaluate(() => window.game.save(true)) && await saved(a) === before, 'uložený postup se nezměnil');
    await a.page.evaluate(() => { window.game.phone.toggle(true); document.querySelector('#phone [data-a="credits"]').click(); window.game.deleteSave(); });
    check(await a.page.locator('#phone [data-a="reset"], #phone [data-a="save"]').count() === 0 && await saved(a) === before, 'telefon nenabízí uložení ani smazání a postup zůstal');
    await a.page.evaluate(() => window.game.phone.toggle(false));

    const times = await Promise.all([a, b].map((p) => p.page.evaluate(() => window.game.time.abs)));
    check(Math.abs(times[0] - times[1]) < 5, `hodiny obou oken se liší o ${Math.abs(times[0] - times[1]).toFixed(1)} s`);
    await a.page.evaluate(() => {
      const now = window.game.time.abs, sample = { temp: -4, cloud: 0.9, rain: 0, snow: 1.5, depth: 6, vis: 6000, wind: 3, gust: 6, dir: 300, code: 73 };
      window.game.city.feed = { data: { fetchedAt: now, samples: [-2, -1, 0, 1, 2].map((h) => ({ t: now + h * 3600, ...sample })) }, tick: () => null };
    });
    await b.page.waitForFunction(() => window.game.city.weather.real?.samples[0].temp === -4, null, { timeout: 15_000 * T }).then(() => check(true, 'počasí má druhé okno stejné'), () => check(false, 'počasí má druhé okno stejné'));

    const hide = (p, on) => p.page.evaluate((v) => { Object.defineProperty(document, 'hidden', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
    await hide(b, true);
    await a.page.waitForFunction(() => /na pozadí/.test(document.getElementById('spolu').textContent), null, { timeout: 10_000 * T });
    await hide(b, false);
    await a.page.waitForFunction(() => !/na pozadí/.test(document.getElementById('spolu').textContent), null, { timeout: 10_000 * T });
    check(true, 'okno na pozadí se v seznamu pozná');
    const traffic = await a.page.evaluate(() => window.spolu.traffic);
    console.log(`  provoz A: odesláno ${traffic.messagesOut} zpráv / ${traffic.out} B, přijato ${traffic.messagesIn} / ${traffic.in} B`);
    await a.page.evaluate(() => { window.game.phone.toggle(true); document.querySelector('#phone [data-a="spolu"]').click(); });
    await a.page.screenshot({ path: `${out}/spolu-${delay}-telefon.png` });
    await a.page.locator('#phone [data-a="spolu-ask"]').click();
    await a.page.locator('#phone [data-a="spolu-remove"]').click();
    await b.page.waitForFunction(() => window.spolu.phase === 'stopped' && !window.spolu.people.size, null, { timeout: 10_000 * T });
    await a.page.waitForFunction((c) => window.spolu.room !== c && !window.spolu.people.size, code, { timeout: 10_000 * T });
    check(true, 'správce člověka odebral a odkaz se změnil');
    await a.page.evaluate(() => window.game.phone.toggle(false));
    if (delay === 100) {
      const next = await a.page.evaluate(() => window.spolu.room);
      await Promise.all([b.page.waitForEvent('load', { timeout: 60_000 * T }), b.page.evaluate((c) => { location.hash = `skupina=${c}`; }, next)]);
      await enter(b.page, false);
      await b.page.waitForFunction((c) => window.spolu?.phase === 'online' && window.spolu.room === c, next, { timeout: 20_000 * T });
      check(!await b.page.evaluate((c) => location.href.includes(c), next), 'nová pozvánka v téže kartě funguje a z adresy zmizí');
    }
    await server.close();
    await a.page.waitForFunction(() => window.spolu.phase === 'reconnecting' && !window.spolu.people.size, null, { timeout: 10_000 * T });
    const sim = await a.page.evaluate(() => window.game.simTime);
    await a.page.waitForFunction((s) => window.game.simTime > s + 0.5, sim, { timeout: 20_000 * T });
    check(true, 'po pádu serveru simulace běží dál');
    await close(a, `spolu-${delay}-A`); await close(b, `spolu-${delay}-B`);
  }
  // Odmítnuté připojení po vypnutí serveru píše do konzole sám prohlížeč.
  const real = errors.filter((e) => !/WebSocket connection to 'ws:\/\/localhost/.test(e));
  check(!real.length, real.length ? `konzole: ${real.slice(0, 5).join(' | ')}` : 'konzole bez chyb');
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
