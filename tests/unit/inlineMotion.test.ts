import { describe, expect, it } from 'vitest';
import { inlineDrive, inlineWeatherSafe, onTrojaInlineTrail, TROJA_INLINE_WAYS } from '../../src/sports/inlineMotion';

const road = (id: number, t: string, p = [0, 0, 10, 0], w = 2.2) => ({ id, t, p: new Float32Array(p), w });
const dry = { temp: 12, rain: 0, snow: 0, wet: 0, snowCover: 0 };

describe('in-line stezka v Troji', () => {
  it('povolí jen blízké úseky vybraných OSM cest vhodného druhu', () => {
    const mapped = road(989856211, 'path');
    expect(TROJA_INLINE_WAYS.has(mapped.id)).toBe(true);
    expect(onTrojaInlineTrail(5, 1, [mapped])).toBe(true);
    expect(onTrojaInlineTrail(5, 2, [mapped])).toBe(false);
    expect(onTrojaInlineTrail(5, 0, [road(12, 'path')])).toBe(false);
    expect(onTrojaInlineTrail(5, 0, [road(mapped.id, 'steps')])).toBe(false);
  });

  it('odmítne mokrý, zasněžený nebo namrzající povrch', () => {
    expect(inlineWeatherSafe(dry)).toBe(true);
    expect(inlineWeatherSafe({ ...dry, temp: 2 })).toBe(false);
    expect(inlineWeatherSafe({ ...dry, rain: 0.05 })).toBe(false);
    expect(inlineWeatherSafe({ ...dry, wet: 0.2 })).toBe(false);
    expect(inlineWeatherSafe({ ...dry, snow: 0.05 })).toBe(false);
    expect(inlineWeatherSafe({ ...dry, snowCover: 0.03 })).toBe(false);
  });

  it('má pomalejší jízdu vzad, rychlejší odraz vpřed a plynulou brzdu', () => {
    expect(inlineDrive(1, false, false, true)).toEqual({ speed: 4.8, response: 1.25 });
    expect(inlineDrive(1, true, false, true)).toEqual({ speed: 6.2, response: 1.25 });
    expect(inlineDrive(-1, false, false, true)).toEqual({ speed: 2.4, response: 1.25 });
    expect(inlineDrive(0, false, true, false)).toEqual({ speed: 0, response: 2.4 });
    expect(inlineDrive(0, false, false, false)).toEqual({ speed: 0, response: 0.42 });
  });
});
