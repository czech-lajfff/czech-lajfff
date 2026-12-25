import { describe, expect, it } from 'vitest';
import { COLOR_VISION_MODES, type ColorVision } from '../../src/settings/colorVision';
import { defaultSettings, loadSettings, migrateSettings, saveSettings } from '../../src/settings/Settings';
import {
  accessiblePalette, gpsStyle, METRO_KEYS, transitDash, transitStyle, UI_CONTRAST_INK, UI_INK, UI_MUTED, UI_TEXT,
} from '../../src/ui/a11yPalette';

const linear = (hex: string) => [1, 3, 5].map(i => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
});

// Machado, Oliveira a Fernandes (2009), matice pro závažnost 1,0 v lineárním RGB.
// https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html
const matrices: Record<Exclude<ColorVision, 'off'>, number[][]> = {
  protanopia: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]],
  deuteranopia: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.011820, .042940, .968881]],
  tritanopia: [[1.255528, -.076749, -.178779], [-.078411, .930809, .147602], [.004733, .691367, .303900]],
};
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const simulate = (mode: ColorVision, hex: string) => {
  const rgb = linear(hex);
  return mode === 'off' ? rgb : matrices[mode].map(row => Math.max(0, Math.min(1, dot(row, rgb))));
};
const lum = (rgb: number[]) => dot(rgb, [.2126, .7152, .0722]);
const contrast = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);

// Oklab: eukleidovská vzdálenost je zde regresní práh palety, ne požadavek WCAG.
function lab(rgb: number[]): number[] {
  const lms = [[.41222147, .53633254, .05144599], [.21190350, .68069955, .10739696],
    [.08830246, .28171884, .62997870]].map(row => Math.cbrt(dot(row, rgb)));
  return [[.21045426, .79361779, -.00407205], [1.97799850, -2.42859221, .45059371],
    [.02590404, .78277177, -.80867577]].map(row => dot(row, lms));
}

describe('barvy a kontrast 2D rozhraní', () => {
  it('výchozí a neplatné hodnoty jsou vypnuté', () => {
    expect(defaultSettings()).toMatchObject({ colorVision: 'off', highContrast: false });
    expect(migrateSettings({ v: 1, colorVision: 'sepia', highContrast: 'true' })).toMatchObject({ colorVision: 'off', highContrast: false });
    expect(accessiblePalette('off', false)).toBeNull();
  });
  it.each(COLOR_VISION_MODES)('%s: uloží volbu, kontrast textu ≥ 4,5 : 1', mode => {
    let json: string | null = null;
    const store = { getItem: () => json, setItem: (_: string, value: string) => { json = value; } };
    saveSettings(store, { ...defaultSettings(), colorVision: mode, highContrast: true });
    expect(loadSettings(store, 'low')).toMatchObject({ colorVision: mode, highContrast: true });

    const p = accessiblePalette(mode, true)!;
    for (const fg of [UI_TEXT, UI_MUTED, p.goal, p.mission, p.done]) {
      for (const bg of [UI_INK, UI_CONTRAST_INK]) {
        expect(contrast(linear(fg), linear(bg)), `${fg} / ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(simulate(mode, fg), simulate(mode, bg)), `simulace ${fg} / ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it.each(COLOR_VISION_MODES)('%s: kresba linky a inkoust značky mají kontrast alespoň 3 : 1', mode => {
    const p = accessiblePalette(mode, false) ?? accessiblePalette(mode, true)!;
    // Podklad po ztmavení 58 % inkoustem: po složení čistě bílé vznikne nejsvětlejší možná mapa.
    const lightest = '#74777b';
    const tram = transitStyle(p, 'tram', '').color;
    expect(contrast(simulate(mode, tram), simulate(mode, lightest))).toBeGreaterThanOrEqual(3);
    for (const fg of [p.goal, p.mission, p.done, UI_MUTED]) {
      expect(contrast(simulate(mode, UI_INK), simulate(mode, fg))).toBeGreaterThanOrEqual(3);
    }
  });
  it('výchozí mapa i legenda palety sdílejí vzory pro stejné linky', () => {
    const p = accessiblePalette('off', true)!;
    for (const key of METRO_KEYS) expect(transitStyle(p, 'metro', key).dash).toBe(transitDash('metro', key));
    for (const mode of ['rail', 'ferry', 'trolleybus', 'funicular'] as const) {
      expect(transitStyle(p, mode, '').dash).toBe(transitDash(mode, ''));
      expect(transitDash(mode, '')).not.toEqual([]);
    }
  });
  it.each(COLOR_VISION_MODES.slice(1))('%s: linky metra se liší v simulaci i vzorem', mode => {
    const p = accessiblePalette(mode, false)!;
    const lines = METRO_KEYS.map(key => transitStyle(p, 'metro', key));
    expect(new Set(lines.map(l => l.dash.join(','))).size).toBe(3);
    const colors = lines.map(l => lab(simulate(mode, l.color)));
    for (let i = 0; i < colors.length; i++) for (let j = 0; j < i; j++) {
      expect(Math.hypot(...colors[i].map((c, k) => c - colors[j][k])), `${METRO_KEYS[i]}/${METRO_KEYS[j]}`).toBeGreaterThan(.09);
    }
    expect(gpsStyle(p, false).dash).not.toEqual([]);
    expect(lines.map(l => l.dash)).not.toContainEqual(gpsStyle(p, false).dash);
  });
});
