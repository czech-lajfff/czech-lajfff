import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../../src/data/landmarks';
import { accessiblePalette } from '../../src/ui/a11yPalette';
import { legendHtml, legendKeys } from '../../src/ui/mapLegend';
import { KIND_ICON, MAP, MUSEUM, STOP_SIGN } from '../../src/ui/mapSymbols';

/** Zaznamená znaky a výplně nakreslené na plátno. */
function record() {
  const signs: string[] = [], fills: string[] = [];
  const g = new Proxy({ fillStyle: '' } as Record<string, unknown>, {
    get: (o, k) => k === 'fillText' ? (s: string) => signs.push(s) : k === 'fill' ? () => fills.push(String(o.fillStyle)) : o[k as string] ?? (() => {}),
  });
  return { g: g as unknown as CanvasRenderingContext2D, signs, fills };
}

describe('vysvětlivky mapy', () => {
  it('mají každý druh zastávky a památky, který mapa kreslí', () => {
    const { g, signs } = record();
    legendKeys(null, MAP.ink).forEach(key => key.draw(g));
    for (const sign of Object.values(STOP_SIGN)) expect(signs).toContain(sign);
    for (const { kind } of LANDMARKS) if (KIND_ICON[kind] !== MUSEUM) expect(signs).toContain(KIND_ICON[kind]);
  });
  it('písmeno M má jen metro, muzeum je nakreslené průčelí', () => {
    const { g, signs, fills } = record(), keys = legendKeys(null, MAP.ink);
    keys.forEach(key => key.draw(g));
    expect(signs.filter(s => s === STOP_SIGN.metro)).toHaveLength(1);
    fills.length = 0;
    keys.find(k => k.label === 'map.key.museum')!.draw(g);
    expect(fills).toEqual([MAP.place, MAP.ink]);
  });
  it('berou barvy cílů z palety pro barvoslepé', () => {
    const palette = accessiblePalette('protanopia', false)!, { g, fills } = record();
    legendKeys(palette, MAP.ink).forEach(key => key.draw(g));
    expect(fills).toEqual(expect.arrayContaining([palette.goal, palette.mission, palette.done]));
    expect(fills).not.toContain(MAP.goal);
  });
  it('značka je pro čtečky skrytá a popisek zůstane textem', () => {
    const keys = legendKeys(null, MAP.ink), html = legendHtml(keys);
    expect(html.match(/<li>/g)).toHaveLength(keys.length);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(keys.length);
  });
  it('kreslí přímo bez mezipaměti i při dostupném document a getTransform', () => {
    const prevDoc = globalThis.document;
    let drawImages = 0, transforms = 0;
    const signs: string[] = [], fills: string[] = [];
    const g = new Proxy({ fillStyle: '' } as Record<string, unknown>, {
      get: (o, k) => k === 'fillText' ? (s: string) => signs.push(s)
        : k === 'fill' ? () => fills.push(String(o.fillStyle))
        : k === 'drawImage' ? () => { drawImages++; }
        : k === 'getTransform' ? () => { transforms++; return { a: 3, b: 0 }; }
        : o[k as string] ?? (() => {}),
    }) as unknown as CanvasRenderingContext2D;
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) } as unknown as Document;
    try {
      legendKeys(null, MAP.ink).forEach(key => key.draw(g));
    } finally {
      globalThis.document = prevDoc;
    }
    expect(drawImages).toBe(0);
    expect(transforms).toBe(0);
    expect(signs).toContain(STOP_SIGN.metro);
    expect(fills).toContain(MAP.place);
  });
});
