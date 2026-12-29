// Přihláška podrobných památek do úrovně Ultra (docs/ULTRA-PAMATKY.md). Modely, textury i sochy se stáhnou až v ní.
import { ultraMode } from '../../../render/ultraMode';
import { surfaceUniforms } from '../../surfaceWeather';
import type { FieldContext, LandmarkField } from './landmarkField';

export interface UltraLandmarks { update(dt: number): void; /** probíhá prolnutí */ readonly fading: boolean; /** památky v dosahu se ještě staví (snímky a testy) */ readonly pending: boolean; readonly waiting: string[]; readonly stats: Record<string, number> }

export function registerUltraLandmarks(ctx: FieldContext): UltraLandmarks {
  let live: LandmarkField | null = null;
  ultraMode.register<LandmarkField>({
    name: 'památky', part: 'landmarks',
    load: async () => (await import('./landmarkField')).LandmarkField.load(ctx),
    apply: (field) => { live = field; surfaceUniforms.uSnowSteep.value = 0.8; field.install(); },
    remove: (field) => { live = null; surfaceUniforms.uSnowSteep.value = 0; field.uninstall(); },
    unload: (field) => { live = null; surfaceUniforms.uSnowSteep.value = 0; field.dispose(); },
  });
  return { update: (dt) => live?.update(dt), get fading() { return live?.fading ?? false; }, get pending() { return ultraMode.has('landmarks') && (live?.pending ?? true); }, get waiting() { return live?.waiting ?? ['data']; }, get stats() { return live?.stats ?? {}; } };
}
