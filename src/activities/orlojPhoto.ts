import { Vector3, type PerspectiveCamera } from 'three';
import type { PlacedLandmark } from '../world/Landmarks';
import { ORLOJ } from '../world/orlojModel';

type Point = { x: number; y: number };
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type Hint = 'left' | 'right' | 'up' | 'down' | 'covered' | 'back' | 'front';

// Rozdělení mnohoúhelníku přímkou. Na obou stranách zachová pořadí jeho vrcholů.
function split(poly: Point[], axis: 'x' | 'y', at: number): [Point[], Point[]] {
  const less: Point[] = [], more: Point[] = [];
  let a = poly[poly.length - 1];
  for (const b of poly) {
    if ((a[axis] < at) !== (b[axis] < at)) {
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      less.push(p); more.push(p);
    }
    (b[axis] < at ? less : more).push(b);
    a = b;
  }
  return [less, more];
}

/** Vnější díly se nepřekrývají ani v rozích karty. */
function cut(poly: Point[], rect: Rect) {
  const [left, a] = split(poly, 'x', rect.left);
  const [b, right] = split(a, 'x', rect.right);
  const [top, c] = split(b, 'y', rect.top);
  const [inside, bottom] = split(c, 'y', rect.bottom);
  return { inside, outside: [left, right, top, bottom].filter(p => p.length >= 3) };
}

function area(poly: Point[]): number {
  let sum = 0, prev = poly[poly.length - 1];
  for (const p of poly) { sum += prev.x * p.y - p.x * prev.y; prev = p; }
  return Math.abs(sum) / 2;
}

export function dialHint(center: Point, rim: Point[], frame: Rect, cards: Rect[]): Hint | null {
  if (center.x < frame.left) return 'left';
  if (center.x > frame.right) return 'right';
  if (center.y < frame.top) return 'up';
  if (center.y > frame.bottom) return 'down';
  const full = area(rim);
  const inside = cut(rim, frame).inside;
  if (!Number.isFinite(full) || full <= 0 || area(inside) < 0.6 * full) return 'back';
  let pieces = [inside];
  for (const card of cards) pieces = pieces.flatMap(p => cut(p, card).outside);
  return pieces.reduce((sum, p) => sum + area(p), 0) < 0.6 * full ? 'covered' : null;
}

export function orlojPhotoHint(camera: PerspectiveCamera, model: PlacedLandmark): Hint | null {
  const hud = document.getElementById('hud')!;
  const box = hud.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(hud, '::after').top) || 0;
  const frame = { left: box.left + inset, right: box.right - inset, top: box.top + inset, bottom: box.bottom - inset };
  const cards = [...document.querySelectorAll<HTMLElement>('#first-start, #hud-notify > *, #hud-now, #hud-vitals, #hud-money, #hud-mission, #hud-wanted, #minimap, #perf-prompt')]
    .filter(el => {
      if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const style = getComputedStyle(el);
      return style.visibility === 'visible' && style.opacity !== '0';
    })
    .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
  return projectedDialHint(camera, model, box, frame, cards);
}

/** Stejná rovina a obvod jako zlatý okraj horního ciferníku v orlojModel.dial. Jen při stisku spouště. */
export function projectedDialHint(camera: PerspectiveCamera, model: Pick<PlacedLandmark, 'site' | 'origin'>,
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, frame: Rect, cards: Rect[]): Hint | null {
  const { c: [x, z], a } = model.site;
  const cos = Math.cos(a), sin = Math.sin(a), face = ORLOJ.face + 0.08, radius = ORLOJ.rCap + 0.38;
  const eye = camera.getWorldPosition(new Vector3());
  if ((eye.z - z) * cos - (eye.x - x) * sin <= face) return 'front';
  const project = (u: number, v: number) => {
    const p = new Vector3(x + cos * u - sin * face, model.origin + ORLOJ.dialY + v, z + sin * u + cos * face).project(camera);
    return { x: box.left + (1 + p.x) * box.width / 2, y: box.top + (1 - p.y) * box.height / 2, z: p.z };
  };
  const center = project(0, 0);
  // Ciferník za zády: promítnutí by ho zrcadlilo, poradí se, kam se otočit.
  const aside = new Vector3(x - sin * face, model.origin + ORLOJ.dialY, z + cos * face).applyMatrix4(camera.matrixWorldInverse);
  if (aside.z >= 0) return aside.x < 0 ? 'left' : 'right';
  const rim = Array.from({ length: 48 }, (_, i) => {
    const angle = 2 * Math.PI * i / 48;
    return project(radius * Math.cos(angle), radius * Math.sin(angle));
  });
  if (rim.some(p => p.z < -1 || p.z > 1)) return 'back';
  return dialHint(center, rim, frame, cards);
}
