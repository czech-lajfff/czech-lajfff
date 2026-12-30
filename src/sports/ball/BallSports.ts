// Vstup do míčových her: nabídka u hřiště, volba zápasu a stažení modulu zápasu až při první hře.
import type { GameCtx } from '../../core/ctx';
import { loadLate } from '../../core/loadLate';
import { networkDeadline } from '../../data/networkDeadline';
import { t } from '../../i18n';
import type { PeopleRenderer } from '../../people/PeopleRenderer';
import type { DressWeather } from '../../people/generator';
import type { PhysicsProps } from '../../physics/PhysicsProps';
import type { BasketballHudPanel } from '../../ui/HUD';
import type { BallMatch, BallMatchSpec } from './BallMatch';
import { BallPitches, closedReason, footballSizes, type BallPitch, type PlayConditions } from './pitchOffer';

interface Source extends GameCtx { readonly people: PeopleRenderer; readonly physics: PhysicsProps }

/** o kolik metrů se hráč smí pohnout, než se zápas po stažení už nespustí */
const WALKED_AWAY = 8;
const BALL_LOAD_MS = 15_000;

export class BallSports {
  readonly pitches = new BallPitches();
  match: BallMatch | null = null;
  private loading = false;

  constructor(private readonly g: Source, private readonly conditions: (x: number, z: number) => PlayConditions, private readonly dress: () => DressWeather) {
    g.world.onTileLoaded.push((tile) => this.pitches.add(tile));
    g.world.onTileUnloaded.push((tile) => this.pitches.remove(tile.key));
    g.world.forEachTile((tile) => this.pitches.add(tile));
  }

  get active(): boolean { return this.match !== null; }

  /** Před krokem postavy: nabídka začátku, nebo klávesy běžícího zápasu. */
  before(busy: boolean): void {
    if (this.match) {
      if (busy || !this.match.valid() || !this.pitches.has(this.match.pitch) || this.match.over) this.stop(true);
      else this.match.offers();
      return;
    }
    const p = this.g.player;
    if (busy || this.loading || !this.g.canTravel || p.mode !== 'foot' || !p.onGround || p.swimming || p.skating || p.godMode || this.g.sport.active) return;
    const pitch = this.pitches.nearest(p.pos.x, p.pos.z);
    if (!pitch) return;
    const why = closedReason(pitch.sport, this.conditions(pitch.rec.x, pitch.rec.z)), dist = 2.5;
    this.g.offerInteraction({ key: 'KeyE', dist, label: t(why ? `ball.closed.${why}` : `ball.start.${pitch.sport}`),
      action: () => why ? this.g.hud.notify(t(`ball.closed.${why}.info`), 'info') : this.choose(pitch) });
  }

  after(dt: number): void {
    const m = this.match;
    if (!m) return;
    // Časomíru zrušil telefon: zápas by dohrál bez zapsaného výsledku.
    if (!m.finished && !this.g.sport.active) { this.stop(true); return; }
    m.update(dt);
    const why = closedReason(m.pitch.sport, this.conditions(m.pitch.rec.x, m.pitch.rec.z));
    if (why && !m.finished) { this.g.hud.notify(t(`ball.closed.${why}.info`), 'bad'); this.stop(false); }
  }

  panel(): BasketballHudPanel | null { return this.match?.panel() ?? null; }

  private choose(pitch: BallPitch): void {
    const options: { label: string; action: () => void }[] = [];
    const add = (label: string, spec: BallMatchSpec) => options.push({ label, action: () => { void this.start(pitch, spec); } });
    if (pitch.sport === 'football') {
      for (const n of footballSizes(pitch.rec)) {
        add(t(n === 3 ? 'ball.option.3goals' : 'ball.option.6goals'), { sport: 'football', perSide: n, rules: { goals: 5, seconds: null } });
        if (n === 6) add(t('ball.option.6time'), { sport: 'football', perSide: 6, rules: { goals: null, seconds: 1200 } });
      }
      add(t('ball.option.penalties'), { sport: 'football', perSide: 1, rules: 'penalties' });
      add(t('ball.option.juggling'), { sport: 'football', perSide: 1, rules: 'juggling' });
    } else for (const n of [2, 3] as const) add(t(n === 2 ? 'ball.option.doubles' : 'ball.option.triples'), { sport: 'futnet', perSide: n });
    this.g.hud.dialog(t(pitch.sport === 'football' ? 'ball.football.name' : 'ball.futnet.name'), `<p>${t(pitch.sport === 'football' ? 'ball.football.rules' : 'ball.futnet.rules')}</p>`, options);
  }

  async start(pitch: BallPitch, spec: BallMatchSpec): Promise<boolean> {
    if (this.match || this.loading) return false;
    this.loading = true;
    const { x, z } = this.g.player.pos;
    const watch = networkDeadline(BALL_LOAD_MS, () => new Error(`BallMatch: vypršela lhůta ${BALL_LOAD_MS} ms`));
    try {
      const [{ BallMatch }] = await Promise.race([
        Promise.all([loadLate(() => import('./BallMatch')), this.g.physics.loadAfterFrame()]),
        watch.timeout,
      ]);
      // Během prvního stahování mohl hráč odejít nebo začít jinou činnost.
      const p = this.g.player.pos;
      if (!this.g.canTravel || !this.pitches.has(pitch) || this.g.sport.active || Math.hypot(p.x - x, p.z - z) > WALKED_AWAY) return false;
      this.match = BallMatch.start(this.g, pitch, spec, this.dress());
      if (!this.match) this.g.hud.notify(t('basketball.physicsLoading'), 'info');
      return this.match !== null;
    } catch {
      this.g.hud.notify(t('ui.sportLoadRetry'), 'bad');
      return false;
    } finally { watch.stop(); this.loading = false; }
  }

  stop(notify: boolean): void {
    const m = this.match;
    if (!m) return;
    this.match = null;
    if (notify && !m.finished) this.g.hud.notify(t('ball.left'), 'info');
    m.dispose();
  }
}
