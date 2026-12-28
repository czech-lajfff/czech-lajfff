// Krátká zlatá cesta pro změny sdílených systémů (kolize, kamera, Game, HUD a telefon, interiéry, silnice a mosty):
// start, interiér a zpět, každá aplikace v telefonu, jízda autem po mostě, souvislé desky mostů. Cokoli v konzoli = chyba.
// Použití: GAME_URL=http://localhost:5173/ PW_GL=mesa node tests/dev/shared-path.mjs [výstupní složka]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser, soft, T } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/shared-path';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
if (soft) url.searchParams.set('quality', 'low');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 800, height: 450 }, locale: 'cs-CZ' });
const errors = [];
collectDiagnostics(page, errors);
await fixClock(page);
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✔' : '✘'} ${text}`); if (!ok) failed = true; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, s = 20) => page.waitForFunction(fn, arg, { timeout: s * 1000 * T }).then(() => true, () => false);
/** snímky běží a žádný nespadl (spadlý snímek hlásí `frameGuard` do konzole) */
const runs = async (what) => {
  const before = errors.length, frame = await ev(() => window.game.renderer.info.render.frame);
  const ok = await until((n) => window.game.renderer.info.render.frame > n + 5, frame);
  check(ok && errors.length === before, `${what}: snímky běží bez chyb`);
};

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page, { buttonTimeout: 120_000 });
  await clearWeather(page);
  await runs('start');

  // interiér a zpět
  const door = await ev(() => { const { x, z } = window.game.player.pos; window.game.interiors.enter('pub', 'Hospoda', x, z, 1); return [x, z]; });
  check(await until(() => window.game.interiors.scene && !window.game.fading), 'vstup do interiéru');
  await runs('interiér');
  await page.screenshot({ path: `${out}/interier.png` });
  await ev(() => { void window.game.interiors.exit(); });
  check(await until(() => !window.game.interiors.scene && window.game.canTravel && !window.game.input.uiOpen), 'odchod z interiéru, ovládání volné');
  check(await ev(([x, z]) => Math.hypot(window.game.player.pos.x - x, window.game.player.pos.z - z) < 5, door), 'hráč stojí u dveří');

  // každá aplikace: otevře se klepnutím, něco ukáže a nepřivlastní si cizí akci
  const apps = await ev(() => { const p = window.game.phone; p.toggle(true); const ids = [...document.querySelectorAll('#phone .app')].map((b) => b.dataset.a); p.toggle(false); return ids; });
  const bad = [];
  for (const id of apps) {
    // uložení, zvuk, mapa a nastavení nejsou obrazovky telefonu
    if (['save', 'sound'].includes(id)) continue;
    const n = errors.length;
    const home = await ev(async (a) => {
      const g = window.game;
      if (!g.phone.open) g.phone.toggle(true);
      else document.querySelector('#phone [data-a="home"]')?.click();
      const home = document.getElementById('phone').innerHTML;
      document.querySelector(`#phone .app[data-a="${a}"]`)?.click();
      return home;
    }, id);
    // Dron se načítá až po klepnutí: po 150 ms ještě nemusí být dialog, telefon už je zavřený.
    const r = await until((homeHtml) => {
      const g = window.game, phone = document.getElementById('phone');
      if (g.hud.dialogOpen || g.maps.bigOpen || g.paused) return true;
      if (!g.phone.open) return g.input.uiOpen;
      return phone.innerHTML !== homeHtml;
    }, home, 8);
    // mapa, nastavení a dialogy z telefonu se zavírají klávesou Esc jako u hráče
    for (let i = 0; i < 5 && await ev(() => !window.game.phone.open && (window.game.input.uiOpen || window.game.paused)); i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }
    const stuck = await ev(() => !window.game.phone.open && (window.game.input.uiOpen || window.game.paused));
    if (!r || stuck || errors.length > n) bad.push(id + (stuck ? ' (nejde zavřít)' : ''));
  }
  check(apps.length > 8 && bad.length === 0, bad.length ? `nefunkční aplikace: ${bad.join(', ')}` : `telefon: ${apps.length} aplikací`);
  const greedy = await ev(() => window.game.phone.extraApps.filter((x) => x.act?.('test:unknown', undefined, { root: document.getElementById('phone'), live: false })).map((x) => x.id));
  check(greedy.length === 0, greedy.length ? `cizí akci spolkly: ${greedy.join(', ')}` : 'aplikace nechávají cizí akce být');
  await ev(() => { window.game.phone.toggle(false); });
  check(await until(() => !window.game.input.uiOpen && !window.game.phone.open), 'po telefonu je ovládání volné');

  // desky mostů: v ose každé pojmenované cesty nad vodou je deska bez schodu
  const decks = await ev(() => {
    const g = window.game, br = g.collision.bridges, result = [];
    for (const name of ['Mánesův most', 'most Legií', 'Jiráskův most', 'Palackého most', 'Čechův most', 'Štefánikův most', 'Hlávkův most', 'Libeňský most', 'Karlův most']) {
      let points = 0, holes = 0, step = 0; const where = [];
      for (const q of br.named) if (q.name === name) for (let i = 0; i + 3 < q.pts.length; i += 2) {
        const [ax, az, bx, bz] = q.pts.slice(i, i + 4), l = Math.hypot(bx - ax, bz - az);
        let last = null;
        for (let s = 0; s <= l; s += 2) {
          const x = ax + (bx - ax) * s / l, z = az + (bz - az) * s / l;
          if (!g.terrain.isWater(x, z)) { last = null; continue; }
          const ux = (bx - ax) / l, uz = (bz - az) / l;
          // na styku dvou cest může bod padnout přesně mezi ně, díra je až chybějící deska i půl metru vedle
          const h = br.deckAt(x, z) ?? br.deckAt(x + ux / 2, z + uz / 2) ?? br.deckAt(x - ux / 2, z - uz / 2); points++;
          if (h === null) { holes++; where.push([Math.round(x), Math.round(z)]); } else if (last !== null) step = Math.max(step, Math.abs(h - last));
          last = h;
        }
      }
      result.push({ name, points, holes, step: +step.toFixed(2), where: where.slice(0, 6) });
    }
    return result;
  });
  const broken = decks.filter((d) => !d.points || d.holes || d.step > 0.4);
  check(broken.length === 0, broken.length ? `mosty: ${JSON.stringify(broken)}` : `mosty: ${decks.length} souvislých desek`);

  // autem po Hlávkově mostě: osa jízdního pásu z `bridge-decks.mjs`
  const [ax, az, bx, bz] = [1124, -901, 1131, -1109];
  await ev(([x, z]) => { window.game.player.spawn(x, z, 0); }, [ax, az]);
  check(await until(([x, z]) => !window.game.world.missingAround(x, z).missing, [ax, az], 60), 'okolí mostu načtené');
  check(await until(() => window.game.vehicles.vehicles.some((q) => q.kind === 'car'), null, 40), 'zaparkované auto k použití');
  const drive = await ev(async ([x, z, tx, tz]) => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'car'), l = Math.hypot(tx - x, tz - z), ux = (tx - x) / l, uz = (tz - z) / l;
    const deck = g.collision.bridges.deckAt(x + ux * 10, z + uz * 10);
    v.pos.set(x + ux * 10, deck, z + uz * 10); v.heading = Math.atan2(ux, uz); v.speed = 0;
    g.player.spawn(v.pos.x + 2, v.pos.z, 0, deck); g.vehicles.enter(v);
    g.input.setVirtual('KeyW', 1);
    let off = 0;
    const watch = setInterval(() => { const h = g.collision.bridges.deckAt(v.pos.x, v.pos.z); if (h === null || Math.abs(v.pos.y - h) > 0.6) off++; }, 100);
    await g.waitSim(6);
    clearInterval(watch); g.input.setVirtual('KeyW', 0);
    return { mode: g.player.mode, metres: Math.hypot(v.pos.x - x, v.pos.z - z) - 10, off, y: v.pos.y, deck };
  }, [ax, az, bx, bz]);
  check(drive.mode !== 'foot' && drive.metres > 20 && drive.off === 0, `jízda po mostě: ${drive.metres.toFixed(0)} m, mimo desku ${drive.off}×`);
  await runs('jízda');
  await page.screenshot({ path: `${out}/most.png` });
} catch (e) { check(false, 'výjimka: ' + e.message); }
check(errors.length === 0, errors.length ? 'konzole:\n  ' + errors.slice(0, 8).join('\n  ') : 'konzole bez chyb a varování');
await browser.close();
process.exit(failed ? 1 : 0);
