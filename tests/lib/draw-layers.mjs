// Počty po vrstvách právě vykresleného snímku, včetně stínu. Běží uvnitř stránky.
export function installDrawLayers() {
  const g = window.game, r = g.renderer;
  const labels = new Map(), label = o => o.name || labels.get(o) || o.type;
  for (const [system, sys] of Object.entries(g)) {
    if (!sys || typeof sys !== 'object') continue;
    if (sys.isObject3D && sys.parent === g.scene) labels.set(sys, system);
    for (const [key, obj] of Object.entries(sys)) {
      if (obj?.isObject3D && obj.parent === g.scene && !labels.has(obj)) labels.set(obj, system + '.' + key);
    }
  }
  let layers = null, shadow = false;
  const render = r.render.bind(r), sm = r.shadowMap, renderShadow = sm.render.bind(sm);
  r.render = (scene, camera) => {
    if (scene !== g.scene) return render(scene, camera);
    layers = Object.create(null);
    try { return render(scene, camera); }
    finally { window.__drawLayers = layers; layers = null; }
  };
  sm.render = (...args) => {
    shadow = true;
    try { return renderShadow(...args); } finally { shadow = false; }
  };
  const direct = r.renderBufferDirect.bind(r);
  r.renderBufferDirect = (camera, scene, geo, mat, obj, group) => {
    if (!layers) return direct(camera, scene, geo, mat, obj, group);
    const info = r.info.render, calls = info.calls, tris = info.triangles;
    direct(camera, scene, geo, mat, obj, group);
    let top = obj;
    while (top.parent && top.parent !== g.scene) top = top.parent;
    const k = label(top) + (shadow ? ' [stín]' : '');
    const row = layers[k] ??= [0, 0];
    row[0] += info.calls - calls;
    row[1] += info.triangles - tris;
  };
}
