import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import { PeopleGroup } from '../people/PlacePeople';
import { HOLD_HAND } from '../people/archetypes';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { Weather } from './Weather';
import { soundOut } from '../audio/mixer';
import { BUSKERS, performing, STAND_RADIUS, TRIO_SPACING, type Stand } from './buskers';
import { buskerProps } from './buskerProps';

const HEARING = 19;
const JAZZ = [196, 246.94, 293.66, 349.23, 329.63, 293.66, 246.94, 220];
const GUITAR = [164.81, 246.94, 329.63, 392, 196, 293.66, 392, 293.66];

export class StreetPerformers {
  private group: PeopleGroup;
  private stand?: Stand;
  private props?: THREE.Mesh;
  private models = new Map<Stand['act'], THREE.BufferGeometry>();
  private material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private beat = 0;
  private nextNote = 0;
  private scanIn = 0;
  get count() { return this.group.size; }

  constructor(private ctx: GameCtx, private people: PeopleRenderer, private weather: Weather, private fewerLooks: boolean) {
    this.group = new PeopleGroup(people, () => ({ temp: weather.temp, month: ctx.time.date.getMonth() + 1 }));
    this.group.seasonal = true;
  }

  update(dt: number, night: number) {
    const g = this.ctx, p = g.player.pos;
    this.scanIn -= dt;
    if (this.scanIn <= 0 || (!g.outdoors && this.stand)) {
      this.scanIn = .25;
      // Stanoviště jsou od sebe dál než dvojnásobek dosahu: stačí jediná dávka rekvizit.
      const stand = g.outdoors && night < 0.5 ? BUSKERS.find(s => Math.hypot(s.x - p.x, s.z - p.z) < STAND_RADIUS &&
        performing(s.act, g.time.hours, g.time.date.getMonth() + 1, Math.max(this.weather.p.rain, this.weather.p.snow)) &&
        g.world.isAreaLoaded(s.x, s.z, 3)) : undefined;
      const ground = stand && g.collision.groundAt(stand.x, stand.z);
      const active = ground && !ground.water && Math.abs(ground.y - p.y) < STAND_RADIUS ? stand : undefined;
      if (active !== this.stand) this.change(active, active ? g.collision.feetAt(active.x, active.z) : 0);
    }
    const s = this.stand, mesh = this.props;
    if (!s || !mesh || !g.outdoors) return;
    const d = p.distanceTo(mesh.position);
    if ((s.act === 'jazz' || s.act === 'guitar') && d < HEARING) this.playNote(s.act, d);
    const hat = Math.hypot(p.x - s.x - .96 * Math.sin(s.heading), p.z - s.z - .96 * Math.cos(s.heading), p.y - mesh.position.y);
    if (g.canTravel && hat < 2) g.offerInteraction({
      key: 'KeyE', dist: hat, label: t('busker.tip', { price: formatKc(s.tip) }),
      action: () => {
        if (!g.canTravel || this.stand !== s) return;
        if (!g.economy.spend(s.tip, t('busker.coin'))) { g.hud.notify(t('places.noMoney'), 'bad'); return; }
        g.audio.coin();
        g.hud.notify(t('busker.thanks'), 'good');
      },
    });
  }

  private change(s: Stand | undefined, y: number) {
    if (this.props) this.ctx.scene.remove(this.props);
    this.props = undefined;
    this.group.clear();
    this.stand = s;
    this.beat = 0;
    this.nextNote = 0;
    if (!s) return;
    const hands: THREE.Vector3[] = [];
    for (const i of s.act === 'jazz' ? [-1, 0, 1] : [0]) {
      const dx = i * TRIO_SPACING;
      // Ve Firefoxu trio sdílí střih, ale ne paletu; náhrada multi_draw instancuje stejnou geometrii.
      const seed = this.fewerLooks && s.act === 'jazz' ? [9043, 9181, 9280][i+1] : 9037 + Math.round(-s.x)*7 + i;
      const person = this.group.spawn({ seed, heading: s.heading,
        x: s.x + dx*Math.cos(s.heading), z: s.z - dx*Math.sin(s.heading), y });
      this.people.setHold(person.id, true);
      const palm = new THREE.Vector3().fromArray(HOLD_HAND, 3 * person.look.body).multiplyScalar(person.look.scale);
      palm.x += dx;
      hands.push(palm);
    }
    let geo = this.models.get(s.act);
    if (!geo) { geo = buskerProps(s.act, hands); this.models.set(s.act, geo); }
    const mesh = this.props = new THREE.Mesh(geo, this.material);
    mesh.position.set(s.x, y, s.z); mesh.rotation.y = s.heading;
    this.ctx.scene.add(mesh);
  }

  /** Krátký tón s obálkou, bez přehrávače na pozadí nebo fronty po pauze. */
  private playNote(act: 'jazz'|'guitar', distance: number) {
    const audio = this.ctx.audio, c = audio.context;
    if (!c || audio.muted || !audio.ambientVolume || c.currentTime < this.nextNote) return;
    const now = c.currentTime, jazz = act === 'jazz';
    const beat = this.beat++ % 8;
    const peak = .055 * (1 - distance / HEARING) ** 2 * audio.ambientVolume;
    const note = (frequency: number, type: OscillatorType, volume: number) => {
      const o = c.createOscillator(), gain = c.createGain();
      o.type = type; o.frequency.value = frequency;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(volume, now + .015);
      gain.gain.linearRampToValueAtTime(0, now + .26);
      o.connect(gain).connect(soundOut(c, 'people'));
      o.onended = () => { o.disconnect(); gain.disconnect(); };
      o.start(now); o.stop(now + .27);
    };
    note((jazz ? JAZZ : GUITAR)[beat], jazz ? 'triangle' : 'sine', peak);
    if (jazz && beat % 2 === 0) note(beat < 4 ? 98 : 82.4, 'sine', peak * .65);
    this.nextNote = now + (jazz && beat % 2 === 0 ? .40 : .30);
  }
}
