import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { fmtDist, fmtNum, t } from '../i18n';
import type { RoadMissions } from '../missions/RoadMissions';
import type { Point } from '../missions/MissionRunner';
import type { Courier } from '../activities/Courier';
import type { EmploymentDesk } from '../activities/EmploymentDesk';
import type { TaxiJob } from '../activities/TaxiJob';
import { ratingKinds } from '../missions/rating';
import { careerNames } from './phoneCareer';
import type { ServiceDuty } from '../missions/ServiceDuty';
import type { InspectorJob } from '../transit/InspectorJob';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Maps } from './Maps';
import type { PhoneApp } from './Phone';

/** Na mapu patří poloha vozu při hledání, ne živá reference na jeho podvozek. */
export function nearestTaxi(from: Point, fleet: readonly { kind: string; occupied: boolean; queueOnly?: boolean; pos: Point }[]): Point | null {
  let nearest: Point | null = null, best = Infinity;
  for (const v of fleet) {
    if (v.kind !== 'taxi' || v.occupied || v.queueOnly) continue;
    const d = Math.hypot(v.pos.x - from.x, v.pos.z - from.z);
    if (d < best) { best = d; nearest = { x: v.pos.x, z: v.pos.z }; }
  }
  return nearest;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function phoneJobs(ctx: GameCtx, missions: RoadMissions, courier: Courier, fleet: VehicleManager, maps: Maps, inspector: InspectorJob, employment: EmploymentDesk, taxi: TaxiJob, duty: ServiceDuty, closePhone: () => void): PhoneApp {
  const page = (): [string, string] => {
    const m = missions.current, cs = courier.stats, ts = missions.taxiStats;
    const active = m ? t('jobs.current', { job: t(m.kind === 'taxi' ? 'mission.taxi' : m.kind === 'ambulance' ? 'ems.service' : 'courier.app'),
      step: m.step + 1, total: m.objectives.length, place: maps.missionPoint?.label ?? '' }) : missions.activeTitle();
    const stats = (job: string, count: number, earned: number) => t('jobs.summary', { job, count: fmtNum(count), earned: formatKc(earned) });
    // taxi a kurýr mají vlastní starší součty, ostatní profese berou výplaty z kariéry
    const others = ratingKinds.flatMap((kind) => {
      const row = missions.ratings[kind];
      return !row?.completed || kind === 'taxi' || kind === 'courier' ? [] : ['<br>' + stats(t(careerNames[kind]), row.completed, row.pay + row.tips)];
    }).join('');
    const find = !missions.busy() && !taxi.active && (!taxi.duty.real || taxi.duty.permitted) ? `<button data-a="jobs:taxi">${t('jobs.findTaxi')}</button>` : '';
    const other = `<button data-a="courier">${t('jobs.deliveryOffers')}</button><button data-a="tramdriver">${t('phone.app.tramDriver')}</button>`, offers = taxi.dispatchHtml();
    return [t('jobs.missionTitle'), `${active ? `<h3>${t('jobs.active')}</h3><p>${escape(active)}</p>` : ''}
      <h3>${t('jobs.offers')}</h3>${taxi.duty.phoneSection(find, other, offers !== '')}
      ${offers}
      ${duty.phoneSection()}
      ${inspector.phoneSection()}
      ${employment.phoneSection()}
      <h3>${t('jobs.stats')}</h3><p>${stats(t('mission.taxi'), ts.completed, ts.earned)}<br>
      ${stats(t('courier.app'), cs.deliveries, cs.earned)}${cs.cancelled ? t('courier.historyCancelled', { n: cs.cancelled }) : ''}${others}</p>`];
  };
  return { id: 'mission-work', icon: '💼', get label() { return t('jobs.missionTitle'); }, open: page,
    act(a, v) {
      if (a === 'jobs:take') {
        if (taxi.take(Number(v))) { closePhone(); return; }
        ctx.hud.notify(t('taxi.taken'));
        return page();
      }
      if (a === 'jobs:inspector') { inspector.toggle(); return page(); }
      if (a === 'jobs:taxiDuty') { taxi.duty.act(String(v)); return page(); }
      if (a === 'jobs:duty') { duty.act(String(v)); return page(); }
      if (a === 'jobs:employment') { employment.act(String(v)); return page(); }
      if (a !== 'jobs:taxi') return;
      const p = ctx.cityPos, at = nearestTaxi(p, fleet.vehicles);
      if (at && !missions.busy()) {
        maps.waypoint = { ...at, get label() { return t('mission.taxi'); } };
        ctx.hud.notify(t('jobs.marked', { dist: fmtDist(Math.hypot(p.x - at.x, p.z - at.z)) }));
      } else if (!at) ctx.hud.notify(t('jobs.noTaxi'));
      return page();
    } };
}
