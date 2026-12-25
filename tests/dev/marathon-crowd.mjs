// Diváci maratonu a uzavřená zastávka: snímky ve střední i Ultra a trojúhelníky s diváky a bez nich (ve střední strop 390 tisíc a nejvýš 8 000 trojúhelníků a 1 draw call navíc).
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/marathon-crowd.mjs [výstup] [--quality=medium,ultra] [--views=prvni-vlna,start,cil,za-zabranami,konec-rady,podoli,zastavka,auto,cisla,pole] [--pohyb=3]
// `cisla` jede před skupinou běžců (startovní čísla zblízka), `pole` je celé pole z nadhledu; oba jen na vyžádání, hlídají i oblečení do 10 m.
// `--pohyb=3` přidá k pohledu `start` tři sekundy pohybu po 1/30 s (snímky a hodnoty v `<kvalita>-pohyb`): skoky běžců, prolnutí, podrobné postavy.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

/** ve střední (povolil Revizor 24. 12.): strop pohledu (kde se do něj vejde už scéna bez diváků) a co smějí diváci přidat kterémukoli pohledu */
const CAP = 390_000, ADD = { triangles: 8000, calls: 1 }, out = pos[0] ?? 'test-results/maraton-divaci';
mkdirSync(out, { recursive: true });
/** hodina, kamera a cíl v souřadnicích brány nebo stanoviště (napříč, výška, podél trati), případně kilometr trati */
const VIEWS = {
  'prvni-vlna': [8 + 30 / 3600, [0, 1.75, -16], [0, 0.6, 0]],
  start: [8 + 6 / 60, [-1.6, 1.75, -22], [0, 1.9, 0]],
  cil: [11.5, [1.6, 1.75, 11], [0, 2.9, 0]],
  'za-zabranami': [8 + 6 / 60, [11.5, 1.75, -9], [0, 1.1, 3]],
  'konec-rady': [8 + 6 / 60, [-9.6, 1.7, -29], [-7.5, 0.7, -18]],
  podoli: [10 + 23 / 60, [0, 1.75, -20], [2, 1.1, 0], 21.4],
  zastavka: [10 + 23 / 60, [0, 3, 0], [0, 1, 10], 21.4],
  // (jen na vyžádání, čeká na opravu uzavírky) vlastní auto, pro které se nenašlo jiné stání, zůstane na trati a běžci ho obíhají
  cisla: [10 + 23 / 60, [0, 1.6, 0], [0, 1.1, 0], 21.4],
  pole: [10 + 23 / 60, [0, 4.4, -13], [0, 0.6, 9], 21.4],
  // pět metrů od zábrany, čelem k divákům
  'zabrana-cil': [11.5, [-1.5, 1.75, 7], [-7, 1.2, 2]],
  'zabrana-start': [8 + 6 / 60, [1.5, 1.75, -7], [7, 1.2, -2]],
  'zabrana-podoli': [10 + 23 / 60, [0, 1.75, 0], [0, 1.2, 0], 21.4],
  auto: [10 + 23 / 60, [-3.2, 2.3, 9.5], [0, 0.8, 0], 21.4],
};

/** Nejbližší běžci a živí diváci v záběru a všichni běžci do 15 m. */
const nearest = () => {
  const g = window.game, m = g.attractions.marathon, S = g.people.slots, e = g.camera.position, look = g.camera.getWorldDirection(e.clone());
  const row = (key, id) => ({ key, x: S.x[id], z: S.z[id], d: Math.hypot(S.x[id] - e.x, S.z[id] - e.z), show: S.show[id], near: S.near[id], detail: !!g.people.crowd?.covers(id) });
  const ahead = (q) => ((q.x - e.x) * look.x + (q.z - e.z) * look.z) / (q.d || 1) > 0.66;
  const sorted = (list) => list.filter(ahead).sort((a, b) => a.d - b.d);
  const runners = [...m.runners].map(([rank, a]) => row(rank, a.id));
  const fans = [m.startCrowd, ...m.routeSites.map((q) => q.crowd)].filter(Boolean).flatMap((c, k) => [...c.live].map((i) => row(`${k}:${i}`, c.liveId[i])));
  return { runners: sorted(runners), fans: sorted(fans), close: runners.filter((q) => q.d < 15), all: runners.map((q) => q.key) };
};
/**
 * Smyčku řídí skript po 1/30 s: po skoku hodin uběhnou dvě sekundy a dostaví se podrobné postavy. V běžné smyčce by se v
 * softwarovém Ultra nedostavěly nikdy, snímek trvá sekundy a běžci mezi dvěma uběhnou metry.
 */
