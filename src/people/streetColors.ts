// Barvy oblečení na ulici v Ultra: běžní lidé nosí tlumené odstíny, výrazné barvy jen menšina. Tón, světlost a tedy
// i slovní popis barvy (hledaná osoba v policejní misi, „světlé oblečení“ u nálezu) zůstávají. Mění se jen barvy
// z generátoru; dresy, uniformy a vesty, které si systémy dosadí samy, se nedotkne.
import { clothingColour } from '../missions/policeSearchLogic';
import { isWardrobeColor } from './generator';
import { okLab, okLabHex } from './okLab';
import { PALETTE_SIZE, PART } from './rig';

/** kolik lidí si nechá výrazné barvy */
export const VIVID_SHARE = 0.2;
/** čepici a šálu tlumí `mutedKnit` */
const CLOTHES = [PART.TOP, PART.SLEEVE, PART.BOTTOM, PART.SHIN, PART.SHOES];
const bright = (c: number) => 0.299 * (c >> 16) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255) >= 128;

/** tatáž barva s menší sytostí: `keep` 0–1 = kolik zůstane ze sytosti nad šedavým základem */
export function muteColor(color: number, keep: number): number {
  const [l, a, b] = okLab(color), c = Math.hypot(a, b), base = 0.025;
  if (c <= base) return color;
  for (let k = keep; k < 1; k += 0.15) {
    const to = base + (c - base) * k, out = okLabHex(l - 0.35 * (c - to), (a * to) / c, (b * to) / c);
    if (clothingColour(out) === clothingColour(color) && bright(out) === bright(color)) return out;
  }
  return color;
}

const done = new Map<number, number>();
/** paleta člověka pro Ultra; stejný vstup dá vždy stejný výsledek a díly stejné barvy zůstanou stejné */
export function streetPalette(palette: readonly number[]): number[] {
  let h = 0x811c9dc5;
  for (let i = 0; i < PALETTE_SIZE; i++) h = Math.imul(h ^ palette[i], 0x01000193);
  const r = ((h ^ (h >>> 15)) >>> 0) / 2 ** 32, step = r < VIVID_SHARE ? 8 : 3 + Math.floor(((r - VIVID_SHARE) / (1 - VIVID_SHARE)) * 3);
  const out = palette.slice(0, PALETTE_SIZE);
  for (const p of CLOTHES) {
    const c = palette[p];
    if (c === palette[PART.SKIN] || !isWardrobeColor(c)) continue;
    const key = step * 0x1000000 + c;
    let v = done.get(key);
    if (v === undefined) done.set(key, (v = muteColor(c, step / 10)));
    out[p] = v;
  }
  return out;
}
