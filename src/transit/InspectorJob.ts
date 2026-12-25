// Povolání revizora přepravní kontroly (#199): hráč jezdí běžnými spoji, prochází vozem a posuzuje doklady cestujících.
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { wageLine } from '../activities/wage';
import { fmtDate, fmtMoney, fmtNum, t } from '../i18n';
import type { Rating } from '../missions/MissionRunner';
import type { ResumableJob } from '../missions/RoadMissions';
import { ARCHETYPES, BODIES } from '../people/archetypes';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { Jobs } from '../save/jobs';
import type { CabinPeople, Passenger } from './CabinPeople';
import type { Car, Transit } from './Transit';
import {
  IDLE_LIMIT, INSPECTOR_HOURLY, SHIFT_MIN, SURCHARGE, docValid, fareGroup, inspectorMode, inspectorPay, inspectorStars, makeDoc, naiveTime, newShift,
  type FareDoc, type FareGroup, type InspectorShift,
} from './inspectorLogic';

const EYE = 1.62;
interface Check {
  who: Passenger; car: Car; group: FareGroup; doc: FareDoc; valid: boolean;
  /** posuzuje se doklad → vyřizuje se přirážka → hotovo, revizor ještě stojí u cestujícího */
  state: 'show' | 'surcharge' | 'done';
  /** zaplatí na místě, jinak zápis */
  pays: boolean;
}

interface InspectorDeps {
  busy(): boolean;
  /** hráč začal jinou práci, která rámec zakázek nehlásí */
  otherWork(): boolean;
  rank(): number;
  record(rating: Rating): void;
  closePhone(): void;
  save(): void;
}

export class InspectorJob implements ResumableJob {
  shift: InspectorShift | null = null;
  check: Check | null = null;
  private readonly checked = new WeakSet<object>();
  private readonly vehicles = new WeakSet<Car>();
  private left: Passenger[] = [];
  private scan = 0;
  private idle = 0;
  private greeted: Car | null = null;
  private ticket: THREE.Mesh | null = null;
  private readonly hand = new THREE.Vector3();

  constructor(private ctx: GameCtx, private transit: Transit, private cabins: CabinPeople, private people: PeopleRenderer, private deps: InspectorDeps) {
    transit.onDuty = () => this.active;
    transit.onRide.push(() => { this.release(); this.left = []; this.scan = 0; });
  }

  get title(): string { return t('inspector.title'); }
  get active(): boolean { return !!this.shift; }
  get canStart(): boolean { return !this.shift && !this.deps.busy() && !this.deps.otherWork() && (this.ctx.canTravel || !!this.transit.riding); }

  start(): boolean {
    if (!this.canStart || this.ctx.refuseUnfit?.()) return false;
    this.shift = newShift();
    this.idle = 0;
    this.ctx.hud.notify(t(this.deps.rank() >= 2 ? 'inspector.started2' : 'inspector.started'), 'info', 7000);
    this.deps.closePhone();
    return true;
  }

  end(): void {
    const s = this.shift;
    if (!s) return;
    this.release();
    this.shift = null;
    this.left = [];
    const pay = s.checked ? inspectorPay(s.paid) : 0, // bez jediné kontroly se směna neplatí
      stars = inspectorStars(s.checked, s.missed, s.wronged);
    const counts = s.checked >= SHIFT_MIN.checked && s.vehicles >= SHIFT_MIN.vehicles;
    if (pay) this.ctx.economy.earn(pay, t('inspector.pay'));
    if (counts) this.deps.record({ stars, pay, tip: 0 });
    this.ctx.hud.setMission('');
    this.ctx.hud.dialog(t('inspector.endTitle'), t('inspector.result', {
      checked: fmtNum(s.checked), vehicles: fmtNum(s.vehicles), fined: fmtNum(s.fined), missed: fmtNum(s.missed), wronged: fmtNum(s.wronged), pay: pay ? wageLine(s.paid, INSPECTOR_HOURLY, pay) : fmtMoney(0),
    }) + '<br>' + (counts ? t('inspector.rated', { stars }) : t('inspector.short', { checked: SHIFT_MIN.checked, vehicles: SHIFT_MIN.vehicles })), []);
    this.deps.save();
  }

  saveJob(): Pick<Jobs, 'inspector'> { return this.shift ? { inspector: { ...this.shift } } : {}; }
  loadJob(jobs?: Jobs): void {
    this.release();
    this.shift = jobs?.inspector ? { ...jobs.inspector } : null;
    this.idle = 0;
  }

