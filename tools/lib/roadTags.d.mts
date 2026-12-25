type Tags = Record<string, string | undefined>;
export const CAR: Set<string>;
export function onewayOf(t: Tags, cls: string): -1 | 0 | 1;
export function sidewalks(t: Tags, cls: string): number;
export function lanesOf(t: Tags, cls: string, oneway: boolean | number): number;
export function unmarkedCrossing(t: Tags): boolean | null;
