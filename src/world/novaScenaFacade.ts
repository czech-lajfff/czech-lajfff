import type { ModernFacadeProfile } from './modernFacadeProfile';
import { nightOnly } from './nightVariant';

// Hlavní obrys a předsazené díly v hotových herních dlaždicích. Podpěry ani sousedé sem nepatří.
export const NOVA_SCENA_IDS = [
  542222046,
  1191761312, 1191761313, 1191761314, 1191761315, 1191761316, 1191761317,
  1191761318, 1191761319, 1191761320, 1191761321, 1191761322, 1191761323,
] as const;

export const NOVA_SCENA_FACADE = {
  code: 5,
  color: '#555b5d',
  surface: `
    // Světová výška drží pásy ve stejné úrovni i u dílů s různou patou.
    // Matný obklad bez rastru tabulek, otvorů a rozsvícených oken.
    float h = cameraPosition.y - dot(viewMatrix[1].xyz, vViewPosition);
    float course = h / 1.65;
    float phase = fract(course);
    float aa = clamp(fwidth(course) * 0.6, 0.001, 0.25);
    float seam = 1.0 - smoothstep(0.048 - aa, 0.048 + aa, min(phase, 1.0 - phase));
    float ledge = smoothstep(0.06 - aa, 0.06 + aa, phase)
                * (1.0 - smoothstep(0.21 - aa, 0.21 + aa, phase));
    diffuseColor.rgb *= 1.0 + 0.21 * ledge - 0.33 * seam * (1.0 - smoothstep(0.04, 0.25, aa));
#ifdef USE_ENVMAP
    // Ultra v noci: obklad obecně nasvícený od vchodů pod pláštěm, s výškou světlo slábne (zem je 8–9 m nad nulou). Bez oken a bez tvárnic.
    ${nightOnly('lit = (0.05 + 0.2 * ledge + 0.12 * seam) * (1.0 - smoothstep(9.0, 17.5, h));')}
#endif
  `,
} as const satisfies ModernFacadeProfile;
