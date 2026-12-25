// Pracovní oděvy lidí, kteří jdou po ulici v montérkách: stavba, řemeslo, úklid a kuchyň. Čistá logika bez three.js; střih a látky jsou
// ze společného šatníku, mění se jen barvy, v Ultra navíc reflexní pruhy výstroje. Bez značek a nápisů.
import type { Wear } from './wear';
import type { UltraGear } from './ultra/ultraGearLook';

export type Trade = 'builder' | 'craft' | 'cleaner' | 'kitchen';

/** podíly oborů mezi lidmi v pracovním (ODHAD, docs/DEMOGRAFIE.md): na stavbách pracují hlavně muži, v úklidu a kuchyni spíš ženy */
const TRADES: Record<'m' | 'f', readonly (readonly [Trade, number])[]> = {
  m: [['builder', 0.45], ['craft', 0.38], ['cleaner', 0.09], ['kitchen', 0.08]],
  f: [['builder', 0.05], ['craft', 0.15], ['cleaner', 0.45], ['kitchen', 0.35]],
};
export function tradeOf(u: number, female: boolean): Trade {
  const list = TRADES[female ? 'f' : 'm'];
  for (const [trade, share] of list) if ((u -= share) < 0) return trade;
  return list[0][0];
}

/** `vest` = reflexní vesta přes tmavé rukávy; montérky mají svršek i kalhoty ve stejné barvě */
interface Kit { top: readonly number[]; sleeve?: readonly number[]; bottom: readonly number[] | 'top'; shoes: readonly number[]; vest?: boolean }
const DARK = [0x23282f, 0x2f3338, 0x27303d], WORK_SHOES = [0x2a241f, 0x1f2022, 0x5b4330];
export const KITS: Readonly<Record<Trade, Kit>> = {
  builder: { top: [0xe2621b, 0xd9df3a], sleeve: DARK, bottom: [0x3a4048, 0x5b5648, 0x2c3a52], shoes: WORK_SHOES, vest: true },
  craft: { top: [0x35455c, 0x4a4f55, 0x3f4d41], bottom: 'top', shoes: WORK_SHOES },
  cleaner: { top: [0xe2621b], sleeve: [0xe2621b], bottom: [0xc9561a, 0x2f3338], shoes: WORK_SHOES, vest: true },
  kitchen: { top: [0xeeede8, 0xe4e4e0], bottom: [0x2b2c2f, 0x4b4e55], shoes: [0x1f2022] },
};

/** barvy pracovního oděvu z losů 0–1 */
export function kitColors(trade: Trade, a: number, b: number): { top: number; sleeve: number; bottom: number; shoes: number } {
  const kit = KITS[trade], of = (list: readonly number[], u: number) => list[Math.floor(u * list.length)], top = of(kit.top, a);
  return { top, sleeve: kit.sleeve ? of(kit.sleeve, b) : top, bottom: kit.bottom === 'top' ? top : of(kit.bottom, b), shoes: of(kit.shoes, (a + b) % 1) };
}

/** žlutá vesta dětí na výletě se školou nebo školkou */
export const SCHOOL_VEST = 0xd9df3a;

/** výstroj podrobné postavy k pracovnímu oděvu a školní vestě: hladké pevné kalhoty, na stavbě a při úklidu reflexní pruhy */
export function tradeGear(wear: Wear | undefined): UltraGear | undefined {
  if (wear?.vest) return { hivis: 'vest' };
  if (!wear?.trade) return undefined;
  return KITS[wear.trade].vest ? { uniform: true, hivis: 'vest' } : { uniform: true };
}
