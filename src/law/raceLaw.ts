import type { WantedIncident, WantedState } from './wanted';

/** Událost nočního závodu; `id` je stálé pro celou jízdu, `drive` stačí hlásit jednou za sekundu. */
export interface RaceEvent {
  id: string;
  kind: 'start' | 'drive' | 'crash' | 'finish' | 'abandon';
  x: number; z: number;
  kmh: number;
  limit: number;
  /** sraz s více auty, ne sólo jízda */
  organised: boolean;
}
export type RaceStatus = 'clear' | 'pursued' | 'stopped';

export interface RaceLawDeps {
  wanted: { readonly state: WantedState; report(incident: WantedIncident, now: number): WantedState };
  now(): number;
  cameraSees(x: number, z: number): boolean;
  /** hlídka hráče právě řeší nebo zadržela */
  held(): boolean;
}

/** O kolik km/h nad limit musí auto jet, aby si ho někdo všiml jako závodníka. */
export const RACE_SPEED_MARGIN = 40;
/** Sraz přitáhne policii tím dřív, čím víc je na něm lidí. */
export const raidDelay = (people: number): number => Math.max(240, 900 - 30 * Math.max(0, people));

/** Převádí závody na společnou hledanost; peníze ani body tu nejsou. */
export class RaceLaw {
  private reported = new Set<string>();
  private meets = new Map<string, number>();
  onMeetRaided?: (id: string) => void;
  constructor(private readonly deps: RaceLawDeps) {}

  report(e: RaceEvent): void {
    if (e.kind === 'finish' || e.kind === 'abandon') { this.reported.delete(e.id); return; }
    const reckless = e.kind === 'crash' || (e.kind === 'drive' && e.kmh > e.limit + RACE_SPEED_MARGIN);
    if (!reckless || this.reported.has(e.id)) return;
    const camera = this.deps.cameraSees(e.x, e.z);
    // Sólo jízdu bez kamery a bez nehody nikdo nenahlásí.
    if (!camera && !e.organised && e.kind !== 'crash') return;
    this.reported.add(e.id);
    this.deps.wanted.report({ id: `race:${e.id}`, kind: 'race', role: 'initiator', called: true, filmed: camera,
      observers: [{ id: 'neighbour', kind: 'witness' }, ...(camera ? [{ id: 'street', kind: 'camera' as const }] : [])] }, this.deps.now());
  }

  status(): RaceStatus {
    return this.deps.held() ? 'stopped' : this.deps.wanted.state.level > 0 ? 'pursued' : 'clear';
  }

  meetStarted(meet: { id: string; people: number }): void { this.meets.set(meet.id, this.deps.now() + raidDelay(meet.people)); }
  meetEnded(id: string): void { this.meets.delete(id); }
  update(): void {
    const now = this.deps.now();
    for (const [id, at] of this.meets) if (now >= at) { this.meets.delete(id); this.onMeetRaided?.(id); }
  }
}
