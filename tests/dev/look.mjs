// Vzhled hráče a save (F5 C3b #68): menu vzhledu v úvodní obrazovce a v pauze (náhled), tričko z obchodu,
// uložení a načtení. Čistý profil prohlížeče:
//   1. úvodní obrazovka → Vzhled postavy: tělo, účes, střih, barvy; Esc zavře menu; volba se uloží do nastavení,
//   2. hra: hráč má zvolený vzhled; pauza → Vzhled postavy → změna účesu → Esc vrátí do pauzy,
//   3. obchod → pokladna → nové tričko → návrat ven → uložení hry (save obsahuje vzhled),
//   4. reload → Pokračovat: vzhled se načte beze změny,
//   5. starý save bez vzhledu (a nastavení bez vzhledu) → výchozí vzhled.
// Snímky menu a hráče do test-results/look (nebo --shots=…), bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/look.mjs [--shots=test-results/look]
//   PW_SWIFTSHADER=1 → přibalené Chromium se SwiftShaderem
import { startGame as activateGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dir = arg('shots') ?? 'test-results/look';
mkdirSync(dir, { recursive: true });
const T = soft ? 4 : 1;
const browser = await launchBrowser();
const context = await browser.newContext({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} (${m.location()?.url ?? '?'}:${m.location()?.lineNumber ?? ''})`); });

let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const ev = (fn, a) => page.evaluate(fn, a);
const frames = (n = 3) => ev((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const until = (fn, a) => page.waitForFunction(fn, a, { timeout: 20_000 * T, polling: 100 });
const shot = async (name) => { await frames(4); await page.screenshot({ path: `${dir}/${name}.png` }); console.log(`  snímek ${dir}/${name}.png`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stored = () => ev(() => ({
  settings: JSON.parse(localStorage.getItem('prague-life-settings') ?? '{}').look ?? null,
  save: JSON.parse(localStorage.getItem('prague-life-save') ?? 'null')?.look ?? null,
}));
/** záložka a volba v editoru */
const choose = async (tab, key, value) => { await page.click(`[data-tab="${tab}"]`); await page.click(`[data-k="${key}"][data-v="${value}"]`); };
const look = () => ev(() => window.game.player.look);
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
};
const startGame = async () => {
  await activateGame(page);
  await waitGameProgress(page, { timeout: 20_000 * T });
  await ev(() => { const g = window.game; g.time.seconds = 12 * 3600; });
};
/** hráč zepředu: kamera proti směru pohledu postavy */
const facePlayer = () => ev(() => {
  const g = window.game;
  g.rig.follow = false;
  g.rig.yaw = g.player.heading + Math.PI;
  g.rig.pitch = 0.12;
  g.rig.setMode(3.2, 1.2, false);
  g.rig.target.copy(g.player.pos);
  g.rig.snap();
});

try {
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  // reload až po dokončeném bootu: přerušené načítání dat by v konzoli hlásilo „Failed to fetch“
  await boot();
  await ev(() => { localStorage.clear(); });
  await page.reload();
  await boot();

  // 1. úvodní obrazovka
  check(await ev(() => !document.getElementById('look-btn').classList.contains('hidden')), 'úvodní obrazovka: tlačítko Vzhled postavy');
  check(same(await look(), await ev(async () => (await import('/src/player/playerLook.ts')).DEFAULT_LOOK)), 'čistý profil: výchozí vzhled');
  await page.click('#look-btn');
  await until(() => window.game.lookMenu.open);
  await shot('look-01-start-menu');
  await choose('body', 'body', 'woman');
  await choose('hair', 'hair', 'ponytail');
  await choose('hair', 'hairColor', 0xaa9370);
  await choose('clothes', 'kind', 'shell');
  await choose('clothes', 'top', 0x3a8a4a);
  await choose('extras', 'head', 'beanie');
  await choose('extras', 'scarf', await ev(() => document.querySelectorAll('[data-k="scarf"]')[2].dataset.v));
  const chosen = await look();
  check(chosen.body === 'woman' && chosen.hair === 'ponytail' && chosen.cut === 'jacket' && chosen.fabric === 'shell' && chosen.top === 0x3a8a4a && chosen.head === 'beanie' && chosen.scarf >= 0,
    `menu změnilo vzhled: ${JSON.stringify(chosen)}`);
  check(await ev(() => window.game.player.avatar.mesh.parent === window.game.player.avatar.root), 'postava hráče přestavěna (síť v root)');
  check(same((await stored()).settings, chosen), 'volba uložena v nastavení hned');
  await shot('look-02-start-menu-changed');
  await page.click('[data-tab="clothes"]');
  check(!(await ev(() => document.querySelector('[data-k="bottomKind"][data-v="midi"]'))), 'sukně se k bundě nenabízí');
  await page.click('#look-menu [data-act="undo"]');
  check((await look()).scarf !== chosen.scarf, 'Zpět vrátí poslední volbu');
  await page.click('#look-menu [data-act="redo"]');
  check(same(await look(), chosen), 'Znovu ji zopakuje');
  await page.click('#look-menu [data-act="random"]');
  await page.click('#look-menu [data-act="saved"]');
  check((await look()).body === 'man' && (await look()).fabric === undefined, 'Původní podoba vrátí vzhled z otevření');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  check(same(await look(), chosen), 'Ctrl+Z vrátí i návrat a náhodnou postavu');
  await page.keyboard.press('Escape');
  await frames(2);
  check(await ev(() => !window.game.lookMenu.open && !document.querySelector('#look-menu canvas') && window.game.lookMenu.preview.raf === 0), 'Esc zavře menu a uvolní náhled');

  // 2. hra a pauza
  await startGame();
  check(same(await look(), chosen), 'po startu: vzhled z úvodní obrazovky');
  await facePlayer();
  await shot('look-03-player');
  await ev(() => window.game.setPaused(true));
  await until(() => window.game.pauseMenu.open);
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.click('#pause [data-act="look"]');
  await until(() => window.game.lookMenu.open);
  await choose('hair', 'hair', 'bun');
  await shot('look-04-pause-menu');
  await page.keyboard.press('Escape');
  await frames(2);
  check(await ev(() => !window.game.lookMenu.open && window.game.pauseMenu.open && window.game.paused), 'Esc z vzhledu vrátí do pauzy');
  await ev(() => window.game.setPaused(false));
  const afterPause = await look();
  check(afterPause.hair === 'bun', 'změna účesu v pauze');

  // 3. obchod → nové tričko → ven → uložit
  await ev(() => { const g = window.game; g.economy.money = 5000; g.interiors.enter('shop', 'Obchod', g.player.pos.x, g.player.pos.z, 3); });
  await until(() => !!window.game.interiors.scene);
  await frames(5);
  const bought = await ev(async () => {
    const { t } = await import('/src/i18n/index.ts');
    const g = window.game;
    const till = g.interiors.spots.find((s) => (typeof s.label === 'function' ? s.label() : s.label) === t('interior.counter.till'));
    if (!till) return 'pokladna nenalezena';
    till.action();
    const b = [...document.querySelectorAll('#dialog button')].find((x) => x.textContent.includes(t('item.tshirt').split(' (')[0]));
    if (!b) return 'tričko v nabídce chybí';
    b.click();
    return null;
  });
  check(bought === null, `obchod: koupě trička${bought ? ` (${bought})` : ''}`);
  await frames(3);
  const shirt = await look();
  check(shirt.top !== afterPause.top && same({ ...shirt, top: afterPause.top }, afterPause), `tričko změnilo jen barvu vršku: #${shirt.top.toString(16)}`);
  check(await ev(() => window.game.player.avatar.shirtColor.getHex()) === shirt.top, 'postava má barvu trička');
  check(same((await stored()).settings, shirt), 'tričko uloženo v nastavení i v interiéru');
  // zavření dialogu žádá o pointer lock; bez něj hra v automatu přejde do pauzy (pro snímek zrušit)
  await ev(() => { const g = window.game; if (g.paused) g.setPaused(false); const p = g.player; g.rig.follow = false; g.rig.yaw = p.heading + Math.PI; g.rig.pitch = 0.1; g.rig.target.copy(p.pos); g.rig.snap(); });
  await shot('look-05-shop');
  await ev(() => window.game.interiors.exit());
  await until(() => !window.game.interiors.scene && window.game.player.mode === 'foot');
  await frames(5);
  await ev(() => window.game.save());
  const st = await stored();
  check(same(st.save, shirt), 'save obsahuje vzhled s tričkem');
  await facePlayer();
  await shot('look-06-player-shirt');

  // 4. reload → Pokračovat
  await page.reload();
  await boot();
  check(await ev(() => document.getElementById('start-btn').dataset.i18n === 'ui.continue'), 'po reloadu: Pokračovat');
  await startGame();
  check(same(await look(), shirt), 'po načtení savu: vzhled beze změny');
  check(await ev(() => window.game.player.avatar.shirtColor.getHex()) === shirt.top, 'po načtení: barva trička na postavě');
  await facePlayer();
  await shot('look-07-player-loaded');

  // 5. starý save bez vzhledu, nastavení bez vzhledu → výchozí
  await ev(() => {
    const s = JSON.parse(localStorage.getItem('prague-life-save'));
    delete s.look;
    localStorage.setItem('prague-life-save', JSON.stringify(s));
    const st = JSON.parse(localStorage.getItem('prague-life-settings'));
    delete st.look;
    localStorage.setItem('prague-life-settings', JSON.stringify(st));
    window.onbeforeunload = null;
  });
  // beforeunload by hru znovu uložil i se vzhledem: zápis savu do reloadu vypnout
  await ev(() => { window.game.save = () => {}; });
  await page.reload();
  await boot();
  check(await ev(() => document.getElementById('start-btn').dataset.i18n === 'ui.continue'), 'starý save bez vzhledu se načte');
  await startGame();
  check(same(await look(), await ev(async () => (await import('/src/player/playerLook.ts')).DEFAULT_LOOK)), 'starý save bez vzhledu → výchozí vzhled');
} catch (e) {
  check(false, 'výjimka: ' + (e?.stack ?? e));
} finally {
  check(errors.length === 0, `konzole bez chyb${errors.length ? ':\n  ' + errors.slice(0, 10).join('\n  ') : ''}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
