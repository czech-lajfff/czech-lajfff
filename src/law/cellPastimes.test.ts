import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import { CellPastimes, type CellPlace } from './CellPastimes';

describe('krácení trestu', () => {
  it('úklid v cele nezruší práci ve věznici, i když má případ stejné ID', () => {
    const offers: (() => void)[] = [];
    let options: { label: string; action: () => void }[] = [];
    const player = { pos: { x: 0, z: 0 } };
    const ctx = { player, hud: { dialog: (_t: string, _b: string, o: typeof options) => { options = o; }, setExercise: vi.fn(), notify: vi.fn(), closeDialog: vi.fn() },
      offerInteraction: (o: { action: () => void }) => { offers.push(o.action); } } as unknown as GameCtx;
    let place: CellPlace = { spots: [{ x: 0, z: 0 }], work: false };
    const shorten = vi.fn(() => true);
    const pastimes = new CellPastimes(ctx, () => place, () => 'pripad', shorten, () => false);
    const act = () => { offers.length = 0; pastimes.update(0.1); offers.at(-1)?.(); };
    act(); expect(options).toHaveLength(3);
    options[2].action(); act(); pastimes.update(0.1);
    expect(shorten).toHaveBeenCalledOnce();
    act(); expect(options).toHaveLength(2);
    place = { ...place, work: true };
    act(); expect(options).toHaveLength(3);
  });
});
