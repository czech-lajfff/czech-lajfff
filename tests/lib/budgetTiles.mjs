import { T } from './browser.mjs';
import { centreRidges } from './ipr-ridges.mjs';
import { makeHasRidge, RIDGE_TOLERANCE } from '../dev/lib/ipr-ridge.mjs';

const TILE_TIMEOUT = 60_000 * T;

function requireComplete(s) {
  if (!s.ready) throw new Error(`Neúplná scéna do 600 m: prázdné náhrady [${s.placeholders.join('; ')}], chybí [${s.missing.join('; ')}], far ${s.far}, LOD ${s.lodPending}, posluchači ${s.pendingApply}`);
  return s.tiles;
}

// Náhrada už vyčerpala pokusy: nečekat na timeout ani ji nezaměnit za hotovou dlaždici.
export async function waitForBudgetTiles(page) {
  const state = await page.waitForFunction(() => {
    const { world, player: { pos } } = window.game;
    const s = world.measurementStatus(pos.x, pos.z, 600);
    return s.ready || s.placeholders.length ? s : null;
  }, null, { timeout: TILE_TIMEOUT }).catch(async error => {
    if (error.name !== 'TimeoutError') throw error;
    const s = await page.evaluate(() => {
      const { world, player: { pos } } = window.game;
      return world.measurementStatus(pos.x, pos.z, 600);
    });
    requireComplete(s);
    throw error;
  });
  return requireComplete(await state.jsonValue());
}

/** Stejná příprava a odečet v rozpočtu i při zkoušce obnovy. */
export async function prepareBudget(page) {
  await page.evaluate(() => {
    const g = window.game;
    const P = (window.__budget = { shadowCalls: 0, shadowTris: 0, peopleTris: 0 });
    // trojúhelníky postav v hlavním průchodu (stínový průchod volá onBeforeShadow, ne onBeforeRender)
    const pm = g.people.mesh, before = pm.onBeforeRender, after = pm.onAfterRender;
    let pt0 = 0;
    pm.onBeforeRender = function (...a) { before.apply(this, a); pt0 = g.renderer.info.render.triangles; };
    pm.onAfterRender = function (...a) { after.apply(this, a); P.peopleTris = Math.max(P.peopleTris, g.renderer.info.render.triangles - pt0); };
    const sm = g.renderer.shadowMap, smRender = sm.render.bind(sm), info = g.renderer.info;
    sm.render = function (...a) {
      const c0 = info.render.calls, t0 = info.render.triangles;
      smRender(...a);
      P.shadowCalls = info.render.calls - c0; P.shadowTris = info.render.triangles - t0;
    };
  });

  // Sonda jde do stránky zdrojem, stejná jako v tests/dev/ipr-cache.mjs.
  await page.evaluate(`void (window.iprHasRidge = (${makeHasRidge})(${RIDGE_TOLERANCE}))`);

  // Každý bod, i když se neměnila poloha (noc → déšť), a všechny průlety.
  return async steps => {
    const deadline = performance.now() + TILE_TIMEOUT;
    await waitForBudgetTiles(page);
    const { scene, values } = await page.evaluate(readSamples, { steps, timeout: deadline - performance.now() });
    return { tiles: requireComplete(scene), ...values, ipr: await page.evaluate(inspectIpr, centreRidges) };
  };
}

