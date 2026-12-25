import { describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { accessibleLegend } from '../../src/ui/a11yMap';
import { accessiblePalette, type AccessiblePalette } from '../../src/ui/a11yPalette';

const palette: AccessiblePalette = accessiblePalette('protanopia', false)!;

describe('accessibleLegend', () => {
  it('linka metra A je plná v barvě cíle palety', () => {
    const html = accessibleLegend(palette, false);
    expect(html).toContain(`stroke="${palette.goal}" stroke-width="3" stroke-dasharray="none"`);
  });

  it('linky B a C metra jsou čárkované v barvách palety pro misi a hotové stanice', () => {
    const html = accessibleLegend(palette, false);
    expect(html).toContain(`stroke="${palette.mission}" stroke-width="3" stroke-dasharray="9 3"`);
    expect(html).toContain(`stroke="${palette.done}" stroke-width="3" stroke-dasharray="2 3"`);
  });

  it('GPS trasa mimo misi je čárkovaná 7 3 2 3 v barvě cíle', () => {
    const html = accessibleLegend(palette, false);
    const gps = html.slice(html.indexOf(t('map.gps')));
    expect(html).toContain(`stroke="${palette.goal}" stroke-width="3" stroke-dasharray="7 3 2 3"`);
    expect(gps).toContain(t('map.gps'));
  });

  it('GPS trasa mise používá barvu mise při stejném čárkování', () => {
    const html = accessibleLegend(palette, true);
    expect(html).toContain(`stroke="${palette.mission}" stroke-width="3" stroke-dasharray="7 3 2 3"`);
  });

  it('legenda obsahuje popisky metra a GPS a právě čtyři vzorky čar', () => {
    const html = accessibleLegend(palette, false);
    expect(html).toContain(t('map.metro'));
    expect(html.match(/map-sample/g)).toHaveLength(4);
    for (const key of ['A', 'B', 'C']) expect(html).toContain(`>${key}</span>`);
    expect(html).toContain('d="M0 4H32"');
  });
});
