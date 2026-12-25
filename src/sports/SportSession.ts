import { cancelSportRun, finishSportScoreRun, sampleSportRun, sportLanding, sportTrick, startSportRun, startSportScoreRun, type SportPosition, type SportResult, type SportRoute, type SportRun } from '../missions/sportRun';
import { readSportRecords, recordSportGhost, recordSportResult, type SportGhost, type SportRecords } from '../save/sportRecords';

interface SportSource {
  readonly simTime: number;
  readonly canTravel: boolean;
  readonly player: { readonly pos: SportPosition; readonly godMode: boolean };
}

interface TimedActivity { readonly routeId: string; readonly discipline: string; readonly startedAt: number }

/** Tenký adaptér pro venkovní disciplíny. Žádné automatické trasy, odměny v Kč ani trénink kondice. */
export class SportSession {
  private run: SportRun | null = null;
  private timed: TimedActivity | null = null;
  private records = readSportRecords();
  private sampledAt = 0;
  onResult?: (result: { routeId: string; discipline: string }) => void;

  constructor(private readonly source: SportSource) {}

  get current(): SportRun | null { return this.run; }
  get active(): boolean { return this.run?.state === 'active' || this.timed !== null; }

  load(records?: SportRecords): void {
    this.run = null;
    this.timed = null;
    this.records = records ?? readSportRecords();
  }

  serialize(): SportRecords { return this.records; }

  recordGhost(routeId: string, ghost: SportGhost): void { this.records = recordSportGhost(this.records, routeId, ghost); }

  start(route: SportRoute): boolean {
    if (this.active || !this.eligible) return false;
    this.run = startSportRun(route, this.source.player.pos);
    this.sampledAt = this.source.simTime;
    return true;
  }

  /** Starts a timed activity whose finish is dynamic rather than a fixed sports gate (for example, a chase). */
  startTimer(routeId: string, discipline: string): boolean {
    if (this.active || !this.eligible || !validRecordId(routeId) || !validRecordId(discipline)) return false;
    this.timed = { routeId, discipline, startedAt: this.source.simTime };
    return true;
  }

  /** Finishes an active timed activity and records one result in the shared sports format. */
  finishTimer(score = 0): SportResult | null {
    const activity = this.timed;
    if (!activity || !this.eligible || !Number.isSafeInteger(score) || score < 0) return null;
    const seconds = this.source.simTime - activity.startedAt;
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    const result: SportResult = { routeId: activity.routeId, discipline: activity.discipline, seconds, score };
    this.records = recordSportResult(this.records, result);
    this.timed = null;
    return result;
  }

  /** Jediné utkání se skóre a ručním koncem, uložené do stejné místní tabulky disciplín. */
  startScore(id: string, discipline: string): boolean {
    if (this.active || !this.eligible) return false;
    this.run = startSportScoreRun(id, discipline, this.source.player.pos);
    this.sampledAt = this.source.simTime;
    return true;
  }

  finishScore(): boolean {
    if (this.run?.state !== 'active' || !this.run.scoreOnly) return false;
    this.run = finishSportScoreRun(this.run);
    if (this.run.state !== 'done') return false;
    this.records = recordSportResult(this.records, this.run.result);
    return true;
  }

  /** Volné kombo z ulice: zapíše jen skóre disciplíny a řekne, zda je to nový rekord. */
  recordScore(discipline: string, score: number): boolean {
    if (this.source.player.godMode || score <= (this.records.disciplineScores[discipline] ?? 0)) return false;
    const before = this.records;
    this.records = recordSportResult(before, { routeId: discipline, discipline, seconds: 1, score, recordTime: false });
    return this.records !== before;
  }

  cancel(teleported = false): void {
    this.timed = null;
    if (this.run) this.run = cancelSportRun(this.run, teleported ? 'teleport' : 'cancelled');
  }

  trick(id: string, points: number): void {
    if (this.run) this.run = sportTrick(this.run, id, points);
  }

  land(clean: boolean): void {
    if (this.run) this.run = sportLanding(this.run, clean);
  }

  /** Records the final grade. Race placement is known after the finish gate, so amend the same
   * session result and pass it through the normal record validation once more. */
  grade(points: number): void {
    if (!Number.isSafeInteger(points) || points < 0 || !this.run) return;
    if (this.run.state === 'active') {
      this.run = { ...this.run, score: Math.max(this.run.score, points), combo: null };
    } else if (this.run.state === 'done') {
      this.run = { ...this.run, result: { ...this.run.result, score: Math.max(this.run.result.score, points) } };
      this.records = recordSportResult(this.records, this.run.result);
    }
  }

  update(): SportResult | null {
    if (this.timed) {
      if (!this.eligible) this.timed = null;
      return null;
    }
    if (this.run?.state !== 'active') return null;
    if (!this.eligible) {
      this.run = cancelSportRun(this.run, 'mode');
      return null;
    }
    const now = this.source.simTime;
    this.run = sampleSportRun(this.run, this.source.player.pos, now - this.sampledAt);
    this.sampledAt = now;
    if (this.run.state === 'done') {
      this.records = recordSportResult(this.records, this.run.result);
      this.onResult?.({ routeId: this.run.result.routeId, discipline: this.run.result.discipline });
      return this.run.result;
    }
    return null;
  }

  private get eligible(): boolean { return this.source.canTravel && !this.source.player.godMode; }
}

const validRecordId = (id: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);