  /** Volá se po rozmístění cestujících ve vozech. */
  update(dt: number, work = dt): void {
    const s = this.shift;
    if (!s) return;
    if (this.deps.otherWork()) { this.end(); return; }
    const car = this.transit.riding, step = work;
    // Placený čas jde podle hodin od nástupu do prvního vozu a zahrnuje i cestu mezi vozy, ne pobyt v budově nebo v metru.
    if (s.paid || (car && this.allowed(car))) {
      this.idle += step;
      if (this.idle < IDLE_LIMIT && (car || this.ctx.canTravel)) s.paid += step;
    }
    if (!car || !this.allowed(car)) { this.release(); this.left = []; return; }
    if ((this.scan -= dt) <= 0) {
      this.scan = 0.5;
      const all = this.cabins.passengers(car);
      this.left = all.filter((p) => !this.checked.has(p.key));
      if (this.check && !all.some((p) => p.key === this.check!.who.key)) this.release();
    }
    const c = this.check;
    if (c) this.present(c);
    if (!c || c.state === 'done') {
      if (this.left.length) this.offer('KeyF', t(c ? 'inspector.next' : 'inspector.first', { n: this.left.length }), () => this.begin(car));
    } else if (c.state === 'show') {
      this.offer('KeyE', t('inspector.ok'), () => this.decide(true));
      this.offer('KeyF', t('inspector.bad'), () => this.decide(false));
    } else {
      this.offer('KeyE', this.surchargeAction(c), () => {
        s.fined++;
        this.close(c.pays ? 'inspector.paid' : 'inspector.written');
      });
    }
  }

  private surchargeAction(c: Check): string {
    return t(c.pays ? 'inspector.takeCash' : 'inspector.writeUp', { fee: fmtMoney(c.pays ? SURCHARGE.onSpot : SURCHARGE.within15) });
  }

  private offer(key: 'KeyE' | 'KeyF', label: string, action: () => void): void {
    this.ctx.offerInteraction({ key, label, dist: 0, priority: true, onButton: true, action });
  }
  private allowed(car: Car): boolean { return !car.historic && inspectorMode(car.kind, this.deps.rank()); }
  private now(): number { return naiveTime(this.ctx.time.today, this.ctx.time.seconds); }

  private begin(car: Car): void {
    // nejdřív nejbližší cestující, ať revizor nepřeskakuje z konce vozu na konec
    const from = this.ctx.rig.camera.position, d2 = (p: Passenger) => {
      const s = this.people.slots;
      return (s.x[p.id] - from.x) ** 2 + (s.z[p.id] - from.z) ** 2;
    };
    const all = this.cabins.passengers(car).filter((p) => !this.checked.has(p.key));
    if (!all.length) return;
    this.release(false);
    const who = all.reduce((a, b) => (d2(b) < d2(a) ? b : a)), slots = this.people.slots;
    const body = BODIES[ARCHETYPES[slots.arch[who.id]].body], height = body.height * slots.scale[who.id], group = fareGroup(body.kind, height);
    const now = this.now(), doc = makeDoc(group, now, Math.random, height);
    this.check = { who, car, group, doc, valid: docValid(doc, now), state: 'show', pays: Math.random() < 0.5 };
    this.cabins.held = who.key;
    // Dokud revizor nerozhodne, je i zobrazený doklad mezi zbývajícími.
    this.left = all;
    this.transit.attend((out) => { out.heading = who.beside(out.pos); out.pos.y += EYE; }, (who.standing ? 0.2 : 0.46) + (group === 'child' || group === 'teen' ? 0.14 : 0));
    if (this.greeted !== car) {
      this.greeted = car;
      this.ctx.audio.announce('Dobrý den, přepravní kontrola, vaše jízdenky prosím.', 'caption.inspection');
    }
  }

  private decide(ok: boolean): void {
    const c = this.check, s = this.shift;
    if (!c || !s || c.state !== 'show') return;
    s.checked++;
    this.idle = 0;
    this.checked.add(c.who.key);
    this.left = this.left.filter((p) => p.key !== c.who.key);
    if (!this.vehicles.has(c.car)) { this.vehicles.add(c.car); s.vehicles++; }
    if (ok === c.valid) {
      if (c.valid) this.close();
      else c.state = 'surcharge';
      return;
    }
    if (ok) s.missed++; else s.wronged++;
    this.ctx.hud.notify(t(ok ? 'inspector.missed' : 'inspector.wronged') + ' ' + this.docText(c), 'bad', 6000);
    this.close();
  }

  private close(message?: 'inspector.paid' | 'inspector.written'): void {
    if (message) this.ctx.hud.notify(t(message), 'info', 3500);
    this.lower();
    this.cabins.held = null;
    if (this.check) this.check.state = 'done';
  }

