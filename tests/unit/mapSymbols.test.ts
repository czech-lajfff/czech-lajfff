import { describe, expect, it } from 'vitest';
import { accessiblePalette } from '../../src/ui/a11yPalette';
import { MAP, NORTH_R, northDistance, outlineLabel, STOP_SIGN, targetMarker } from '../../src/ui/mapSymbols';

// Matice Machado, Oliveira a Fernandes (2009), plná závažnost v lineárním RGB.
const vision = {
  běžné: [[1,0,0],[0,1,0],[0,0,1]],
  protanopie: [[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]],
  deuteranopie: [[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.011820,.042940,.968881]],
  tritanopie: [[1.255528,-.076749,-.178779],[-.078411,.930809,.147602],[.004733,.691367,.303900]],
};
function luminance(hex: string, matrix: number[][]): number {
  const rgb = hex.slice(1).match(/../g)!.map(h => parseInt(h, 16) / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  const [r,g,b] = matrix.map(row => Math.max(0, Math.min(1, row.reduce((sum, w, i) => sum + w * rgb[i], 0))));
  return .2126*r + .7152*g + .0722*b;
}
describe('značky mapy', () => {
  it('bez palety zachová kosočtverce a s paletou odliší misi i tvarem', () => {
    expect(targetMarker(null, false)).toEqual({ fill: MAP.goal, sign: '', shape: 'diamond' });
    expect(targetMarker(null, true)).toEqual({ fill: MAP.goal, sign: '!', shape: 'diamond' });
    const palette = accessiblePalette('deuteranopia', false)!;
    expect(targetMarker(palette, false)).toEqual({ fill: palette.goal, sign: '', shape: 'diamond' });
    expect(targetMarker(palette, true)).toEqual({ fill: palette.mission, sign: '!', shape: 'square' });
  });
  it('linearizuje sRGB před výpočtem jasu', () => {
    expect(luminance('#808080', vision.běžné)).toBeCloseTo(.21586, 4);
    expect(luminance('#ff0000', vision.protanopie)).toBeCloseTo(.1142, 3);
  });
  for (const [name, matrix] of Object.entries(vision)) it('písmo a obrys proti výplni: ' + name, () => {
    for (const fill of [MAP.place, MAP.taken, MAP.stop, MAP.goal]) {
      expect((luminance(fill, matrix) + .05) / (luminance(MAP.ink, matrix) + .05)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('druhy zastávek mají různé znaky i bez barvy', () => {
    expect(new Set(Object.values(STOP_SIGN)).size).toBe(7);
  });
});

function fakeCanvas() {
  const calls: { m: string; args: unknown[]; lineWidth?: number; lineJoin?: string; strokeStyle?: string; fillStyle?: string }[] = [];
  const g = {
    calls, lineJoin: undefined as string | undefined, lineWidth: 0, strokeStyle: '', fillStyle: '',
    save() { calls.push({ m: 'save', args: [] }); },
    restore() { calls.push({ m: 'restore', args: [] }); },
    strokeText(text: string, x: number, y: number) {
      calls.push({ m: 'strokeText', args: [text, x, y], lineWidth: g.lineWidth, lineJoin: g.lineJoin, strokeStyle: g.strokeStyle });
    },
    fillText(text: string, x: number, y: number) {
      calls.push({ m: 'fillText', args: [text, x, y], fillStyle: g.fillStyle });
    },
  };
  return { g, calls, ctx: g as unknown as CanvasRenderingContext2D };
}

describe('outlineLabel', () => {
  it('s výchozím inkoustem kreslí obrys šířky 3 bez zaoblených spojů', () => {
    const { g, calls, ctx } = fakeCanvas();
    outlineLabel(ctx, 'Praha', 10, 20, MAP.ink);
    const stroke = calls.find(c => c.m === 'strokeText')!;
    expect(stroke.lineWidth).toBe(3);
    expect(stroke.lineJoin).toBeUndefined();
    expect(stroke.strokeStyle).toBe(MAP.ink);
    expect(g.lineJoin).toBeUndefined();
  });

  it('s vlastním inkoustem zaoblí spoje a rozšíří obrys na 3,5', () => {
    const { calls, ctx } = fakeCanvas();
    outlineLabel(ctx, 'Praha', 10, 20, '#ff0000');
    const stroke = calls.find(c => c.m === 'strokeText')!;
    expect(stroke.lineWidth).toBe(3.5);
    expect(stroke.lineJoin).toBe('round');
    expect(stroke.strokeStyle).toBe('#ff0000');
  });

  it('nejprve obtáhne text inkoustem a potom vyplní bílou na stejné pozici', () => {
    const { calls, ctx } = fakeCanvas();
    outlineLabel(ctx, 'Národní', -5, 7, MAP.ink);
    expect(calls.map(c => c.m)).toEqual(['save', 'strokeText', 'fillText', 'restore']);
    expect(calls[1].args).toEqual(['Národní', -5, 7]);
    expect(calls[2].args).toEqual(['Národní', -5, 7]);
    expect(calls[2].fillStyle).toBe('#fff');
  });

  it('stav plátna ukládá a obnovuje právě jednou na začátku a na konci', () => {
    const { calls, ctx } = fakeCanvas();
    outlineLabel(ctx, 'X', 0, 0, '#00ff00');
    expect(calls.filter(c => c.m === 'save')).toHaveLength(1);
    expect(calls.filter(c => c.m === 'restore')).toHaveLength(1);
    expect(calls[0].m).toBe('save');
    expect(calls[calls.length - 1].m).toBe('restore');
  });

  it('i prázdný text projde oběma průchody kreslení', () => {
    const { calls, ctx } = fakeCanvas();
    outlineLabel(ctx, '', 1, 2, MAP.ink);
    expect(calls.map(c => c.m)).toEqual(['save', 'strokeText', 'fillText', 'restore']);
    expect(calls[1].args).toEqual(['', 1, 2]);
  });
});

describe('sever na minimapě', () => {
  it('stojí u okraje a cíli ležícímu na severu ustoupí ke středu', () => {
    expect(northDistance(116, [])).toBe(46);
    expect(northDistance(116, [{ x: 40, y: 0, r: 8 }])).toBe(46);
    const marks = [{ x: 0, y: -48, r: 7 }, { x: 0, y: -34, r: 8 }], d = northDistance(116, marks);
    expect(d).toBeLessThan(46);
    for (const m of marks) expect(Math.hypot(m.x, m.y + d)).toBeGreaterThanOrEqual(m.r + NORTH_R);
  });
});
