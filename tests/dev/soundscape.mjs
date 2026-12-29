// Zvuk města: záznam výstupu hry z devíti míst a dronu (WAV), počet smyček, paměť nahrávek a doba výpočtu.
// Použití: node tests/dev/soundscape.mjs [složka=test-results/soundscape] [--seconds=8] [--record-only]
// --record-only jen nahrává a nic neověřuje: tak se nahraje i starší verze hry pro srovnání před a po.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/soundscape';
const seconds = Number(process.argv.find(a => a.startsWith('--seconds='))?.slice(10) ?? 8);
const recordOnly = process.argv.includes('--record-only');
mkdirSync(out, { recursive: true });

/** lat/lon, hodina, počasí; `kind` = očekávaný prostor, `loops` = nahrávky, které tam musí hrát, `quiet` = které nesmějí */
const PLACES = [
  { name: 'trh', at: [50.08738, 14.42118], hour: 17, weather: 'clear', loops: ['market'], market: true },
  { name: 'trh-v-desti', at: [50.08738, 14.42118], hour: 16.2, weather: 'rain', loops: ['market', 'rainWood'], market: true, rain: true },
  { name: 'nocni-ulice', at: [50.08632, 14.42348], hour: 2.5, weather: 'clear', kind: 'street', loops: ['cityNight'], quiet: ['rainLight', 'rainHeavy'] },
  { name: 'naplavka', at: [50.07165, 14.41415], hour: 14, weather: 'clear', loops: ['quay'] },
  { name: 'dest', at: [50.08632, 14.42348], hour: 14, weather: 'rain', kind: 'street', loops: ['gutter'], rain: true },
  { name: 'denni-ulice', at: [50.08178, 14.41955], hour: 16, weather: 'clear', loops: ['cityDay'] },
  { name: 'jarni-park', at: [50.08290, 14.39850], date: [2027, 5, 5], hour: 5.7, weather: 'clear', loops: [], birds: ['blackbird', 'greatTit', 'robin'], still: ['owl'] },
  { name: 'nocni-park', at: [50.08290, 14.39850], date: [2027, 8, 5], hour: 23.5, weather: 'clear', loops: ['crickets'], still: ['blackbird', 'greatTit', 'sparrow'] },
  { name: 'vitr-v-listi', at: [50.08290, 14.39850], date: [2027, 7, 5], hour: 14, weather: 'clear', wind: 11, loops: ['leaves', 'windBare'] },
  { name: 'dest-v-aute', at: [50.08632, 14.42348], hour: 14, weather: 'rain', roof: true, loops: ['rainMetal'], rain: true, quiet: ['rainWood'] },
];

function wav(channels, rate) {
  const n = channels[0].length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 1])
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 32767), 44 + i * 4 + c * 2);
  return b;
}

