// Doba stavby karoserií a kabin Ultra (carShell, packCab) a jejich dopad na hlavní vlákno; vedle toho konstruktor
// Bridges a RoadIndex.build. Měří se skutečná simulace: vlastní vývojový server vloží časovače při předání modulu,
// soubory v src/ se nemění. Chybí-li měřené místo (přejmenování), skript skončí chybou.
//
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/shell-build-time.mjs [výstup.json] [--runs=3] [--port=5191] [--levels=medium,ultra] [--repeat=0] [--gc]
//
// Úroveň `auta` = střední nastavení a z Ultra jen vozidla; vejde se na stroj s 8 GB paměti, celá Ultra potřebuje 16 GB.
// `--repeat=N` po každém běhu zastaví snímky a N× zopakuje převzetí a založení celé dávky vozidel: čas procesoru bez vlivu softwarového kreslení.
// `--gc` (Chromium) zaznamená úklid paměti a vypíše, kolik z převzetí a založení dávky zabral.
//
// Snímky, ve kterých hlavní vlákno převezme data a založí dávku, vypíše zvlášť: práce procesoru (JavaScript bez kreslení)
// rozhoduje o hranici 4 ms na snímek. Volání WebGL a renderer.render() jsou v samostatných sloupcích, softwarové kreslení je
// prodlužuje; totéž platí pro celou dobu snímku.
//
// Vývojový server nabízí nesloučené moduly, výpočet je ale stejný jako v sestavené verzi. Časy závisí na procesoru.
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { createServer } from 'vite';

const opt = (name, fallback) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/shell-build-time.json';
const LEVELS = (process.argv.find((a) => a.startsWith('--levels='))?.split('=')[1] ?? 'medium,ultra').split(',');
if (LEVELS.some((l) => !['medium', 'auta', 'ultra'].includes(l))) throw new Error('--levels: medium, auta, ultra');
const RUNS = opt('runs', 3), REPEAT = opt('repeat', 0), GC = process.argv.includes('--gc'), PORT = opt('port', 5191), CHANNEL = 'mereni-stavby';
process.env.GAME_URL = `http://localhost:${PORT}/`;
const { checkRenderer, gameUrl, launchBrowser, T } = await import('../lib/browser.mjs');
const { startGame } = await import('../lib/start-game.mjs');

/** `mer(název, práce)`: změří synchronní práci a pošle ji stránce i s vláknem, na kterém běžela */
const TIMER = `
const merKanal = new BroadcastChannel(${JSON.stringify(CHANNEL)});
const mer = (name, work) => {
  const start = performance.timeOrigin + performance.now();
  try { return work(); }
  finally {
    const end = performance.timeOrigin + performance.now(), main = typeof window !== 'undefined';
    merKanal.postMessage({ name, start, ms: end - start, main });
    if (${GC} && main && /^(příjem|založení)/.test(name)) performance.measure('mer ' + name, { start: start - performance.timeOrigin, end: end - performance.timeOrigin });
  }
};
/** změří každý krok generátoru; mezi kroky může práce pokračovat až v dalším snímku */
function* merKroky(name, steps) {
  const it = steps[Symbol.iterator]();
  try { for (;;) { const r = mer(name, () => it.next()); if (r.done) return; yield r.value; } }
  finally { it.return?.(); }
}
`;
/** soubor → náhrady [původní text, měřený text] */
const PLACES = {
  'src/vehicles/ultra/shellPack.ts': [['m = carShell(spec, DETAIL[level], open)', 'm = mer(`carShell ${key} ${level}`, () => carShell(spec, DETAIL[level], open))']],
  'src/vehicles/ultra/shellWorker.ts': [
    ['packCab(body as WorkCab)', 'mer(`packCab ${body}`, () => packCab(body as WorkCab))'],
    ['const fleet = packFleet(ev.data.map(([body, level]) => pack(body, level)), true);', 'const fleet = mer(`celá dávka ${ev.data.length} modelů`, () => packFleet(ev.data.map(([body, level]) => pack(body, level)), true));'],
  ],
  'src/vehicles/ultra/UltraCars.ts': [
    ['resolve(ev.data)', 'resolve(mer(`příjem dat z vlákna`, () => ev.data))'],
    ['const cars = new UltraCars(fleet, name, true, capacity);', 'const cars = mer(`založení dávky ${name ?? "auta"}`, () => new UltraCars(fleet, name, true, capacity));'],
    ['inSlices(cars.steps(), pause)', 'inSlices(merKroky("místa pro auta", cars.steps()), pause)'],
    ['yield* uploadParts(gl, m.geometry);', 'yield* merKroky("WebGL: nahrání geometrie", uploadParts(gl, m.geometry));'],
    ['return renderer.compileAsync(this.group, camera, scene);', 'return mer("WebGL: překlad shaderů", () => renderer.compileAsync(this.group, camera, scene));'],
  ],
  'src/core/Game.ts': [['new Bridges(world.base, this.terrain, hlavkuv)', 'mer("Bridges", () => new Bridges(world.base, this.terrain, hlavkuv))']],
  'src/roads/workerRoads.ts': [['  build(t: TileData,', '  build(...a: Parameters<RoadIndex["postav"]>): ReturnType<RoadIndex["postav"]> { return mer(`RoadIndex.build ${a[0].tx},${a[0].tz}`, () => this.postav(...a)); }\n  postav(t: TileData,']],
};
const timers = {
  name: 'casovace', enforce: 'pre',
  // sledování tisíců souborů v public/ by na malém stroji skončilo chybou ENOSPC
  configResolved(config) { config.server.watch = null; },
  transform(code, id) {
    const path = id.split('?')[0].replaceAll('\\', '/'), file = Object.keys(PLACES).find((f) => path.endsWith('/' + f));
    if (!file) return null;
    for (const [from, to] of PLACES[file]) {
      if (code.split(from).length !== 2) throw new Error(`${file}: měřené místo „${from}“ chybí nebo není jediné`);
      code = code.replace(from, () => to);
    }
    return { code: code + (id.includes('.ts') ? TIMER.replace('(name, work)', '(name: string, work: () => any)').replace('(name, steps)', '(name: string, steps: any): Generator<any>') : TIMER), map: null };
  },
};

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };
/** sjednocené úseky [od, do]: překryté se počítají jednou, oddělené zůstanou */
const union = (list) => {
  const out = [];
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else out.push([from, to]);
  }
  return out;
};
const total = (list) => union(list).reduce((sum, [from, to]) => sum + to - from, 0);
/** délka úseků `a`, kterou zároveň pokrývá `b` */
const shared = (a, b) => total(a) + total(b) - total([...a, ...b]);
/**
 * Práce hlavního vlákna v jednotlivých snímcích. `frames` = začátky snímků, `callbacks` = obsluhy snímku, `renders` = render(),
 * `calls` = měřená volání mimo obsluhu snímku i v ní. Vrací ms: frame, own (stavba), gl (WebGL stavby), render a cpu =
 * obsluhy se stavbou bez té části, kterou zabralo kreslení.
 */
