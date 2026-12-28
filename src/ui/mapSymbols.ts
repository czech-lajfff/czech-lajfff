import type { AccessiblePalette } from './a11yPalette';

// Světlé výplně s jedním tmavým inkoustem: obrys zůstane čitelný i na světlé ulici.
export const MAP = { ink: '#141923', place: '#ffe099', taken: '#91dafa', stop: '#ffffff', goal: '#f5bcff' } as const;
export const STOP_SIGN: Record<string, string> = { tram: 'T', bus: 'B', trolleybus: 'Tb', ferry: '≈', funicular: '↗', rail: 'S', metro: 'M' };

type MapShape = 'square' | 'disc' | 'diamond';

export function targetMarker(palette: AccessiblePalette | null, mission: boolean): { fill: string; sign: string; shape: MapShape } {
  return mission
    ? { fill: palette?.mission ?? MAP.goal, sign: '!', shape: palette ? 'square' : 'diamond' }
    : { fill: palette?.goal ?? MAP.goal, sign: '', shape: 'diamond' };
}

/** Průčelí se sloupy; písmeno M patří metru. Znak z písma by se na různých systémech lišil. */
export const MUSEUM = 'museum';
function museum(g: CanvasRenderingContext2D, r: number, ink: string): void {
  g.fillStyle = ink;
  g.beginPath(); g.moveTo(-.66 * r, -.2 * r); g.lineTo(0, -.7 * r); g.lineTo(.66 * r, -.2 * r); g.closePath(); g.fill();
  for (const x of [-.5, -.1, .3]) g.fillRect(x * r, -.1 * r, .2 * r, .45 * r);
  g.fillRect(-.62 * r, .42 * r, 1.24 * r, .18 * r);
}

const SPRITE_LIMIT = 128;
type MarkerSprite = { canvas: HTMLCanvasElement; half: number };
const markerSprites = new Map<string, MarkerSprite>();

function drawMarkerVector(g: CanvasRenderingContext2D, r: number, fill: string,
  sign: string, shape: MapShape, ink: string): void {
  g.fillStyle = fill; g.strokeStyle = ink; g.lineWidth = 2;
  g.beginPath();
  if (shape === 'square') g.rect(-r, -r, 2 * r, 2 * r);
  else if (shape === 'diamond') { g.moveTo(0, -r); g.lineTo(r, 0); g.lineTo(0, r); g.lineTo(-r, 0); g.closePath(); }
  else g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill(); g.stroke();
  if (sign === MUSEUM) museum(g, r, ink);
  else if (sign) {
    g.fillStyle = ink; g.font = `bold ${Math.round(r * 1.5)}px system-ui`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sign, 0, 0, 2 * r - 1);
  }
}

function getMarkerSprite(r: number, fill: string, sign: string, shape: MapShape, ink: string, scale: number): MarkerSprite | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const key = `${r}|${fill}|${sign}|${shape}|${ink}|${scale}`;
  const cached = markerSprites.get(key);
  if (cached) return cached;
  const half = Math.ceil(r + 2);
  const px = Math.ceil(half * 2 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = px; canvas.height = px;
  const sg = canvas.getContext('2d');
  if (!sg) return null;
  sg.setTransform(scale, 0, 0, scale, half * scale, half * scale);
  drawMarkerVector(sg, r, fill, sign, shape, ink);
  if (markerSprites.size >= SPRITE_LIMIT) markerSprites.clear();
  const sprite: MarkerSprite = { canvas, half };
  markerSprites.set(key, sprite);
  return sprite;
}

export function marker(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string,
  sign: string, shape: MapShape, ink: string, rotation = 0, dpr?: number): void {
  const tf = dpr === undefined && typeof g.getTransform === 'function' ? g.getTransform() : undefined;
  const rawScale = dpr ?? (tf ? Math.hypot(tf.a, tf.b) : 0);
  const scale = rawScale > 0 ? Math.min(3, Math.max(2, Math.ceil(rawScale * 2) / 2)) : 0;
  const sprite = scale > 0 ? getMarkerSprite(r, fill, sign, shape, ink, scale) : null;
  if (sprite) {
    const size = sprite.half * 2;
    if (rotation) {
      g.save();
      g.translate(x, y); g.rotate(rotation);
      g.drawImage(sprite.canvas, -sprite.half, -sprite.half, size, size);
      g.restore();
    } else {
      g.drawImage(sprite.canvas, x - sprite.half, y - sprite.half, size, size);
    }
    return;
  }
  g.save();
  g.translate(x, y); g.rotate(rotation);
  drawMarkerVector(g, r, fill, sign, shape, ink);
  g.restore();
}

/** Znaky míst podle druhu z katalogu památek. */
export const KIND_ICON: Record<string, string> = { landmark: '★', viewpoint: '▲', museum: MUSEUM, church: '✝', park: '♣', activity: '●', transport: 'T' };

/** Hráč na velké mapě: šipka po směru `heading`. */
export function playerArrow(g: CanvasRenderingContext2D, x: number, y: number, heading: number, ink: string): void {
  g.save();
  g.translate(x, y); g.rotate(-heading);
  g.fillStyle = '#fff'; g.strokeStyle = ink; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 11); g.lineTo(7, -7); g.lineTo(0, -3); g.lineTo(-7, -7); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

/** Vzdálenost písmene severu od středu minimapy: u okraje, a když tam leží značka nebo šipka cíle, blíž ke středu. Souřadnice jsou od středu, sever míří k −y. */
export function northDistance(size: number, marks: { x: number; y: number; r: number }[]): number {
  const edge = size / 2 - 12;
  for (let d = edge; d > edge - 48; d -= 4) if (marks.every(m => Math.hypot(m.x, m.y + d) >= m.r + NORTH_R)) return d;
  return edge;
}
/** poloměr místa pro písmeno severu */
export const NORTH_R = 8;

export function outlineLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string): void {
  g.save();
  if (ink !== MAP.ink) g.lineJoin = 'round';
  g.strokeStyle = ink; g.lineWidth = ink === MAP.ink ? 3 : 3.5;
  g.strokeText(text, x, y);
  g.fillStyle = '#fff'; g.fillText(text, x, y);
  g.restore();
}
