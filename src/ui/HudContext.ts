import type { Game } from '../core/Game';
import { t } from '../i18n';
import { PlaceSign, upcomingStops, type HudMode } from './hudGlance';

const EVERY_MS = 250;

/** Čtyřikrát za sekundu zjistí, co HUD v této chvíli potřebuje: podobu, ulici, jízdu MHD a viditelnost údajů. */
export class HudContext {
  private last = -Infinity;
  private sign = new PlaceSign();
  private open = false;
  private rolling = 0;

  constructor(private g: Game) {}

  update(): void {
    const { g } = this, now = performance.now();
    const open = g.input.uiOpen || g.paused;
    // Otevření telefonu ukáže všechny údaje hned, ostatní změny počkají na další vzorek.
    if (now - this.last < EVERY_MS && open === this.open) return;
    this.last = now;
    this.open = open;
    const mode = this.mode();
    g.hud.setMode(mode);
    g.hud.glance({ now, mode, all: open || g.settings.hudFull, // služební průkaz platí celou směnu
      ticket: g.inspector.active ? Infinity : g.economy.ticketMinutes });
    this.place(now, mode);
    this.ride();
    // Nápověda k vystoupení zmizí po pěti sekundách jízdy; nabídku na E (např. vjezd) nechá vidět.
    const moving = mode === 'car' && Math.abs(g.vehicles.current?.speed ?? 0) > 3;
    if (!moving) this.rolling = 0; else if (!this.rolling) this.rolling = now;
    g.hud.setCruise(moving && now - this.rolling > 5_000 && !g.offerKeys.e);
  }

  private mode(): HudMode {
    const { player, vehicles } = this.g;
    if (!this.g.outdoors || player.mode === 'interior') return 'indoor';
    if (player.mode === 'transit') return 'transit';
    if (player.mode === 'vehicle') return vehicles.current?.kind === 'plane' ? 'flight' : 'car';
    return 'foot';
  }

  private place(now: number, mode: HudMode): void {
    const graph = mode === 'foot' || mode === 'car' ? this.g.roads.graph : null, p = this.g.cityPos;
    const edge = graph?.nearest(p.x, p.z, null, 24, e => graph.nameOf(e) !== undefined);
    this.g.hud.setPlace(this.sign.update(edge ? graph!.nameOf(edge.edge) : undefined, now));
  }

  private ride(): void {
    const car = this.g.transitSys.riding;
    if (!car) { this.g.hud.setRide(null); return; }
    const { route, variant } = car.line, names = variant.stops.map(s => s.name);
    const stops = upcomingStops(names, car.dwell > 0 && car.stoppedAt >= 0 ? car.stoppedAt : car.next, car.exitAt);
    this.g.hud.setRide({
      line: car.historic ? '41' : route.short, color: route.color,
      to: t('hud.ride.to', { headsign: variant.headsign }),
      stop: stops[0] ?? variant.headsign, standing: car.dwell > 0, stops: stops.slice(1),
    });
  }
}
