// Own generic outfits: no carrier's colours, cut, logo or lettering is reproduced.
// Unlocks derive from permanent profession ranks.
import { sameLook, sanitizeLook, type CareerUniform, type PlayerLook } from './playerLook';

export const CAREER_UNIFORM_RANK: Readonly<Record<CareerUniform, number>> = {
  'tram-summer': 2,
  'tram-winter': 3,
  'ems-duty': 1,
  'police-duty': 1,
};

export type UniformRanks = Readonly<{ tram: number; ambulance: number; police: number }>;
export const DEFAULT_UNIFORM_RANKS: UniformRanks = Object.freeze({ tram: 1, ambulance: 1, police: 1 });
const SERVICE_OF: Readonly<Partial<Record<CareerUniform, keyof UniformRanks>>> = {
  'tram-summer': 'tram', 'tram-winter': 'tram', 'ems-duty': 'ambulance', 'police-duty': 'police',
};

function rankFor(uniform: CareerUniform, ranks: number | UniformRanks): number {
  return typeof ranks === 'number' ? ranks : ranks[SERVICE_OF[uniform]!];
}

export function careerUniformUnlocked(uniform: CareerUniform, rank: number | UniformRanks): boolean {
  const serviceRank = rankFor(uniform, rank);
  return Number.isFinite(serviceRank) && serviceRank >= CAREER_UNIFORM_RANK[uniform];
}

/** Apply an outfit while preserving body, skin, hair and hairstyle. */
export function wearCareerUniform(look: PlayerLook, uniform: CareerUniform): PlayerLook {
  const clothes = uniform === 'tram-summer' ?
    { cut: 'casual', top: 0xc4c7c5, bottom: 0x33363a, shoes: 0x17191d, accent: look.accent, sleeves: 'short' } :
    uniform === 'tram-winter' ?
      { cut: 'jacket', top: 0x24463a, bottom: 0x33363a, shoes: 0x17191d, accent: look.accent, sleeves: 'long' } :
      uniform === 'ems-duty' ?
        { cut: 'casual', top: 0xd7df37, bottom: 0x273b4b, shoes: 0x17191d, accent: 0x263e50, sleeves: 'long' } :
        { cut: 'casual', top: 0x172b48, bottom: 0x172b48, shoes: 0x17191d, accent: 0xd8dfe5, sleeves: 'long' };
  return sanitizeLook({ ...look, ...clothes, legs: 'covered', uniform });
}

/** Switching to personal clothes clears the preset marker but retains its colours for further editing. */
export function personalClothes(look: PlayerLook): PlayerLook {
  const { uniform: _uniform, ...personal } = look;
  return sanitizeLook(personal);
}

/**
 * A persisted preset follows the current design (older saves stored other tram colours and cut); it is removed when the
 * selected save does not contain its career unlock.
 */
export function reconcileCareerUniform(look: PlayerLook, rank: number | UniformRanks): PlayerLook {
  if (!look.uniform) return look;
  const preset = wearCareerUniform(look, look.uniform), current = sameLook(look, preset) ? look : preset;
  return careerUniformUnlocked(look.uniform, rank) ? current : personalClothes(current);
}
