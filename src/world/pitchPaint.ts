import type { AreaRec, PitchRec } from '../data/types';
import { pitchLines } from './pitchLayout';

/** skutečná šířka čáry v metrech */
export const pitchLineWidth = (p: PitchRec): number => (p.sport === 'soccer' ? 0.12 : 0.05);
export const pitchInk = (p: PitchRec, surface: AreaRec['k']): string => (surface === 'pitch_sand' ? '#3d5683'
  : surface === 'pitch_rubber' && p.sport === 'basketball' ? '#f5dc8a'
  : '#f5f2e7');

export function paintPitch(g: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  p: PitchRec, surface: AreaRec['k'], x: number, z: number, sx: number, sz: number): void {
  const { lines, arcs } = pitchLines(p);
  g.save();
  g.translate(x, z);
  g.scale(sx, sz);
  g.rotate(-p.h);
  g.beginPath();
  for (const [x0, z0, x1, z1] of lines) { g.moveTo(x0, z0); g.lineTo(x1, z1); }
  for (const [x0, z0, rx, rz, start, end] of arcs) {
    g.moveTo(x0 + Math.cos(start) * rx, z0 + Math.sin(start) * rz);
    g.ellipse(x0, z0, rx, rz, 0, start, end);
  }
  // Rozlišení detailní textury je řádově metry na texel; tenké pásky by v mipmapách zmizely.
  // Zarovnání na světový rámec a min. 0,8 texelu místo další geometrie/překreslení v GPU.
  g.lineWidth = Math.max(pitchLineWidth(p), 0.8 / Math.min(sx, sz));
  g.lineCap = 'square';
  g.strokeStyle = pitchInk(p, surface);
  g.stroke();
  g.restore();
}
