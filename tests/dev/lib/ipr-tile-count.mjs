import { waitForSim } from '../../lib/sim-wait.mjs';
// Trojúhelníky a volání jedné dlaždice IPR v hlavním průchodu, zvlášť LOD0 (dlaždice) a LOD1 (blok
// v dávce). Mez dávky platí pro každou úroveň zvlášť: max(ΔLOD0, ΔLOD1) ≤ 2 000 (varianta B,
// docs/IPR-3D-PRAHA2.md). Počítá se rozdíl snímků: vše, bez LOD0, bez LOD0 i LOD1.
export const countTile = (page, key) => page.evaluate(key => {
  const g = window.game, r = g.renderer, b = g.buildings, auto = r.shadowMap.autoUpdate;
  const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
  const meshes = b.tiles.get(key).meshes, lod = window.iprLodBlock(key);
  const visible = meshes.map(m => m.visible), far = lod.visible;
  const state = { lod0: visible.some(Boolean), fading: meshes.some(m => m.visible && m.material === b.fadingMaterial), lod1: far };
  const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
    g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
  const animationVisibility = animated.map(o => o.visible);
  r.shadowMap.autoUpdate = false;
  try {
    animated.forEach(o => { o.visible = false; });
    const [calls, tris] = render();
    meshes.forEach(m => { m.visible = false; });
    const [, farTris] = render();
    lod.visible = false;
    const [restCalls, restTris] = render();
    return {
      calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris,
      // Blok LOD1 je instance ve sdílené dávce: jeho skrytí počet volání nemění, volání se proto nedělí.
      lod0Tris: tris - farTris, lod1Tris: farTris - restTris,
      state,
    };
  } finally {
    meshes.forEach((m, i) => { m.visible = visible[i]; });
    animated.forEach((o, i) => { o.visible = animationVisibility[i]; });
    lod.visible = far;
    r.shadowMap.autoUpdate = auto;
  }
}, key);

// Celá geometrie dlaždice bez ohledu na kameru: LOD0 se římsami a bez nich (tělo), blok LOD1.
export const tileGeometry = (page, key) => page.evaluate(key => {
  const t = window.game.buildings.tiles.get(key), lod = window.iprLodBlock(key);
  const detailStart = new Map(t.details.map(d => [d.geo, d.start]));
  return {
    lod0: t.meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0),
    lod0Body: t.meshes.reduce((n, m) => n + (detailStart.get(m.geometry) ?? m.geometry.index.count) / 3, 0),
    lod1: lod.range.indexCount / 3,
  };
}, key);

// Polovina pásu prolnutí LOD_BAND.buildings (28 m, src/world/viewLod.ts).
const HALF_BAND = 14;

// Kamera v pásu prolnutí LOD0/LOD1, kde se kreslí obě úrovně najednou (nejhorší okamžik pro
// součet, mez ho nehlídá). Výška nad terénem středu dlaždice, kamera jižně od ní: nejdřív zjistí
// konec LOD0 v této výšce (buildings.doorEnd), pak ji posune do vzdálenosti doorEnd − 14 m.
// `settle(x, z)` čeká na načtení okolí kamery. Vrací pozici kamery.
export async function crossfadeView(page, [tx, tz], { altitude = 250, settle }) {
  const cx = tx * 500 + 250, cz = tz * 500 + 250;
  const ground = await page.evaluate(([x, z]) => window.game.terrain.heightAt(x, z), [cx, cz]);
  const eyeY = ground + altitude, look = [cx, ground, cz];
  const place = z => page.evaluate(([x, y, z, look]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.player.avatar.root.visible = false;
    g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(...look); };
  }, [cx, eyeY, z, look]);
  await place(tz * 500 + 650);
  await settle(cx, tz * 500 + 650);
  await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
  const end = await page.evaluate(() => window.game.buildings.doorEnd);
  const dy = Math.max(0, eyeY - 30), target = end - HALF_BAND;
  if (target <= dy) throw new Error(`Výška ${altitude} m je nad koncem LOD0 ${end} m.`);
  const ez = tz * 500 + 500 + Math.sqrt(target ** 2 - dy ** 2);
  await place(ez);
  await settle(cx, ez);
  await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
  return [cx, eyeY, ez].map(v => Math.round(v));
}
