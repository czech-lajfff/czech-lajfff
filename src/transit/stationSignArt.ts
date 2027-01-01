import { TRANSIT_INK, TRANSIT_PAPER } from './routePalette';

export function paintStationPanel(g: CanvasRenderingContext2D, color: string,
  x: number, y: number, width: number, height: number, cut: number, edge: number): void {
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + width - cut, y); g.lineTo(x + width, y + cut);
  g.lineTo(x + width, y + height); g.lineTo(x, y + height); g.closePath();
  g.fillStyle = TRANSIT_PAPER; g.fill();
  g.fillStyle = color; g.fillRect(x, y, edge, height);
  g.fillStyle = TRANSIT_INK; g.textAlign = 'left'; g.textBaseline = 'middle';
}

export function paintStationText(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number): void {
  g.font = `700 ${size}px system-ui, sans-serif`;
  const measured = g.measureText(text).width;
  if (measured > width) g.font = `700 ${Math.floor(size * width / measured)}px system-ui, sans-serif`;
  g.fillText(text, x, y);
}

/** Společná jmenná buňka atlasů metra. Vnitřní souřadnice odpovídají fyzickému poměru desky 3,2 × 0,53 m. */
export function paintStationName(g: CanvasRenderingContext2D, name: string, color: string, width: number, height: number, frame = false): void {
  const localHeight = 2048 * 0.53 / 3.2;
  g.save();
  g.scale(width / 2048, height / localHeight);
  paintStationPanel(g, color, 0, 0, 2048, localHeight, 65, frame ? 106 : 53);
  if (frame) {
    // Oříznutí kreslí celý rám uvnitř buňky, včetně seříznutého rohu.
    g.save();
    g.clip();
    g.strokeStyle = TRANSIT_INK; g.lineWidth = 32; g.stroke();
    g.restore();
  }
  paintStationText(g, name, frame ? 150 : 114, localHeight / 2, 236, frame ? 1774 : 1810);
  g.restore();
}
