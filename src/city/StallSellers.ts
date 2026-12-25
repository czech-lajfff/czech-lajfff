// Prodavači za pulty stánků na Havelském tržišti a na Jiřáku, jen v otevírací době (physics/marketStalls.ts). Postavy
// kreslí sdílený `game.people`, nepřidávají tedy draw call. Oblečení mají
// podle počasí jako chodci, stojí se založenýma rukama a občas se ohlédnou za kolemjdoucím. V Ultra se zblízka střídavě
// opírají o pult a hráči před ním podají zboží, které stánek prodává (`setCounter`, people/ultra/ultraCounter.ts).
import type { GameCtx } from '../core/ctx';
import { hash01 } from '../core/util';
import type { DressWeather, PersonLook } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import { STATE } from '../people/rig';
import type { CounterItem, CounterSpot } from '../people/ultra/ultraCounter';
import { COUNTER_BACK, COUNTER_TOP, SELLER, marketOpen, sellerSpot, type StallGoods, type StallPlace } from '../physics/marketStalls';

/** prodavač přijde do této vzdálenosti od hráče (m), dál než `RELEASE_R` se místo uvolní */
const ACTIVE_R = 90, RELEASE_R = 105;
/** obslouží hráče do této vzdálenosti od místa před pultem (`FRONT` m od středu stánku) */
const SERVE_R = 1.3, FRONT = 1.6;
const ITEMS: Record<StallGoods, CounterItem> = { produce: 'fruit', flowers: 'bouquet', toys: 'toy' };
/** opřený o pult jen tam, kde je vidět podrobná postava (m); po obsluze zůstane u pultu, dokud ji nedokončí (s) */
const LEAN_R = 20, SERVE_TAIL = 20;
/** jak dlouho drží prodavač jednu pózu a jeden pohled (s), dosah pohledu (m) a největší natočení těla (rad) */
const POSE_S = 24, GLANCE_S = 5, GLANCE_R = 6, GLANCE_TURN = 0.45;

/** pod touto teplotou (°C) se prodavač obléká tepleji než chodci */
const COLD = 10;

/** sluneční brýle si nechá nejvýš každý tolikátý prodavač */
const SUNGLASSES_EVERY = 12;

/** kolemjdoucí; `draw.id` = postava ve sdíleném vykreslovači */
export interface Passer { x: number; z: number; draw?: { id: number } | null }
interface Seller { person: PlacedPerson; counter: CounterSpot; /** do kdy dokončuje obsluhu (`clock`) */ busy: number }

/** úhel k `q` proti směru `h` (rad, −π až π) */
const angleTo = (p: { x: number; z: number }, q: { x: number; z: number }, h: number): number => {
  const a = Math.atan2(q.x - p.x, q.z - p.z) - h;
  return a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
};

/** za pultem nemá prodavač tašku přes rameno ani batoh a sluneční brýle nosí jen výjimečně */
export function sellerWear(look: Pick<PersonLook, 'wear'>, seed: number): void {
  if (!look.wear) return;
  look.wear.bag = null;
  if (seed % SUNGLASSES_EVERY) look.wear.sunglasses = false;
}

export class StallSellers {
  readonly group: PeopleGroup;
  private here = new Map<StallPlace, Seller>();
  private scan = 0;
  private clock = 0;

  /** `stalls` = stánky, které stojí na svém místě; `detailed` = kreslí se podrobné postavy Ultra */
  constructor(private ctx: Pick<GameCtx, 'player' | 'time' | 'outdoors'>, private people: PeopleRenderer, dress: () => DressWeather | null, private stalls: () => readonly StallPlace[],
    private passers: () => readonly Passer[] = () => [], private detailed: () => boolean = () => false) {
    this.group = new PeopleGroup(people, () => {
      // celý den stojí venku: v chladu se obléká, jako by bylo o pár stupňů méně
      const w = dress() ?? { temp: 15 };
      return w.temp < COLD ? { ...w, temp: w.temp - 5 } : w;
    });
    this.group.seasonal = true;
    this.group.adjust = sellerWear;
  }

  update(dt: number): void {
    this.group.update(dt);
    this.clock += dt;
    this.scan -= dt;
    if (this.scan > 0) return;
    this.scan = 0.5;
    const { time, player: { pos } } = this.ctx, day = time.today;
    const dist = (p: { x: number; z: number }) => Math.hypot(p.x - pos.x, p.z - pos.z);
    const open = this.ctx.outdoors ? this.stalls().filter((s) => marketOpen(s.market, day, time.hours)) : [];
    for (const [s, { person }] of this.here) if (!open.includes(s) || dist(s) > RELEASE_R) { this.group.remove(person); this.here.delete(s); }
    // nejvýš dvě nové postavy za snímek, od nejbližší
    const want = open.filter((s) => !this.here.has(s) && dist(s) < ACTIVE_R).sort((a, b) => dist(a) - dist(b));
    if (want.length > 2) this.scan = 0;
    for (const s of want.slice(0, 2)) {
      const seed = Math.floor(hash01(s.x * 31 + s.z * 17) * 1e6);
      const person = this.group.spawn({ seed, ...sellerSpot(s), y: s.y, heading: s.h, kind: 'adult', state: STATE.FOLDED, origin: 'local' });
      // zboží leží a podává se volnou částí pultu (`SELLER`)
      const counter: CounterSpot = { top: COUNTER_TOP, edge: COUNTER_BACK - SELLER.z, item: ITEMS[s.goods], home: [-0.17, 0.4], place: [-0.33, 0.6], lift: 0.2, serve: false };
      this.people.setCounter(person.id, counter);
      this.here.set(s, { person, counter, busy: 0 });
    }
    for (const [s, seller] of this.here) {
      seller.counter.serve = Math.hypot(pos.x - s.x - Math.sin(s.h) * FRONT, pos.z - s.z - Math.cos(s.h) * FRONT) < SERVE_R;
      if (seller.counter.serve) seller.busy = this.clock + SERVE_TAIL;
      this.idle(s, seller, dist(s));
    }
  }

  /** klidová póza a pohled za kolemjdoucím; každý prodavač má střídání posunuté podle semínka */
  private idle(s: StallPlace, { person: p, busy }: Seller, dist: number): void {
    const shift = (p.seed % 97) / 97, serving = this.clock < busy;
    const lean = this.detailed() && dist < LEAN_R && (serving || (Math.floor(this.clock / POSE_S + shift) + p.seed) % 2 === 0);
    this.group.setState(p, lean ? STATE.STAND : STATE.FOLDED);
    const seen = !serving && hash01(Math.floor(this.clock / GLANCE_S + shift) * 7 + p.seed) < 0.4 ? this.passer(p, s.h) : null;
    this.people.lookAt(p.id, seen?.draw && seen.draw.id >= 0 ? seen.draw.id : null);
    // u pultu se otočí jen hlava, dlaně zůstávají na desce
    p.heading = s.h + (seen && !lean ? Math.max(-GLANCE_TURN, Math.min(GLANCE_TURN, angleTo(p, seen, s.h))) : 0);
  }

  /** nejbližší kolemjdoucí před stánkem */
  private passer(p: PlacedPerson, h: number): Passer | null {
    let best: Passer | null = null, min = GLANCE_R;
    for (const q of this.passers()) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < min && Math.abs(angleTo(p, q, h)) < 1.3) { min = d; best = q; }
    }
    return best;
  }
}
