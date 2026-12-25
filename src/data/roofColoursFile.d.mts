/** znak palety ROOF_TONES */
export type RoofColour = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l' | 'm' | 'n' | 'o' | 'p';
export interface RoofTone { kind: 'red' | 'grey' | 'light' | 'green'; seen: [number, number, number]; pitched: string; flat: string }
export const COLOURS_FORMAT: number;
export const ROOF_TONES: Record<RoofColour, RoofTone>;
export function joinRoofColours(colours: unknown, links: unknown): Map<number, RoofColour>;
