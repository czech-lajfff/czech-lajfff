// Šatník hráče (#1603): pět pojmenovaných sad oblečení. Sada drží jen to, co se obléká; postava, tvář, vlasy, brýle a vousy
// zůstávají. Ukládá se do nastavení vedle vzhledu. Neuložená sada nabídne hotové oblečení, takže převlečení funguje hned. Čistá logika.
import { DEFAULT_LOOK, sanitizeLook, type PlayerLook } from './playerLook';
import { personalClothes } from './careerUniforms';
import { bottomsFor, PERSON_KEYS, PIECE_KEYS, withBottom, withPieces, withTop, type PlayerPieces } from './playerWear';

export const OUTFITS = ['everyday', 'work', 'sport', 'winter', 'formal'] as const;
export type OutfitId = (typeof OUTFITS)[number];

const PERSON: ReadonlySet<string> = new Set(PERSON_KEYS);
const BASE = ['cut', 'top', 'bottom', 'shoes', 'accent', 'sleeves', 'legs'] as const;
const CLOTHES = [...BASE, ...PIECE_KEYS.filter((k) => !PERSON.has(k))] as readonly (keyof PlayerLook)[];
export type Clothes = Partial<PlayerLook>;
export type Outfits = Partial<Record<OutfitId, Clothes>>;

/** oblečení bez člověka; ve stejnokroji nic, ten se odemyká kariérou */
export function clothesOf(l: PlayerLook): Clothes | null {
  if (l.uniform) return null;
  return Object.fromEntries(CLOTHES.filter((k) => l[k] !== undefined).map((k) => [k, l[k]])) as Clothes;
}

/** Stejnokroj určuje jeho název, u vlastního oděvu porovnáváme stejné položky jako v clothesOf. */
export function changedClothes(before: PlayerLook, after: PlayerLook): boolean {
  if (before.uniform || after.uniform) return before.uniform !== after.uniform;
  return CLOTHES.some(k => before[k] !== after[k]);
}

/** Oblékne sadu. Střih, který tělo nenosí (sukně po změně těla), nahradí `sanitizeLook` běžným. */
export function wearClothes(l: PlayerLook, c: Clothes): PlayerLook {
  const person = { ...personalClothes(l) } as Record<string, unknown>;
  for (const k of CLOTHES) delete person[k];
  return sanitizeLook({ ...person, ...c });
}

/** hotové oblečení pro sadu, kterou si hráč ještě neuložil */
function suggested(id: OutfitId, l: PlayerLook): PlayerLook {
  const plain = wearClothes(l, clothesOf(DEFAULT_LOOK as PlayerLook)!);
  const wear = (top: Parameters<typeof withTop>[1], bottom: Parameters<typeof withBottom>[1], colors: Partial<PlayerLook>, pieces: PlayerPieces) => {
    const upper = withTop(plain, top);
    return withPieces({ ...withBottom(upper, bottomsFor(upper).includes(bottom) ? bottom : 'chino'), ...colors }, pieces);
  };
  switch (id) {
    case 'everyday': return wear('sweater', 'jeans', { top: 0x5a6470, bottom: 0x2f3b55, shoes: 0xe6e6e6 }, { footwear: 'sneaker' });
    case 'work': return wear('shirt', 'chino', { top: 0x9ac0d8, bottom: 0x27313d, shoes: 0x3a2a1c }, { footwear: 'leather', bag: 'shoulder' });
    case 'sport': return wear('tee', 'shorts', { top: 0x2f6fb0, bottom: 0x1c1c1c, shoes: 0xe6e6e6 }, { footwear: 'sneaker', sock: 'ankle' });
    case 'winter': return wear('puffer', 'jeans', { top: 0x2f6fb0, bottom: 0x27313d, shoes: 0x3a2a1c }, { front: 'closed', footwear: 'boot', head: 'beanie', headColor: 0x3a3a3e, scarf: 0x3a3a3e, gloves: 0x3a3a3e });
    case 'formal': return wear('coat', 'chino', { top: 0x1c1c1e, bottom: 0x1c1c1c, shoes: 0x1a1a1a }, { front: 'open', under: 'shirt', underColor: 0xf0f0ee, footwear: 'leather' });
  }
}

export function wearOutfit(l: PlayerLook, id: OutfitId, saved: Outfits | undefined): PlayerLook {
  const own = saved?.[id];
  return own ? wearClothes(l, own) : wearClothes(l, clothesOf(suggested(id, l))!);
}
export function saveOutfit(saved: Outfits | undefined, id: OutfitId, l: PlayerLook): Outfits {
  const c = clothesOf(l);
  return c ? { ...saved, [id]: c } : { ...saved };
}
/** Platné sady z uloženého nastavení. Ověřují se na těle, které nosí všechny střihy, aby sukně přežila i u mužské postavy. */
export function sanitizeOutfits(raw: unknown): Outfits | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const out: Outfits = {};
  for (const id of OUTFITS) {
    const c = (raw as Record<string, unknown>)[id];
    if (typeof c === 'object' && c !== null && !Array.isArray(c)) out[id] = clothesOf(sanitizeLook({ ...c, body: 'woman', uniform: undefined }))!;
  }
  return Object.keys(out).length ? out : undefined;
}
