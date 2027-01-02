import type { Vehicle } from '../vehicles/Vehicles';
import type { IlsReading } from '../airport/landing';
import { FLAP_LABELS, stallSpeed, approachSpeed } from '../vehicles/flightModel';
import { t, fmtPct, fmtNum } from '../i18n';
import { helpKeys } from './keyLabels';

/**
 * Přístroje letadla na HUD: rychlost, výška, stoupání, plyn, klapky, podvozek, brzdy a přistávací vodítko
 * (ILS: kurzový a sestupový ukazatel, vzdálenost k prahu, rady). Zobrazí se jen v letadle.
 */
export class FlightHud {
  private el: HTMLDivElement;
  private main: HTMLDivElement;
  private sub: HTMLDivElement;
  private ils: HTMLDivElement;
  private ilsText: HTMLDivElement;
  private loc: HTMLElement;
  private gs: HTMLElement;
  private hint: HTMLDivElement;
  private shown = false;
  private last = 0;

  constructor(private waterLevelAsl: number, private keys: () => Record<string, string> = () => helpKeys({})) {
    this.el = document.createElement('div');
    this.el.id = 'flight-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `<div class="fh-main"></div><div class="fh-sub"></div>
      <div class="fh-ils hidden"><div class="fh-ils-text"></div>
        <div class="fh-loc"><i></i><b></b></div><div class="fh-gs"><i></i><b></b></div></div>
      <div class="fh-hint"></div>`;
    const hud = document.getElementById('hud');
    (hud ?? document.body).appendChild(this.el);
    if (hud) new ResizeObserver(([entry]) => {
      hud.style.setProperty('--flight-h', `${Math.ceil(entry.borderBoxSize[0].blockSize)}px`);
    }).observe(this.el, { box: 'border-box' });
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.main = q('.fh-main'); this.sub = q('.fh-sub'); this.ils = q('.fh-ils'); this.ilsText = q('.fh-ils-text');
    this.loc = q('.fh-loc i'); this.gs = q('.fh-gs i'); this.hint = q('.fh-hint');
  }

  /** v: aktuální letadlo (null = skrýt), groundY = výška terénu pod letadlem */
  update(v: Vehicle | null, groundY: number, ils: IlsReading | null): void {
    const on = !!v && v.kind === 'plane';
    if (on !== this.shown) { this.shown = on; this.el.classList.toggle('hidden', !on); }
    if (!v || !on) return;
    const now = performance.now();
    if (now - this.last < 100) return;
    this.last = now;
    const spd = v.vel.length();
    const agl = Math.max(0, v.pos.y - groundY);
    const asl = v.pos.y + this.waterLevelAsl;
    const vs = v.vel.y;
    const stall = v.airborne && spd < stallSpeed(v.flaps) + 3;
    this.main.innerHTML = `<span>${Math.round(spd * 3.6)} <small>km/h</small></span><span>${Math.round(agl)} <small>${t('flight.agl')}</small></span><span>${vs >= 0 ? '↑' : '↓'} ${fmtNum(Math.abs(vs), 1, 1)} <small>m/s</small></span>`;
    this.sub.innerHTML = `${t('flight.throttle', { pct: fmtPct(v.throttle) })} · ${t('flight.flaps', { deg: FLAP_LABELS[v.flaps] })} · ${t(v.gearDown ? 'flight.gearDown' : 'flight.gearUp')}${v.braking ? ` · <b>${t('flight.brakes')}</b>` : ''} · ${t('flight.asl', { m: Math.round(asl) })}${stall ? ` · <b class="warn">${t('flight.stall')}</b>` : ''}`;
    const hints: string[] = [];
    // po vzletu (za prahem a výš než 40 m) vodítko nezobrazovat
    if (ils && ils.dist < 18000 && ils.dist > -ils.runway.length && !(ils.dist < -100 && ils.height > 40)) {
      this.ils.classList.remove('hidden');
      const km = ils.dist > 0 ? `${fmtNum(ils.dist / 1000, 1, 1)} km` : t('flight.onRunway');
      this.ilsText.textContent = t('flight.ils', { rwy: ils.end.id, dist: km, h: Math.round(ils.height), target: Math.round(ils.targetHeight) });
      // kosočtverec ukazuje, kde je osa / sestupová rovina vůči letadlu
      const lx = Math.max(-1, Math.min(1, -ils.locDeg / 2.5));
      const gy = Math.max(-1, Math.min(1, -ils.gsDeg / 1.4));
      this.loc.style.left = `${50 + lx * 46}%`;
      this.gs.style.top = `${50 + gy * 46}%`;
      if (v.airborne && ils.dist > 0) {
        if (Math.abs(ils.locDeg) > 0.7) hints.push(t(ils.locDeg > 0 ? 'flight.hint.left' : 'flight.hint.right'));
        if (ils.gsDeg > 0.5) hints.push(t('flight.hint.high', this.keys()));
        else if (ils.gsDeg < -0.5) hints.push(t('flight.hint.low'));
        if (ils.dist < 7000 && !v.gearDown) hints.push(t('flight.hint.gear', this.keys()));
        if (ils.dist < 6000 && v.flaps < 2) hints.push(t('flight.hint.flaps', this.keys()));
        if (spd > approachSpeed(v.flaps) + 10 && ils.dist < 6000) hints.push(t('flight.hint.fast', { kmh: Math.round(approachSpeed(v.flaps) * 3.6) }));
      }
    } else this.ils.classList.add('hidden');
    if (!v.airborne && spd > 3 && !v.braking && ils && ils.dist < 0) hints.push(t('flight.hint.brake'));
    if (stall) hints.unshift(t('flight.hint.stall'));
    this.hint.textContent = hints.slice(0, 2).join(' · ');
  }
}
