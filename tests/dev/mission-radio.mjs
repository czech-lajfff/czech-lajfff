// Kanál ověřujeme bez závislosti na instalaci českého hlasu na stroji CI.
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Skutečný DOM hry, bez spuštění scény a vzdálených služeb.
  await page.route('**/src/main.ts', r => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(process.env.GAME_URL);
  const result = await page.evaluate(async () => {
    const { DispatchRadio } = await import('/src/missions/radio.ts');
    const { HUD } = await import('/src/ui/HUD.ts');
    const { AudioFx } = await import('/src/audio/AudioFx.ts');
    const { setLanguage } = await import('/src/i18n/index.ts');
    const audio = new AudioFx(), spoken = [];
    const pending = [], cancelled = [];
    speechSynthesis.speak = u => { pending.push(u.text); spoken.push([u.text, u.lang]); };
    speechSynthesis.cancel = () => cancelled.push(pending.splice(0));
    const radio = new DispatchRadio({ audio, hud: new HUD() });
    const text = () => document.querySelector('#hud-notify').textContent;
    const steps = [];
    // Posuň čtyřsekundové časovače HUD a vysílačky bez čekání v reálném čase.
    const realTimeout = window.setTimeout;
    const ticks = [];
    const tick = () => ticks.splice(0).forEach(fn => fn());
    window.setTimeout = (fn, delay, ...args) => delay === 4000 ? ticks.push(() => fn(...args)) : realTimeout(fn, delay, ...args);
    try {
      setLanguage('en');
      radio.send(() => 'A');
      radio.send(() => 'B');
      radio.send(() => 'C');
      steps.push(text());
      tick();
      steps.push(text());
      audio.muted = true;
      tick();
      steps.push(text()); // text C se zobrazí i po zrušení hlasové fronty
      audio.muted = false;
      audio.say('D'); audio.say('E');
      audio.volumes = { ...audio.volumes, voice: 0 };
      radio.send(() => 'F');
      tick();
      steps.push(text());
      return { steps, spoken, cancelled, pending };
    } finally { window.setTimeout = realTimeout; }
  });
  assert.deepEqual(result, {
    steps: ['Dispatch: A', 'Dispatch: B', 'Dispatch: C', 'Dispatch: F'],
    spoken: [['Dispatch: A', 'en-GB'], ['Dispatch: B', 'en-GB'], ['D', 'cs-CZ'], ['E', 'cs-CZ']],
    cancelled: [['Dispatch: A', 'Dispatch: B'], ['D', 'E']],
    pending: [],
  });
  assert.deepEqual(errors, []);
  console.log('Vysílačka a ztlumení hlasu: v pořádku, konzole bez chyb.');
} finally { await b.close(); }
