// Převod rozvrhu na stabilní postavy sdílené dávky chodců, jen v okolí hráče.
import type { GameCtx } from '../core/ctx';
import { distinguishNeighbours, generatePerson, type DressWeather, type PersonLook } from '../people/generator';
import { PART, STATE, type PersonState } from '../people/rig';
import { BODIES } from '../people/archetypes';
import type { PedDraw, PedPose } from './PedRender';
import { needsRedress, outOfView, wornFor } from '../people/wardrobe';
import type { Closures } from './closures';
import { pairGlance, partnerOf, sightPoint } from './guidedGroup';
import { groundNear, mustMeasure } from './pedLogic';
import { TOUR_ROUTES, tourCount, tourDelay, tourPhase, tourPose, tourShows, partySize } from './tourGroups';

function walker(seed: number, guide: boolean, weather: DressWeather) {
  const dress = { ...weather, umbrella: false };
  let look = generatePerson(seed, dress, undefined, 'centre', guide ? 'everyday' : 'tourist');
  let lookSeed = seed;
  while (guide && BODIES[look.body].kind === 'child') look = generatePerson(++lookSeed, dress, undefined, 'centre', guide ? 'everyday' : 'tourist');
  return { x: 0, y: 0, z: 0, gx: 0, gy: NaN, gz: 0, h: 0, state: STATE.STAND as PersonState, draw: null as PedDraw | null,
    seed, umbrella: false, guide, gaze: undefined as PedPose | undefined, gazeAt: undefined as PedPose['gazeAt'], umbrellaColor: 5, look };
}

const sameHead = (a: PersonLook, b: PersonLook) => a.body === b.body && a.palette[PART.HAIR] === b.palette[PART.HAIR];

export class TourWalkers {
  readonly visible: PedPose[] = [];
  private parties = new Map<number, ReturnType<typeof walker>[]>();
  /** pocitová teplota, na kterou je výprava oblečená */
  private worn = new Map<number, number>();
  private shut: boolean[] = [];
  private shutVersion = -1;
  private frame = 0;

  /** Výprava se nevydá na okruh, který vede přes uzavírku; rozejitá se ztratí, až ji nikdo nevidí. */
  private routeShut(k: number, closures: Closures | null): boolean {
    if (!closures?.size) return false;
    if (closures.version !== this.shutVersion) {
      this.shutVersion = closures.version;
      this.shut = TOUR_ROUTES.map((r) => r.legs.some((l) => !closures.openLine(l.x, l.z, l.x + l.dx * l.len, l.z + l.dz * l.len, r.bridge, 0.8)));
    }
    return this.shut[k];
  }

  update(ctx: GameCtx, dress: DressWeather | null, rain: number, closures: Closures | null = null) {
    this.visible.length = 0;
    this.frame++;
    const { m, d } = ctx.time.today, hour = ctx.time.hour;
    const n = tourCount(hour, m, rain);
    const pos = ctx.player.pos;
    for (let k = 0; k < TOUR_ROUTES.length; k++) {
      const r = TOUR_ROUTES[k];
      if (!dress || (k + d + hour) % TOUR_ROUTES.length >= n ||
          pos.x < r.minX - 200 || pos.x > r.maxX + 200 || pos.z < r.minZ - 200 || pos.z > r.maxZ + 200) {
        this.parties.delete(k);
        continue;
      }
      const phase = tourPhase(r, ctx.time.seconds + k * 31);
      const lead = tourPose(r, phase, 0, 1);
      if (Math.hypot(lead.x - pos.x, lead.z - pos.z) > 200 ||
          Math.abs(pos.y - ctx.terrain.heightAt(lead.x, lead.z)) > 80) {
        this.parties.delete(k);
        continue;
      }
      let party = this.parties.get(k);
      if (this.routeShut(k, closures)) {
        const unseen = outOfView(ctx.camera);
        if (!party || party.every((p) => unseen(p.x, p.y, p.z))) { this.parties.delete(k); continue; }
      }
      const count = 1 + partySize(k, d);
      if (party && needsRedress(this.worn.get(k)!, dress)) {
        const unseen = outOfView(ctx.camera);
        if (dress.jumped || party.every((p) => unseen(p.x, p.y, p.z))) {
          const fresh: ReturnType<typeof walker>[] = [];
          for (const [i, p] of party.entries()) { p.look = distinguishNeighbours(walker(p.seed, !i, dress).look, 0, 0, fresh); fresh.push(p); }
          this.worn.set(k, wornFor(dress));
        }
      }
      if (!party || party.length !== count) {
        this.worn.set(k, wornFor(dress));
        party = [];
        // každý den jiní lidé; kdo by měl stejné tělo i barvu vlasů jako jeden ze dvou předchozích, toho vystřídá další
        for (let i = 0, seed = 73001 + k * 373 + (m * 31 + d) * 7919; i < count; i++, seed++) {
          let member = walker(seed, !i, dress);
          for (let tries = 0; i && tries < 20 && party.slice(-2).some((p) => sameHead(p.look, member.look)); tries++) member = walker(++seed, false, dress);
          // Výprava jde pohromadě. Náhradní dospělý vzhled průvodce může mít seed prvního turisty.
          member.look = distinguishNeighbours(member.look, 0, 0, party);
          party.push(member);
        }
        this.parties.set(k, party);
      }
      const sight = sightPoint(lead, ctx.terrain.heightAt(lead.x, lead.z), { x: r.lookAt[0], z: r.lookAt[1], up: r.up });
      for (let i = 0; i < party.length; i++) {
        const p = party[i], q = i ? tourPose(r, phase, i, party.length) : lead;
        p.x = q.x; p.z = q.z; p.h = q.h;
        if (mustMeasure(p, q.x, q.z, this.frame + i, r.bridge, false, groundNear(q.x, q.z, ctx.camera.position), false)) {
          p.y = p.gy = ctx.collision.feetAt(q.x, q.z, r.bridge ? Infinity : ctx.collision.standAt(q.x, q.z) + 0.5);
          p.gx = q.x; p.gz = q.z;
        }
        const shows = !q.walking && tourShows(phase, i ? tourDelay(i) : 0);
        p.state = q.walking ? STATE.WALK : i ? STATE.STAND : shows ? STATE.POINT : STATE.TALK;
        p.gazeAt = shows ? sight : undefined;
        p.gaze = i && pairGlance(i - 1, party.length - 1, ctx.time.seconds + k * 31) ? party[1 + partnerOf(i - 1, party.length - 1)] : undefined;
        this.visible.push(p);
      }
    }
  }
}