const browser = await launchBrowser({ args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { if (r.url().includes('/audio/') && r.url().endsWith('.mp3')) requests.push(r.url().split('/').pop()); });
  await fixClock(page, [2026, 12, 18]);
  // Odbočka před výstupem prohlížeče; záznam běží ve zvukovém vlákně, takže ho pomalé snímky netrhají.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode && target.context instanceof AudioContext) {
        const c = target.context;
        if (!c.__tap) { c.__tap = c.createGain(); connect.call(c.__tap, target); window.__audio = c; }
        connect.call(this, c.__tap, ...rest);
        return target;
      }
      return connect.call(this, target, ...rest);
    };
    window.__record = async (length) => {
      const c = window.__audio;
      if (!c.__recorder) {
        const code = `registerProcessor('tap', class extends AudioWorkletProcessor {
          process(i) { const a = i[0]; if (a.length) this.port.postMessage([a[0].slice(), (a[1] ?? a[0]).slice()]); return true; }
        })`;
        await c.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
        c.__recorder = new AudioWorkletNode(c, 'tap', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
        connect.call(c.__tap, c.__recorder);
      }
      const n = Math.floor(c.sampleRate * length), data = [new Float32Array(n), new Float32Array(n)];
      let at = 0;
      await new Promise((resolve) => {
        c.__recorder.port.onmessage = ({ data: [l, r] }) => {
          if (at >= n) return;
          const m = Math.min(l.length, n - at);
          data[0].set(l.subarray(0, m), at); data[1].set(r.subarray(0, m), at);
          if ((at += m) >= n) { c.__recorder.port.onmessage = null; resolve(); }
        };
      });
      const text = (f) => { const b = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
      return { rate: c.sampleRate, data: data.map(text) };
    };
  });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await checkRenderer(page);
  assert.deepEqual(requests, [], 'Nahrávky se nesmí stahovat před startem hry');
  await startGame(page);

  const report = [];
  for (const p of PLACES) {
    const seen = requests.length;
    await page.evaluate(async ({ at, date, hour, weather, wind, roof }) => {
      const g = window.game, k = Math.PI / 180 * 50.0875;
      const x = (at[1] - 14.4213) * (111412.84 * Math.cos(k) - 93.5 * Math.cos(3 * k));
      const z = -(at[0] - 50.0875) * (111132.954 - 559.822 * Math.cos(2 * k) + 1.175 * Math.cos(4 * k));
      g.city.realWeather = false;
      g.city.weather.force(weather, 48, true);
      g.time.setDate(...(date ?? [2026, 12, 18]));
      const a = g.city.ambience;
      window.__roof ??= a.vehicleRoof;
      if (a.vehicleRoof) a.vehicleRoof = roof ? () => true : window.__roof;
      delete g.city.weather.windNow; g.city.weather.windNow = 0;
      if (wind) Object.defineProperty(g.city.weather, 'windNow', { get: () => wind, set() {}, configurable: true });
      g.time.seconds = hour * 3600;
      g.player.mode = 'foot';
      g.player.spawn(x, z, 0);
      g.rig.yaw = 0; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, p);
    // Dlaždice, nahrávky a náběh hlasitosti: čekání podle času zvuku, nikoli FPS.
    if (!recordOnly) await page.waitForFunction((loops) => loops.every(id => window.game.audio.samples.loaded.includes(id)), p.loops, { timeout: 90_000 * T, polling: 300 });
    await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    await page.waitForFunction((until) => window.__audio.currentTime > until, await page.evaluate(() => window.__audio.currentTime + 9), { timeout: 120_000 });
    const rec = await page.evaluate((s) => window.__record(s), seconds);
    writeFileSync(`${out}/${p.name}.wav`, wav(rec.data.map(d => { const b = Buffer.from(d, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }), rec.rate));
    if (recordOnly) { console.log(p.name); continue; }
    const state = await page.evaluate(() => {
      const g = window.game, a = g.city.ambience;
      return { space: g.audio.mixer.space, levels: { ...a.loopLevels, market: a.marketNear }, birds: { ...a.birds }, temp: g.city.weather.temp, loaded: g.audio.samples.loaded, playing: a.loops.playing, mb: +(g.audio.samples.bytes / 1048576).toFixed(1) };
    });
    report.push({ name: p.name, ...state });
    console.log(p.name, JSON.stringify(state));
    for (const id of p.loops) assert.ok(state.levels[id] > 0.015, `${p.name}: ${id} má hrát`);
    for (const id of p.quiet ?? []) assert.equal(state.levels[id], 0, `${p.name}: ${id} nemá hrát`);
    for (const b of p.birds ?? []) assert.ok(state.birds[b] > 0.02, `${p.name}: ${b} má zpívat`);
    for (const b of p.still ?? []) assert.ok(state.birds[b] < 0.005, `${p.name}: ${b} má mlčet`);
    if (p.kind) assert.equal(state.space, p.kind, `${p.name}: prostor`);
    if (p.market) assert.ok(state.levels.market > (p.rain ? 0.5 : 0.9), 'Mezi stánky je trh naplno, za deště slabší');
    else if (!p.rain) assert.equal(state.levels.rainHeavy, 0);
    if (p.rain && !p.roof) assert.ok(state.levels.rainLight + state.levels.rainHeavy > 0.2, 'Déšť má být slyšet');
    assert.equal(new Set(requests.slice(seen)).size, requests.length - seen, 'Hrající nahrávka se nestahuje dvakrát');
    assert.ok(state.playing <= 8, 'Nejvýš osm smyček');
    assert.ok(state.mb <= 40, 'Paměť nahrávek nejvýš 40 MB');
  }

  // Dron: smyčka vrtulí po vzletu a její doběh po sbalení.
  // Vlastní dron a klidný vzduch: zkouší se zvuk, půjčení a pravidla letu hlídá drone.mjs. toggleDrone má jen starší verze.
  await page.evaluate(async () => {
    const g = window.game;
    g.city.weather.force('clear', 48, true);
    if (g.toggleDrone) g.toggleDrone();
    else {
      Object.defineProperty(g.city.weather, 'windNow', { get: () => 2, set() {}, configurable: true });
      await g.loadDrone();
      g.drone.garage.owned = true;
      g.drone.open();
    }
    if (!g.droneFlight) throw new Error('Dron nevzlétl');
  });
  if (!recordOnly) await page.waitForFunction(() => window.game.audio.world.loops.has('drone') && window.game.droneFlight.mode.phase === 'flying', null, { timeout: 90_000 * T });
  const flying = await page.evaluate(() => window.__record(5));
  writeFileSync(`${out}/dron.wav`, wav(flying.data.map(d => { const b = Buffer.from(d, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }), flying.rate));
  if (!recordOnly) {
    // V pauze se smyčka dronu neobnovuje a musí ztichnout, po návratu se spustí znovu.
    await page.evaluate(() => window.game.setPaused(true));
    await page.waitForFunction(() => window.game.paused && window.game.audio.world.playing === 0, null, { timeout: 60_000 * T });
    await page.evaluate(() => window.game.setPaused(false));
    await page.waitForFunction(() => window.game.audio.world.loops.has('drone'), null, { timeout: 60_000 * T });
  }
  await page.evaluate(() => { const g = window.game; if (g.toggleDrone) g.toggleDrone(); else g.drone.recall(); });
  if (!recordOnly) await page.waitForFunction(() => !window.game.audio.world.loops.has('drone'), null, { timeout: 60_000 * T });

  // Hlavní vlákno: doba Ambience.update a zahozené hovory automatizace v běžících snímcích.
  const cpu = await page.evaluate(async () => {
    const a = window.game.city.ambience, original = a.update, times = [];
    a.update = function (...args) { const t = performance.now(); original.apply(this, args); times.push(performance.now() - t); };
    await window.game.waitSim(5);
    delete a.update;
    times.sort((x, y) => x - y);
    return { frames: times.length, median: times[times.length >> 1], mean: times.reduce((s, v) => s + v, 0) / times.length, p95: times[Math.floor(times.length * 0.95)], max: times.at(-1) };
  });
  console.log('Ambience.update (ms)', JSON.stringify(cpu));
  if (!recordOnly) {
    // Zvukové vlákno: 60 s nejhoršího případu (osm smyček, omezovač, dozvuk) spočítaných offline.
    const dsp = await page.evaluate(async () => {
      const { SoundMixer, soundOut } = await import('/src/audio/mixer.ts');
      const c = new OfflineAudioContext(2, 60 * 48_000, 48_000), mixer = new SoundMixer(c);
      mixer.setSpace('hall');
      const noise = c.createBuffer(2, 32_000 * 20, 32_000);
      for (const ch of [0, 1]) { const d = noise.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 0.1 - 0.05; }
      for (let i = 0; i < 8; i++) {
        const s = c.createBufferSource(), g = c.createGain();
        s.buffer = noise; s.loop = true; g.gain.value = 0.3;
        s.connect(g).connect(soundOut(c, i ? 'city' : 'people')); s.start();
      }
      const t = performance.now();
      await c.startRendering();
      return (performance.now() - t) / 60_000 * 100;
    });
    console.log(`Zvukové vlákno: ${dsp.toFixed(1)} % jednoho jádra`);
    report.push({ cpu, dspPercent: dsp });
    writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
  }
  assert.deepEqual(errors, []);
  console.log('soundscape: OK');
} finally {
  await browser.close();
}
