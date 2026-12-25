import { PART } from './rig';

/** barva očí, kterou si postava nevybrala: tmavá kůže a vlasy mají hnědé oči, jinak podle barvy vlasů a kůže stále stejná (modrá, šedozelená, oříšková, hnědá) */
export function irisColor(palette: readonly number[]): number {
  const skin = palette[PART.SKIN], hair = palette[PART.HAIR], green = (skin >> 8) & 255;
  if (green < 150) return 0x4a2a14;
  return [0x4a2a14, 0x5f7f9c, 0x6f7f5c, 0x7a5a2c, 0x54708c][(((skin * 31) ^ (hair * 17)) >>> 3) % 5];
}