function frameWork(frames, callbacks, renders, calls) {
  const rows = frames.slice(1).map((end, i) => ({ start: frames[i], frame: end - frames[i], callbacks: [], renders: [], own: [], gl: [], names: [] }));
  const each = (list, kind) => {
    let i = 0;
    for (const c of [...list].sort((a, b) => a.start - b.start)) {
      while (i < rows.length && rows[i].start + rows[i].frame <= c.start) i++;
      if (i === rows.length || c.start < rows[i].start) continue;
      rows[i][kind(c)].push([c.start, c.start + c.ms]);
      if (c.name && !rows[i].names.includes(c.name)) rows[i].names.push(c.name);
    }
  };
  each(callbacks, () => 'callbacks');
  each(renders, () => 'renders');
  each(calls, (c) => (c.name.startsWith('WebGL') ? 'gl' : 'own'));
  return rows.map(({ start, frame, callbacks: work, renders: drawn, own, gl, names }) => {
    const cpu = [...work, ...own];
    return { start, frame, own: total(own), gl: total(gl), cpu: total(cpu) - shared(cpu, [...drawn, ...gl]), render: total(drawn), names };
  });
}
/** kolik z měřených volání zabral úklid paměti na stejném vlákně; úklid na pomocných vláknech V8 volání nezdrží */
function gcReport(events, title) {
  const open = new Map(), marks = [];
  for (const e of events) {
    if (!/^mer (příjem|založení)/.test(e.name)) continue;
    const id = `${e.pid} ${e.id2?.local ?? e.id} ${e.name}`;
    if (e.ph === 'b') open.set(id, e); else if (e.ph === 'e' && open.has(id)) { const b = open.get(id); marks.push({ name: e.name.slice(4), pid: b.pid, tid: b.tid, from: b.ts, to: e.ts }); open.delete(id); }
  }
  const gc = events.filter((e) => e.ph === 'X' && /GC|Mark-?Compact|Scaveng/i.test(e.name) && marks.some((m) => m.pid === e.pid && m.tid === e.tid));
  console.log(`úklid paměti, ${title}: ${gc.length} událostí na hlavním vlákně, ${marks.length} měřených volání`);
  for (const m of marks) {
    const by = new Map();
    for (const e of gc) if (e.pid === m.pid && e.tid === m.tid && e.ts < m.to && e.ts + e.dur > m.from) by.set(e.name, [...by.get(e.name) ?? [], [Math.max(m.from, e.ts), Math.min(m.to, e.ts + e.dur)]]);
    const top = [...by].map(([n, list]) => [n, total(list)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, us]) => `${n} ${round(us / 1000)}`).join(', ');
    console.log(`  ${m.name}: ${round((m.to - m.from) / 1000)} ms${top ? `, úklid celkem ${round(total([...by.values()].flat()) / 1000)} ms (${top})` : ', bez úklidu'}`);
  }
}
const round = (n) => Math.round(n * 10) / 10;
const server = await createServer({ configFile: 'vite.config.ts', plugins: [timers], server: { port: PORT, strictPort: true, hmr: false }, logLevel: 'error' });
let browser, failed = false;
const all = [], takeovers = [];
try {
  await server.listen();
  browser = await launchBrowser();
  for (const quality of LEVELS) for (let run = 1; run <= RUNS; run++) {
    const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 640, height: 360 } })).newPage();
    page.setDefaultTimeout(120_000 * T);
    page.on('pageerror', (e) => { failed = true; console.log('✗ chyba stránky:', e.message); });
    await page.addInitScript((channel) => {
      window.mereni = []; window.snimky = []; window.obsluhy = []; window.kresleni = [];
      const now = () => performance.timeOrigin + performance.now(), raf = window.requestAnimationFrame.bind(window);
      window.merPrijem = new BroadcastChannel(channel);
      window.merPrijem.onmessage = (e) => window.mereni.push(e.data);
      // první obsluha každého snímku jen zapíše jeho začátek, ostatní se měří
      const frame = () => { window.snimky.push(now()); raf(frame); };
      raf(frame);
      window.requestAnimationFrame = (work) => raf((at) => { const start = now(); try { work(at); } finally { window.obsluhy.push({ start, ms: now() - start }); } });
    }, CHANNEL);
    const url = gameUrl();
    url.searchParams.set('quality', quality === 'auta' ? 'medium' : quality);
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
    await checkRenderer(page);
    if (quality === 'auta') await page.evaluate(async () => {
      const { PART_IDS } = await import('/src/settings/graphicsParts.ts'), g = window.game;
      g.setSettings({ ...g.settings, ultraEffects: true, ultraOff: PART_IDS.filter((id) => id !== 'cars') });
    });
    // čas render() zvlášť; vnořené volání se počítá jen jednou
    const started = await page.evaluate(() => {
      const now = () => performance.timeOrigin + performance.now(), r = window.game.renderer, render = r.render;
      let depth = 0;
      r.render = function (...a) { const start = now(); depth++; try { return render.apply(this, a); } finally { if (!--depth) window.kresleni.push({ start, ms: now() - start }); } };
      return now();
    });
    if (GC) await browser.startTracing(page, { categories: ['-*', 'v8', 'devtools.timeline', 'disabled-by-default-v8.gc', 'blink.user_timing'] });
    await startGame(page);
    const result = await page.evaluate(async ([ultra, repeat]) => {
      const now = () => performance.timeOrigin + performance.now(), g = window.game;
      if (ultra) {
        const { ultraMode } = await import('/src/render/ultraMode.ts');
        if (!ultraMode.entries.size) throw new Error('jiná kopie ultraMode');
        await ultraMode.settled?.();
        while (ultraMode.loading) await new Promise((r) => setTimeout(r, 100));
      }
      const settled = now();
      // provoz a parkování mění vozy v okolí: stavba by se tu ukázala, kdyby ji vyvolal příjezd nového typu
      await g.waitSim(20);
      const calm = now();
      if (ultra) {
        const { workCabs, openTenders } = await import('/src/vehicles/carUltra.ts'), { WORK_CAB_KEYS } = await import('/src/vehicles/ultra/workCabs.ts');
        // stejná cesta jako po nastoupení a při vysunuté cisterně
        for (const [loader, key] of [...WORK_CAB_KEYS.map((k) => [workCabs, k]), [openTenders, 'fire-open']]) {
          const extra = await loader.load(key);
          extra.cars.group.removeFromParent(); loader.dispose(extra);
        }
      }
      await new Promise((r) => setTimeout(r, 200));
      const still = now();
      if (ultra && repeat) {
        g.renderer.setAnimationLoop(null);
        await new Promise((r) => setTimeout(r, 3000));
        const { buildShells, UltraCars } = await import('/src/vehicles/ultra/UltraCars.ts');
        for (let i = 0; i < repeat; i++) (await UltraCars.build(await buildShells(), `auta, opakování ${i + 1}`)).dispose();
        await new Promise((r) => setTimeout(r, 200));
      }
      return { settled, calm, still, end: now(), calls: window.mereni, frames: window.snimky, callbacks: window.obsluhy, renders: window.kresleni };
    }, [quality !== 'medium', REPEAT]);
    if (GC) gcReport(JSON.parse((await browser.stopTracing()).toString()).traceEvents, `${quality} ${run}`);
    const phase = (t) => t < started ? 'před spuštěním' : t < result.settled ? 'dokončení Ultra' : t < result.calm ? 'běh' : t < result.still ? 'nastoupení' : 'opakování bez snímků';
    for (const c of result.calls) all.push({ quality, run, phase: phase(c.start), ...c });
    // snímky, které se překrývají se stavbou ve vlákně, proti ostatním snímkům po spuštění
    const busy = result.calls.filter((c) => c.name.startsWith('celá dávka')), pairs = result.frames.slice(1).map((t, i) => [result.frames[i], t]).filter(([a, b]) => a >= started && b <= result.still);
    const during = [], other = [];
    for (const [a, b] of pairs) (busy.some((c) => a < c.start + c.ms && b > c.start) ? during : other).push(b - a);
    console.log(`${quality} ${run}: ${result.calls.length} volání; snímek při stavbě ${round(median(during))} ms (${during.length}), jindy ${round(median(other))} ms (${other.length})`);
    const main = result.calls.filter((c) => c.main && c.start >= started && c.start < result.still), rows = frameWork(result.frames, result.callbacks, result.renders, main).filter((r) => r.start >= started && r.start + r.frame <= result.still);
    const calm = rows.filter((r) => !r.names.length), usual = { cpu: median(calm.map((r) => r.cpu)), frame: median(calm.map((r) => r.frame)) };
    for (const r of rows) if (r.names.length) takeovers.push({ quality, run, phase: phase(r.start), usual, ...r });
    await page.context().close();
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ calls: all, takeovers }, null, 1));
  }
} finally { await browser?.close(); await server.close(); }

