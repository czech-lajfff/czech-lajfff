import * as THREE from 'three';
import type { Places, Door } from '../activities/Places';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import type { BuiltInterior } from '../interiors/Interiors';
import type { Attractions } from './Attractions';
import { hhmm, venueStatus } from './calendar';
import { Kit } from './interiorKit';
import { line41Departures, nextLine41Departure, TRANSPORT_MUSEUM } from './transportMuseumSchedule';
import { modeRules } from '../core/gameMode';
import { line41DayForMode, line41DeparturePrecision, line41WinterBreak } from '../transit/historicTramSchedule';

const ID = 'transportMuseum';
const NAME = 'mhdMuseum.name';

export function registerTransportMuseum(a: Attractions, places: Places): void {
  a.deps.interiors.custom.set(ID, (_name, exit) => buildTransportMuseum(a, exit));
  places.venueDoors.set(TRANSPORT_MUSEUM.poi, {
    ...TRANSPORT_MUSEUM,
    name: () => t(NAME),
    open: (door) => openMuseum(a, door),
  });
}

function openMuseum(a: Attractions, door: Door): void {
  const { ctx } = a;
  if (!ctx.canTravel) return;
  const status = () => venueStatus(ID, a.day, a.hour);
  const hasTicket = () => a.tickets.get(ID) === a.today;
  const name = t(NAME), ticket = t('mhdMuseum.ticket');
  const price = formatKc(TRANSPORT_MUSEUM.adult);
  const st = status(), owned = hasTicket();
  const enter = () => {
    // Stav se může změnit i během otevřeného dialogu.
    if (!ctx.canTravel) return;
    if (!status().open) { ctx.hud.notify(status().text, 'info'); return; }
    const pay = hasTicket() ? undefined : a.ticketOnEntry(ID, TRANSPORT_MUSEUM.adult, ticket);
    if (pay === null) return;
    a.deps.interiors.enter(ID, name, door.x, door.z, door.seed, undefined, { afterEnter: pay });
  };
  ctx.hud.dialog(name, `<p>${st.text}</p><p>${t('attr.priceTxt', { price, ticket })}${owned ? t('attr.ticketOwned') : ''}</p>
    <p><strong>${t('mhdMuseum.line')}</strong> · ${line41Info(a.day, a.hour, modeRules[ctx.gameMode].documentedActivities)}</p><p>${t('mhdMuseum.lineBoardHint', helpKeys(ctx.input.bindings))}</p>`,
    st.open ? [{ label: owned ? t('attr.enter') : t('attr.buyEnter', { price }), action: enter }] : []);
}

export function line41Info(day: Attractions['day'], hour: number, documentedActivities = true): string {
  const state = line41DayForMode(day, documentedActivities);
  if (state === 'offSeason') {
    return t(line41WinterBreak(day) ? 'transit.historic41.winterPause' : 'mhdMuseum.line.offSeason');
  }
  if (state === 'unpublished') return t('transit.historic41.unpublished');
  if (state === 'noService') return t('mhdMuseum.line.noService');
  if (state === 'modelSchedule') {
    const times = line41Departures(day, documentedActivities).filter(minute => minute >= hour * 60).slice(0, 3);
    return times.length
      ? t('mhdMuseum.line.modelSchedule', { times: times.map(minute => hhmm(minute / 60)).join(', ') })
      : t('mhdMuseum.line.modelFinished');
  }
  if (line41DeparturePrecision(day, documentedActivities) === 'approximate') return t('mhdMuseum.line.service');
  const minute = nextLine41Departure(day, hour, documentedActivities);
  if (minute !== undefined) return t('mhdMuseum.line.next', { time: hhmm(minute / 60) });
  return t(line41Departures(day, documentedActivities).length ? 'mhdMuseum.line.done' : 'mhdMuseum.line.service');
}

