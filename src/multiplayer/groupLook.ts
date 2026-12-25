// Oblečení ve společné procházce (#1226): kdo si vzhled nezvolil, dostane podle svého čísla ve skupině jiné barvy, aby se lidé
// poznali i bez jmenovky. Vlastní volba platí beze změny. Všichni počítají totéž, takže se člověk vidí stejně jako ho vidí ostatní.
import { DEFAULT_LOOK, sameLook, wornLook, type PlayerLook } from '../player/playerLook';

/** výchozí vzhled běžně, v zimě a na běžkách */
const DEFAULTS: readonly PlayerLook[] = [wornLook(DEFAULT_LOOK, false), wornLook(DEFAULT_LOOK, true), wornLook(DEFAULT_LOOK, true, true)];
/** vršek (v zimě kabát, na běžkách bunda), čepice a šála, kalhoty; první ve skupině zůstává ve výchozím */
const COLORS: readonly (readonly [top: number, accent: number, bottom: number])[] = [
  [0x3a8a4a, 0xe8e8e0, 0x4a4a4f], [0xe8c547, 0x2a3a6a, 0x1c1c1c], [0x7a4a8c, 0xc87a2a, 0x8a7a5c], [0x2f6fb0, 0xd8c8a0, 0x3b2f2a],
  [0xf2f2f0, 0x2a5a3a, 0x2f3b55], [0xe07a3a, 0x3a3a3e, 0x4a5a3a], [0xe89ab0, 0x6a2a5a, 0x7a1e22],
];

export function groupLook(look: PlayerLook, id: number): PlayerLook {
  const slot = (id - 1) % (COLORS.length + 1);
  if (slot < 1 || !DEFAULTS.some((def) => sameLook(look, def))) return look;
  const [top, accent, bottom] = COLORS[slot - 1];
  return { ...look, top, accent, bottom };
}
