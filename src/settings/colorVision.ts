// Uložená volba palety 2D rozhraní (nejde o filtr scény ani o simulaci vady).
export const COLOR_VISION_MODES = ['off', 'protanopia', 'deuteranopia', 'tritanopia'] as const;
export type ColorVision = (typeof COLOR_VISION_MODES)[number];

export function parseColorVision(value: unknown): ColorVision {
  return COLOR_VISION_MODES.find(mode => mode === value) ?? 'off';
}
