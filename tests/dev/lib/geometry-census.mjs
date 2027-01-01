// Soupis živých geometrií podle vlastníka: renderer.info dává jen počet. Sleduje, které geometrie si renderer
// zaregistroval (poslouchá jejich dispose), a pojmenuje je podle objektu ve scéně; ty mimo scénu podle typu.

/** Zapnout po startu hry. Registraci pozná podle posluchače hlavního rendereru (`onGeometryDispose` ve
 *  WebGLGeometries), ne podle jiných posluchačů `dispose`; drží jen slabé odkazy a záznamy
 *  sebraných geometrií maže. Vlastní paměť soupisu je přesto v měřené haldě, proto ho volající zapíná jen na vyžádání.
 *  Potřebuje neminifikované three (vývojový server). */
export async function installGeometryCensus(page) {
  await page.evaluate(() => {
    const scene = [], uses = new Map();
    window.game.scene.traverse((o) => { if (o.geometry?.isBufferGeometry) scene.push(o.geometry); });
    for (const geo of scene) {
      for (const f of geo._listeners?.dispose ?? []) if (f.name === 'onGeometryDispose') uses.set(f, (uses.get(f) ?? 0) + 1);
    }
    // hlavní renderer má registrovanou většinu scény (náhledy a pomocné renderery jen hrstku)
    const main = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!main) throw new Error('Soupis geometrií: posluchač rendereru nenalezen');
    const live = new Map();
    // geometrie sebraná bez dispose by jinak nechala v mapě mrtvý záznam po celý běh
    const collected = new FinalizationRegistry((id) => live.delete(id));
    const forget = (geo) => {
      collected.unregister(geo);
      live.delete(geo.id);
    };
    const track = (geo) => {
      collected.unregister(geo);
      collected.register(geo, geo.id, geo);
      live.set(geo.id, new WeakRef(geo));
    };
    for (const geo of scene) if (geo._listeners?.dispose?.includes(main)) track(geo);
    let proto = Object.getPrototypeOf(scene[0]);
    while (!Object.prototype.hasOwnProperty.call(proto, 'addEventListener')) proto = Object.getPrototypeOf(proto);
    const add = proto.addEventListener, remove = proto.removeEventListener;
    proto.addEventListener = function (type, listener) {
      if (listener === main) track(this);
      return add.call(this, type, listener);
    };
    proto.removeEventListener = function (type, listener) {
      if (listener === main) forget(this);
      return remove.call(this, type, listener);
    };
    window.__geometries = live;
  });
}

/** { total: renderer.info, groups: { vlastník: počet } }; čísla v názvech (souřadnice dlaždic) nahrazuje „#“ */
export function geometryCensus(page) {
  return page.evaluate(() => {
    const g = window.game, owners = new Map();
    const label = (o) => {
      const names = [];
      for (let p = o; p && names.length < 2; p = p.parent) if (p.name) names.unshift(p.name);
      return (names.join('/') || `bez názvu: ${o.type}`).replace(/-?\d+/g, '#');
    };
    for (const scene of [g.scene, g.interiors.scene]) {
      scene?.traverse((o) => { if (o.geometry && !owners.has(o.geometry)) owners.set(o.geometry, label(o)); });
    }
    const groups = {};
    window.gc?.();
    let known = 0;
    for (const [id, ref] of window.__geometries) {
      const geo = ref.deref();
      if (!geo) {
        window.__geometries.delete(id);
        continue;
      }
      known++;
      const key = owners.get(geo) ?? `mimo scénu: ${geo.type}${geo.name ? ' ' + geo.name : ''} (${geo.attributes.position?.count ?? 0} v.)`;
      groups[key] = (groups[key] ?? 0) + 1;
    }
    const total = g.renderer.info.memory.geometries;
    // zbytek: nahrané před sledováním mimo scénu, nebo zahozené bez dispose (three je z počtu neodečte)
    if (total !== known) groups['bez vlastníka (před sledováním nebo bez dispose)'] = total - known;
    return { total, tiles: g.world.tiles.size, hour: g.time.hour, groups };
  });
}

/** přírůstky a úbytky mezi dvěma soupisy, od největších */
export function censusDiff(a, b) {
  return [...new Set([...Object.keys(a.groups), ...Object.keys(b.groups)])]
    .map((key) => [key, a.groups[key] ?? 0, b.groups[key] ?? 0])
    .filter(([, x, y]) => x !== y)
    .sort((p, q) => Math.abs(q[2] - q[1]) - Math.abs(p[2] - p[1]));
}
