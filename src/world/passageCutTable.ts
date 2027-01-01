import { BufferAttribute, DataTexture, FloatType, RGBAFormat, type BufferGeometry } from 'three';
import { PASSAGE_TABLE_WIDTH } from './passageShape';

interface Span { start: number; count: number }
const free: Span[] = [];
let end = 0;
const width = PASSAGE_TABLE_WIDTH;
export const passageCutTable = new DataTexture(new Float32Array(width * 4), width, 1, RGBAFormat, FloatType);
passageCutTable.needsUpdate = true;

function release(span: Span): void {
  free.push(span);
  free.sort((a, b) => a.start - b.start);
  for (let i = free.length - 1; i > 0; i--) {
    const prev = free[i - 1], current = free[i];
    if (prev.start + prev.count !== current.start) continue;
    prev.count += current.count;
    free.splice(i, 1);
  }
  const last = free.at(-1)!;
  if (last.start + last.count === end) {
    end = last.start;
    free.pop();
  }
}

/** Tabulku sdílejí všechny stavební dávky. Dlaždice uvolní rozsah při odstreamování. */
export function attachPassageCuts(geometry: BufferGeometry, ranges: Uint16Array, cuts: Float32Array): void {
  const count = cuts.length / 4;
  const slot = free.findIndex(span => span.count >= count);
  const start = slot >= 0 ? free[slot].start : end;
  if (slot < 0) end += count;
  else if (free[slot].count === count) free.splice(slot, 1);
  else {
    free[slot].start += count;
    free[slot].count -= count;
  }

  let { data, height } = passageCutTable.image as { data: Float32Array; height: number };
  if (end > width * height) {
    height = Math.max(height * 2, Math.ceil(end / width));
    const grown = new Float32Array(width * height * 4);
    grown.set(data);
    data = grown;
    // Rozměry úložiště WebGL se po prvním nahrání nemění. Uniformy drží stejnou instanci textury.
    passageCutTable.dispose();
    passageCutTable.image = { data, width, height };
  }
  data.set(cuts, start * 4);
  passageCutTable.needsUpdate = true;
  const offset = start + count > 65535 ? Float32Array.from(ranges) : ranges.slice();
  for (let i = 0; i < offset.length; i += 2) if (offset[i + 1]) offset[i] += start;
  geometry.setAttribute('aPassageFacade', new BufferAttribute(offset, 2));
  const dispose = () => {
    geometry.removeEventListener('dispose', dispose);
    release({ start, count });
  };
  geometry.addEventListener('dispose', dispose);
}
