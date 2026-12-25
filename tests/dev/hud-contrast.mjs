// Ověří kontrast veškerého viditelného textu HUD na nejsvětlejším možném pozadí hry.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const shot = process.argv.find(arg => arg.startsWith('--shot='))?.slice(7);
const browser = await launchBrowser();

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(30_000 * T);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await page.locator('#start-btn:not(.hidden)').waitFor({ timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page);
  await page.locator('#hud:not(.hidden)').waitFor();

  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.hud.setClock('13:00', new Date(2026, 5, 15));
    g.hud.setWeather('☀️', 'Jasno', 24);
    g.hud.setSummerSurface('street');
    g.hud.setMoney(24350);
    g.hud.setEnergy(8);
    g.hud.setAlcohol(0.2);
    g.hud.setTicket('Jízdenka · 24 min');
    g.hud.setMission('Cíl mise: Václavské náměstí');
    g.hud.setSpeed(42);
    g.hud.setPrompt('Nastoupit do tramvaje · <kbd>E</kbd>');
    document.getElementById('hud-notify').replaceChildren();
    g.hud.notify('Jízdenka ověřena.', 'good', 300_000);
    g.hud.notify('Chybí platná jízdenka.', 'bad', 300_000);

    // Naplní skutečný panel navigace a přístrojový HUD letadla bez spuštění letu.
    const nav = g.roads.nav.panel;
    nav.innerHTML = `<div class="nav-turn">↗</div><div class="nav-info"><b>100 m</b> Vltavská<br><small>Pěšky · 1 km · 3 min</small></div>`;
    nav.classList.remove('hidden');
    g.airport.hud.update({
      kind: 'plane',
      vel: { length: () => 0, y: 0 },
      pos: { y: 300 },
      airborne: true,
      flaps: 0,
      throttle: 0.65,
      gearDown: false,
      braking: false,
    }, 200, {
      dist: 5000,
      runway: { length: 2000 },
      end: { id: '06R' },
      height: 120,
      targetHeight: 90,
      locDeg: 1,
      gsDeg: 1,
    });

    // Údaje se jinak po chvíli schovají; kontrast musí platit pro všechny, včetně uliční tabulky a jízdy MHD.
    g.hud.setMode('transit');
    g.hud.setPlace('Vltavská');
    g.hud.setRide({ line: '17', color: '#7a0603', to: 'směr Sídliště Řepy', stop: 'Staroměstská', standing: false, stops: ['Národní divadlo', 'Jiráskovo náměstí'] });
    g.hud.glance({ now: performance.now(), mode: 'transit', all: true, ticket: 24 });

    g.audio.captions.enabled = true;
    g.audio.captions.emit('speech', 'transit.stop.other', performance.now(), { params: { name: 'Újezd' } });
    g.soundCaptionHud.update(g.camera, g.outdoors, performance.now());
    g.frame = () => {};
  });
  await page.addStyleTag({ content: `
    #hud-prompt { bottom: 270px; }
    #hud-captions { bottom: 200px; }
  ` });
  await page.waitForTimeout(350);

  if (shot) {
    mkdirSync(dirname(shot), { recursive: true });
    await page.screenshot({ path: shot });
  }

  const audit = async () => page.evaluate(() => {
    const hud = document.getElementById('hud');
    const parseColor = color => {
      const values = color.match(/[\d.]+/g)?.map(Number) ?? [];
      return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0, values[3] ?? 1];
    };
    const composite = (front, back) => {
      const alpha = front[3];
      return [0, 1, 2].map(i => front[i] * alpha + back[i] * (1 - alpha)).concat(1);
    };
    const luminance = color => color.slice(0, 3).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const describe = element => {
      const parts = [];
      for (let node = element; node && node !== hud; node = node.parentElement) {
        if (node.id) parts.unshift(`#${node.id}`);
        else if (node.classList.length) parts.unshift(`.${[...node.classList].join('.')}`);
      }
      return parts.join(' ');
    };

    const walker = document.createTreeWalker(hud, NodeFilter.SHOW_TEXT);
    const checked = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim()) continue;
      const element = node.parentElement;
      if (!element || element.closest('#hud-crosshair, #hud-captions-live') || !element.getClientRects().length) continue;

      // HUD může ležet nad libovolnou scénou; počítáme s bílým podkladem jako s nejhorším případem.
      const ancestors = [];
      for (let current = element; current; current = current.parentElement) {
        ancestors.push(current);
        if (current === hud) break;
      }
      let background = [255, 255, 255, 1];
      let opacity = 1;
      for (const current of ancestors.reverse()) {
        const style = getComputedStyle(current);
        background = composite(parseColor(style.backgroundColor), background);
        opacity *= Number(style.opacity);
      }
      const foreground = composite(parseColor(getComputedStyle(element).color), background);
      foreground[3] *= opacity;
      const visibleForeground = composite(foreground, background);
      const [light, dark] = [luminance(visibleForeground), luminance(background)].sort((a, b) => b - a);
      checked.push({
        element: describe(element),
        text: node.textContent.trim().replace(/\s+/g, ' ').slice(0, 60),
        ratio: (light + 0.05) / (dark + 0.05),
        foreground: getComputedStyle(element).color,
        background: `rgb(${background.slice(0, 3).map(Math.round).join(', ')})`,
      });
    }
    return checked;
  });

  for (const mode of ['běžné zobrazení', 'vysoký kontrast']) {
    if (mode === 'vysoký kontrast') {
      await page.evaluate(() => window.game.setSettings({ ...window.game.settings, highContrast: true }));
    }
    const text = await audit();
    assert.ok(text.length >= 20, `Audit našel nečekaně málo textových položek HUD: ${text.length}`);
    assert.ok(text.some(item => item.element.includes('#nav-panel')), 'Audit musí pokrýt navigační HUD.');
    assert.ok(text.some(item => item.element.includes('#flight-hud')), 'Audit musí pokrýt přístrojový HUD letadla.');
    const failures = text.filter(item => item.ratio < 4.5);
    console.log(`${mode}: ${text.length} textů, nejnižší kontrast ${Math.min(...text.map(item => item.ratio)).toFixed(2)}:1`);
    assert.deepEqual(failures.map(({ element, text: label, ratio, foreground, background }) => ({
      element, text: label, ratio: +ratio.toFixed(2), foreground, background,
    })), [], `${mode}: viditelný text HUD musí splnit WCAG 2.2 AA, SC 1.4.3`);
  }

  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ celý viditelný HUD splňuje WCAG AA bez chyb v konzoli');
} finally {
  await browser.close();
}
