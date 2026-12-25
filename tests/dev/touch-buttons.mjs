// Dotyková tlačítka na malých telefonech: v každé situaci mají aspoň 44 px, jsou celá na displeji
// a nekryjí se s páčkou, minimapou ani navzájem; horní řada nezakrývá hodiny, jízdenku, energii ani peníze
// a obě hlášení o načítání neleží na páčce, tlačítkách, rychloměru ani na panelu jízdy MHD. Česky i anglicky, s běžným i větším písmem.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { gameUrl, launchBrowser, checkQuality, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/touch-buttons';
mkdirSync(out, { recursive: true });
// druhý parametr vybere jen některé šířky, např. 568,844
const only = process.argv[3]?.split(',').map(Number);
const SIZES = [[320, 640], [360, 640], [375, 667], [390, 844], [412, 915], [600, 960], [568, 320], [667, 375], [740, 360], [844, 390]].filter(([w]) => !only || only.includes(w));
const CONTEXTS = ['foot', 'board', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'plane', 'ferry', 'tram', 'transit', 'skydive', 'balloon', 'drone', 'ball', 'basketball', 'table-tennis', 'climbing', 'ladder', 'boxing', 'bmx'];
const browser = await launchBrowser();
let bad = 0;
for (const locale of ['cs-CZ', 'en-GB']) {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, locale });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000 * T);
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await startGame(page, { input: 'touch' });
  await checkQuality(page, 'low');
  // sady tlačítek přepíná skript, ne stav hry
  await page.evaluate(() => {
    document.querySelector('#first-start')?.remove();
    const touch = window.game.touch, update = touch.update.bind(touch);
    touch.update = () => {};
    window.setButtons = ctx => update({ ctx, canE: false, canF: ctx === 'transit', canLand: true, canShoot: true, bmxSite: true });
  });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const large of [false, true]) {
      const faults = await page.evaluate(async ([contexts, large]) => {
        document.body.classList.toggle('large-text', large);
        const found = [];
        const box = el => el?.getClientRects().length ? el.getBoundingClientRect() : null;
        const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        for (const ctx of contexts) {
          window.setButtons(ctx);
          const buttons = [...document.querySelectorAll('.touch-pad .touch-btn')].map(el => [el.dataset.touch, box(el)]).filter(([, r]) => r);
          const others = ['.touch-stick-base', '#minimap'].map(s => [s, box(document.querySelector(s))]).filter(([, r]) => r);
          if (!buttons.length) found.push(`${ctx}: žádné tlačítko`);
          // bez nabídky jsou E a F ztlumené, při míčových hrách E přihrává stále
          for (const id of ['e', 'f']) if (document.querySelector(`[data-touch=${id}]`).classList.contains('idle') !== !((id === 'e' && ctx === 'ball') || (id === 'f' && ctx === 'transit'))) found.push(`${ctx}: ${id} má špatné ztlumení`);
          for (const [i, [name, r]] of buttons.entries()) {
            if (r.width < 44 || r.height < 44) found.push(`${ctx}: ${name} má ${Math.round(r.width)}×${Math.round(r.height)} px`);
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`${ctx}: ${name} přesahuje displej`);
            for (const [other, o] of [...others, ...buttons.slice(i + 1)]) if (cross(r, o)) found.push(`${ctx}: ${name} × ${other}`);
          }
        }
        // údaje, které HUD v klidu schová, se ukážou jen pro měření; po tu dobu je hra nesmí v dalším snímku zase schovat
        const { t } = await import('/src/i18n/index.ts'), { hud, world } = window.game, onStatus = world.onStatus;
        // při jízdě titulek ohlášené zastávky, sám i se dvěma směrovými; ostatní kontexty titulky nemají
        window.showCaptions = rows => {
          const captions = document.getElementById('hud-captions'), cue = (sound, dir) => t('caption.direction', { sound: t(sound), dir: t(dir) });
          const cues = [['', 'Hlášení: Příští zastávka Malostranské náměstí'], ['↗', cue('caption.siren.ambulance', 'caption.aheadRight')], ['↙', cue('caption.tram', 'caption.behindLeft')]];
          window.game.soundCaptionHud.update = () => {};
          captions.hidden = !rows;
          [...captions.children].forEach((row, i) => { row.hidden = i >= rows; [row.firstElementChild.textContent, row.lastElementChild.textContent] = cues[i]; });
        };
        window.endCaptions = () => { delete window.game.soundCaptionHud.update; window.game.soundCaptionHud.hide(); };
        const paused = ['setRide', 'glance', 'setSpeed'];
        for (const name of paused) hud[name] = () => {};
        world.onStatus = () => {};
        window.game.fps.frame = () => {};
        for (const ctx of ['foot', 'vehicle', 'tram', 'transit']) for (const text of ['ui.slowTiles', 'ui.emptyTiles']) for (const rows of ctx === 'transit' ? [1, 3] : [0]) {
          window.setButtons(ctx);
          // panel jízdy s dlouhými názvy; jeho výšku HUD měří, proto dva snímky čekání
          hud.constructor.prototype.setRide.call(hud, ctx === 'transit' ? { line: '22', color: '#7a0603', to: 'Nádraží Hostivař', stop: 'Malostranské náměstí, Vojanovy sady', standing: false, stops: ['Královský letohrádek', 'Muzeum Vojenské historie', 'Nádraží Hostivař'] } : null);
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
          for (const id of ['hud-now', 'hud-date', 'hud-weather', 'hud-vitals', 'hud-ticket', 'hud-energy-row', 'hud-money', 'hud-fps']) document.getElementById(id).hidden = false;
          document.getElementById('hud-fps').textContent = '120 FPS';
          document.getElementById('hud-date').textContent = 'čtvrtek 24. prosince · Praha';
          const status = document.getElementById('stream-status');
          status.textContent = t(text);
          document.getElementById('hud-speedometer').classList.toggle('hidden', ctx !== 'vehicle');
          document.getElementById('hud-speed').textContent = '88';
          status.className = ''; status.hidden = false;
          window.showCaptions(rows);
          await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
          const list = s => [...document.querySelectorAll(s)].map(el => [el.dataset.touch ?? s, box(el)]).filter(([, r]) => r);
          const cards = [...list('#hud-now'), ...list('#hud-vitals')], top = list('.touch-top .touch-btn'), message = list('#stream-status'), speed = list('#hud-speedometer'), ride = list('#hud-ride'), caption = list('#hud-captions > div');
          if (cards.length < 2 || !list('#hud-fps').length || !message.length || (ctx === 'vehicle' && !speed.length) || (ctx === 'transit' && (!ride.length || caption.length < Math.min(rows, 2)))) found.push(`${ctx}: v HUD chybí údaje k měření`);
          for (const [a, b] of [[cards, top], [cards, list('#minimap')], [message, [...list('.touch-stick-base'), ...list('.touch-pad .touch-btn'), ...list('#minimap'), ...cards, ...speed, ...ride]], [ride, [...cards, ...list('.touch-pad .touch-btn')]], [caption, [...ride, ...message, ...cards, ...top, ...list('.touch-pad .touch-btn'), ...list('#minimap')]], [speed, [...list('.touch-stick-base'), ...list('.touch-pad .touch-btn')]], [list('#hud-now'), list('#hud-vitals')]])
            for (const [n, r] of a) for (const [m, o] of b) if (cross(r, o)) found.push(`HUD ${ctx} ${text}${rows > 1 ? ' víc titulků' : ''}: ${n} × ${m}`);
          for (const [n, r] of [...message, ...ride, ...caption]) if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`HUD ${ctx} ${text}: ${n} přesahuje displej`);
        }
        for (const name of paused) delete hud[name];
        world.onStatus = onStatus;
        delete window.game.fps.frame;
        window.endCaptions();
        window.setButtons('foot');
        return found;
      }, [CONTEXTS, large]);
      bad += faults.length;
      console.log(`${faults.length ? '✗' : '✓'} ${locale} ${width}×${height}${large ? ' větší písmo' : ''}${faults.map(f => `\n    ${f}`).join('')}`);
      if (locale !== 'cs-CZ') continue;
      await page.screenshot({ path: `${out}/${width}-${large ? 'vetsi' : 'bezne'}.png` });
      // jízda MHD s delším hlášením a všemi titulky
      await page.evaluate(async () => {
        const { t } = await import('/src/i18n/index.ts'), hud = window.game.hud, status = document.getElementById('stream-status');
        window.setButtons('transit');
        hud.setRide({ line: '22', color: '#7a0603', to: 'Nádraží Hostivař', stop: 'Malostranské náměstí, Vojanovy sady', standing: false, stops: ['Královský letohrádek', 'Muzeum Vojenské historie', 'Nádraží Hostivař'] });
        hud.setRide = () => {};
        status.textContent = t('ui.emptyTiles'); status.hidden = false;
        document.getElementById('hud-speedometer').classList.add('hidden');
        window.showCaptions(3);
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      });
      await page.screenshot({ path: `${out}/${width}-jizda-${large ? 'vetsi' : 'bezne'}.png` });
      await page.evaluate(() => { delete window.game.hud.setRide; window.endCaptions(); window.setButtons('foot'); });
    }
  }
  await context.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
