// Niveleta spodní cesty u Masarykova nábřeží (OSM 138244926 a 138244927), herní y. Hodnoty jsou odečtené z ČÚZK
// DMR 5G (CC BY 4.0, viz public/data/LICENSE-DATA.md), proto nejsou v datech z OSM; terrain.bin se nemění.
import { lerp } from '../core/util';

/** y roviny před Jiráskovým mostem (188,4 m n. m.) */
export const LOWER_ROAD = 3.3;
/** staničení v ose z: začátek sestupu, konec přechodu do roviny napříč, začátek a konec roviny, konec návratu */
const FROM = 1180, LEVEL = 1190, FLAT = 1230, BACK = 1280, TO = 1296;
/** výška na začátku sestupu a na konci návratu */
const TOP = 5.84, END = 4.1;

/** Celá šířka od paty zdi k hraně nábřeží má jednu výšku; na severu do ní dosavadní příčný spád přejde po 10 m. */
export function masarykLowerRoad(x: number, z: number, outer: number, inner: number): { outer: number; inner: number } {
  if (x < -575 || x > -495 || z <= FROM || z >= TO) return { outer, inner };
  const y = z < FLAT ? lerp(TOP, LOWER_ROAD, (z - FROM) / (FLAT - FROM)) : z > BACK ? lerp(LOWER_ROAD, END, (z - BACK) / (TO - BACK)) : LOWER_ROAD;
  const k = Math.min(1, (z - FROM) / (LEVEL - FROM));
  return { outer: lerp(outer, y, k), inner: lerp(inner, y, k) };
}

/** Osy z OSM, jejichž pásy by se kreslily po terénu nad sníženou dlažbou. */
export const COVERED: ReadonlySet<number> = new Set([138244926, 138244927, 168680240, 1198231609]);

/** Úseky cesty mimo sníženou dlažbu; tam, kde ji kreslí nábřeží, se pás z osy vynechá. */
export function outsideLowerRoad(id: number | undefined, p: ArrayLike<number>): ArrayLike<number>[] {
  if (id === undefined || !COVERED.has(id)) return [p];
  const parts: number[][] = [];
  let part: number[] = [];
  const covered = (z: number) => z > FROM && z < TO;
  const close = () => { if (part.length >= 4) parts.push(part); part = []; };
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const cuts = [0, ...[FROM, TO].map(z => (z - az) / (bz - az)).filter(t => t > 0 && t < 1).sort((a, b) => a - b), 1];
    for (let j = 1; j < cuts.length; j++) {
      const l = cuts[j - 1], r = cuts[j];
      if (covered(az + (bz - az) * (l + r) / 2)) { close(); continue; }
      if (!part.length) part.push(ax + (bx - ax) * l, az + (bz - az) * l);
      part.push(ax + (bx - ax) * r, az + (bz - az) * r);
    }
  }
  close();
  return parts;
}
