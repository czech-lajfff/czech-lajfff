import { t } from '../i18n';
import { gpsStyle, METRO_KEYS, transitStyle, type AccessiblePalette } from './a11yPalette';

export function accessibleLegend(palette: AccessiblePalette, mission: boolean): string {
  const sample = (label: string, { color, dash }: ReturnType<typeof gpsStyle>) =>
    `<span class="map-sample"><svg class="map-line-key" aria-hidden="true" width="32" height="8" viewBox="0 0 32 8"><path d="M0 4H32" fill="none" stroke="${color}" stroke-width="3" stroke-dasharray="${dash.length ? dash.join(' ') : 'none'}"/></svg>${label}</span>`;
  return `${t('map.metro')} ${METRO_KEYS.map(key => sample(key, transitStyle(palette, 'metro', key))).join(' ')}
    · ${sample(t('map.gps'), gpsStyle(palette, mission))}`;
}
