// Skóre triků kdekoli ve městě: spojuje pěší pohyb, prkno a koloběžku s jedním kombem, údajem na obrazovce a rekordy.
import type { GameCtx } from '../core/ctx';
import { fmtNum, onLanguageChange, t, type TKey } from '../i18n';
import type { Skateboard } from '../player/Skateboard';
import { COMBO_WINDOW, FlowReader, FreestyleCombo, type Bank, type FreestyleDiscipline, type FreestyleTrick } from './freestyleLogic';

/** Jeden přelezený plot ještě není výkon: kratší řady se neukazují ani nezapisují. */
const MIN_TRICKS = 2;
/** Pořadí v telefonu; BMX si skóre zapisuje samo při okruhu na Pražačce. */
const BOARD = ['parkour-flow', 'skateboard', 'scooter', 'bmx', 'football_juggling'] as const;

export class Freestyle {
  readonly combo = new FreestyleCombo();
  private readonly reader = new FlowReader();
  private discipline: FreestyleDiscipline = 'parkour-flow';
  private readonly el = document.getElementById('hud-combo')!;
  private readonly text = document.createElement('span');
  private readonly bar = document.createElement('i');
  private shown = '';

  constructor(private readonly ctx: GameCtx, private readonly board: Skateboard) {
    this.el.append(this.text, this.bar);
    board.onTrick = (trick, points) => { this.use(board.kind); this.combo.add(trick, points); };
    board.onBail = () => this.bail();
    onLanguageChange.push(() => { this.shown = ''; });
  }

  /** `onFoot` = hráč venku volně běhá; jindy (jízda, míčové hry, plavání) se pěší pohyb nečte. */
  update(dt: number, onFoot: boolean): void {
    const p = this.ctx.player, riding = this.board.motion;
    if (riding) this.reader.reset();
    else if (onFoot && !p.swimming && !p.skating && !p.godMode && !p.heroTrial && !p.ragdollActive) this.readFoot();
    else {
      // Pád končí kombo ztrátou, nastoupení nebo vstup do domu ho jen připíše.
      this.reader.reset();
      if (p.ragdollActive) this.bail(); else this.keep(this.combo.bank());
    }
    this.keep(this.combo.tick(dt, p.speed, riding ? riding.phase !== 'roll' : this.reader.busy));
    this.draw();
  }

  /** Řádky pro stránku Trasy v telefonu. */
  page(): string {
    const scores = this.ctx.sport.serialize().disciplineScores;
    const rows = BOARD.map(id => `<div class="row"><span>${t(`freestyle.${id}` as TKey)}</span><b>${scores[id] ? t(id === 'football_juggling' ? 'freestyle.touches' : 'freestyle.points', { n: fmtNum(scores[id]) }) : t('freestyle.none')}</b></div>`).join('');
    return `<h3>${t('freestyle.title')}</h3><p class="parkour-muted">${t('freestyle.intro')}</p>${rows}`;
  }

  private readFoot(): void {
    const p = this.ctx.player;
    const ground = p.onGround ? null : this.ctx.collision.groundAt(p.pos.x, p.pos.z, p.pos.y);
    const result = this.reader.sample({ move: p.moveState, onGround: p.onGround, x: p.pos.x, y: p.pos.y, z: p.pos.z, speed: p.speed,
      floor: ground ? (ground.water ? ground.level : ground.y) : p.pos.y });
    if (result === 'bail') { this.bail(); return; }
    for (const e of result) { this.use('parkour-flow'); this.combo.add(e.trick, e.points); }
  }

  /** Každá disciplína má vlastní rekord, takže přechod mezi nimi předchozí kombo uzavře. */
  private use(next: FreestyleDiscipline): void {
    if (next !== this.discipline) this.keep(this.combo.bank());
    this.discipline = next;
  }

  private keep(bank: Bank | null): void {
    if (!bank || bank.tricks < MIN_TRICKS) return;
    const best = this.ctx.sport.recordScore(this.discipline, bank.points);
    this.ctx.hud.notify(t(best ? 'freestyle.best' : 'freestyle.bank', { points: fmtNum(bank.points) }), 'good', 2600);
  }

  private bail(): void {
    if (this.combo.tricks >= MIN_TRICKS) this.ctx.hud.notify(t('freestyle.lost'), 'bad', 2200);
    this.combo.drop();
  }

  private draw(): void {
    const c = this.combo, on = c.tricks >= MIN_TRICKS || (c.active && this.board.motion !== null);
    if (this.el.hidden === on) this.el.hidden = !on;
    if (!on) { this.shown = ''; return; }
    const text = t('freestyle.combo', { trick: t(`freestyle.trick.${c.last as FreestyleTrick}` as TKey), points: fmtNum(c.points), n: c.multiplier });
    if (text !== this.shown) this.text.textContent = this.shown = text;
    this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, c.left / COMBO_WINDOW)).toFixed(2)})`;
  }
}
