export type BridgeStructure = 'concrete-arch' | 'stone-arch' | 'steel-arch' | 'girder' | 'beam';

export interface BridgeUnderdeckProfile {
  structure: BridgeStructure;
  /** Documented field count, including a bank field where explicitly noted. */
  spanCount: number;
  /** Span lengths in metres when the public source gives them. */
  spans?: readonly number[];
  /** Full deck width in metres, where a published width is available. */
  deckWidth?: number;
  /** Total bridge length for locating fields along a longer OSM approach line. */
  bridgeLength?: number;
}

/**
 * Prague bridge construction families used by the shared renderer. These are
 * structural cues, not replacements for the independently maintained deck and
 * collision profiles. Public references are recorded in docs/visuals/podmosti.md.
 */
export const BRIDGE_UNDERDECK_PROFILES: Readonly<Record<string, BridgeUnderdeckProfile>> = {
  'Hlávkův most': { structure: 'concrete-arch', spanCount: 7, deckWidth: 30 },
  'Štefánikův most': {
    structure: 'concrete-arch', spanCount: 3, spans: [58.8, 61.4, 65.1], deckWidth: 24.4, bridgeLength: 196.1,
  },
  'Čechův most': { structure: 'steel-arch', spanCount: 3, deckWidth: 16.3 },
  'Mánesův most': { structure: 'concrete-arch', spanCount: 4, spans: [38.2, 41.8, 41.8, 38.2], deckWidth: 16 },
  'most Legií': { structure: 'stone-arch', spanCount: 9, deckWidth: 16.7 },
  'Jiráskův most': {
    structure: 'concrete-arch', spanCount: 6, spans: [48, 48, 48, 48, 48, 48], deckWidth: 21, bridgeLength: 310.6,
  },
  'Palackého most': {
    structure: 'stone-arch', spanCount: 8,
    spans: [27.2, 28.8, 30.4, 32, 30.4, 28.8, 27.2, 27.2], deckWidth: 13.9, bridgeLength: 232,
  },
};

/** Return the non-overlapping station intervals for a documented field sequence. */
export function spanIntervals(length: number, spans: readonly number[], center = length / 2): [number, number][] {
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(center) ||
      !spans.length || spans.some((span) => !Number.isFinite(span) || span <= 0)) return [];
  const total = spans.reduce((sum, span) => sum + span, 0);
  const scale = Math.min(1, length / total);
  let at = center - total * scale / 2;
  return spans.map((span) => {
    const next = at + span * scale;
    const interval: [number, number] = [at, next];
    at = next;
    return interval;
  });
}

export function bridgeUnderdeckProfile(name: string): BridgeUnderdeckProfile | null {
  return BRIDGE_UNDERDECK_PROFILES[name] ?? null;
}