/** Maximum přes `steps` směrů kamery (2 snímky na směr). */
async function readSamples({ steps, timeout }) {
  const g = window.game, P = window.__budget;
  const status = () => g.world.measurementStatus(g.player.pos.x, g.player.pos.z, 600);
  const deadline = performance.now() + timeout;

  // Postavy sbírají maximum přes oba snímky. Neplatnou dvojici zahodit celou.
  async function readPair(yaw) {
    g.rig.yaw = yaw;
    P.peopleTris = 0;
    for (let k = 0; k < 2; k++) {
      await new Promise(r => requestAnimationFrame(r));
      const s = status();
      if (!s.ready) return s;
    }
    await new Promise(r => setTimeout(r, 0));
    return status();
  }

  let scene = status();
  let layers;
  let calls = 0, tris = 0, shadowCalls = 0, shadowTris = 0, peopleTris = 0, lod0 = 0, lodNear = 0;
  for (let i = 0; i < steps; i++) {
    const yaw = g.rig.yaw + (steps > 1 ? (Math.PI * 2) / steps : 0);
    // I dlaždice za 600 m může po ready zaměstnat posluchače. Čekání má společnou
    // mez pro celý bod, ani střídání ready / rozpracováno ji neobnoví.
    do {
      while (!scene.ready) {
        const left = deadline - performance.now();
        if (scene.placeholders.length || left <= 0) return { scene };
        // Probudit se i při zastavení rAF během čekání na frontu.
        const advanced = await new Promise(resolve => {
          const timer = setTimeout(() => { cancelAnimationFrame(id); resolve(false); }, left);
          const id = requestAnimationFrame(() => { clearTimeout(timer); resolve(true); });
        });
        if (!advanced) return { scene };
        scene = status();
      }
      scene = await readPair(yaw);
    } while (!scene.ready);
    const ri = g.renderer.info.render;
    const mainCalls = ri.calls - P.shadowCalls;
    if (mainCalls > calls && window.__drawLayers) layers = window.__drawLayers;
    calls = Math.max(calls, mainCalls); tris = Math.max(tris, ri.triangles - P.shadowTris);
    shadowCalls = Math.max(shadowCalls, P.shadowCalls); shadowTris = Math.max(shadowTris, P.shadowTris);
    peopleTris = Math.max(peopleTris, P.peopleTris);
    const s = g.people.slots;
    let n0 = 0, n01 = 0;
    for (let j = 0; j < s.n; j++) if (s.visible[j]) { if (s.lod[j] === 0) n0++; if (s.lod[j] <= 1) n01++; }
    lod0 = Math.max(lod0, n0); lodNear = Math.max(lodNear, n01);
  }
  return { scene, values: { calls, tris, shadowCalls, shadowTris, peopleTris, lod0, lodNear, ...(layers ? { layers } : {}) } };
}

/**
 * Leží hřebeny střech IPR na tom, co se opravdu kreslí? Úspěšné HTTP ještě neznamená použitelnou střechu (otisky, vazby, ořez).
 * Stejné body jako v tests/dev/ipr-cache.mjs. Rovné plochy střech se kreslí bez vnitřních hran (iprRoofFaces.ts), bod hřebene
 * proto nemusí být vrcholem. Musí ale ležet na nakresleném trojúhelníku (window.iprHasRidge, do 8 cm vodorovně i svisle).
 * Běží ve stránce, nesmí používat nic z modulu.
 */
export function inspectIpr(ridges) {
  const g = window.game, b = g.buildings, roofs = {};
  const found = (point, geometry, range) => {
    const [x, y, z] = point, p = geometry.attributes.position;
    const start = range?.vertexStart ?? 0, end = start + (range?.vertexCount ?? p.count);
    for (let i = start; i < end; i++) {
      const [vx, vy, vz] = window.iprHasRidge.xyz(p, i);
      if (Math.hypot(vx - x, vz - z) < .18 && Math.abs(vy - y) < .08) return true;
    }
    return window.iprHasRidge(geometry, range, point);
  };
  for (const [key, points] of Object.entries(ridges)) {
    const mesh = b.lod[0], entry = b.lodTiles.find(t => t.key === key);
    const range = entry && mesh.getGeometryRangeAt(mesh.getGeometryIdAt(entry.ids[0]));
    const meshes = b.tiles.get(key)?.meshes;
    roofs[key] = {
      lod: !!range && points.every(point => found(point, mesh.geometry, range)),
      near: meshes?.length ? points.every(point => meshes.some(m => found(point, m.geometry, null))) : null,
    };
  }
  return { hlavkuv: g.hasHlavkuvIpr, roofs };
}
