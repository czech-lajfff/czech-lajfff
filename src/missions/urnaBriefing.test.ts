import { describe, expect, it } from 'vitest';
import {
  confirmUrnaBriefing,
  newUrnaBriefing,
  reviewUrnaArea,
  urnaBriefingEnabled,
  URNA_BRIEFING_AREAS,
} from './urnaBriefing';

describe('brífink cvičení URNA', () => {
  it('nabízí smyšlený scénář jen ve Sportech, v žádném jiném režimu', () => {
    const modes = ['real-life', 'multiplayer', 'mmo', 'god', 'simulation', 'hero', 'sports', 'tour', 'flood'] as const;
    for (const mode of modes) expect(urnaBriefingEnabled(mode), mode).toBe(mode === 'sports');
  });

  it('vyžaduje prohlédnutí každé části a potvrzení je jednorázové', () => {
    let state = newUrnaBriefing();
    expect(confirmUrnaBriefing(state)).toBe(state);
    for (const area of URNA_BRIEFING_AREAS.slice(0, -1)) state = reviewUrnaArea(state, area);
    expect(state.reviewed).toHaveLength(URNA_BRIEFING_AREAS.length - 1);
    expect(confirmUrnaBriefing(state)).toBe(state);
    state = reviewUrnaArea(state, URNA_BRIEFING_AREAS.at(-1)!);
    const confirmed = confirmUrnaBriefing(state);
    expect(confirmed.confirmed).toBe(true);
    expect(confirmUrnaBriefing(confirmed)).toBe(confirmed);
  });

  it('opakované ani neznámé místo nepřidá falešný postup', () => {
    const initial = newUrnaBriefing();
    const first = reviewUrnaArea(initial, 'entry');
    expect(reviewUrnaArea(first, 'entry')).toBe(first);
    expect(reviewUrnaArea(first, 'secret-room')).toBe(first);
    expect(first.reviewed).toEqual(['entry']);
    expect(initial.reviewed).toEqual([]);
  });
});