const groups = new Map();
for (const c of all) {
  const key = [c.quality, c.name.replace(/ (-?\d+,-?\d+)$/, '').replace(/^(carShell|packCab) .*/, '$1').replace(/^založení dávky .*/, 'založení dávky'), c.main ? 'hlavní' : 'pomocné', c.phase].join(' | ');
  groups.set(key, [...groups.get(key) ?? [], c]);
}
console.log(`\nProcesor: ${cpus()[0].model}, ${cpus().length} vláken\núroveň | volání | vlákno | kdy | počet | medián | nejdelší`);
for (const [key, list] of [...groups].sort()) {
  const top = list.reduce((a, b) => (b.ms > a.ms ? b : a));
  console.log(`${key} | ${list.length} | ${round(median(list.map((c) => c.ms)))} ms | ${round(top.ms)} ms (${top.name})`);
}
console.log('\nSnímky s převzetím dat a založením dávky (ms)\núroveň | běh | kdy | stavba na procesoru | stavba ve WebGL | celý procesor bez kreslení (běžně) | render() | doba snímku (běžně) | co');
for (const t of takeovers.filter((t) => t.own > 1 || t.names.some((n) => /^(založení|příjem)/.test(n)))) console.log([t.quality, t.run, t.phase, round(t.own), round(t.gl), `${round(t.cpu)} (${round(t.usual.cpu)})`, round(t.render), `${round(t.frame)} (${round(t.usual.frame)})`, t.names.join(', ')].join(' | '));
const over = takeovers.filter((t) => t.own > 4);
console.log(`Snímků, kde stavba zabrala na procesoru víc než 4 ms: ${over.length}${over.length ? `, nejvíc ${round(Math.max(...over.map((t) => t.own)))} ms` : ''}`);
const slow = all.filter((c) => c.main && c.phase !== 'před spuštěním' && c.phase !== 'opakování bez snímků' && !c.name.startsWith('WebGL') && c.ms > 4);
const again = all.filter((c) => c.main && c.phase === 'opakování bez snímků' && /^(příjem|založení)/.test(c.name));
if (again.length) console.log(`\nOpakování bez snímků (ms): převzetí ${again.filter((c) => c.name.startsWith('příjem')).map((c) => round(c.ms)).join(', ')}; založení ${again.filter((c) => c.name.startsWith('založení')).map((c) => round(c.ms)).join(', ')}`);
console.log(slow.length ? `\nNad 4 ms na hlavním vlákně za běhu: ${slow.map((c) => `${c.name} ${round(c.ms)} ms (${c.quality} ${c.run})`).join(', ')}` : '\nNa hlavním vlákně za běhu nic nad 4 ms.');
const ultra = LEVELS.some((l) => l !== 'medium');
if (!all.some((c) => c.name === 'Bridges') || ultra && (!all.some((c) => c.name.startsWith('carShell')) || !all.some((c) => c.name.startsWith('packCab')) || !takeovers.some((t) => t.names.some((n) => n.startsWith('založení'))))) { failed = true; console.log('✗ některé měřené volání vůbec neproběhlo'); }
console.log(`Všechna volání: ${out}`);
process.exit(failed ? 1 : 0);
