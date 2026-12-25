// Syntetické zvuky zásahu: oheň a proudnice, potom hydraulika a vyklopení nádoby.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installFire } from './lib/fire-run.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page); // uživatelská interakce odemkne WebAudio
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.roads.graph && window.game.canTravel, null, { timeout: 90_000 * T });

  await installFire(page);
  const fire = await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.setSettings({ ...g.settings, language: 'cs', muted: false, soundCaptions: true });
    g.player.spawn(-12, 13, 0);
    window.startFire('car');
    const mission = g.fireCall;
    if (!mission.truck || g.fires.intensity !== 1) throw Error('Výjezd nezaložil oheň.');

    g.vehicles.enter(mission.truck);
    mission.truck.pos.set(-7, g.terrain.heightAt(-7, 21), 21);
    await g.waitSim(0.2);
    if (mission.stage !== 'deploy') throw Error('Vůz nedojel na místo zásahu.');
    g.vehicles.tryExit();
    await g.waitSim(0.2);
    const offer = g.offers.find(o => o.key === 'KeyE' && o.dist === 0);
    if (!offer) throw Error('Hasiči nemohou rozvinout hadici.');
    g.input.press('KeyE');
    await g.waitSim(0.15);
    if (!mission.hose) throw Error('Hadice se nerozvinula.');

    g.player.spawn(-12, 13, 0);
    window.aimFire(g.fires.fire.mesh.position);
    g.input.setVirtual('KeyJ', 1);
    await g.waitSim(0.2);
    const cues = g.audio.captions.current(performance.now(), true).map(c => c.key);
    if (!cues.includes('caption.fire') || !cues.includes('caption.water'))
      throw Error(`Chybí titulek ohně nebo proudu vody: ${JSON.stringify(cues)}`);
    if (g.audio.context?.state !== 'running') throw Error('WebAudio po spuštění hry neběží.');
    const l = g.audio.context.listener;
    if (l.forwardX) {
      await g.waitSim(0.4);
      const dot = l.forwardX.value * Math.sin(g.rig.yaw) + l.forwardZ.value * Math.cos(g.rig.yaw);
      if (dot < 0.95) throw Error(`Posluchač se nedívá směrem kamery: ${dot}`);
    }
    g.setSettings({ ...g.settings, language: 'en' });
    g.soundCaptionHud.update(g.camera, g.outdoors, performance.now());
    const english = document.querySelector('#hud-captions').textContent;
    if (!english.includes('Fire crackling') || !english.includes('Water hissing'))
      throw Error(`Anglické titulky se neobjevily: ${english}`);
    g.input.setVirtual('KeyJ', 0);
    await g.waitSim(0.1);
    if (g.audio.captions.current(performance.now(), true).some(c => c.key === 'caption.water'))
      throw Error('Titulek proudu vody zůstal po puštění proudnice.');
    mission.act('fire:cancel');
    g.setSettings({ ...g.settings, language: 'cs' });
    return { cues, english };
  });
  console.log('✓ oheň, syčení proudnice a cs/en titulky:', JSON.stringify(fire));

  const waste = await page.evaluate(async () => {
    const g = window.game;
    g.player.spawn(-174.3, -10.1);
    await g.waitSim(0.5);
    if (!g.waste.start(false)) throw Error('Směnu svozu nelze zahájit.');
    const job = g.waste, shift = job.shift, truck = shift.truck, stop = shift.route[0];
    g.vehicles.enter(truck);
    truck.pos.set(stop.drive.x, g.collision.groundAt(stop.drive.x, stop.drive.z, -Infinity).y, stop.drive.z);
    truck.speed = 0;
    job.update(0.02);
    if (shift.phase !== 'pickup') throw Error('Svozový vůz nedorazil ke stanovišti.');
    g.vehicles.tryExit();
    if (g.vehicles.current) throw Error('Řidič nemohl vystoupit.');
    g.player.spawn(stop.x, stop.z);

    const use = () => {
      g.offers.length = 0;
      job.update(0.02);
      const offer = g.offers.find(o => o.key === 'KeyE');
      if (!offer) throw Error(`Chybí interakce pro fázi ${shift.phase}.`);
      offer.action();
    };
    g.player.spawn(stop.x, stop.z); use();
    g.player.spawn(truck.pos.x - 3.5 * Math.sin(truck.heading), truck.pos.z - 3.5 * Math.cos(truck.heading)); use();
    if (shift.phase !== 'tip') throw Error('Nádoba se nepřipojila k vyklápěči.');
    g.input.setVirtual('KeyE', 1);
    for (let i = 0; i < 80; i++) job.update(1 / 60);
    const hydraulic = g.audio.captions.current(performance.now(), true).some(c => c.key === 'caption.hydraulic');
    for (let i = 0; i < 320; i++) job.update(1 / 60); // 6,7 s: skutečný okamžik vysypání nádoby
    const captions = g.audio.captions.current(performance.now(), true).map(c => c.key);
    if (!hydraulic || !captions.includes('caption.wasteTip'))
      throw Error(`Chybí hydraulika nebo zvuk vysypání: ${JSON.stringify({ hydraulic, captions })}`);
    g.input.setVirtual('KeyE', 0);
    job.act('ap:waste:end');
    g.audio.stopIncidentSounds();
    return { hydraulic, captions, elapsed: shift.tipMotion?.elapsed ?? null };
  });
  console.log('✓ hydraulika a okamžik vysypání nádoby:', JSON.stringify(waste));
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ zvuky zásahů, bez chyb v konzoli');
} finally {
  await browser.close();
}
