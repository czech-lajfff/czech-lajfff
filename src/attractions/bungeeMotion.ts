// Pohyb těla při skoku (#239): z času, tahu lana a výšky počítá náklon a podíly póz (`bungeePose` v avatarPose.ts)
// a tvar povoleného lana. Lano je zapnuté na kroužku hrudního postroje; `hangFrom` pověsí postavu přesně za něj.
import * as THREE from 'three';
import { smoothstep } from '../core/util';
import type { BungeePose } from '../player/avatarPose';

/** dřep na hraně koše před odrazem (s) */
export const TAKEOFF_SECONDS = 0.42;
/** délka odrazové pózy po opuštění koše (s) */
const PUSH_SECONDS = 0.45;
/** výška nad doskokem, od které tělo natahuje nohy k zemi (m) */
const LANDING_REACH = 3;

export interface BungeeBody {
  /** náklon těla dopředu kolem příčné osy (rad): 0 = svisle, ~1,2 = let hlavou napřed */
  pitch: number;
  pitchRate: number;
  /** pomalé otáčení kolem lana (rad) */
  twist: number;
  /** první pád: lano ještě tělo nezastavilo */
  first: boolean;
  pose: BungeePose;
  /** mezistupeň vyhlazení: póza se rozbíhá i zastavuje plynule */
  aim: BungeePose;
}

export interface BungeeCue {
  /** s od pokynu ke skoku; záporné = ještě stojí na hraně */
  time: number;
  /** tah lana v násobcích tíhy skokana */
  load: number;
  /** m od chodidel k doskoku při spouštění; jinde Infinity */
  landing: number;
}

export function bungeeBody(): BungeeBody {
  const stand = (): BungeePose => ({ stand: 1, crouch: 0, push: 0, fly: 0, stretch: 0, hang: 0 });
  return { pitch: 0, pitchRate: 0, twist: 0, first: true, pose: stand(), aim: stand() };
}

/** Jeden krok; podíly póz i náklon jsou plynulé, takže se póza nikdy neskočí. */
export function stepBody(b: BungeeBody, cue: BungeeCue, dt: number): void {
  if (!(dt > 0)) return;
  const { time, load } = cue, air = time - TAKEOFF_SECONDS;
  const pull = smoothstep(0.25, 1.5, load);
  if (load > 1) b.first = false;
  const land = 1 - smoothstep(0.4, LANDING_REACH, cue.landing);
  const goal: BungeePose = { stand: 0, crouch: 0, push: 0, fly: 0, stretch: 0, hang: 0 };
  let pitch = 0, stiff = 3;
  if (time < 0) goal.stand = 1;
  else if (air < -0.12) goal.crouch = 1;
  else if (air < PUSH_SECONDS - 0.12) { goal.push = 1; pitch = air > 0 ? 0.55 : 0.12; }
  else if (land > 0) { goal.stand = land; goal.hang = 1 - land; }
  else {
    goal.stretch = pull;
    goal[b.first ? 'fly' : 'hang'] = 1 - pull;
    // tah za hrudník tělo narovná a zakloní; povolené lano ho nechá volně se zhoupnout
    pitch = b.first ? 1.2 * (1 - pull) - 0.16 * pull : 0.18 * Math.sin(time * 1.3) * (1 - pull) - 0.16;
    stiff = 2.6 + 1.6 * pull;
  }
  const rate = 1 - Math.exp(-dt * (time < TAKEOFF_SECONDS + PUSH_SECONDS ? 14 : 7)), p = b.pose;
  // stejný podíl pro všechny pózy drží jejich součet 1
  for (const k of KEYS) { b.aim[k] += (goal[k] - b.aim[k]) * rate; p[k] += (b.aim[k] - p[k]) * rate; }
  b.pitchRate += (stiff * stiff * (pitch - b.pitch) - 1.6 * stiff * b.pitchRate) * dt;
  b.pitch += b.pitchRate * dt;
  if (air > 1.5) b.twist = 0.9 * Math.sin((air - 1.5) * 0.32) * smoothstep(1.5, 4, air) * (1 - land);
}
const KEYS = ['stand', 'crouch', 'push', 'fly', 'stretch', 'hang'] as const;

const at = new THREE.Vector3();
/** Posune kořen postavy tak, aby úchyt `ring` (potomek kostry) ležel přesně v bodě `end`, při jakémkoli natočení a póze. */
export function hangFrom(root: THREE.Object3D, ring: THREE.Object3D, end: { x: number; y: number; z: number }): void {
  ring.updateWorldMatrix(true, false);
  ring.getWorldPosition(at);
  root.position.x += end.x - at.x; root.position.y += end.y - at.y; root.position.z += end.z - at.z;
  root.updateMatrixWorld(true);
}

/**
 * Průvěs povoleného lana délky `length` mezi body vzdálenými `span` (m, směrem dolů): lano visí ve smyčce, jejíž nejnižší
 * bod je u svislého závěsu v (length + span) / 2. Napnuté lano je přímé.
 */
export function cordSag(span: number, length: number): number {
  if (span >= length) return 0;
  return (length + Math.sqrt(length * length - span * span)) / 4 * smoothstep(0, 0.35, 1 - span / length);
}
