// Kontrola paměti interiérů (#1214): každý typ interiéru se navštíví 20×; po zahřátí se mezi 10. a 20.
// návštěvou nesmí zvětšit renderer.info.memory (geometrie, textury, programy), počet dětí a objektů scény,
// aktivní posluchače událostí, počet propojených WebAudio uzlů ani zůstat neuložené materiály a textury scény.
// Zapisuje i haldu (performance.memory.usedJSHeapSize) po 1., 10. a posledním kole.
// Kreslí se jen interiérová scéna (venkovní město by do renderer.info.memory přidávalo vlastní textury).
// Spuštění: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/interiors-memory.mjs
// Volby: --type=gym,boxing (jen vybrané typy), --visits=20, --out=test-results/interiors-memory.
// Sebetest: --leak=listeners přidá každé návštěvě jeden neodstraněný posluchač; skript musí selhat.
import { checkRenderer, describe, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import fs from 'node:fs';
import path from 'node:path';

// Všechny hodnoty InteriorType a vlastní interiéry postavené v src/interiors/.
const INTERIOR_TYPES = [
  'gym', 'boxing', 'shop', 'pub', 'cafe', 'restaurant', 'fast_food', 'museum', 'church',
  'theatre', 'mall', 'hotel', 'bank', 'pharmacy', 'klementinum-library',
  'flat', 'anezsky', 'fanta-hall', 'municipal-house', 'shopping-centre', 'vit-cathedral', 'vit-tower',
  'lodging:hostel', 'lodging:guest_house', 'lodging:botel', 'lodging:apartment', 'lodging:hotel:2', 'lodging:hotel:5',
  'transportMuseum',
];
const args = process.argv.slice(2);
const arg = prefix => args.find(a => a.startsWith(prefix))?.slice(prefix.length);
const types = arg('--type=')?.split(',').filter(Boolean) ?? INTERIOR_TYPES;
const visits = Math.max(2, Number(arg('--visits=') ?? 20));
const leak = arg('--leak=') ?? '';
const outDir = path.resolve(arg('--out=') ?? 'test-results/interiors-memory');
fs.mkdirSync(outDir, { recursive: true });

const errors = [];
// window.gc + přesná halda: hodnotu haldy měříme po skutečném sběru, ne jako meziuložený odpad.
const browser = await launchBrowser({ longRun: true, args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const report = [];
try {
  const page = await browser.newPage({
    viewport: { width: 480, height: 270 }, locale: 'cs-CZ', reducedMotion: 'reduce',
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    // Počítadlo skutečně registrovaných posluchačů (včetně MediaQueryList a dalších EventTargetů).
    const active = new WeakMap();
    const keyOf = opts => !!(typeof opts === 'boolean' ? opts : opts && opts.capture);
    const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
    window.__listeners = { count: 0 };
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (listener) {
        let byKey = active.get(this);
        if (!byKey) active.set(this, byKey = new Map());
        const key = `${type}:${keyOf(options) ? 1 : 0}`;
        let set = byKey.get(key);
        if (!set) byKey.set(key, set = new Set());
        if (!set.has(listener)) { set.add(listener); window.__listeners.count++; }
      }
      return add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      if (listener) {
        const byKey = active.get(this), key = `${type}:${keyOf(options) ? 1 : 0}`;
        const set = byKey?.get(key);
        if (set?.delete(listener)) window.__listeners.count--;
      }
      return remove.call(this, type, listener, options);
    };
    // Počet skutečně propojených WebAudio uzlů: connect přidá hranu, disconnect ji odebere.
    const audioEdges = new Map();
    const nodeProto = window.AudioNode?.prototype;
    if (nodeProto) {
      const connect = nodeProto.connect, disconnect = nodeProto.disconnect;
      nodeProto.connect = function (destination, ...rest) {
        const result = connect.call(this, destination, ...rest);
        let set = audioEdges.get(this);
        if (!set) audioEdges.set(this, set = new Set());
        set.add(destination);
        return result;
      };
      nodeProto.disconnect = function (...args) {
        const target = args[0];
        if (!args.length || typeof target === 'number') audioEdges.delete(this);
        else {
          const set = audioEdges.get(this);
          if (set) {
            set.delete(target);
            if (!set.size) audioEdges.delete(this);
          }
        }
        return disconnect.apply(this, args);
      };
    }
    window.__audioNodes = {
      count() {
        const nodes = new Set();
        for (const [source, targets] of audioEdges) {
          if (!targets.size) continue;
          nodes.add(source);
          for (const target of targets) if (window.AudioNode && target instanceof window.AudioNode) nodes.add(target);
        }
        return nodes.size;
      },
    };
    // Měření potřebuje skutečné nahrání prostředků interiéru na GPU, ne sekundy kreslení venkovní Prahy na llvmpipe.
    // Kreslí se jen interiérová scéna a pomocné průchody do render targetů během návštěvy (zrcadlo boxu, okno pokoje);
    // venkovní scéna ani mapy lamp se nekreslí, aby do měření nevstupovaly textury jiných systémů.
    let game;
    Object.defineProperty(window, 'game', {
      configurable: true,
      get: () => game,
      set: value => {
        game = value;
        if (!value?.renderer) return;
        const render = value.renderer.render.bind(value.renderer);
        value.renderer.render = (scene, camera) => {
          const inside = value.interiors?.scene;
          const target = value.renderer.getRenderTarget();
          const cameraPass = !!camera && (camera.isPerspectiveCamera || camera.isOrthographicCamera);
          if (inside && scene === inside) return render(scene, camera);
          if (target !== null && cameraPass) {
            // Okno pokoje: místo venkovní scény (jejíž textury a programy nejsou předmětem měření) se do cíle
            // vykreslí interiérová scéna; cílový render target se přesto alokuje a při odchodu uvolní.
            if (inside) return render(inside, camera);
            // Zrcadlo boxu se kreslí během zatmívání ještě před přiřazením interiors.scene.
            if (value.fading) return render(scene, camera);
          }
          return undefined;
        };
      },
    });
  });
  await fixClock(page, [2026, 6, 16]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  url.searchParams.set('mode', 'sports');
  await page.goto(url.href);
  console.log('prohlížeč:', describe(browser));
  console.log('vykreslovač:', await checkRenderer(page));
  await page.waitForFunction(() => window.game?.started && window.game.telemetry.frames.stats().frames > 4, null, { timeout: 240_000 * T });
  await page.evaluate(() => {
    // Po startu utlum venkovní proudění a blokuj alokace GPU cílů a textur venkovních systémů (terén, mapy lamp),
    // které neprocházejí renderer.render a do měření interiérů by přidávaly šum.
    const g = window.game, renderer = g.renderer;
    g.terrain.pumpUploads = () => {};
    g.world.update = () => {};
    for (const name of ['initRenderTarget', 'initTexture']) {
      const original = renderer[name]?.bind(renderer);
      if (!original) continue;
      renderer[name] = (...args) => {
        if (!g.interiors?.scene && !g.fading) return undefined;
        return original(...args);
      };
    }
    const setRenderTarget = renderer.setRenderTarget.bind(renderer);
    renderer.setRenderTarget = (target, ...args) => {
      if (target !== null && !g.interiors?.scene && !g.fading) return;
      return setRenderTarget(target, ...args);
    };
  });
  await clearWeather(page);
  const spawn = await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 16);
    g.time.seconds = 14 * 3600;
    g.time.paused = true;
    g.audio.muted = true;
    window.__notifications = [];
    g.hud.notify = message => { window.__notifications.push(String(message)); };
    // V režimu sports by jinak energetický/alkoholový tik sám vyvedl hráče z hotelu či pokoje bez zaplaceného
    // pobytu (kontrola běží každých 500 ms i po pauze hodin); pro měření ji vypneme, hru neměníme.
    // `at = NaN` zneplatní kontrolu splatnosti (now - NaN >= 500 je false), ale automatické uložení volá
    // tickEnergy(), které by z NaN udělalo NaN hladinu alkoholu a přes kameru rozbilo další snímky; proto tik vypneme.
    g.player.godMode = true;
    g.tickEnergy = () => {};
    g.energy.at = Number.NaN;
    g.alcohol.at = Number.NaN;
    const { x, y, z } = g.player.pos;
    return { x, y, z, heading: g.player.heading };
  });

  await page.evaluate(() => {
    const g = window.game;
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    const wait = async (fn, ms, label) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        if (fn()) return;
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      throw new Error(`časový limit: ${label} (${JSON.stringify({ scene: !!g.interiors.scene, current: g.interiors.current, fading: g.fading, mode: g.player.mode, gameMode: g.gameMode, godMode: g.player.godMode, energyActive: g.energyActive, sleeping: g.sleeping, notifications: window.__notifications.slice(-2) })})`);
    };
    const snapshot = async scene => {
      if (typeof window.gc === 'function') {
        // Dva průchody oddělené úlohou: první uvolní objekty, druhý i účetnictví alokací ArrayBufferů
        // (samotné gc(); gc() v jedné úloze nechá v usedJSHeapSize viset stovky MB starých bufferů).
        window.gc();
        await new Promise(resolve => setTimeout(resolve, 0));
        window.gc();
      }
      const memory = g.renderer.info.memory;
      let objects = 0;
      scene?.traverse(() => { objects++; });
      return {
        geometries: memory.geometries,
        textures: memory.textures,
        programs: g.renderer.info.programs?.length ?? 0,
        heap: Math.round(performance.memory?.usedJSHeapSize ?? 0),
        audioNodes: window.__audioNodes.count(),
        children: scene?.children.length ?? 0,
        objects,
        listeners: window.__listeners.count,
      };
    };
    const visitOne = async (type, seed) => {
      if (g.interiors.scene) {
        await g.interiors.exit();
        await wait(() => !g.interiors.scene && !g.fading && g.outdoors, 15000, `${type}: úklid před vstupem`);
      }
      g.player.spawn(window.__memSpawn.x, window.__memSpawn.z, window.__memSpawn.heading);
      g.interiors.enter(type, type, window.__memSpawn.x, window.__memSpawn.z, seed);
      await wait(() => g.interiors.scene && g.interiors.current && !g.fading, 30000, `${type}: vstup`);
      // Předkompilace interiéru může po 1,5s zatmívání ještě dobíhat; počkej na ni, aby do měření nezasáhly
      // dočasné render targety a programy z warmupu.
      if (!g.interiors.warming) await wait(() => !!g.interiors.warming || !g.interiors.scene, 4000, `${type}: předkompilace`).catch(() => {});
      if (g.interiors.warming) await g.interiors.warming.catch(() => {});
      await frame();
      await frame();
      const scene = g.interiors.scene;
      const inside = await snapshot(scene);
      // Nesdílené materiály interiérové scény musí při odchodu dostat dispose (sdílené mají userData.shared).
      // Hráčova postava a sdílený mesh davu patří hře, ne interiéru; jejich materiály se při odchodu nemažou.
      const external = new Set([g.player?.avatar?.root, g.interiors.crowd?.people?.mesh].filter(Boolean));
      const fromExternal = o => { for (let p = o; p; p = p.parent) if (external.has(p)) return true; return false; };
      const materials = new Set();
      scene.traverse(o => {
        if (fromExternal(o) || !(o.isMesh || o.isSkinnedMesh || o.isLine || o.isPoints || o.isSprite)) return;
        const list = Array.isArray(o.material) ? o.material : [o.material];
        for (const material of list) if (material && !material.userData?.shared) materials.add(material);
      });
      const textures = new Set();
      for (const material of materials) {
        const values = Object.values(material);
        if (material.map && !values.includes(material.map)) values.push(material.map);
        for (const value of values) {
          if (value && value.isTexture && !value.isRenderTargetTexture && !value.userData?.shared) textures.add(value);
        }
        if (material.uniforms) {
          for (const uniform of Object.values(material.uniforms)) {
            const value = uniform?.value;
            if (value && value.isTexture && !value.isRenderTargetTexture && !value.userData?.shared) textures.add(value);
          }
        }
      }
      const tracked = [];
      const track = object => {
        let disposed = false;
        const dispose = object.dispose;
        object.dispose = function (...args) {
          disposed = true;
          return dispose.apply(this, args);
        };
        return { object, get disposed() { return disposed; } };
      };
      for (const material of materials) tracked.push(track(material));
      const trackedTextures = [...textures].map(track);
      await g.interiors.exit();
      await wait(() => !g.interiors.scene && !g.fading && g.outdoors, 15000, `${type}: výstup`);
      const leaked = tracked.filter(entry => !entry.disposed);
      const leakedTex = trackedTextures.filter(entry => !entry.disposed);
      await frame();
      await frame();
      await frame();
      if (window.__memLeak === 'listeners') window.addEventListener('interiors-memory-leak', () => {});
      const outside = await snapshot(g.scene);
      return {
        inside, outside,
        nonSharedMaterials: tracked.length,
        leakedMaterials: leaked.length,
        leakedMaterialTypes: [...new Set(leaked.map(entry => `${entry.object.type}${entry.object.name ? `:${entry.object.name}` : ''}`))].slice(0, 8),
        leakedTextures: leakedTex.length,
        leakedTextureNames: [...new Set(leakedTex.map(entry => entry.object.name || entry.object.type))].slice(0, 8),
        sceneName: scene?.name ?? '',
      };
    };
    window.__mem = { visitOne };
  });
  await page.evaluate(spawn => { window.__memSpawn = spawn; }, spawn);
  await page.evaluate(leak => { window.__memLeak = leak; }, leak);

  const metrics = ['geometries', 'textures', 'programs', 'audioNodes', 'children', 'objects', 'listeners'];
  let failed = 0;
  for (const [typeIndex, type] of types.entries()) {
    const seed = 1000 + typeIndex * 37;
    const rows = [];
    try {
      for (let i = 0; i < visits; i++) rows.push(await page.evaluate(([t, s]) => window.__mem.visitOne(t, s), [type, seed]));
    } catch (error) {
      failed++;
      console.log(`SELHALO ${type}: ${error.message}`);
      report.push({ type, error: error.message });
      continue;
    }
    const baselineIndex = visits >= 11 ? 9 : 1;
    const baseline = rows[baselineIndex], last = rows[visits - 1];
    const growthOut = Object.fromEntries(metrics.map(k => [k, last.outside[k] - baseline.outside[k]]));
    const growthIn = Object.fromEntries(metrics.map(k => [k, last.inside[k] - baseline.inside[k]]));
    const leakedMax = Math.max(...rows.map(r => r.leakedMaterials));
    const leakedTexMax = Math.max(...rows.map(r => r.leakedTextures));
    const round = n => rows[Math.min(n, rows.length) - 1].outside;
    // Venkovní scéna patří běžícímu městu (chodci, doprava, počasí) a mění se i bez interiéru;
    // rozhoduje růst interiérové scény, renderer.info.memory, posluchačů, audio uzlů a neuložené materiály/textury.
    const bad = [];
    for (const key of ['geometries', 'textures', 'programs', 'audioNodes', 'listeners']) {
      if (growthOut[key] > 0) bad.push(`out.${key}`);
      if (growthIn[key] > 0) bad.push(`in.${key}`);
    }
    for (const key of ['children', 'objects']) if (growthIn[key] > 0) bad.push(`in.${key}`);
    if (leakedMax > 0) bad.push('leakedMaterials');
    if (leakedTexMax > 0) bad.push('leakedTextures');
    if (bad.length) failed++;
    const trend = (key, place) => rows.map(r => r[place][key]).join(',');
    const pick = (n, key) => round(n)[key];
    console.log(`${bad.length ? 'SELHALO' : '✓'} ${type}: ${baselineIndex + 1}.→${visits}. ${bad.length ? '' : 'bez růstu'}; ` +
      `geometrie 1./10./${visits}.: ${pick(1, 'geometries')}/${pick(10, 'geometries')}/${pick(visits, 'geometries')}, ` +
      `textury ${pick(1, 'textures')}/${pick(10, 'textures')}/${pick(visits, 'textures')}, ` +
      `programy ${pick(1, 'programs')}/${pick(10, 'programs')}/${pick(visits, 'programs')}, ` +
      `halda ${pick(1, 'heap')}/${pick(10, 'heap')}/${pick(visits, 'heap')}, ` +
      `audio ${pick(1, 'audioNodes')}/${pick(10, 'audioNodes')}/${pick(visits, 'audioNodes')}, ` +
      `děti scény venku ${baseline.outside.children}→${last.outside.children}, uvnitř ${baseline.inside.children}→${last.inside.children}, ` +
      `posluchače ${baseline.outside.listeners}→${last.outside.listeners}, ` +
      `nezdisponované materiály max ${leakedMax}, textury max ${leakedTexMax}`);
    if (bad.length) {
      console.log(`  růst: ${bad.map(k => {
        if (k === 'leakedMaterials') return `leakedMaterials (${rows.map(r => r.leakedMaterials).join(',')}; ${rows[visits - 1].leakedMaterialTypes.join(' ')})`;
        if (k === 'leakedTextures') return `leakedTextures (${rows.map(r => r.leakedTextures).join(',')}; ${rows[visits - 1].leakedTextureNames.join(' ')})`;
        const [side, key] = k.split('.');
        const place = side === 'out' ? 'outside' : 'inside';
        return `${k}=${last[place][key] - baseline[place][key]} (${trend(key, place)})`;
      }).join(', ')}`);
    }
    report.push({ type, rows, rounds: { 1: round(1), 10: round(10), [visits]: last.outside },
      growthOut, growthIn, leakedMax, leakedTexMax, failed: bad });
  }
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ visits, leak, spawn, report, errors }, null, 2) + '\n');
  console.log('SOUHRN', JSON.stringify({ types: types.length, visits, failed, errors: errors.length }));
  if (failed || errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
