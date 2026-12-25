import { describe, expect, it } from 'vitest';
import { WEATHER_ICON } from '../city/weatherModel';
import { ICON_NAMES, iconFor, iconParts, iconSvg } from './icons';

describe('ikony rozhraní', () => {
  it('každá ikona má jen platné příkazy cesty a drží se mřížky', () => {
    for (const name of ICON_NAMES) {
      const d = /d="([^"]+)"/.exec(iconSvg(name))![1];
      expect(d, name).toMatch(/^M[MmLlHhVvAaCcSsZz\d\s.,-]+$/);
      expect(d, name).not.toMatch(/undefined|NaN/);
    }
  });
  it('emoji nahradí ikonou a zachová zbytek textu', () => {
    expect(iconParts('📷 Vyfoť orloj')).toEqual([{ text: '📷', icon: 'camera' }, { text: ' Vyfoť orloj', icon: null }]);
    expect(iconParts('Mapa 🗺️')).toEqual([{ text: 'Mapa ', icon: null }, { text: '🗺️', icon: 'map' }]);
  });
  it('typografické značky a © nechá, neznámý barevný znak vynechá', () => {
    expect(iconParts('✓ ◆ ★ ↗ © 2026')).toEqual([{ text: '✓ ◆ ★ ↗ © 2026', icon: null }]);
    expect(iconParts('Kontrola v pořádku. 👍')).toEqual([{ text: 'Kontrola v pořádku. ', icon: null }]);
  });
  it('zná všechny ikony počasí', () => {
    for (const icon of [...Object.values(WEATHER_ICON), '🌙']) expect(iconFor(icon), icon).not.toBeNull();
  });
});
