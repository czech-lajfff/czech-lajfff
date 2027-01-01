import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitRoute } from '../data/types';
import { routeColors, TRANSIT_PAPER } from './routePalette';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((a, b) => b - a);
  return (high + .05) / (low + .05);
}

const { routes } = JSON.parse(readFileSync(new URL('../../public/data/transit.json', import.meta.url), 'utf8')) as { routes: TransitRoute[] };

describe('vlastní barvy dopravy', () => {
  it('nepoužívá žádný přesný odstín z dat PID ani při shodě s jiným druhem dopravy', () => {
    const feed = new Set(routes.flatMap(route => [route.color, route.textColor]).map(color => color.toLowerCase()));
    for (const { mode, short } of routes) for (const theme of ['day', 'night'] as const) {
      const { color, text, outline } = routeColors(mode, short, theme);
      for (const displayed of [color, text, outline, TRANSIT_PAPER]) {
        if (displayed) expect(feed.has(displayed)).toBe(false);
      }
    }
  });

  it('zajišťuje kontrast textu pro všechny linky a tahy metra proti základnímu podkladu', () => {
    for (const theme of ['day', 'night'] as const) {
      for (const { mode, short } of routes) {
        const { color, text } = routeColors(mode, short, theme);
        expect(contrast(color, text)).toBeGreaterThanOrEqual(4.5);
      }
      const ground = theme === 'day' ? '#ece6db' : '#272c34';
      for (const line of ['A', 'B', 'C']) {
        const { color, outline } = routeColors('metro', line, theme);
        expect(contrast(outline ?? color, ground)).toBeGreaterThanOrEqual(4.5);
        if (outline) expect(contrast(outline, color)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
