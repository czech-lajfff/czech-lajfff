import type { BufferGeometry, Mesh, MeshBasicMaterial, Points, PointsMaterial } from 'three';
import type { Attractions } from './Attractions';
import { VENUES, venueStatus } from './calendar';
import { dateKey } from '../activities/purchaseLogic';
import { modeRules } from '../core/gameMode';
import { scheduledOffer, showStartLabel, SHOW_MINUTES, type showState } from './performanceLogic';
import { formatKc } from '../core/util';
import { t } from '../i18n';

/** Jedna vstupenka = jeden pořad; žádná celodenní průkazka do sálu. */
export function planetariumDesk(a: Attractions, x: number, z: number): void {
  const { ctx, deps: { interiors } } = a;
  const near = () => ctx.canTravel && Math.hypot(x - ctx.player.pos.x, z - ctx.player.pos.z) < 2.4;
  if (!near()) return;
  const status = () => venueStatus('planetarium', a.day, a.hour);
  const current = () => scheduledOffer(ctx.gameMode, 'planetarium', dateKey(ctx.time.today), ctx.time.seconds);
  const show = current();
  if (modeRules[ctx.gameMode].documentedActivities && !show) {
    ctx.hud.dialog(t('show.planetarium'), t('show.noOffer'), []);
    return;
  }
  const price = show?.price ?? VENUES.planetarium.price;
  const st = status();
  const paid = a.hasTicket('planetarium'); // dříve prodaný denní lístek lze použít právě jednou
  ctx.hud.dialog(t('show.planetarium'), `<p>${st.text}</p><p>${t(show ? 'show.planetScheduled' : 'show.planetOffer', { min: SHOW_MINUTES.planetarium, time: show ? showStartLabel(show.start) : '' })}</p>`,
    (show || st.open) ? [{ label: t(paid ? 'museum.enter' : 'museum.buyEnter', { price: formatKc(price) }), action: async () => {
      if (!near() || !await a.prepareInterior('planetarium') || !near()) return;
      if (show !== current() || (!show && !status().open) || paid !== a.hasTicket('planetarium')) { planetariumDesk(a, x, z); return; }
      if (!paid && !ctx.economy.canSpend(price)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
      const startsAt = show ? ctx.time.abs + show.start - ctx.time.seconds : undefined;
      interiors.enter('planetarium', t('show.planetarium'), x, z, 1, undefined, { afterEnter: scene => {
        // Peníze i starší lístek se spotřebují až uvnitř sálu.
        if (!paid) { ctx.economy.spend(price, t('show.planetarium'), true); ctx.audio.coin(); }
        a.tickets.delete('planetarium');
        const stars = scene.getObjectByName('planetarium:stars') as Points<BufferGeometry, PointsMaterial>;
        const dome = scene.getObjectByName('planetarium:dome') as Mesh<BufferGeometry, MeshBasicMaterial>;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const angle = 3 * Math.PI / 7, sx = Math.cos(angle) * 5.1, sz = Math.sin(angle) * 5.1;
        interiors.performance.start(scene, 'planetarium', { x: sx, z: sz, y: .60, pitch: -.57, heading: Math.atan2(-sx, -sz) },
          frame => drawPlanetarium(stars, frame, reduced), () => {
            scene.remove(stars);
            stars.geometry.dispose();
            stars.material.dispose();
            dome.material.dispose();
          }, startsAt);
      } });
    } }] : []);
}

const SKY_COLOURS = [0xffe6cc, 0xffffff, 0xb1ccff, 0xe7d2ff];
export function drawPlanetarium(stars: Points<BufferGeometry, PointsMaterial>, frame: ReturnType<typeof showState>, reduced: boolean): void {
  stars.rotation.y = (reduced ? frame.cue / 4 : frame.progress) * Math.PI * 2;
  stars.material.color.setHex(SKY_COLOURS[frame.cue]);
  stars.material.opacity = frame.cue === 0 ? Math.min(1, .2 + frame.seconds / 150) : 1;
}
