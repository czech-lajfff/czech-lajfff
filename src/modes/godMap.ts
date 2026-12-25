import type { Game } from '../core/Game';
import { LANDMARKS } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';

/** Mapa musí být čitelná už při prvním otevření, než worker dopočítá přehledovou texturu. */
export function travelMap(canvas: HTMLCanvasElement, g: Game, choose: (x: number, z: number) => void): void {
  const ctx = canvas.getContext('2d')!, b = g.world.bbox;
  const sx = canvas.width / (b.maxX - b.minX), sz = canvas.height / (b.maxZ - b.minZ);
  const px = (x: number) => (x - b.minX) * sx, pz = (z: number) => (z - b.minZ) * sz;
  const line = (coords: ArrayLike<number>) => {
    ctx.moveTo(px(coords[0]), pz(coords[1]));
    for (let i = 2; i < coords.length; i += 2) ctx.lineTo(px(coords[i]), pz(coords[i + 1]));
  };
  ctx.fillStyle = '#9b9e8d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const layer = g.terrain.overview;
  if (layer) {
    const r = layer.rect;
    ctx.drawImage(layer.bitmap, px(r.minX), pz(r.minZ), (r.maxX-r.minX)*sx, (r.maxZ-r.minZ)*sz);
  } else {
    ctx.fillStyle = '#497e97';
    for (const a of g.world.base.water) {
      ctx.beginPath(); line(a.p);
      for (const hole of a.holes ?? []) line(hole);
      ctx.fill('evenodd');
    }
    for (const route of g.transit.routes) {
      const shape = route.variants[0]?.shape;
      if (route.mode !== 'metro' || !shape?.length) continue;
      ctx.strokeStyle = route.color; ctx.beginPath(); line(shape); ctx.stroke();
    }
  }
  ctx.font = '12px system-ui'; ctx.lineWidth = 2;
  for (const lm of LANDMARKS) {
    const [x,z] = toLocal(lm.lat,lm.lon);
    ctx.fillStyle = '#ffcb36'; ctx.strokeStyle = '#4d3710';
    ctx.fillRect(px(x)-1.5,pz(z)-1.5,3,3); ctx.strokeRect(px(x)-1.5,pz(z)-1.5,3,3);
  }
  for (const lm of LANDMARKS.filter(l => ['hrad','letna','vysehrad'].includes(l.id))) {
    const [x,z] = toLocal(lm.lat,lm.lon);
    ctx.strokeStyle = '#192731'; ctx.fillStyle = 'white';
    ctx.strokeText(lm.name,px(x)+4,pz(z)-3); ctx.fillText(lm.name,px(x)+4,pz(z)-3);
  }
  ctx.fillStyle = 'white'; ctx.strokeStyle = '#aa3427';
  ctx.beginPath(); ctx.arc(px(g.player.pos.x),pz(g.player.pos.z),4,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#192731'; ctx.fillRect(0, canvas.height-18,canvas.width,18);
  ctx.fillStyle = '#eee'; ctx.font = '11px system-ui'; ctx.fillText(t('map.attribution'),5,canvas.height-5);
  canvas.onclick = e => {
    const r = canvas.getBoundingClientRect();
    choose(b.minX+(e.clientX-r.left)/r.width*(b.maxX-b.minX), b.minZ+(e.clientY-r.top)/r.height*(b.maxZ-b.minZ));
  };
}
