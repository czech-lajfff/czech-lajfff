import * as THREE from 'three';
import { formatKc } from '../core/util';
import { t, type TKey } from '../i18n';
import type { Attractions } from './Attractions';
import { venueStatus } from './calendar';
import { DISTRICT_VENUES, type DistrictId } from './districtVisitSites';
import { Kit } from './interiorKit';

export function openDistrictVisit(a: Attractions, id: DistrictId, x: number, z: number): void {
  const { ctx } = a;
  const nearDoor = () => ctx.canTravel && Math.hypot(ctx.player.pos.x - x, ctx.player.pos.z - z) < 2.4;
  if (!nearDoor()) return;
  const place = DISTRICT_VENUES[id];
  const status = venueStatus(id, a.day, a.hour);
  const day = a.today;
  const price = place.price;
  const owned = !price || a.hasTicket(id);
  const action = () => {
    // Mezitím mohou zavřít nebo se může změnit herní datum či poloha hráče.
    if (!nearDoor() || day !== a.today || !a.isOpen(id)) {
      ctx.hud.notify(t('district.entryChanged'), 'info');
      return;
    }
    const pay = !price || a.hasTicket(id) ? undefined : a.ticketOnEntry(id, price, place.name);
    if (pay === null) return;
    a.deps.interiors.enter(id, place.name, x, z, 1, undefined, { afterEnter: pay });
  };
  const ticket = t(`district.${id}.ticket`);
  const details = price ? t('attr.priceTxt', { price: formatKc(price), ticket }) : ticket;
  const opts = status.open ? [{ label: owned ? t('attr.enter') : t('attr.buyEnter', { price: formatKc(price) }), action }] : [];
  let statusText = status.text;
  if (id === 'celnice' && !status.open) {
    const hours = place.hours(a.day, a.hour);
    if (hours?.lastEntry !== undefined && a.hour >= hours.lastEntry && a.hour < hours.close) {
      statusText = t('district.celnice.boxOfficeClosed');
    }
  }
  ctx.hud.dialog(place.name, `<p>${statusText}</p><p>${details}${owned && price ? t('attr.ticketOwned') : ''}</p>`, opts);
}

export function registerDistrictVisits(a: Attractions): void {
  const info = (title: TKey, body: TKey) => () => a.ctx.hud.dialog(t(title), `<p>${t(body)}</p>`, []);
  const reg = a.deps.interiors.custom;
  for (const id of ['savarin', 'celnice'] as const) {
    reg.set(id, (_name, exit) => {
      // Obecná kapesní výstavní síň, nikoli reprodukce současných interiérů, instalací nebo exponátů.
      const k = new Kit({ x0: -4.5, x1: 4.5, z0: -7, z1: 6 });
      const accent = id === 'savarin' ? '#536756' : '#686052';
      k.shell(4, '#a0917b', '#e3dace', '#ece7d9');
      k.box(1.7, 2.75, 0.14, [0, 1.375, 5.94], '#645c51');
      for (const [i, side] of [-1, 1].entries()) {
        const panel = i === 0 ? 'first' : 'second';
        const title = `district.${id}.${panel}` as const;
        const z = i * 4 - 3;
        k.box(0.10, 1.75, 2.8, [side * 4.44, 1.76, z], accent);
        k.box(0.12, 0.08, 1.7, [side * 4.42, 2.27, z], '#e3dace');
        for (let row = 0; row < 3; row++) k.box(0.12, 0.04, 1.52 - row * 0.23, [side * 4.42, 1.9 - row * 0.13, z], '#c3c0ae');
        k.spot(side * 3.6, z, title, info(title, `${title}Info`));
      }
      k.spot(0, 5.5, 'ix.leave', exit);
      k.scene.add(new THREE.HemisphereLight('#fff0dd', '#9d8b7b', 1.7));
      return k.finish({ x: 0, z: 3.8 });
    });
  }
}
