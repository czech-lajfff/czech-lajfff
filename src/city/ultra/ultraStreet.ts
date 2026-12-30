// Přihláška podrobného mobiliáře, značek a lamp do úrovně Ultra (docs/ULTRA.md); modely se stáhnou a staví až v ní.
import type { Object3D, Scene } from 'three';
import { loadLate } from '../../core/loadLate';
import { ultraMode } from '../../render/ultraMode';
import type { StreetFurniture } from '../StreetFurniture';
import type { StreetLamps } from '../StreetLamps';
import type { StreetDetail } from './streetDetail';

export function registerUltraStreet(scene: Scene, furniture: StreetFurniture, lamps: StreetLamps, prepare: (o: Object3D) => Promise<unknown>): void {
  ultraMode.register<StreetDetail>({
    name: 'mobiliář ulic', part: 'street',
    load: async () => (await import('./streetDetail')).createStreetDetail(scene, furniture, lamps, prepare),
    apply: (d) => d.install(),
    remove: (d) => d.uninstall(),
    unload: () => { void loadLate(() => import('./ultraTextures')).then((m) => m.releaseUltraTextures()).catch((error: unknown) => { console.warn('Ultra: textury ulice se nepodařilo uvolnit.', error); }); },
  });
}
