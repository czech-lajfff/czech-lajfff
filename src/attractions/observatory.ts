// Kopule na Petříně: dvojitý refraktor, pilíř s protizávažím a malá výstava meteoritů.
import * as THREE from 'three';
import type { Kit } from './interiorKit';
import type { Attractions } from './Attractions';
import { moonAt } from '../city/moon';
import { pragueUtcOffset, solarPosition } from '../city/sun';
import { planetSky, type Planet } from './ephemeris';
import { t } from '../i18n';

type Body = 'moon' | 'sun' | Planet;
const colors: Record<Body, string> = {
  moon: '#d3d5ca', sun: '#ffcf65', mercury: '#acaaa7', venus: '#efe3bd',
  mars: '#d89270', jupiter: '#e5c4a4', saturn: '#ddc796', uranus: '#a6d9db', neptune: '#81a8de',
};

/** Okulár je statická ilustrace v dialogu, bez dalšího průchodu WebGL. */
function eyepiece(body: Body, lit: number, waxing: boolean) {
  const size = body === 'moon' || body === 'sun' ? 71 : body === 'jupiter' ? 35 : body === 'saturn' ? 25 : 14;
  let detail = '';
  if (body === 'moon') {
    // Osvětlená polovina kruhu ± půlelipsa terminátoru: plocha světlé části = lit × plocha kotouče.
    const rx = size * Math.abs(1 - 2 * lit);
    detail = `<g transform="scale(${waxing ? 1 : -1} 1)"><path fill="${colors.moon}" d="M0 -71 A71 71 0 0 1 0 71 A${rx} 71 0 0 ${lit >= .5 ? 1 : 0} 0 -71Z"/></g>`;
    for (const [x,y,r] of [[-21,8,12],[18,-29,10],[28,34,8],[-34,-26,7],[5,18,4]]) {
      detail += `<circle cx="${x}" cy="${y}" r="${r}" fill="#10131b" opacity=".17"/>`;
    }
  } else if (body === 'saturn') {
    detail = '<ellipse rx="48" ry="9" transform="rotate(-16)" fill="none" stroke="#cfb88e" stroke-width="5"/>';
  } else if (body === 'jupiter') {
    detail = '<g clip-path="url(#disc)" fill="#ad7968"><path d="M-40 -15 Q0 -9 40 -16 V-9 Q0 -2 -40 -9Z M-40 8 Q0 16 40 7 V15 Q0 23 -40 15Z"/></g>';
  } else if (body === 'sun') {
    detail = '<g fill="#a36d46"><ellipse cx="-22" cy="12" rx="3" ry="2"/><circle cx="-16" cy="15" r="1.4"/></g>';
  }
  return `<svg aria-hidden="true" viewBox="-110 -110 220 220" style="display:block;width:min(100%,36vh);margin:auto"><defs><clipPath id="disc"><circle r="${size}"/></clipPath></defs><circle r="107" fill="#060911" stroke="#475362" stroke-width="4"/><circle r="${size}" fill="${body === 'moon' ? '#242837' : colors[body]}"/>${detail}</svg>`;
}

function observe(a: Attractions) {
  const hud = a.ctx.hud;
  if (!a.deps.clearSky()) { hud.dialog(t('obs.scope'), t('obs.cloud'), []); return; }
  const { y, m, d } = a.day, hour = a.hour;
  const ms = Date.UTC(y, m - 1, d) + (hour - pragueUtcOffset(y, m - 1, d, hour)) * 3600000;
  const moon = moonAt(ms);
  const show = (body: Body, elevation: number) => hud.dialog(t(`obs.${body}`),
    eyepiece(body, moon.lit, moon.waxing) + t('obs.alt', { deg: Math.round(elevation) })
    + (body === 'moon' ? t('obs.lit', { pct: Math.round(moon.lit * 100) }) : ''), []);
  const sun = solarPosition(y, m - 1, d, hour);
  if (sun.elevation > 0) { show('sun', sun.elevation * 180 / Math.PI); return; }
  const targets: { planet: Body; elevation: number }[] = planetSky(ms).filter(p => p.elevation > 0);
  if (moon.elevation > 0) targets.unshift({ planet: 'moon', elevation: moon.elevation * 180 / Math.PI });
  hud.dialog(t('obs.scope'), t(targets.length ? 'obs.choose' : 'obs.empty'),
    targets.map(({ planet, elevation }) => ({ label: t(`obs.${planet}`), action: () => show(planet, elevation) })));
}

export function buildObservatory(k: Kit, a: Attractions, exit: () => void) {
  // Čtvercová pochozí plocha je celá uvnitř bubnu kopule.
  const cyl = (r: number, r2: number, h: number, x: number, y: number, z: number, color: string, tilt = 0) =>
    k.geo(new THREE.CylinderGeometry(r, r2, h, 24), [x,y,z], color, [0,0,tilt]);
  cyl(6,6,.12,0,-.06,0,'#a48a6f');
  k.geo(new THREE.CylinderGeometry(6,6,2.4,32,1,true), [0,1.2,0], '#cbbfac');
  k.geo(new THREE.SphereGeometry(6,32,12,.24,Math.PI*2-.48,0,Math.PI/2), [0,2.4,0], '#805444');
  for (let i=0; i<12; i++) {
    k.geo(new THREE.TorusGeometry(5.96,.045,5,24,Math.PI/2), [0,2.4,0], '#493830', [0,i*Math.PI/6,0]);
  }
  cyl(.48,.82,1.7,0,.85,0,'#3f514f'); cyl(.43,.5,.75,0,2,0,'#626767',-.48);
  cyl(.18,.18,1.85,0,2.32,0,'#aea789',1.25);
  cyl(.35,.35,.4,-.78,2.57,0,'#424d50',1.25);
  // Dva souběžné tubusy, objímky, rosnice, čočky a okulár na spodním konci.
  const tilt = -.96;
  for (const [z,r] of [[-.24,.26],[.27,.21]]) {
    const tube = (s: number, radius: number, length: number, color: string) =>
      cyl(radius,radius,length,.5-s*Math.sin(tilt),2.75+s*Math.cos(tilt),z,color,tilt);
    tube(0,r,3.55,'#e1dfd5'); tube(-.65,r+.03,.12,'#515a59'); tube(.63,r+.03,.12,'#515a59');
    tube(1.7,r+.045,.4,'#59615f'); tube(1.908,r,.02,'#597b80'); tube(-1.92,r*.48,.4,'#4e5556');
  }
  k.solid(-.8,-.8,.8,.8);
  k.spot(-1.55,.5,'obs.scope',()=>observe(a));
  for (let i=0;i<3;i++) {
    k.box(.9,.92,.75,[-3+i, .46,-2.8],'#485359',true);
    k.box(.95,.06,.8,[-3+i,.95,-2.8],'#e1ceac');
    k.geo(new THREE.IcosahedronGeometry(.2+i*.04,0),[-3+i,1.19,-2.8],['#67574a','#383735','#706860'][i],[.2,i,.4]);
  }
  k.spot(-2,-2.1,'obs.exhibit',()=>a.ctx.hud.dialog(t('obs.exhibit'),t('obs.explain'),[]));
  k.box(1.5,2.25,.18,[0,1.12,4.1],'#715948'); k.spot(0,3.8,'ix.leave',exit);
  k.scene.add(new THREE.HemisphereLight('#fff8e6','#adb6c0',1.8));
  const lamp = new THREE.PointLight('#fff1dc',60,16); lamp.position.set(-2,4,2); k.scene.add(lamp);
  return k.finish({x:0,z:3});
}
