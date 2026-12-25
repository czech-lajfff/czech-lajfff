import { BoxGeometry, CircleGeometry } from 'three';
import type { Job } from './types';
import { assembled, paint } from './props';

/** Nepravidelný okraj stopy; stejné obrysy před posypem i po něm. */
function patch(x: number, z: number, rx: number, rz: number, y: number, color: number) {
  const shape = new CircleGeometry(1, 14).rotateX(-Math.PI / 2);
  const p = shape.attributes.position;
  for (let i = 1; i < p.count; i++) {
    // Poslední vrchol vějíře kopíruje první.
    const j = (i - 1) % 14, scale = 1 + 0.13 * Math.sin(j * 3.2) + 0.1 * Math.cos(j * 2.5);
    p.setXYZ(i, p.getX(i) * scale, 0, p.getZ(i) * scale);
  }
  return paint(shape.scale(rx,1,rz).translate(x,y,z), color);
}

export const job: Job = {
  id: 'oil', name: 'tech.oil', unavailable: 'tech.unavailable', available: () => true, blocksRoad: true,
  steps: [{ label: 'tech.spread', seconds: 120 }, { label: 'tech.collect', seconds: 300 }],
  geometry(step) {
    const parts = [
      patch(0,0,0.68,1.58,0.065,step ? 0xb9a17c : 0x26303b),
      patch(-0.15,-1.47,0.32,0.58,0.068,step ? 0xc3b08d : 0x303543),
      patch(0.13,1.80,0.25,0.4,0.066,step ? 0xb6a17f : 0x252f35),
      paint(new BoxGeometry(0.30,0.49,0.18).rotateZ(-0.09).translate(1.05,0.255,0.1), 0xcfad67),
      paint(new BoxGeometry(0.28,0.055,0.07).translate(1.09,0.52,0.1), 0x776747),
    ];
    if (step) {
      // Skupinky granulátu v posypu bez průhlednosti a bez částic či vlastního shaderu.
      for (let n = 0; n < 16; n++) {
        const a = n * 2.4, r = Math.sqrt((n + 0.5) / 16);
        parts.push(patch(Math.cos(a) * r * 0.5, Math.sin(a) * r * 1.30, 0.05, 0.085, 0.075, n % 2 ? 0x887b64 : 0xd4c19b));
      }
    } else {
      parts.push(patch(-0.12,0.06,0.27,0.86,0.069,0x35464a));
    }
    return assembled(parts);
  },
};