/** Dvounápravové vozy pro expozici, nikoli kopie konkrétních vozidel. */
function historicCar(k: Kit, x: number, z: number, motor: boolean): void {
  const w = 2.15, len = motor ? 8.2 : 7.3;
  const paint = motor ? '#801f24' : '#334e3f', cream = '#e5cda0', trim = '#60462f', glass = '#354851';
  k.box(w, 0.3, len, [x, 0.72, z], '#252425');
  k.box(w, 0.91, len - 0.2, [x, 1.28, z], paint);
  k.box(w + 0.04, 0.062, len, [x, 1.72, z], cream);
  k.box(w - 0.2, 1.1, len - 2.05, [x, 2.26, z], cream);
  // Zaoblený příčný profil střechy, zploštělý šestiúhelníkový plášť bez textury.
  const roof = new THREE.Shape();
  roof.moveTo(-1.13, 0); roof.lineTo(-1.06, 0.13); roof.lineTo(-0.74, 0.24);
  roof.lineTo(0.74, 0.24); roof.lineTo(1.06, 0.13); roof.lineTo(1.13, 0); roof.closePath();
  k.geo(new THREE.ExtrudeGeometry(roof, { depth: len - 0.05, bevelEnabled: false }), [x, 2.83, z - len / 2], '#554944');

  for (const side of [-1, 1]) {
    const sx = x + side * (w - 0.2) / 2;
    for (let i = -2; i <= 2; i++) {
      k.box(0.045, 0.85, 0.94, [sx, 2.26, z + i * 1.04], trim);
      k.box(0.051, 0.72, 0.81, [sx, 2.28, z + i * 1.04], glass);
      k.box(0.06, 0.035, 0.81, [sx, 2.51, z + i * 1.04], trim);
    }
    for (const end of [-1, 1]) {
      const doorZ = z + end * (len / 2 - 0.62);
      k.box(0.09, 1.98, 0.72, [x + side * 0.96, 1.80, doorZ], trim);
      k.box(0.10, 0.85, 0.55, [x + side * 0.99, 2.29, doorZ], glass);
      k.box(0.31, 0.105, 0.82, [x + side * 1.01, 0.48, doorZ], '#332925');
      const ez = z + end * len / 2;
      k.box(0.67, 1.05, 0.20, [x + side * 0.40, 2.25, ez - end * 0.11], cream);
      k.box(0.55, 0.82, 0.042, [x + side * 0.40, 2.24, ez], glass);
      k.geo(new THREE.CylinderGeometry(0.34, 0.34, 0.13, 12), [x + side * 0.718, 0.37, z + end * 1.56], '#2b292a', [0, 0, Math.PI / 2]);
    }
    const ez = z + side * len / 2;
    k.box(0.18, 0.18, 0.4, [x, 0.63, ez + side * 0.14], '#302d2c');
    if (motor) k.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.17, 12), [x, 1.27, ez], '#d0b680', [Math.PI / 2, 0, 0]);
  }
  if (motor) {
    // Nízký obloukový sběrač se dvěma rameny.
    k.box(0.9, 0.13, 1.07, [x, 3.08, z], '#382e2b');
    for (const side of [-1, 1]) k.geo(new THREE.BoxGeometry(0.045, 0.8, 0.045), [x + side * 0.37, 3.44, z - 0.25], '#382e2b', [-0.52, 0, 0]);
    k.box(1.12, 0.055, 0.11, [x, 3.78, z - 0.44], '#242124');
  }
  k.solid(x - 1.19, z - len / 2 - 0.3, x + 1.19, z + len / 2 + 0.3);
}

function buildTransportMuseum(a: Attractions, exit: () => void): BuiltInterior {
  const k = new Kit({ x0: -7.5, x1: 7.5, z0: -10, z1: 10 });
  k.shell(6, '#82746a', '#c2b49b', '#847568');
  const dark = '#6e4c40';
  for (const z of [-8, -4, 0, 4, 8]) {
    k.box(15, 0.28, 0.19, [0, 5.26, z], dark);
    for (const side of [-1, 1]) {
      const x = side * 7.39;
      k.box(0.24, 6, 0.29, [x, 3, z], dark);
      if (z !== 8) {
        k.box(0.08, 2.16, 2.42, [x, 3.62, z + 2], dark);
        k.geo(new THREE.BoxGeometry(0.08, 1.93, 2.17), [x - side * 0.07, 3.62, z + 2], '#bcc9c3', [0, 0, 0], undefined, true);
        for (const q of [-0.38, 0.38]) k.box(0.10, 1.93, 0.052, [x - side * 0.11, 3.62, z + 2 + q], dark);
        k.box(0.10, 0.052, 2.17, [x - side * 0.11, 3.48, z + 2], dark);
      }
    }
  }
  for (const x of [-3.6, 3.6]) {
    k.box(2.68, 0.01, 20, [x, 0.005, 0], '#655c55');
    for (const g of [-0.72, 0.72]) {
      k.box(0.14, 0.018, 20, [x + g, 0.012, 0], '#423c38');
      k.box(0.046, 0.022, 20, [x + g, 0.015, 0], '#958777');
    }
    k.box(2.85, 4.65, 0.13, [x, 2.325, -9.93], '#4c4a40');
    for (let i = -5; i <= 5; i++) k.box(0.024, 4.46, 0.045, [x + i * 0.242, 2.31, -9.84], '#393a32');
    k.box(0.07, 4.46, 0.06, [x, 2.31, -9.82], '#242a26');
  }
  historicCar(k, -3.6, -1.65, true);
  historicCar(k, 3.6, 0.25, false);
  k.box(1.7, 2.55, 0.16, [0, 1.275, 9.91], '#4a392d');
  for (const [x, key] of [[-1.6, 'mhdMuseum.motor'], [1.6, 'mhdMuseum.trailer']] as const) {
    const z = x < 0 ? 2.3 : 3.8;
    k.box(0.08, 0.91, 0.08, [x, 0.455, z], dark);
    k.box(0.53, 0.07, 0.36, [x, 0.95, z], '#d9bb8a');
    k.spot(x, z, key, () => a.ctx.hud.notify(t(`${key}.info`), 'info', 7000));
  }
  k.spot(0, 9.2, 'ix.leave', exit);
  k.scene.add(new THREE.HemisphereLight('#fff0d6', '#857269', 2.15));
  const daylight = new THREE.DirectionalLight('#e4eeff', 1.7);
  daylight.position.set(-5, 6, 1);
  k.scene.add(daylight);
  return k.finish({ x: 0, z: 7.9 });
}
