// Barvy domů v Ultra. Dům bez barvy v datech má jednu z 15 omítek (PLASTER_TONES), samé blízké odstíny béžové. Tady se každá
// přesně vymění za výraznější, ale střízlivý pražský odstín, takže barva zůstává domu stálá a sedí na všech úrovních podrobnosti. Barvy z OSM
// a z popsaných průčelí v tabulce nejsou, těch se výměna netýká.
import { Color } from 'three';
import { PLASTER_TONES } from '../facadeColour';

/** okry a žluť, terakota a losos, šedozelená, šedomodrá, slonová kost, bílá a teplá šeď; pořadí jako PLASTER_TONES */
export const HOUSE_TONES = ['#e6d5ad', '#eadcb4', '#d9bc8c', '#caa582', '#e7decb', '#b8c2a8', '#dcb9a3', '#d2a796', '#eee9dd', '#e1cb94', '#d1c198', '#aab6c4', '#d0b7a9', '#c6b99f', '#e5c6b6'];
/** odstupňování téže barvy v síti: rub štítu, klenby, průchody, bloky LOD (buildingGeometry.ts) */
export const SHADES = [1, 0.92, 0.9, 0.88, 0.82, 0.76, 0.61, 0.45];

const key = (r: number, g: number, b: number): number => r << 16 | g << 8 | b;
const byte = (c: Color): number => key(Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255));
const forward = new Map<number, number>(), back = new Map<number, number>();
PLASTER_TONES.forEach((plain, i) => {
  for (const k of SHADES) {
    const from = byte(new Color(plain).multiplyScalar(k)), to = byte(new Color(HOUSE_TONES[i]).multiplyScalar(k));
    if (!forward.has(from)) forward.set(from, to);
    if (!back.has(to)) back.set(to, from);
  }
});
export const toneTable: ReadonlyMap<number, number> = forward;
export const plainTable: ReadonlyMap<number, number> = back;

/** přebarví pole barev vrcholů (lineární RGB nebo RGBA po bajtech); `undo` vrátí původní omítky */
export function paintHouses(color: Uint8Array | Uint8ClampedArray, size: number, undo = false): boolean {
  const table = undo ? back : forward;
  let last = -1, to: number | undefined, changed = false;
  for (let i = 0; i < color.length; i += size) {
    const from = key(color[i], color[i + 1], color[i + 2]);
    if (from !== last) { last = from; to = table.get(from); }
    if (to === undefined) continue;
    color[i] = to >> 16; color[i + 1] = to >> 8 & 255; color[i + 2] = to & 255;
    changed = true;
  }
  return changed;
}
