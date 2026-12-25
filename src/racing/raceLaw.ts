// Úzké rozhraní na policii (#1144), domluvené s vláknem Zákon a dovednosti (#242). Závod jen hlásí, co se děje, a čte
// výsledek. Rychlost a červenou dál hlásí roads.offences; ujíždění hlídce a jízdu se zákazem řízení si zákon zjistí sám.
export interface RaceLawEvent {
  /** stálé po celý závod, hledanost ho nepočítá dvakrát */
  id: string;
  kind: 'start' | 'drive' | 'crash' | 'finish' | 'abandon';
  x: number;
  z: number;
  kmh: number;
  limit: number;
  /** sraz s více auty, ne sólo jízda */
  organised: boolean;
}

export interface MeetNotice { id: string; x: number; z: number; people: number }

export interface RaceLaw {
  /** `drive` posílá závod nejvýš jednou za sekundu */
  report(event: RaceLawEvent): void;
  /** stopped = hlídka hráče zastavila, závod končí a sázka propadá */
  status(): 'clear' | 'pursued' | 'stopped';
  meetStarted(meet: MeetNotice): void;
  meetEnded(id: string): void;
  /** hlídka přijela na sraz; volá zákon, nastavuje závod */
  onMeetRaided?: (id: string) => void;
}

/** Závod bez policie pro testy; v simulaci je to game.raceLaw ze src/law/raceLaw.ts. */
export const noLaw = (): RaceLaw => ({ report: () => {}, status: () => 'clear', meetStarted: () => {}, meetEnded: () => {} });
