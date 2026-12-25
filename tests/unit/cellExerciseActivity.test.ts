import { describe, expect, it, vi } from 'vitest';
import { CellExerciseActivity, type CellExerciseContext } from '../../src/law/CellExerciseActivity';
import type { Interaction } from '../../src/core/ctx';
function fixture() {
  let detained = true, inCell = true, pressed = '', offer: Interaction | null = null;
  const setSkills = vi.fn(), lock = vi.fn(), hud = vi.fn();
  const ctx: CellExerciseContext = { isDetained: () => detained, isInCell: () => inCell, pressed: key => key === pressed,
    offerInteraction: value => { offer = value; }, setExercise: hud, setControlsLocked: lock,
    getSkills: () => ({ fitness: 0, strength: 0, boxing: 0 }), setSkills, godMode: () => false, now: () => 1 };
  return { activity: new CellExerciseActivity(ctx), setSkills, lock, hud,
    release: () => { detained = false; }, leave: () => { inCell = false; }, key: (value: string) => { pressed = value; },
    start: () => { if (!offer) throw new Error('missing offer'); offer.action(); }, hasOffer: () => offer !== null };
}
describe('cell exercise activity', () => {
  it('offers exercise only while detained in the cell', () => {
    const w = fixture(); w.leave(); w.activity.update(0); expect(w.hasOffer()).toBe(false);
    const other = fixture(); other.release(); other.activity.update(0); expect(other.hasOffer()).toBe(false);
    const available = fixture(); available.activity.update(0); expect(available.hasOffer()).toBe(true);
  });
  it('finishes once on key and unlocks controls', () => {
    const w = fixture(); w.activity.update(0); w.start(); w.key('Space'); w.activity.update(0); w.key('KeyE'); w.activity.update(0);
    w.activity.finish(); expect(w.setSkills).toHaveBeenCalledOnce(); expect(w.lock).toHaveBeenLastCalledWith(false); expect(w.hud).toHaveBeenLastCalledWith(null);
  });
  it('ends on release or after two minutes', () => {
    const w = fixture(); w.activity.update(0); w.start(); w.release(); w.activity.update(1); expect(w.activity.active).toBe(false); expect(w.setSkills).toHaveBeenCalledOnce();
    const full = fixture(); full.activity.update(0); full.start(); full.activity.update(120); expect(full.activity.active).toBe(false); expect(full.setSkills).toHaveBeenCalledOnce();
  });
});
