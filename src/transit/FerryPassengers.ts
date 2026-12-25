import { PeopleGroup, seatedY, type PlacedPerson } from '../people/PlacePeople';
import { PIVOTS } from '../people/archetypes';
import { STATE, seatHeight, advancePhase } from '../people/rig';
import type { Car } from './Transit';

type Shore = { x: number; y: number; z: number };
interface Rider { person: PlacedPerson; seat: number; leavesAt: number; state: 'board' | 'ride' | 'exit'; age: number; shore: Shore }

/** Malá skupina uvnitř společné dávky chodců, žádná vlastní geometrie ani materiál. */
export class FerryPassengers {
  private riders: Rider[] = [];
  private seed = 5767;
  constructor(private group: PeopleGroup) {}

  service(stop: number, last: number, shore: Shore): number {
    let alighted = 0;
    for (const rider of this.riders) if (rider.leavesAt === stop && rider.state === 'ride') {
      rider.age = -alighted++ * 0.3;
      rider.state = 'exit';
      rider.shore = shore;
    }
    const count = stop === last ? 0 : this.riders.length ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const seat = [0, 1, 2, 3, 4, 5].find(s => this.riders.every(r => r.seat !== s));
      if (seat === undefined) break;
      const person = this.group.spawn({ seed: this.seed++, ...shore, state: STATE.WAIT });
      this.riders.push({ person, seat, leavesAt: i === 0 ? stop + 1 : last,
        state: 'board', age: -1 - i * 0.45, shore: { ...shore, x: shore.x + i * 0.45 } });
    }
    return alighted;
  }

  get aboard(): number { return this.riders.filter(r => r.state === 'ride').length; }

  update(dt: number, car: Car): void {
    const { x, y, z } = car.mesh.position, h = car.mesh.rotation.y;
    const c = Math.cos(h), s = Math.sin(h);
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i], p = r.person;
      const sx = r.seat % 2 ? 0.64 : -0.64, sz = 0.8 - Math.floor(r.seat / 2) * 1.2;
      const px = x + c * sx + s * sz, pz = z + c * sz - s * sx;
      let py = y + 0.56;
      let gx = px, gz = pz, heading = h, gait = 0;
      if (r.state !== 'ride') {
        r.age += dt;
        const progress = Math.min(1, Math.max(0, r.age / 3.2));
        if (progress === 1) {
          if (r.state === 'exit') { this.group.remove(p); this.riders.splice(i, 1); continue; }
          r.state = 'ride';
        } else {
          const mix = r.state === 'board' ? progress : 1 - progress;
          gx = r.shore.x + (px - r.shore.x) * mix;
          gz = r.shore.z + (pz - r.shore.z) * mix;
          py = r.shore.y + (py - r.shore.y) * mix;
          heading = Math.atan2(px - r.shore.x, pz - r.shore.z) + (r.state === 'exit' ? Math.PI : 0);
          gait = r.age > 0 ? 1 : 0;
        }
      }
      if (r.state === 'ride') py += seatedY(0.26, seatHeight(PIVOTS, p.look.body, p.look.scale));
      this.group.setState(p, r.state === 'ride' ? STATE.SIT : gait ? STATE.WALK : STATE.WAIT);
      p.phase = advancePhase(p.phase, Math.hypot(gx - p.x, gz - p.z), p.look.height, p.stride);
      p.x = gx; p.z = gz;
      this.group.people.setGait(p.id, p.phase, gait);
      this.group.people.setTransform(p.id, gx, py, gz, heading);
    }
  }

  clear(): void { this.riders.length = 0; this.group.clear(); }
}
