// LOD1 z IPR zůstává ve slotu dávky (rezerva podle dlaždice, revize 981).
// Sondy čtou skutečný blok, včetně průběžné viditelnosti při prolnutí.
export function installIprLodProbe(page) {
  return page.addInitScript(() => {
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