async function settle(page, quality) {
  await page.setViewportSize({ width: 320, height: 180 });
  await page.evaluate(() => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    window.clip = (image) => {
      window.follow?.();
      g.frame(performance.now(), 1 / 30);
      return { jpg: image ? g.renderer.domElement.toDataURL('image/jpeg', 0.86).split(',')[1] : null, ...window.nearest() };
    };
  });
  for (let i = 0; i < 110; i++) {
    const r = await page.evaluate(() => window.clip(false));
    if (i >= 60 && (quality !== 'ultra' || [...r.runners.slice(0, 6), ...r.fans.filter((q) => q.d < 10)].every((q) => q.detail))) break; // diváci dál než 10 m podrobní být nemusejí
    if (i >= 60) await page.waitForTimeout(80);
  }
}
/** Pohyb od brány po 1/30 s: snímky, skoky běžců, průběh prolnutí a kolik nejbližších běžců a diváků je podrobných. */
async function motion(page, quality, seconds, name = 'pohyb') {
  const dir = `${out}/${quality}-${name}`, n = Math.round(seconds * 30), rows = [], images = [];
  mkdirSync(dir, { recursive: true });
  await settle(page, quality);
  await page.setViewportSize({ width: 960, height: 540 });
  for (let i = 0; i < n; i++) {
    const { jpg, ...r } = await page.evaluate(() => window.clip(true));
    images.push(jpg); rows.push(r);
  }
  images.forEach((jpg, i) => writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, Buffer.from(jpg, 'base64')));
  writeFileSync(`${dir}.json`, JSON.stringify(rows));
  await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop((t) => g.frame(t)); });
  const last = new Map(), fading = new Map();
  let jump = 0, longest = 0, back = 0, missing = 0, popped = 0;
  rows.forEach((r, i) => {
    // do 15 m od kamery se nikdo neobjevuje ani nemizí
    for (const q of r.close) if (q.show < 1 || (i && !rows[i - 1].all.includes(q.key)) || (i < n - 1 && !rows[i + 1].all.includes(q.key))) popped++;
    for (const q of r.runners) {
      const p = last.get(q.key);
      if (p?.i === i - 1) {
        jump = Math.max(jump, Math.hypot(q.x - p.x, q.z - p.z));
        if (q.show < p.show - 0.01) back++;
      } else if (p) missing++;
      fading.set(q.key, q.show < 1 ? (fading.get(q.key) ?? 0) + 1 : 0);
      longest = Math.max(longest, fading.get(q.key));
      last.set(q.key, { ...q, i });
    }
  });
  if (name === 'auto') {
    // nejmenší odstup těžiště běžce od obrysu karoserie, běžce blízko auta musí být koho měřit
    const car = await page.evaluate(() => { const v = window.game.vehicles.strandedCar, { length: l, width: w } = v.carSpec; return { x: v.pos.x, z: v.pos.z, h: v.heading, hx: w / 2, hz: l / 2 }; });
    let gap = Infinity, by = new Set();
    for (const r of rows) for (const q of r.close) {
      const x = q.x - car.x, z = q.z - car.z, c = Math.cos(car.h), t = Math.sin(car.h), d = Math.hypot(Math.max(0, Math.abs(x * c - z * t) - car.hx), Math.max(0, Math.abs(x * t + z * c) - car.hz));
      if (d < 3) by.add(q.key);
      gap = Math.min(gap, d);
    }
    console.log(`${quality} auto: kolem proběhlo ${by.size} běžců, nejmenší odstup od karoserie ${gap.toFixed(2)} m (${(car.hx * 2).toFixed(2)} × ${(car.hz * 2).toFixed(2)} m)`);
    assert.ok(by.size > 1 && gap > 0.25, `${quality}: běžec prochází autem`);
  }
  const detail = (k) => Math.min(...rows.map((r) => { const l = r[k].slice(0, 6); return l.filter((q) => q.detail).length; }));
  const near = (k) => rows[0][k].slice(0, 6).map((q) => q.d.toFixed(1)).join(', ');
  console.log(`${quality} ${name}: největší krok za 1/30 s ${jump.toFixed(3)} m, nejdelší prolnutí ${(longest / 30).toFixed(2)} s, návrat prolnutí ${back}×, běžec pryč ze záběru a zpět ${missing}×, objevení nebo zmizení do 15 m ${popped}×`);
  console.log(`${quality} ${name}: podrobných ze 6 nejbližších nejméně ${detail('runners')} běžců (${near('runners')} m) a ${detail('fans')} diváků (${near('fans')} m)`);
}
const browser = await launchBrowser(), errors = [], over = [];
try {
  for (const quality of arg('quality', 'medium,ultra').split(',')) {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(new URL(`?quality=${quality}&mode=god`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
    await checkRenderer(page);
    await page.waitForFunction(() => !!window.game, null, { timeout: 180_000 * T });
    await page.evaluate((code) => { window.nearest = (0, eval)(code); }, `(${nearest})`);
    // režim god v adrese vstupuje přímo, tlačítko se neukáže
    await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
    await page.evaluate(async () => {
      const g = window.game;
      g.hud.notify = () => {};
      document.querySelectorAll('#hud, #minimap, .hud, #stream-status, #god-panel-button').forEach((e) => { e.style.visibility = 'hidden'; });
      await g.roads.ready;
      await g.view.ready;
      g.time.setDate(2026, 5, 3);
      g.time.seconds = 8.1 * 3600;
      g.city.weather.jumpCalendar(g.city.absHour, null); g.city.weather.force('clear', 18, true); g.city.weather.wet = 0;
      g.player.fallEmergencyProtected = true;
    });
    await page.waitForFunction(() => window.game.attractions.marathon.positionAtKm(0), null, { timeout: 90_000 * T, polling: 250 });
    for (const name of arg('views', Object.keys(VIEWS).filter((k) => !['auto', 'cisla', 'pole', 'zabrana-cil', 'zabrana-start', 'zabrana-podoli'].includes(k)).join()).split(',')) {
      const [hour, from, to, km] = VIEWS[name];
      await page.setViewportSize({ width: 320, height: 180 });
      // stanoviště trati nejblíž kilometru; u startu brána
      const place = await page.evaluate(async ([km, hour]) => {
        const g = window.game, m = g.attractions.marathon, L = m.routeLengthM;
        g.time.seconds = hour * 3600;
        const p = m.positionAtKm(km ? (Math.round((km / 42.195) * L / 260) * 260) / L * 42.195 : 0);
        g.rig.clearRemoteView();
        g.player.mode = 'foot';
        if (Math.hypot(g.player.pos.x - p.x, g.player.pos.z - p.z) > 60) g.player.spawn(p.x, p.z, p.h);
        return p;
      }, [km ?? 0, hour]);
      await page.waitForFunction(({ p, km }) => {
        const g = window.game, m = g.attractions.marathon;
        return g.attractions.ready(p.x, p.z, 120) && !g.world.pendingApply && m.bakedSpectatorSites > 0 && g.peds.closures.size > 0 && (km || g.scene.getObjectByName('marathon-start-finish'));
      }, { p: place, km }, { timeout: 120_000 * T, polling: 500 }).catch(() => console.log(`${quality} ${name}: okolí se nedočetlo celé`));
      const stop = await page.evaluate(async ([hour, from, to, km, p, name]) => {
        const g = window.game, m = g.attractions.marathon, c = km ? null : g.scene.getObjectByName('marathon-start-finish');
        let { x, z, h } = c ? c.userData.courseCenter : p, waiting = null;
        if (name === 'zastavka') {
          // napřed bez uzavírky, ať na zastávce někdo čeká, pak se zavře; po přesunu může být ještě aktivní zastávka z minulého místa
          const w = g.peds.closures, saved = [...w.owners], here = () => [...g.stopPeople.active.values()].filter((q) => Math.hypot(q.pl.x - p.x, q.pl.z - p.z) < 500), all = () => here().sort((a, b) => b.waiting.length - a.waiting.length)[0];
          for (const [id] of saved) w.set(id, null);
          for (let i = 0; i < 10 && !all(); i++) await g.waitSim(1);
          const a = here().filter((q) => saved.some(([, v]) => v.strips.some((s) => Math.hypot(s.ax - q.pl.x, s.az - q.pl.z) < 14))).sort((q, r) => r.waiting.length - q.waiting.length)[0] ?? all();
          // dva stojí a dva teprve přicházejí, ti mají ke kraji nejdál
          if (a) for (const walkIn of [false, false, true, true]) g.stopPeople.addWaiter(a, walkIn);
          await g.waitSim(1);
          const before = a?.waiting.length ?? 0;
          for (const [id, v] of saved) w.set(id, v);
          await g.waitSim(8);
          // kdo na zastávku teprve přicházel, má ke kraji dál
          for (let i = 0; i < 12 && a?.waiting.some((q) => q.p.target); i++) await g.waitSim(2);
          if (a) { waiting = a.waiting.map((q) => ({ x: +q.p.x.toFixed(2), z: +q.p.z.toFixed(2), venku: w.open(q.p.x, q.p.z, false), stuck: !!q.stuck, jde: !!q.p.target })); waiting.before = before; ({ x, z } = a.pl); h = Math.atan2(a.pl.dx, a.pl.dz); from = [-a.pl.nx * Math.cos(h) * 9 + a.pl.nz * Math.sin(h) * 9, 2.6, -8]; }
        }
        if (name === 'auto') {
          const F = g.vehicles, v = F.vehicles.find((q) => q.kind === 'car' && q.carSpec && q.parked && !q.occupied && q !== F.current);
          const near = m.runnerPositions.reduce((b, q) => (Math.hypot(q.x - x, q.z - z) < Math.hypot(b.x - x, b.z - z) ? q : b));
          Object.assign(v, { owned: true, paid: true, heading: h }); v.pos.set(near.x, g.collision.groundAt(near.x, near.z).y, near.z); F.place(v);
          F.deliverySpot = () => undefined;
          F.parkingClosed = () => true;
          F.relocateParked(v, () => true);
          if (F.strandedCar !== v) throw new Error('auto na trati se nepodařilo postavit');
          ({ x, z } = near);
          await g.waitSim(3);
        }
        window.follow = null;
        if (name === 'cisla') {
          // kamera běží čtyři metry před skupinou, která má v okolí nejvíc lidí stejného směru
          const same = (q) => m.runnerPositions.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < 7 && Math.abs(o.km - q.km) < 0.02).length;
          const pick = () => m.runnerPositions.filter((q) => Math.hypot(q.x - x, q.z - z) < 60).reduce((b, q) => (!b || same(q) > same(b) ? q : b), null);
          // v softwarovém Ultra trvá snímek sekundy a skutečné hodiny mezitím vybraného odnesou z dohledu
          let rank = -1;
          window.follow = () => {
            const q = m.runnerPositions.find((o) => o.rank === rank) ?? pick();
            rank = q.rank;
            const e = m.positionAtKm(q.km + 0.0044), a = m.positionAtKm(q.km - 0.002), y = Math.atan2(a.x - e.x, a.z - e.z);
            g.player.pos.set(e.x, q.y, e.z);
            g.rig.setRemoteView({ x: e.x, y: q.y + 1.55, z: e.z, yaw: y, pitch: 0.06 });
          };
        }
        const ground = c ? c.position.y : g.collision.groundAt(x, z, g.terrain.heightAt(x, z)).y;
        const at = ([u, , w]) => [x + Math.cos(h) * u + Math.sin(h) * w, z - Math.sin(h) * u + Math.cos(h) * w];
        let [ex, ez] = at(from), [tx, tz] = at(waiting ? [0, 1, 0] : to);
        if (name === 'zabrana-podoli') {
          // na nejbližšího diváka z místa pět metrů před zábranou (divák stojí 0,75 m za ní)
          const q = m.routeSites.flatMap((e) => e.props).filter((e) => e.kind === 'spectator').reduce((b, e) => (Math.hypot(e.x - x, e.z - z) < Math.hypot(b.x - x, b.z - z) ? e : b)), s = Math.sign((q.x - x) * Math.cos(h) - (q.z - z) * Math.sin(h));
          [tx, tz, ex, ez] = [q.x, q.z, q.x - Math.cos(h) * s * 5.75, q.z + Math.sin(h) * s * 5.75];
        }
        g.time.seconds = hour * 3600;
        g.player.spawn(ex, ez, Math.atan2(tx - ex, tz - ez));
        g.player.avatar.root.visible = false;
        g.rig.setRemoteView({ x: ex, y: ground + from[1], z: ez, yaw: Math.atan2(tx - ex, tz - ez), pitch: Math.atan2(from[1] - to[1], Math.hypot(tx - ex, tz - ez)) });
        return waiting && { before: waiting.before, people: waiting };
      }, [hour, from, to, km, place, name]);
      await page.waitForTimeout(1500 * T);
      await settle(page, quality);
      await page.setViewportSize({ width: 1280, height: 720 });
      // velikost okna se projeví až po události resize
      await page.waitForFunction(() => { window.clip(false); return window.game.renderer.domElement.clientWidth === 1280 && window.innerWidth === 1280; }, null, { timeout: 60_000 * T, polling: 100 });
      const still = await page.evaluate(() => { window.clip(false); return window.clip(true); });
      assert.ok(await page.evaluate(() => window.game.renderer.domElement.width) >= 640, `${quality} ${name}: snímek má velikost malého okna`);
      writeFileSync(`${out}/${quality}-${name}.jpg`, Buffer.from(still.jpg, 'base64'));
      if (name === 'cisla' || name === 'pole') {
        const o = await page.evaluate((medium) => {
          const g = window.game, m = g.attractions.marathon, P = g.people, list = [...m.runners.values()], read = () => { g.frame(performance.now(), 0); return `${g.renderer.info.render.triangles} / ${g.renderer.info.render.calls}`; };
          let gap = Infinity, pairs = 0;
          list.forEach((a, i) => list.slice(0, i).forEach((b) => { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 10) pairs++; if (a.outfit === b.outfit) gap = Math.min(gap, d); }));
          const withBibs = read();
          // tytéž postavy bez čísel ve stejném okamžiku; v Ultra by se musely znovu postavit
          if (medium) for (const a of list) P.setLook(a.id, { ...a.look, wear: { ...a.look.wear, bib: undefined } });
          const without = medium ? read() : null;
          if (medium) for (const a of list) P.setLook(a.id, a.look);
          return { runners: list.length, outfits: new Set(list.map((a) => a.outfit)).size, pairs, gap, withBibs, without };
        }, quality !== 'ultra');
        console.log(`${quality} ${name}: ${o.runners} běžců v ${o.outfits} oblecích, stejný oblek nejblíž ${o.gap.toFixed(1)} m (dvojic do 10 m ${o.pairs}); trojúhelníky / volání s čísly ${o.withBibs}, bez nich ${o.without ?? 'neměřeno'}`);
        assert.ok(o.gap >= 10, `${quality} ${name}: stejné oblečení do 10 m`);
        if (o.without) assert.equal(o.withBibs, o.without, `${quality} ${name}: čísla přidala volání nebo trojúhelníky`);
      }
      if (quality === 'ultra') {
        const of = (l) => `${l.slice(0, 6).filter((q) => q.detail).length} z ${Math.min(6, l.length)} (${l.slice(0, 6).map((q) => q.d.toFixed(1)).join(', ')} m)`;
        console.log(`${quality} ${name}: podrobní nejbližší: běžci ${of(still.runners)}, diváci ${of(still.fans)}`);
      }
      const r = await page.evaluate(async () => {
        const g = window.game, m = g.attractions.marathon, crowds = [m.startCrowd, ...m.routeSites.map((e) => e.crowd)].filter((c) => c?.visible);
        const read = () => { g.frame(performance.now(), 0); return { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles }; };
        // s diváky a bez nich vždy ve stejném okamžiku (jinak se do rozdílu počítají běžci, kteří mezitím přiběhli); z šesti dvojic ta nejvyšší
        let on = { triangles: 0 }, off = on, boxy = 0;
        const shown = m.shownSpectators, e = g.camera.position, look = g.camera.getWorldDirection(e.clone()), fine = { live: 0, mid: 0 };
        for (const c of crowds) for (let i = 0; i < c.persons; i++) {
          const dx = c.pos[i * 3] - e.x, dz = c.pos[i * 3 + 2] - e.z, d = Math.hypot(dx, dz);
          if (d > 19.5 || (dx * look.x + dz * look.z) / (d * Math.hypot(look.x, look.z)) < 0.72) continue;
          if (c.live.has(i)) fine.live++; else if (c.midSet.has(i)) fine.mid++; else boxy++;
        }
        for (let i = 0; i < 6; i++) {
          for (let k = 0; k < 8; k++) window.clip(false);
          const a = read();
          for (const c of crowds) c.setActive(false);
          const b = read();
          for (const c of crowds) c.setActive(true);
          if (a.triangles > on.triangles) [on, off] = [a, b];
        }
        fine.boxy = boxy;
        return { fine, on, off, shown, spectators: m.spectators, peds: g.peds.list.length, limit: g.peds.densityLimit, runners: m.runnerCount };
      });
      console.log(`${quality} ${name}: ${r.on.triangles} trojúhelníků / ${r.on.calls} draw callů, bez diváků ${r.off.triangles} / ${r.off.calls}; diváků ${r.shown} v záběru z ${r.spectators}, chodců ${r.peds} (strop ${r.limit}), běžců ${r.runners}${stop ? `, zastávka ${JSON.stringify(stop)}` : ''}`);
      console.log(`${quality} ${name}: diváci v záběru do 20 m: ${r.fine.live} živých, ${r.fine.mid} podrobných, ${r.fine.boxy} hranatých`);
      assert.equal(r.fine.boxy, 0, `${quality} ${name}: hranatý divák do 20 m`);
      await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop((t) => g.frame(t)); });
      if ((name === 'start' || name === 'podoli') && arg('pohyb')) await motion(page, quality, Number(arg('pohyb')), name === 'start' ? 'pohyb' : 'pohyb-podoli');
      if (name === 'auto') await motion(page, quality, 2, 'auto');
      if (quality === 'medium' && r.off.triangles > CAP) console.log(`  ${name}: nad stropem ${CAP} už bez diváků, hlídá se jen přírůstek`);
      if (quality === 'medium' && (r.on.triangles - r.off.triangles > ADD.triangles || r.on.calls - r.off.calls > ADD.calls + (['podoli', 'zabrana-podoli', 'zastavka', 'pole'].includes(name) ? 1 : 0) || (r.off.triangles <= CAP && r.on.triangles > CAP))) over.push(`${name} ${r.on.triangles}/${r.on.calls}, bez diváků ${r.off.triangles}/${r.off.calls}`);
      if (name === 'zastavka') assert.ok(stop?.before >= 4 && stop.people.length === stop.before, `${quality}: na zavřené zastávce má zůstat, kdo na ní čekal`);
      if (stop) assert.ok(stop.people.every((q) => q.venku && !q.stuck && !q.jde), `${quality}: na zavřené zastávce někdo stojí na trati`);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(over, [], 'přes rozpočet');
  console.log('✔ rozpočet i konzole v pořádku');
} finally {
  await browser.close();
}