  /** cestující zvedne doklad před hruď */
  private present(c: Check): void {
    const shows = c.state !== 'done' && c.doc.kind !== 'none' && c.doc.kind !== 'child' && c.doc.kind !== 'noProof';
    this.people.setHold(c.who.id, shows);
    if (!shows) { if (this.ticket) this.ticket.visible = false; return; }
    if (!this.ticket) {
      this.ticket = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }));
      this.ticket.name = 'inspected-ticket';
      this.ctx.scene.add(this.ticket);
    }
    const m = this.ticket, kind = c.doc.kind;
    // papírová jízdenka, karta, nebo telefon
    if (kind === 'paper' || kind === 'unstamped') m.scale.set(0.058, 0.09, 1);
    else if (kind === 'mobile') m.scale.set(0.072, 0.15, 1);
    else m.scale.set(0.086, 0.054, 1);
    (m.material as THREE.MeshLambertMaterial).color.setHex(kind === 'mobile' ? 0x20262b : kind === 'coupon' ? 0x3a6ea5 : kind === 'age' ? 0xc9b8c4 : 0xe9e4d2);
    this.people.posedHandPoint(c.who.id, this.hand);
    m.position.copy(this.hand);
    m.position.y += 0.05;
    m.lookAt(this.ctx.rig.camera.position);
    m.visible = true;
  }

  private lower(): void {
    if (this.ticket) this.ticket.visible = false;
    if (this.check && this.people.slots.active[this.check.who.id]) this.people.setHold(this.check.who.id, false);
  }
  /** konec kontroly; `sit` = hráč se vrátí na své místo */
  private release(sit = true): void {
    this.lower();
    this.check = this.cabins.held = null;
    if (sit) this.transit.attend(null);
  }

  /** čas razítka; u jiného dne i datum */
  private stamp(ms: number): string {
    const d = new Date(ms), clock = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    return Math.floor(ms / 86_400_000) === Math.floor(this.now() / 86_400_000) ? clock
      : `${fmtDate(d, { day: 'numeric', month: 'numeric', timeZone: 'UTC' })} ${clock}`;
  }
  private day(ms: number): string { return fmtDate(new Date(ms), { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }); }

  private docText(c: Check): string {
    const d = c.doc;
    switch (d.kind) {
      case 'coupon': return t('inspector.doc.coupon', { from: this.day(d.from), to: this.day(d.to) });
      case 'paper': return t('inspector.doc.paper', { type: this.type(d.minutes), at: this.stamp(d.at) });
      case 'unstamped': return t('inspector.doc.unstamped', { type: this.type(d.minutes) });
      case 'mobile': return t('inspector.doc.mobile', { from: this.stamp(d.from), to: this.stamp(d.to) });
      case 'age': return t('inspector.doc.age', { born: this.day(d.born) });
      case 'child': return t('inspector.doc.child', { age: d.age });
      case 'noProof': return t(c.group === 'senior' ? 'inspector.doc.noProofSenior' : 'inspector.doc.noProofTeen');
      case 'none': return t('inspector.doc.none');
    }
  }
  private type(minutes: number): string { return minutes >= 1440 ? t('inspector.hours', { n: minutes / 60 }) : t('inspector.minutes', { n: minutes }); }

  /** doklad cestujícího, podle kterého se volí mezi E a F */
  get note(): string | null {
    const c = this.check;
    if (!c || c.state === 'done') return null;
    const who = t(`inspector.group.${c.group}`);
    if (c.state === 'surcharge') return t(c.pays ? 'inspector.willPay' : 'inspector.wontPay', { who });
    return t('inspector.checking', { who, doc: this.docText(c), now: this.stamp(this.now()), today: this.day(this.now()) });
  }

  panel(): string | null {
    const s = this.shift, car = this.transit.riding;
    if (!s) return null;
    const state = !car ? t(this.deps.rank() >= 2 ? 'inspector.board2' : 'inspector.board')
      : !this.allowed(car) ? t('inspector.notHere')
      : this.check?.state === 'surcharge' ? this.surchargeAction(this.check)
      : this.left.length ? t('inspector.left', { n: fmtNum(this.left.length) }) : t('inspector.allDone');
    return t('inspector.status', { state, checked: fmtNum(s.checked), vehicles: fmtNum(s.vehicles) }) + (this.idle >= IDLE_LIMIT ? ' · ' + t('inspector.idle') : '');
  }

  /** část aplikace „Práce“ v telefonu */
  phoneSection(): string {
    const s = this.shift;
    return `<h3>${t('inspector.title')}</h3><p>${s ? this.panel() : t('inspector.offer', { rate: fmtMoney(INSPECTOR_HOURLY) })}</p>
      <button data-a="jobs:inspector"${!s && !this.canStart ? ' disabled' : ''}>${t(s ? 'inspector.finish' : 'inspector.start')}</button>`;
  }
  /** tlačítko z telefonu */
  toggle(): void {
    if (!this.shift) { this.start(); return; }
    this.deps.closePhone();
    this.end();
  }
}
