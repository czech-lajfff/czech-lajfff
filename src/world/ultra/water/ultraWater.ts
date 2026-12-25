// Přihláška vody do úrovně Ultra (docs/ULTRA.md). Podrobná hladina se stáhne, spočítá a přeloží až v ní; mimo Ultra
// zůstává materiál z createWater. Geometrie, hladiny a uniformy (vítr, brázdy, čas) jsou v obou úrovních tytéž.
import type { IUniform, Mesh, Object3D } from 'three';
import { ultraMode } from '../../../render/ultraMode';
import type { StreetLamps } from '../../../city/StreetLamps';
import type { Bridges } from '../../Bridges';
import type { Sky } from '../../Environment';
import type { Terrain } from '../../Terrain';
import type { UltraRiver } from './UltraRiver';

export interface UltraWaterContext {
  water: { mesh: Mesh; uniforms: Record<string, IUniform> };
  terrain: Terrain;
  bridges: Bridges;
  sky: Sky;
  lamps: StreetLamps;
  /** síla deště 0–1 */
  rain: () => number;
  /** co se v hladině nezrcadlí (déšť a sníh kolem kamery) */
  hidden: Object3D[];
}

/** `prepare` přeloží shadery předem, aby výměna za hry neškubla */
export function registerUltraWater(ctx: UltraWaterContext, prepare: (o: Object3D) => Promise<unknown>): () => void {
  let on = false;
  return ultraMode.register<UltraRiver>({
    name: 'Vltava', part: 'water',
    load: async () => new (await import('./UltraRiver')).UltraRiver(ctx),
    apply: (river) => {
      on = true;
      void prepare(river.sample).catch(() => {}).then(() => { if (on) river.install(); });
    },
    remove: (river) => { on = false; river.uninstall(); },
  });
}
