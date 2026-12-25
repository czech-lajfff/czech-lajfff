import type { Settings } from '../settings/Settings';
import { accessiblePalette, UI_CONTRAST_INK, UI_INK, UI_MUTED, UI_TEXT } from './a11yPalette';
import './a11yColors.css';

export function applyAccessibleColors(settings: Pick<Settings, 'colorVision' | 'highContrast'>): void {
  const { colorVision, highContrast } = settings;
  const body = document.body;
  body.classList.toggle('accessible-colors', colorVision !== 'off' || highContrast);
  body.classList.toggle('high-contrast-ui', highContrast);
  body.dataset.colorVision = colorVision;
  const palette = accessiblePalette(colorVision, highContrast);
  const vars = {
    ink: highContrast ? UI_CONTRAST_INK : UI_INK,
    text: UI_TEXT, muted: highContrast ? UI_TEXT : UI_MUTED,
    goal: palette?.goal, mission: palette?.mission, done: palette?.done,
  };
  for (const [key, value] of Object.entries(vars)) {
    if (palette && value) body.style.setProperty('--a11y-' + key, value);
    else body.style.removeProperty('--a11y-' + key);
  }
}
