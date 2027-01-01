// Přihláška podrobné zeleně do úrovně Ultra (docs/ULTRA.md). Modely a textury se stáhnou a postaví až v ní.
import type { Object3D } from 'three';
import { ultraMode } from '../../../render/ultraMode';
import type { UltraTrees, UltraTreesContext } from './UltraTrees';

/** `prepare` přeloží shadery předem, aby výměna za hry neškubla */
export function registerUltraGreen(ctx: UltraTreesContext, prepare: (o: Object3D) => Promise<unknown>): () => void {
  return ultraMode.register<UltraTrees>({
    name: 'stromy', part: 'trees',
    load: async () => new (await import('./UltraTrees')).UltraTrees(ctx).load(),
    apply: (trees, current) => prepare(trees.group).catch(() => {}).then(() => { if (current()) trees.install(); }),
    remove: (trees) => trees.uninstall(),
    unload: (trees) => trees.dispose(),
  });
}
