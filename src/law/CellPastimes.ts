import type { GameCtx } from '../core/ctx';
import { getLanguage, t } from '../i18n';
import {
  cleaningResult, diceResult, guessWall, rollDice, standDice, startCleaning, startDice, startWall, stepCleaning, tapDots,
  WALL_MESSAGES, wallChoices, wallDone, wipe, type Cleaning, type DiceGame, type WallGame,
} from './cellGames';

export interface CellPlace {
  /** kde v cele jsou místa k úklidu; null = hráč v cele není */
  spots: readonly { x: number; z: number }[];
  /** ve věznici je dílna: práce zkracuje trest */
  work: boolean;
}

/** Kostky, ťukání na zeď, úklid a práce. Dialogy ovládá klávesnice, gamepad i dotyk; propuštění hru ukončí. */
export class CellPastimes {
  private cleaning: Cleaning | null = null;
  private dialog = false;
  /** úklid za jedno zajištění nebo trest zkrátí dobu jen jednou */
  private cleanedCase: string | null = null;

  constructor(
    private readonly ctx: GameCtx,
    private readonly place: () => CellPlace | null,
    private readonly caseId: () => string | null,
    /** zkrátí dobu o podíl; vrací false, když už není co zkracovat */
    private readonly shorten: (share: number) => boolean,
    private readonly exercising: () => boolean,
  ) {}

  update(dt: number): void {
    const place = this.place();
    if (!place) {
      if (this.dialog) { this.dialog = false; this.ctx.hud.closeDialog(); }
      if (this.cleaning) { this.cleaning = null; this.ctx.hud.setExercise(null); }
      return;
    }
    if (this.exercising()) return;
    if (this.cleaning) { this.stepCleaning(place, dt); return; }
    this.ctx.offerInteraction({ key: 'KeyF', dist: 0.5, label: t('law.pastime.menu'), action: () => this.menu(place) });
  }

  /** Vězení navazuje na zajištění pod stejným ID, je to ale nový trest. */
  private termKey(place: CellPlace): string { return `${this.caseId()}:${place.work ? 'prison' : 'cell'}`; }

  private show(title: string, body: string, options: { label: string; action: () => void }[]): void {
    this.dialog = true;
    this.ctx.hud.dialog(title, body, options, () => { this.dialog = false; });
  }

  private menu(place: CellPlace): void {
    this.show(t('law.pastime.title'), t('law.pastime.body'), [
      { label: t('law.pastime.dice'), action: () => this.dice(startDice(Math.random)) },
      { label: t('law.pastime.wall'), action: () => this.wall(startWall(WALL_MESSAGES[getLanguage()], Math.random)) },
      ...(this.cleanedCase === this.termKey(place) ? [] : [{ label: t(place.work ? 'law.pastime.work' : 'law.pastime.clean'), action: () => {
        this.cleaning = startCleaning(place.spots.length);
      } }]),
    ]);
  }

  private dice(game: DiceGame): void {
    const result = diceResult(game), title = t('law.pastime.dice');
    if (result !== 'playing') {
      this.show(title, t(`law.dice.${result}`, { player: game.player, rival: game.rival ?? '–' }), [
        { label: t('law.dice.again'), action: () => this.dice(startDice(Math.random)) },
      ]);
      return;
    }
    this.show(title, t('law.dice.body', { total: game.player, last: game.last }), [
      { label: t('law.dice.roll'), action: () => this.dice(rollDice(game, Math.random)) },
      { label: t('law.dice.stand'), action: () => this.dice(standDice(game, Math.random)) },
    ]);
  }

  private wall(game: WallGame): void {
    const title = t('law.pastime.wall');
    if (wallDone(game)) {
      this.show(title, t('law.wall.done', { message: game.message, mistakes: game.mistakes }), []);
      return;
    }
    const read = game.message.slice(0, game.index) || '…';
    this.show(title, t('law.wall.body', { taps: tapDots(game.message[game.index]), read }),
      wallChoices(game).map(letter => ({ label: letter, action: () => this.wall(guessWall(game, letter)) })));
  }

  private stepCleaning(place: CellPlace, dt: number): void {
    const state = this.cleaning = stepCleaning(this.cleaning!, dt), result = cleaningResult(state);
    if (result !== 'running') {
      this.cleaning = null;
      this.ctx.hud.setExercise(null);
      const shortened = result === 'done' && this.shorten(place.work ? 0.2 : 0.1);
      if (shortened) this.cleanedCase = this.termKey(place);
      this.ctx.hud.notify(t(shortened ? 'law.clean.shortened' : 'law.clean.late'), shortened ? 'good' : 'info');
      return;
    }
    this.ctx.hud.setExercise(t('law.clean.progress', { left: state.todo.length, seconds: Math.ceil(state.left) }));
    const { x, z } = this.ctx.player.pos;
    for (const i of state.todo) {
      const spot = place.spots[i], dist = Math.hypot(spot.x - x, spot.z - z);
      if (dist < 0.9) this.ctx.offerInteraction({ key: 'KeyE', dist, priority: true, label: t(place.work ? 'law.clean.pack' : 'law.clean.wipe'), action: () => {
        if (this.cleaning) this.cleaning = wipe(this.cleaning, i);
      } });
    }
  }
}
