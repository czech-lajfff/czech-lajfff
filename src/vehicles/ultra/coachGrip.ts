// Čeho se v tramvaji, autobuse a vlaku drží stojící cestující: tyč u dveří, závěsné držadlo, madlo pod stropem, nebo opěradlo sedadla.
import { coachGrips, coachSeats, coachStands, type CoachSpec } from './coach';
import { gripAfterTurn, POLE_BOX, poleGrip, railGrip, reaches, shortGrip, type GripPole, type StandGrip } from './standGrip';

type Spot = { x: number; z: number };
export interface CoachPlace extends Spot { turn: number; order: number; grip: StandGrip | null }

/** svislé tyče u dveří vozu, shodně s coach.ts: na přední označovač, na zadní tlačítko (dřevěné vozy je nemají) */
export function coachPoles(c: CoachSpec): GripPole[] {
  const a = -c.half + (c.rear ? 0.95 : 0.02), b = c.half - (c.front ? 1.0 : 0.02);
  const box = ({ y, h }: { y: number; h: number }): Pick<GripPole, 'box'> => (c.look === 'wood' ? {} : { box: [y - h / 2, y + h / 2] });
  return c.doors.flatMap((d) => (d.side === 0 ? [-1, 1] : [d.side]).flatMap((s) => [-1, 1].map((k) => ({ x: s * (c.w / 2 - 0.42), z: d.z + k * (d.w / 2 + 0.08), ...box(k > 0 ? POLE_BOX.ticket : POLE_BOX.button) }))))
    .filter((p) => p.z >= a + 0.1 && p.z <= b - 0.1);
}

const TURNS = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1], STEPS = [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3];
const SHIFTS = STEPS.flatMap((x) => STEPS.map((z) => ({ x, z, d: Math.hypot(x, z) }))).filter((s) => s.d < 0.31).sort((a, b) => a.d - b.d);
/** Míry menší dospělé osoby. Na co nedosáhne ona, toho se drží jen ten, kdo do půl kroku nic nižšího nemá. */
const SMALL = { height: 1.6, shoulderX: 0.165, shoulderY: 1.3 }, SMALL_ARM = 0.49, FAR_COST = 0.45;
/** Míry největšího muže (BODIES `man`). Kam nedosáhne ani on, to madlo pro stojícího není. */
const TALL = { height: 1.79, shoulderX: 0.19, shoulderY: 1.459 }, TALL_ARM = 0.594;
const easy = (g: StandGrip | null): boolean => !!g && reaches(g, SMALL, SMALL_ARM, 1);
const known = new WeakMap<CoachSpec, CoachPlace[]>(), finders = new WeakMap<CoachSpec, Finder>();
type Finder = (x: number, z: number, turn: number) => StandGrip | null;

/** čeho se ve voze dá chytit z místa `x`, `z` při natočení `turn` */
function finder(c: CoachSpec): Finder {
  const done = finders.get(c);
  if (done) return done;
  const height = c.roof - 0.42 - c.floor, poles = coachPoles(c), straps = height < 2.4 ? coachGrips(c) : [];
  // sedadla vlaku madlo na opěradle nemají
  const backs = c.w > 2.7 ? [] : coachSeats(c, true).filter((p) => p.y === c.floor).map((p) => ({ x: p.x, z: p.z - 0.31 }));
  const find: Finder = (x, z, turn) => {
    const all = [poleGrip(poles, x, z, turn),
      // spodek držadla visí 26 cm pod madlem
      shortGrip(straps, height - 0.258, [0, 1], 0.015, x, z, turn),
      !c.deck && height < 2 ? railGrip(c.w / 2 - 0.45, height, x, turn) : null,
      shortGrip(backs, 1.045, [1, 0], 0.13, x, z, turn)];
    return all.find(easy) ?? all.find((g) => !!g && reaches(g, TALL, TALL_ARM, 1)) ?? null;
  };
  finders.set(c, find);
  return find;
}

/** Úchop po otočení stojícího o `by`: drží se dál téhož; tyče za zády se pustí a za jízdy (`moving`) si najde jinou oporu. */
export function gripTurned(c: CoachSpec, p: CoachPlace, by: number, moving: boolean): StandGrip | null {
  return (p.grip && gripAfterTurn(p.grip, by)) ?? (moving ? finder(c)(p.x, p.z, p.turn + by) : null);
}

/** Místa k stání i s úchopem. Kdo nemá čeho se chytit, natočí se nebo přistoupí nejvýš o 30 cm; kde ani pak nic není, stojí s rukama volně. */
export function coachPlaces(c: CoachSpec): CoachPlace[] {
  const done = known.get(c);
  if (done) return done;
  const height = c.roof - 0.42 - c.floor, poles = coachPoles(c), straps = height < 2.4 ? coachGrips(c) : [], seats = coachSeats(c, true).filter((p) => p.y === c.floor);
  const find = finder(c);
  const far = (list: readonly Spot[], x: number, z: number, d: number, but?: Spot) => list.every((p) => p === but || Math.hypot(p.x - x, p.z - z) >= d);
  const out: CoachPlace[] = coachStands(c).map((p) => ({ ...p, grip: null }));
  for (const p of out) {
    let best = Infinity, { x, z, turn } = p;
    for (const s of SHIFTS) {
      const px = p.x + s.x, pz = p.z + s.z;
      if (s.d && !(far(out, px, pz, 0.46, p) && far(seats, px, pz, 0.42) && far(straps, px, pz, 0.34) && far(poles, px, pz, 0.24))) continue;
      for (const by of TURNS) {
        let cost = s.d + 0.12 * Math.abs(by);
        const grip = cost < best ? find(px, pz, p.turn + by) : null;
        if (grip && !easy(grip)) cost += FAR_COST;
        if (grip && cost < best) { best = cost; x = px; z = pz; turn = p.turn + by; p.grip = grip; }
      }
    }
    p.x = x; p.z = z; p.turn = turn;
  }
  known.set(c, out);
  return out;
}
