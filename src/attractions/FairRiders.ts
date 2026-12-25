// Návštěvníci pouti, kteří se vezou: sedí v gondolách ruského kola, na koních a v kočárcích kolotoče a na řetízcích. Postavy kreslí společná
// dávka `game.people`, atrakce jim jen každý snímek řekne polohu sedadla.
import * as THREE from 'three';
import { PIVOTS, type BodyKind } from '../people/archetypes';
import type { DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { seatedY } from '../people/PlacePeople';
import { ridePose, seatHeight, STATE } from '../people/rig';
import { HORSE_RIG } from '../player/horsePose';
import { fairPerson } from './fairPerson';

/** sedadlo ve světě: `out` = horní plocha sedáku, vrací natočení */
export type SeatAt = (out: THREE.Vector3) => number;
export interface RiderSeat { at: SeatAt; kind?: BodyKind; seed: number; /** gondola ruského kola */ gondola?: number; /** sedačka řetízkového kolotoče a její odklon ke středu (rad) */ swing?: number; lean?: () => number; /** kůň kolotoče: sedí rozkročmo a drží se tyče, `at` vrací vrchol sedla */ horse?: number; /** podlaha pod sedákem (m, kladně dolů) */ drop: number }

/** jezdci se kreslí jen do této vzdálenosti (m) a s rezervou mizí */
const NEAR = 110, FAR = 125;

export class FairRiders {
  private riders: { id: number; seat: RiderSeat; rise: number }[] = [];
  private readonly p = new THREE.Vector3();
  constructor(private readonly people: PeopleRenderer, private readonly seats: readonly RiderSeat[]) {}

  get count(): number { return this.riders.length; }

  /** `distance` = kamera od atrakce; `free` = sedadla, která patří hráči */
  update(running: boolean, distance: number, dress: DressWeather, free: (seat: RiderSeat) => boolean): void {
    if (!running || distance > (this.riders.length ? FAR : NEAR)) return this.clear();
    if (!this.riders.length) for (const seat of this.seats) {
      const rides = seat.horse !== undefined, look = fairPerson(seat.seed, dress, seat.kind, rides);
      const rise = rides ? 0 : seatedY(seat.drop, seatHeight(PIVOTS, look.body, look.scale)) - seat.drop;
      const h = seat.at(this.p);
      const id = this.people.add(look, this.p.x, this.p.y + rise, this.p.z, h, rides ? STATE.RIDE : STATE.SIT);
      if (rides) { const arms = ridePose(PIVOTS, look.body, look.scale, HORSE_RIG.pole, (HORSE_RIG.hands[0] + HORSE_RIG.hands[1]) / 2); this.people.setGait(id, arms.phase, arms.amp); }
      this.riders.push({ id, seat, rise });
    }
    for (const r of this.riders) {
      const h = r.seat.at(this.p);
      const lean = r.seat.lean?.() ?? 0, side = Math.sin(lean) * r.rise;
      if (r.seat.lean) this.people.setBank(r.id, lean);
      // počátek postavy leží pod sedákem ve směru jejího náklonu; sedadlo hráče zůstane prázdné, postava počká pod zemí
      this.people.setTransform(r.id, this.p.x + Math.cos(h) * side, free(r.seat) ? this.p.y - 60 : this.p.y + Math.cos(lean) * r.rise, this.p.z - Math.sin(h) * side, h);
    }
  }

  clear(): void {
    for (const r of this.riders) this.people.remove(r.id);
    this.riders.length = 0;
  }
}
