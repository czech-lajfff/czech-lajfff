import { BoxGeometry, ExtrudeGeometry, Shape, type BufferGeometry } from 'three';
import { stefanikAxis } from './stefanikProfile';
import { STEFANIK_THICKNESS } from './stefanikDeck';

// Rozsahy říčních polí v souřadnicích desky podle zaměření IPR Praha
// (docs/IPR-STEFANIK.md). Mezi nimi leží dva pilíře. Oba krajní podjezdy
// mají vlastní deskové pole, žádný podélný nosník přes ně nepokračuje.
const fields = [[46.72, 105.68], [111.86, 173.35], [177.52, 242.80]] as const;
// Jižní opěru posouváme před osu náplavky 138246197 (s = 47 až 49,5 m).
// Mezeru k patě oblouku překlene krátký příčník.
export const stefanikBanks = [42.8, fields[2][1]];
export const stefanikPiers = [(fields[0][1] + fields[1][0]) / 2, (fields[1][1] + fields[2][0]) / 2];
const [x, z] = stefanikAxis.point(0, 0), [x1, z1] = stefanikAxis.point(1, 0);
export const stefanikDirection = { ux: x1 - x, uz: z1 - z };

// Tři pásy 5,8 m, mezery 2,5 m, tloušťka 0,7 m a pět stěn na každé straně
// vrcholu podle článku 70 let Štefánikova mostu v Praze (Beton 3/2021).
export function stefanikVaults(deckAt: (x: number, z: number) => number | null): BufferGeometry[] {
  const pieces: BufferGeometry[] = [];
  const angle = Math.atan2(-stefanikDirection.uz, stefanikDirection.ux);
  const ceiling = (s: number) => deckAt(...stefanikAxis.point(s, 0));
  for (const [i, field] of fields.entries()) {
    const a = i === 0 ? field[0] : stefanikPiers[i - 1] + 2.15;
    const b = i === fields.length - 1 ? field[1] : stefanikPiers[i] - 2.15;
    const mid = (a + b) / 2, half = (b - a) / 2;
    const h = ceiling(mid);
    if (h === null) continue;
    // Přibližná parabola. Vrchol zapustíme do spodního líce desky,
    // u paty je pás o 1/15 rozpětí níž. Horní vozovku to neovlivní.
    const bottom = (s: number) => h - STEFANIK_THICKNESS - 0.06 - (b - a) / 15 * ((s - mid) / half) ** 2;
    const shape = new Shape();
    const stations = Array.from({ length: 21 }, (_, i) => a + (b - a) * i / 20);
    shape.moveTo(a, bottom(a));
    for (const s of stations.slice(1)) shape.lineTo(s, bottom(s));
    for (const s of stations.reverse()) shape.lineTo(s, bottom(s) + 0.7);
    shape.closePath();
    for (const u of [-8.3, 0, 8.3]) {
      const band = new ExtrudeGeometry(shape, { depth: 5.8, bevelEnabled: false });
      pieces.push(band.translate(0, 0, u - 2.9).rotateY(angle).translate(x, 0, z));
      for (const side of [-1, 1]) for (let i = 0; i <= 5; i++) {
        const s = mid + side * (half - 0.1 - i * (b - a) / 16);
        const deck = ceiling(s);
        if (deck === null) continue;
        const low = bottom(s) + 0.62, high = deck - STEFANIK_THICKNESS + 0.06;
        if (high <= low) continue;
        pieces.push(new BoxGeometry(0.2, high - low, 5.8).translate(s, (low + high) / 2, u).rotateY(angle).translate(x, 0, z));
      }
    }
  }
  return pieces;
}
