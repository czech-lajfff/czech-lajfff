import { t } from '../i18n';
import type { Interaction } from '../core/ctx';
import type { Skills } from '../player/skills';
import { trainSet } from '../player/fitness';
import { advanceCellExercise, creditedExerciseSeconds, EXERCISE_SECONDS, startCellExercise, tapCellExercise, type CellExercise } from './cellExercise';

/** Small integration boundary: the caller supplies the actual cell, custody and control state. */
export interface CellExerciseContext {
  isDetained(): boolean;
  isInCell(): boolean;
  pressed(code: string): boolean;
  offerInteraction(interaction: Interaction): void;
  setExercise(text: string | null): void;
  setControlsLocked(locked: boolean): void;
  getSkills(): Skills;
  setSkills(skills: Skills): void;
  godMode(): boolean;
  now(): number;
}

export class CellExerciseActivity {
  private session: CellExercise | null = null;
  constructor(private readonly ctx: CellExerciseContext) {}
  get active(): boolean { return this.session !== null; }

  update(dt: number): void {
    if (!this.session) {
      if (this.ctx.isDetained() && this.ctx.isInCell()) this.ctx.offerInteraction({ key: 'KeyE', label: t('law.cellExercise.start'), dist: 0.5, action: () => this.start() });
      return;
    }
    if (!this.ctx.isDetained() || !this.ctx.isInCell() || this.ctx.pressed('Escape') || this.ctx.pressed('KeyE')) { this.finish(); return; }
    let next = advanceCellExercise(this.session, dt);
    if (this.ctx.pressed('Space')) next = tapCellExercise(next);
    this.session = next;
    this.ctx.setExercise(t('law.cellExercise.progress', { seconds: Math.ceil(EXERCISE_SECONDS - next.elapsed), hits: next.hits }));
    if (next.elapsed >= EXERCISE_SECONDS) this.finish();
  }
  private start(): void {
    if (this.session || !this.ctx.isDetained() || !this.ctx.isInCell()) return;
    this.session = startCellExercise();
    this.ctx.setControlsLocked(true);
    this.ctx.setExercise(t('law.cellExercise.progress', { seconds: EXERCISE_SECONDS, hits: 0 }));
  }
  finish(): void {
    const session = this.session;
    if (!session) return;
    this.session = null;
    const seconds = creditedExerciseSeconds(startCellExercise(), session);
    this.ctx.setSkills(trainSet(this.ctx.getSkills(), false, seconds, this.ctx.godMode(), this.ctx.now()));
    this.ctx.setExercise(null);
    this.ctx.setControlsLocked(false);
  }
  dispose(): void { this.finish(); }
}
