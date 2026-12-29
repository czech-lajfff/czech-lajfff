// Mobiliář, značky a lampy zblízka (city/ultra/streetDetail.ts): kamera stojí před prvním dobře viditelným kusem druhu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/object-shots.mjs [výstupní složka] [druhy]
//   [--quality=ultra|high] [--states=den,noc,dest]; bez GPU PW_GL=mesa pod xvfb-run
// `vlastni.json` = draw cally a trojúhelníky samotného mobiliáře, značek a lamp (chodci a auta počty celého záběru mění).
import { writeFileSync } from 'node:fs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = pos[0] ?? `test-results/mobiliar/${arg('quality', 'ultra')}`, wanted = arg('states', 'den,noc,dest').split(',');
const date = arg('date', '2026-07-10');
const states = [{ label: 'den', date, hour: 15 }, { label: 'noc', date, hour: 22.6 }, { label: 'dest', date, hour: 15, weather: 'rain', wet: 1 }];
/** druh: [výška cíle, vzdálenost kamery, výška kamery, místo hledání] */
const KINDS = {
  bench: [0.5, 2.3, 1.35], waste_basket: [0.6, 1.9, 1.3], bollard: [0.45, 1.6, 1.1], bicycle_parking: [0.45, 2.6, 1.4], drinking_water: [0.6, 1.7, 1.35],
  advertising_column: [1.6, 4.2, 1.7], shelter: [1.3, 5, 1.7], cafe_table: [0.6, 2.4, 1.45], parasol: [1.5, 4.2, 1.6], planter: [0.4, 1.9, 1.2], recycling: [0.7, 3.8, 1.6],
  picnic_table: [0.5, 3, 1.5],
  'lampa-stara': [4.0, 3.6, 2.6], 'lampa-pata': [0.8, 1.9, 1.4], 'lampa-nova': [6.5, 7, 1.7], znacka: [2.3, 2.6, 1.8], semafor: [2.1, 2.4, 1.7], zastavka: [1.9, 2.9, 1.7],
};
const own = [];
await shootViews({
  prepareView: async (page, name, state) => {
    // softwarové kreslení: simulace mezi záběry běží v malém okně
    await page.setViewportSize({ width: 320, height: 180 });
    const found = await page.evaluate(([name, [ty, dist, h]]) => {
      const g = window.game, c = g.collision, list = [];
      if (name.startsWith('lampa')) {
        // moderní lampy bez stromů kolem, koruny je zakrývají
        const trees = name !== 'lampa-nova' ? [] : g.trees.children.flatMap(({ children: [m] }) => Array.from({ length: m.count }, (_, i) => [m.instanceMatrix.array[i * 16 + 12], m.instanceMatrix.array[i * 16 + 14]]));
        for (const l of g.city.lamps.index.query(g.player.pos.x, g.player.pos.z, 420)) if (l.head === undefined && !l.ceiling && l.style === (name === 'lampa-nova' ? 1 : 0) && (name !== 'lampa-nova' || !trees.some(([x, z]) => Math.hypot(x - l.x, z - l.z) < 11))) list.push({ x: l.x, z: l.z, h: l.yaw, y: l.y });
      } else if (name === 'semafor') {
        for (const p of g.roads.traffic.view.peds) list.push({ x: p.x, z: p.z, h: p.h, y: p.y });
      } else if (name === 'znacka' || name === 'zastavka') {
        const src = name === 'zastavka' ? g.transitSys.stopProps : g.signs;
        src.collect(g.player.pos.x, g.player.pos.z, 300, (m, x, y, z, h) => { list.push({ x, z, h, y }); });
      } else g.furniture.forEachNear(g.player.pos.x, g.player.pos.z, 900, (k, x, z, h, y) => { if (k === name) list.push({ x, z, h, y }); });
      list.sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z));
      for (const o of list) for (const s of [0.55, -0.55, 0.15, 1.1]) {
        const ex = o.x + Math.sin(o.h + s) * dist, ez = o.z + Math.cos(o.h + s) * dist;
        if (c.rayDistance(ex, ez, o.x, o.z, o.y + 1.9) < dist - 0.8) continue;
        if (Math.abs(g.terrain.heightAt(ex, ez) - o.y) > 0.6) continue;
        const eye = [ex, o.y + h, ez], target = [o.x, o.y + ty, o.z];
        g.player.pos.set(ex, o.y, ez);
        g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
        g.player.avatar.root.visible = false;
        return [o.x, o.z];
      }
      return null;
    }, [name, KINDS[name]]);
    console.log(name, found ?? 'nenalezeno');
    await page.evaluate(async () => { const m = await import('/src/render/ultraMode.ts').catch(() => null); await m?.ultraMode.settled(); });
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    // vějíře paprsků lamp hra počítá po snímcích, softwarové kreslení by na ně čekalo minuty
    await page.evaluate(() => { const g = window.game; g.city.lamps.updateLight(g.renderer, g.camera.position, true, 1e9); });
    await page.setViewportSize({ width: 1280, height: 720 });
    own.push({ name, label: state.label, ...await page.evaluate(() => {
      const g = window.game, r = g.renderer, keep = new Set([g.furniture.mesh, g.furniture.glass, ...g.city.lamps.poles]), hidden = [g.city.lamps.glow], auto = r.shadowMap.autoUpdate, reset = r.info.autoReset;
      // záře se přepočítává průběžně podle natočení kamery, její počet kolísá a mobiliář ji nemění
      const glow = hidden[0].visible, gloss = g.city.lamps.gloss, wet = gloss.visible;
      hidden[0].visible = gloss.visible = false;
      for (const o of g.scene.children) if (o.visible && !o.isLight && !keep.has(o) && !/^ultra-(street|lamps)$/.test(o.name)) { let mine = false; o.traverse((c) => { mine ||= keep.has(c); }); if (!mine) { o.visible = false; hidden.push(o); } }
      r.shadowMap.autoUpdate = false; r.info.autoReset = true; r.render(g.scene, g.camera);
      const out = { calls: r.info.render.calls, triangles: r.info.render.triangles };
      r.shadowMap.autoUpdate = auto; r.info.autoReset = reset;
      for (const o of hidden) o.visible = true;
      g.city.lamps.glow.visible = glow;
      gloss.visible = wet;
      return out;
    }) });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 0.1, metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)),
  // piknikové stoly jsou v parku na Letné, semafory u Staroměstské, moderní lampy v Karlíně, ostatní v centru
  views: Object.keys(KINDS).map((name) => {
    const [lat, lon] = { picnic_table: [50.0962, 14.4190], semafor: [50.0884, 14.4160], 'lampa-nova': [50.0930, 14.4530] }[name] ?? [50.0869, 14.4208];
    return [name, lat, lon, lat, lon + 0.001, 0, 0.5];
  }),
});
writeFileSync(`${out}/vlastni.json`, JSON.stringify(own, null, 2) + '\n');
