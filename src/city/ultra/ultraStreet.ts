// Přihláška podrobného mobiliáře, značek a lamp do úrovně Ultra (docs/ULTRA.md); modely se stáhnou a staví až v ní.
import type { Scene } from 'three';
import { ultraMode } from '../../render/ultraMode';
import type { StreetFurniture } from '../StreetFurniture';
import type { StreetLamps } from '../StreetLamps';
import type { StreetDetail } from './streetDetail';

export function registerUltraStreet(scene: Scene, furniture: StreetFurniture, lamps: StreetLamps): void {
  ultraMode.register<StreetDetail>({
    name: 'mobiliář ulic', part: 'street',
    load: async () => (await import('./streetDetail')).createStreetDetail(scene, furniture, lamps),
    apply: (d) => d.install(),
    remove: (d) => d.uninstall(),
  });
}
