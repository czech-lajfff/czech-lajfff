// Bloky LOD mají pozice jako Int16 po 1/32 m od středu zakódovaného ve `w` (packLodPositions), shader je
// dekóduje. Sondy čtou metry přes tyto dvě funkce; dlaždice LOD0 (floaty) projdou beze změny. Běží ve stránce.
export function defineLodReaders() {
  window.iprLodView = p => {
    if (p.itemSize !== 4 || !(p.array instanceof Int16Array)) return p;
    const code = i => p.getW(i) + 32768;
    return {
      count: p.count, itemSize: 3,
      getX: i => (Math.floor(code(i) / 256) - 128) * 256 + p.getX(i) / 32,
      getY: i => p.getY(i) / 32,
      getZ: i => (code(i) % 256 - 128) * 256 + p.getZ(i) / 32,
    };
  };
  window.iprLodSlice = (p, start, count) => {
    const v = window.iprLodView(p), out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) out.set([v.getX(start + i), v.getY(start + i), v.getZ(start + i)], 3 * i);
    return out;
  };
}

// LOD1 z IPR zůstává ve slotu dávky (rezerva podle dlaždice, revize 981).
// Sondy čtou skutečný blok, včetně průběžné viditelnosti při prolnutí.
export async function installIprLodProbe(page) {
  await page.addInitScript(defineLodReaders);
  await page.addInitScript(() => {
    window.iprLodBlock = key => {
      const b = window.game.buildings;
      if (b.lodGroup.children.some(o => o.name.startsWith('lod-blocks:1:'))) throw new Error('Samostatná LOD1 mimo dávku');
      const entry = b.lodTiles.find(t => t.key === key);
      const batch = b.lod[0], instance = entry.ids[0], id = batch.getGeometryIdAt(instance);
      return {
        entry, id, range: batch.getGeometryRangeAt(id), mesh: batch,
        get visible() { return batch.getVisibleAt(instance); },
        set visible(value) { batch.setVisibleAt(instance, value); },
      };
    };
  });
}
