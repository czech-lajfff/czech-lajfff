// Přihláška podrobné zeleně do úrovně Ultra (docs/ULTRA.md). Modely a textury se stáhnou a postaví až v ní.
import type { Object3D } from 'three';
import { ultraMode } from '../../../render/ultraMode';
import type { UltraTrees, UltraTreesContext } from './UltraTrees';

/** `prepare` přeloží shadery předem, aby výměna za hry neškubla */
export function registerUltraGreen(ctx: UltraTreesContext, prepare: (o: Object3D) => Promise<unknown>): () => void {
  let on = false;
  return ultraMode.register<UltraTrees>({
    name: 'stromy', part: 'trees',
    load: async () => new (await import('./UltraTrees')).UltraTrees(ctx).load(),
    apply: (trees) => { on = true; void prepare(trees.group).catch(() => {}).then(() => { if (on) trees.install(); }); },
    remove: (trees) => { on = false; trees.uninstall(); },
    unload: (trees) => { on = false; trees.dispose(); },
  });
}
