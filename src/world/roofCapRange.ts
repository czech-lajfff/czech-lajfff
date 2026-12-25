/** Vodorovné horní plochy jsou jednostranné: při pohledu zdola je GPU stejně
 * zahodí. Ve workeru je dáme před stěny, od nejvyšší, aby při kreslení
 * stačilo posunout začátek indexu. Konec rozsahu (římsy) zůstává na místě. */
export interface CapRange { start: number; end: number; y: number }
export function packRoofCaps(index: Uint32Array | Uint16Array, caps: CapRange[]) {
  const packed = index.slice();
  let end = 0, old = 0;
  const levels: { y: number; end: number }[] = [];
  for (const c of [...caps].sort((a,b) => b.y-a.y)) {
    packed.set(index.subarray(c.start,c.end),end);
    end += c.end-c.start;
    levels.push({ y: c.y, end });
  }
  for (const c of caps) {
    packed.set(index.subarray(old,c.start),end);
    end += c.start-old;
    old = c.end;
  }
  packed.set(index.subarray(old),end);
  return { packed, levels };
}

export function hiddenCapEnd(levels: { y: number; end: number }[], eye: number) {
  let lo = 0, hi = levels.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (eye < levels[m].y - 0.01) lo = m + 1; else hi = m;
  }
  return lo ? levels[lo-1].end : 0;
}
