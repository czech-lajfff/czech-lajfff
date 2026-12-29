// Vykreslení chodců (C2a #64): postavy z C1 přes sdílený `PeopleRenderer` (`game.people`: jeden BatchedMesh,
// animace ve vertex shaderu, LOD a culling po instancích, stín 64 nejbližších) a deštníky jako InstancedMesh
// navázaný na úchop pravé ruky postavy. Chodec dostane id postavy při prvním zápisu a drží ho (i vzhled) po celý
// život; kdo ze seznamu chodců zmizí (jakýmkoli filtrem v `Pedestrians`), tomu se postava při dalším zápisu uvolní.
import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import type { PersonLook } from '../people/generator';
import type { HandProp, PeopleRenderer } from '../people/PeopleRenderer';
import { STATE, WALK_HIP, advancePhase, gaitStride, isGait, type PersonState } from '../people/rig';
import { walkingGait } from '../people/archetypes';
import { CROSIER_DOWN, crosierGeometry } from './crosier';
import { CANOPY, dodgeCanopy, foldedPose, foldingUmbrellaMaterial, holdsRight, openingTilt, sharedSpot, simpleUmbrellaGeometry, stepUmbrella, umbrellaGeometry, windLean, type CanopySpot, type UmbrellaHand } from './umbrella';
import { smoothstep } from '../core/util';
import { ultraPeople } from '../people/ultra/ultraFlag';
import { UMBRELLA_COLORS, pedUmbrella } from './pedLogic';
import { GIFT_COLORS, type Carried } from './seasonalCarry';

/** co vykreslení potřebuje vědět o chodci (Ped v Pedestrians.ts to splňuje) */
export interface PedPose {
  readonly seed: number;
  readonly x: number; readonly y: number; readonly z: number;
  /** natočení podle směru chůze (rad, 0 = +z) */
  readonly h: number;
  /** stav postavy (chůze, stání, čekání u přechodu) */
  readonly state: PersonState;
  /** fáze zvláštní pózy pádu/vstávání; běžná chůze ji počítá podle dráhy */
  readonly posePhase?: number;
  readonly fall?: { handle: { active: boolean } | null };
  readonly umbrella: boolean;
  /** koho kryje svým deštníkem a pod čím deštníkem jde (jen Ultra) */
  readonly shelters?: PedPose; readonly under?: PedPose;
  /** Travel luggage is rendered in a single shared instance batch. */
  readonly luggage?: boolean;
  /** trasa chodce; na schodech (`steps`) dělá kratší krok */
  readonly path?: { readonly src: { readonly road?: { readonly t: string } } };
  /** witness filming or calling; shown as one small instanced phone mesh */
  readonly phone?: boolean;
  readonly greeting?: boolean;
  /** taška s dárky v adventu nebo pomlázka, v ruce, která je zrovna volná */
  readonly carried?: Carried;
  readonly startle?: { x: number; z: number };
  readonly guide?: boolean;
  /** jak dlouho ještě mluví s hráčem (s); toho kamera nenechá zmizet, ani když je těsně u něj */
  readonly talkLeft?: number;
  /** koho vede za ruku a kterou svou rukou */
  readonly hand?: { ped: PedPose; side: 'left' | 'right' };
  /** na koho se při hovoru dívá */
  readonly gaze?: PedPose;
  readonly gazeAt?: { x: number; y: number; z: number };
  /** vzhled z generátoru (`generatePerson`); tělo je pevné, oblečení se po změně počasí vymění za nový objekt */
  readonly look: PersonLook;
  /** index barvy deštníku v UMBRELLA_COLORS */
  readonly umbrellaColor: number;
  /** stav vykreslení (patří PedRender): id postavy (−1 = bez postavy), fáze kroku, vykreslené natočení */
  draw: PedDraw | null;
}

export interface PedDraw { id: number; phase: number; heading: number; x: number; z: number; stamp: number; amp: number; stride: number; short?: number; grade?: number; look?: PersonLook;
  /** poslední gesto hovoru a s kým je postava spojená rukama (záporné = pravou) */
  gesture?: PersonState; link?: number;
  /** rozplynul se těsně u kamery; věci v jeho ruce (i vodítko a sáček v `dogs.ts`) se nekreslí */
  gone?: boolean;
  /** deštník v ruce, otevírá se postupně jen v Ultra */
  canopy?: UmbrellaHand }

/** rychlost dotočení vykresleného natočení (1/s): zatáčka na lomu trasy a obrat na konci trasy nejsou skokem */
const TURN_RATE = 7;
/** nejvýš tolik metrů za snímek se počítá do fáze kroku (přesun na jinou trasu není krok) */
const MAX_STEP = 0.6;
/** podíl délky švihu nohou na schodech */
const STAIR_STEP = 0.55;
/** sklon deštníku vzad k hlavě (rad; ruka je před hrudí) */
const UMBRELLA_TILT = -0.32;
/** koho rozplynula kamera těsně u něj, ten nemá v ruce viset deštník, telefon ani kufr (`PeopleRenderer.nearOf`, z minulého snímku) */
const SOLID = 0.5;
/** dohled deštníků (= dohled postav) */
const UMBRELLA_DIST = 300;
/** do jaké dálky od kamery se deštník vyhýbá sloupům a lidem, jak často je hledá (s) a kam až se smí naklonit nad druhého (m) */
const DODGE_DIST = 35, DODGE_EVERY = 0.12, LEAN_ADULT = 0.3, LEAN_CHILD = 0.45;

/** kufr: výška držadla, rozvor koleček (polovina), výška jejich os a poloměr; `out` = o kolik stojí ven od dlaně */
const LUGGAGE = { handle: 0.885, base: 0.075, axle: 0.06, wheel: 0.052, out: 0.07 } as const;
/** náklon kufru (rad), při kterém je držadlo `height` m nad zemí a kolečka stojí na ní */
export function luggageTilt(height: number): number {
  const { handle, base, axle, wheel } = LUGGAGE, rise = handle - axle, r = Math.hypot(rise, base);
  return Math.atan2(base, rise) + Math.acos(Math.min(1, Math.max(-1, (height - wheel) / r)));
}
/** taška 24 × 30 × 10 cm, držadla v počátku */
function giftGeometry(): THREE.BufferGeometry {
  const parts = [part(new THREE.BoxGeometry(0.1, 0.3, 0.24), { color: '#ffffff', pos: [0, -0.33, 0] })];
  // hedvábný papír nad okrajem
  parts.push(part(new THREE.ConeGeometry(0.075, 0.07, 5), { color: '#efeae0', pos: [0, -0.16, 0.05] }), part(new THREE.ConeGeometry(0.065, 0.055, 5), { color: '#efeae0', pos: [0, -0.165, -0.055] }));
  for (const x of [-0.03, 0.03]) for (const z of [-1, 1]) parts.push(part(new THREE.CylinderGeometry(0.0035, 0.0035, 0.19, 4), { color: '#5c4a38', pos: [x / 2, -0.092, z * 0.03], rot: [z * -0.32, 0, x > 0 ? 0.16 : -0.16] }));
  return mergeParts(parts);
}
/** pomlázka spletená z proutí, na konci mašle; držadlo v počátku, míří vzhůru */
function willowGeometry(): THREE.BufferGeometry {
  const parts = [part(new THREE.CylinderGeometry(0.004, 0.011, 0.68, 6), { color: '#8f6a3c', pos: [0, 0.26, 0] })];
  for (let i = 0; i < 9; i++) parts.push(part(new THREE.TorusGeometry(0.0105 - i * 0.0006, 0.003, 4, 6), { color: i % 2 ? '#a9824e' : '#77562f', pos: [0, 0.02 + i * 0.06, 0], rot: [Math.PI / 2 + 0.4, 0, 0] }));
  for (const [i, color] of ['#b3282d', '#d9b23c', '#3f7d4b', '#3c6ea8'].entries()) parts.push(part(new THREE.BoxGeometry(0.014, 0.16, 0.002), { color, pos: [Math.sin(i * 1.57) * 0.022, 0.5, Math.cos(i * 1.57) * 0.022], rot: [Math.cos(i * 1.57) * -0.22, i * 1.57, Math.sin(i * 1.57) * 0.22] }));
  return mergeParts(parts);
}
/** v úzké sukni se chodí kratším krokem (`walkingGait`) */
export const inNarrowSkirt = (look: Pick<PersonLook, 'outfit' | 'wear'>): boolean => look.outfit.bottom === 'skirt' && look.wear?.skirt === 'pencil';
/** v těchto pózách ruka nic nedrží: pád, vstávání, běh a rvačka */
const HANDS_BUSY: ReadonlySet<PersonState> = new Set<PersonState>([STATE.SIT, STATE.RUN, STATE.CLAP, STATE.STUMBLE, STATE.DOWN, STATE.PUNCH, STATE.FALL, STATE.GETUP]);
/** taška je zblízka poznat, dál se neposílá */
const CARRIED_DIST = 90;
/** kam se vejde složený deštník */
const BAGS: ReadonlySet<string> = new Set(['backpack', 'shoulder', 'crossbody']);
/** v pádu a na zemi ruka berlu nedrží */
const OFF_FEET: ReadonlySet<PersonState> = new Set<PersonState>([STATE.STUMBLE, STATE.DOWN, STATE.FALL, STATE.GETUP]);

const wrapPi = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

interface Folded { i: number; id: number; heading: number; height: number; c: UmbrellaHand; bag: boolean; swing: number }

export class PedRender {
  readonly umbrellas: THREE.InstancedMesh;
  /** podrobný deštník vznikne, až když ho Ultra poprvé kreslí */
  private readonly umbrellaShapes: { simple: THREE.BufferGeometry; fine?: THREE.BufferGeometry } = { simple: simpleUmbrellaGeometry() };
  private readonly umbrellaMaterials: { simple: THREE.Material; fine?: THREE.Material };
  /** jak je který kreslený deštník otevřený (0–1) */
  readonly umbrellaOpen: Float32Array;
  /** je místo pod střechou (world/roofs.ts)? tam se deštník zavře */
  roofed: (x: number, z: number, y: number) => boolean = () => false;
  private readonly propCanopies = new WeakMap<HandProp, UmbrellaHand>();
  /** vítr (m/s), proti kterému lidé v Ultra deštník naklánějí; `jumped` = skok v čase, deštníky jsou hned nahoře nebo pryč */
  readonly wind = { x: 0, z: 0 };
  jumped = false;
  private lean: [number, number] = [0, 0];
  /** sloupy a kmeny v okolí, které by střecha zasáhla */
  posts: ((x: number, z: number, r: number, y: number) => readonly CanopySpot[]) | null = null;
  /** středy střech nad hlavou z tohoto a z minulého snímku, a lidé bez deštníku */
  private canopies: (CanopySpot & { y: number; own: UmbrellaHand })[] = [];
  private canopiesBefore: (CanopySpot & { y: number; own: UmbrellaHand })[] = [];
  private heads: PedPose[] = [];
  /** složené deštníky tohoto snímku */
  private folded: Folded[] = [];
  private up = new THREE.Vector3();
  private axis = new THREE.Vector3();
  private qLean = new THREE.Quaternion();
  readonly luggage: THREE.InstancedMesh;
  readonly phones: THREE.InstancedMesh;
  /** tašky s dárky nebo pomlázky; nikdy ne obojí ve stejný den, stačí jedna dávka */
  readonly carried: THREE.InstancedMesh;
  private readonly carriedShapes: Partial<Record<Carried, THREE.BufferGeometry>> = {};
  private carriedKind: Carried | null = null;
  private carriedOwner: (PedPose | null)[];
  /** berly Mikulášů, jen 5. prosince; stejné pro jednoduchou i podrobnou postavu */
  readonly crosiers: THREE.InstancedMesh;
  /** chodci s postavou (kvůli uvolnění těch, kteří ze seznamu zmizeli) */
  private drawn: PedPose[] = [];
  private frame = 0;
  private umbOwner: (PedPose | HandProp | null)[];
  private luggageOwner: (PedPose | null)[];
  private hidden = false;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private sc = new THREE.Vector3();
  private hand = new THREE.Vector3();
  private phonePos = new THREE.Vector3();
  private col = new THREE.Color();
  private readonly luggageColors = [0xc34c3f, 0x3f788d, 0x68834c, 0xc39a49, 0x725f97, 0x444a50];

  private static luggageGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
      parts.push(part(new THREE.BoxGeometry(w, h, d), { color, pos: [x, y, z] }));
    const wheel = new THREE.CylinderGeometry(.052, .052, .052, 8);
    for (const x of [-.145, .145]) for (const z of [-.075, .075])
      parts.push(part(wheel.clone(), { color: '#282b2d', pos: [x, .06, z], rot: [0, 0, Math.PI / 2] }));
    wheel.dispose();
    box(.38, .53, .24, 0, .34, 0, '#ffffff');
    box(.31, .018, .014, 0, .35, .128, '#c6c7c4');
    box(.026, .46, .018, 0, .34, .13, '#d6d2c8');
    for (const x of [-.07, .07]) {
      parts.push(part(new THREE.CylinderGeometry(.012, .012, .28, 6), { color: '#3a3b3c', pos: [x, .745, 0] }));
    }
    parts.push(part(new THREE.CylinderGeometry(.014, .014, .16, 8), { color: '#3a3b3c', pos: [0, .885, 0], rot: [0, 0, Math.PI / 2] }));
    return mergeParts(parts);
  }

  constructor(readonly people: PeopleRenderer, readonly max: number) {
    // deštník v souřadnicích úchopu: rukojeť z dlaně vzhůru, stříška nad hlavou
    const umat = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide, vertexColors: true });
    this.umbrellaMaterials = { simple: umat };
    this.umbrellaOpen = new Float32Array(max).fill(1);
    this.umbrellas = new THREE.InstancedMesh(this.umbrellaShapes.simple, umat, max);
    this.umbrellas.name = 'umbrellas';
    this.umbrellas.frustumCulled = false;
    this.umbrellas.count = 0;
    this.umbrellas.visible = false;
    for (let i = 0; i < max; i++) this.umbrellas.setColorAt(i, this.col.set(0x808080));
    this.umbOwner = new Array(max).fill(null);
    this.luggage = new THREE.InstancedMesh(PedRender.luggageGeometry(), vcMaterial(.72), max);
    this.luggage.name = 'pedestrian-luggage';
    this.luggage.frustumCulled = false;
    this.luggage.count = 0;
    this.luggage.visible = false;
    for (let i = 0; i < max; i++) this.luggage.setColorAt(i, this.col.set(this.luggageColors[0]));
    this.luggageOwner = new Array(max).fill(null);
    const phoneGeo = new THREE.BoxGeometry(0.12, 0.2, 0.024);
    phoneGeo.translate(0, 0.1, 0);
    const phoneMat = new THREE.MeshStandardMaterial({ color: 0x26323b, roughness: 0.42, metalness: 0.22,
      emissive: 0x15212b, emissiveIntensity: 0.18 });
    this.phones = new THREE.InstancedMesh(phoneGeo, phoneMat, max);
    this.phones.name = 'ped-phones';
    this.phones.frustumCulled = false;
    this.phones.count = 0;
    this.phones.visible = false;
    this.carried = new THREE.InstancedMesh(new THREE.BufferGeometry(), vcMaterial(.72), max);
    this.carried.name = 'ped-carried';
    this.carried.frustumCulled = false;
    this.carried.count = 0;
    this.carried.visible = false;
    for (let i = 0; i < max; i++) this.carried.setColorAt(i, this.col.set(0xffffff));
    this.carriedOwner = new Array(max).fill(null);
    this.crosiers = new THREE.InstancedMesh(crosierGeometry(), vcMaterial(.5), 12);
    this.crosiers.name = 'ped-crosiers';
    this.crosiers.frustumCulled = false;
    this.crosiers.count = 0;
    this.crosiers.visible = false;
  }

  /**
   * Zapíše chodce do postav (poloha, natočení, stav, fáze kroku podle ujeté dráhy, ruka s deštníkem) a deštníky.
   * `cam` = poloha kamery (dohled deštníků), `dt` = krok snímku (dotočení natočení).
   */
  write(peds: readonly PedPose[], showUmbrellas: boolean, dt: number, cam: { x: number; y: number; z: number }, tours: readonly PedPose[] = []): void {
    const people = this.people, f = ++this.frame;
    // Při příchodu výpravy ještě nemuselo doběhnout postupné snížení počtu jednotlivců.
    const singles = Math.min(peds.length, this.max - tours.length);
    const total = this.hidden ? 0 : singles + tours.length;
    const turn = Math.min(1, dt * TURN_RATE), snap = this.jumped || !ultraPeople();
    this.lean = snap ? [0, 0] : windLean(this.wind);
    const swap = this.canopiesBefore; this.canopiesBefore = this.canopies; this.canopies = swap; swap.length = 0;
    this.heads.length = this.folded.length = 0;
    if (!snap && showUmbrellas) for (const p of peds) if (!p.umbrella && !p.under && (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 < (DODGE_DIST + 2) ** 2) this.heads.push(p);
    let un = 0, pn = 0, staffs = 0, umbCol = false, luggageCount = 0, luggageColorDirty = false;
    for (let i = 0; i < total; i++) {
      const p = i < singles ? peds[i] : tours[i - singles];
      if (p.fall?.handle?.active) continue;
      let d = p.draw;
      const fresh = !d || d.id < 0, walking = isGait(p.state);
      if (!d || d.id < 0) {
        const id = people.add(p.look, p.x, p.y, p.z, p.h, p.state);
        d = p.draw = { id, heading: p.h, x: p.x, z: p.z, stamp: f, look: p.look, short: 1, ...walkingGait(p.seed, p.look.arch, p.look.scale, inNarrowSkirt(p.look)) };
        this.drawn.push(p);
      } else {
        if (d.look !== p.look) { d.look = p.look; people.setLook(d.id, p.look); ({ stride: d.stride, amp: d.amp } = walkingGait(p.seed, p.look.arch, p.look.scale, inNarrowSkirt(p.look))); }
        // fáze kroku podle ujeté dráhy (bez klouzání chodidel)
        const step = Math.hypot(p.x - d.x, p.z - d.z);
        // Kratší krok platí pro rampu i jednotlivé stupně.
        const want = p.path?.src.road?.t === 'steps' ? STAIR_STEP : 1;
        let short = d.short ?? 1, stride = d.stride;
        // U modelovaných stupňů je změna výšky na hraně skok, nikoli sklon nášlapu.
        if (want !== 1 || short !== 1) {
          const slots = people.slots;
          if (want === 1 || step > MAX_STEP) slots.slope[d.id] = d.grade = 0;
          else if (step > 0.001) {
            const rise = Math.fround(p.y) - slots.y[d.id], grade = rise / step;
            // Při dlouhém kroku může i hrana vypadat jako rampa. Větší změnu výšky
            // proto uznáme až po dvou podobných sklonech za sebou.
            const next = Math.abs(grade) > 0.65 ? 0 : grade;
            slots.slope[d.id] = Math.abs(rise) > 0.04 && Math.abs(next - (d.grade ?? 0)) > 0.05 ? 0 : next;
            d.grade = next;
          }
        }
        if (short !== want) d.short = short = fresh || Math.abs(want - short) < 0.01 ? want : short + (want - short) * Math.min(1, dt * 5);
        if (short !== 1) stride *= Math.sin(WALK_HIP * d.amp * short) / Math.sin(WALK_HIP * d.amp);
        if (walking) d.phase = advancePhase(d.phase, Math.min(step, MAX_STEP), p.look.height, stride * gaitStride(p.state));
        const glance = p.startle && p.state === STATE.WALK;
        const h = glance ? p.h + Math.max(-0.75, Math.min(0.75,
          wrapPi(Math.atan2(p.startle!.x - p.x, p.startle!.z - p.z) - p.h))) : p.h;
        d.heading += wrapPi(h - d.heading) * turn;
        d.x = p.x; d.z = p.z;
      }
      d.stamp = f;
      const id = d.id;
      if (p.posePhase !== undefined && !walking) d.phase = p.posePhase;
      const talking = p.state === STATE.TALK || p.state === STATE.LISTEN || p.state === STATE.FOLDED;
      // gesta hovoru posouvá čas ve vykreslovači; každý začíná jinde, aby skupina nemávala jako jeden muž
      if (talking) d.phase = d.gesture === p.state ? people.slots.phase[id] : ((p.seed >>> 5) % 628) / 100;
      d.gesture = talking ? p.state : undefined;
      people.setTransform(id, p.x, p.y, p.z, d.heading);
      const phone = !!p.phone;
      const open = stepUmbrella(d.canopy ??= { open: 0, up: false, wait: 0 }, showUmbrellas && p.umbrella && !p.under && !this.roofed(p.x, p.z, p.y), dt, p.seed, snap || fresh), umbrella = open > 0 && !phone;
      const bag = !!p.luggage || BAGS.has(p.look.wear?.bag ?? 'none'), kept = !umbrella && this.keeps(d.canopy, id, p.state, bag, phone || !!p.greeting);
      // čekání s předmětem v ruce = pohled do telefonu, pod deštníkem se kouká před sebe
      people.setState(id, (umbrella || kept) && p.state === STATE.WAIT ? STATE.STAND : p.state);
      people.setGait(id, d.phase, walking ? d.amp * (d.short ?? 1) : 0);
      const staff = p.look.wear?.costume === 'mikulas' && !phone && !umbrella && !OFF_FEET.has(p.state) && staffs < this.crosiers.instanceMatrix.count;
      // průvodce zvedá ruku jen za chůze, při výkladu jí gestikuluje
      const hold = (!!p.guide && walking) || phone || umbrella || staff;
      const low = kept && !hold && !p.greeting ? this.lowering(d.canopy, bag) : undefined;
      people.setHold(id, hold || !!p.greeting || low !== undefined, low);
      people.setWhole(id, (p.talkLeft ?? 0) > 0);
      const gone = d.gone = people.nearOf(id) < SOLID;
      people.setCarried(id, null); // případnou věc v ruce určí writeCarried
      if (phone && !gone) {
        const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z;
        if (dx * dx + dy * dy + dz * dz <= UMBRELLA_DIST * UMBRELLA_DIST) {
          this.putPhone(pn++, id, d.heading, p.look.height);
        }
      }
      if (staff && !gone) {
        const k = p.look.height / 1.78;
        people.handPoint(id, this.hand);
        this.e.set(0, d.heading, 0);
        this.crosiers.setMatrixAt(staffs++, this.m.compose(this.hand, this.q.setFromEuler(this.e), this.sc.set(k, (this.hand.y - p.y) / CROSIER_DOWN, k)));
      }
      if (!(umbrella || kept) || gone || un >= this.max) continue;
      const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z;
      if (dx * dx + dy * dy + dz * dz > UMBRELLA_DIST * UMBRELLA_DIST) continue;
      if (this.umbOwner[un] !== p) {
        this.umbOwner[un] = p;
        this.umbrellas.setColorAt(un, this.col.set(UMBRELLA_COLORS[p.umbrellaColor]));
        umbCol = true;
      }
      if (kept) { this.putFolded(un++, id, d.heading, p.look.height, d.canopy, bag, walking ? Math.sin(d.phase) * 0.09 : 0); continue; }
      this.putUmbrella(un++, id, d.heading, p.look.height, p.guide && !isGait(p.state) ? 0.65 : UMBRELLA_TILT, open, snap ? undefined : d.canopy, dt, dx * dx + dz * dz < DODGE_DIST * DODGE_DIST, p);
    }
    // lidé ve frontách a na zastávkách: stejné dávky deštníků a telefonů
    const S = people.slots;
    if (!this.hidden) for (const [id, h] of people.props) {
      if (S.hidden[id]) continue;
      let canopy = this.propCanopies.get(h);
      const known = !!canopy;
      if (!canopy) this.propCanopies.set(h, canopy = { open: 0, up: false, wait: 0 });
      const open = stepUmbrella(canopy, showUmbrellas && h.umbrella && !this.roofed(S.x[id], S.z[id], S.y[id]), dt, h.seed, snap || !known), umbrella = open > 0, phone = !showUmbrellas && !umbrella && h.phone, kept = !umbrella && this.keeps(canopy, id, h.pose ?? S.state[id] as PersonState, false, phone);
      const low = kept && !phone ? this.lowering(canopy, false) : undefined;
      people.setHold(id, umbrella || phone || low !== undefined, low);
      // telefon se v dešti schová a pod deštníkem se ruce nezakládají
      if (h.pose !== null) people.setState(id, umbrella || (kept && !phone) || h.phone && !phone ? STATE.STAND : h.pose);
      const dx = S.x[id] - cam.x, dy = S.y[id] - cam.y, dz = S.z[id] - cam.z;
      if (!umbrella && !phone && !kept || dx * dx + dy * dy + dz * dz > UMBRELLA_DIST * UMBRELLA_DIST) continue;
      if (phone) { if (pn < this.max) this.putPhone(pn++, id, S.heading[id], h.height); if (!kept) continue; }
      if (un >= this.max) continue;
      if (this.umbOwner[un] !== h) {
        this.umbOwner[un] = h;
        this.umbrellas.setColorAt(un, this.col.set(UMBRELLA_COLORS[pedUmbrella(h.seed)]));
        umbCol = true;
      }
      if (kept) { this.putFolded(un++, id, S.heading[id], h.height, canopy, false, 0); continue; }
      this.putUmbrella(un++, id, S.heading[id], h.height, UMBRELLA_TILT, open, snap ? undefined : canopy, dt, dx * dx + dz * dz < DODGE_DIST * DODGE_DIST);
    }
    for (let i = 0; i < total; i++) {
      const p = i < singles ? peds[i] : tours[i - singles], d = p.draw, hand = p.hand, seen = p.gaze?.draw;
      if (!d || d.id < 0) continue;
      people.lookAt(d.id, seen && seen.id >= 0 && seen.stamp === f ? seen.id : null);
      people.lookAtPoint(d.id, p.gazeAt ?? null);
      if (!hand && d.link === undefined) continue;
      const other = hand?.ped.draw, link = hand && other && other.id >= 0 && other.stamp === f ? (other.id + 1) * (hand.side === 'left' ? 1 : -1) : undefined;
      if (link === d.link) continue;
      if (link === undefined) people.letGo(d.id); else people.holdHands(d.id, other!.id, hand!.side);
      d.link = link;
    }
    // Each rolling suitcase is an instance in one shared batch, never a per-person draw call.
    for (let i = 0; i < total && luggageCount < this.max; i++) {
      const p = i < singles ? peds[i] : tours[i - singles];
      if (!p.luggage || !p.draw || p.draw.gone) continue;
      const d = p.draw, h = d.heading, fx = Math.sin(h), fz = Math.cos(h);
      const rx = Math.cos(h), rz = -Math.sin(h), scale = p.look.scale, held = !HANDS_BUSY.has(p.state);
      const left = this.people.setDrag(d.id, held) === 'left';
      if (held) {
        // držadlo v dlani, kufr nakloněný za člověkem na kolečkách
        this.people.posedHandPoint(d.id, this.hand, left);
        const out = (left ? 1 : -1) * LUGGAGE.out * scale;
        this.e.set(luggageTilt((this.hand.y - p.y) / scale), h, 0);
        this.q.setFromEuler(this.e);
        this.axis.set(0, LUGGAGE.handle * scale, 0).applyQuaternion(this.q);
        this.hand.x += rx * out - this.axis.x; this.hand.y -= this.axis.y; this.hand.z += rz * out - this.axis.z;
      } else {
        this.hand.set(p.x + rx * .44 - fx * .2, p.y, p.z + rz * .44 - fz * .2);
        this.q.setFromEuler(this.e.set(0, h, 0));
      }
      this.m.compose(this.hand, this.q, this.sc.set(scale, scale, scale));
      this.luggage.setMatrixAt(luggageCount, this.m);
      if (this.luggageOwner[luggageCount] !== p) {
        this.luggageOwner[luggageCount] = p;
        const color = this.luggageColors[(Math.imul(p.seed, 0x45d9f3b) >>> 0) % this.luggageColors.length];
        this.luggage.setColorAt(luggageCount, this.col.set(color));
        luggageColorDirty = true;
      }
      luggageCount++;
    }
    this.writeCarried(peds, total ? singles : 0, cam);
    for (let i = luggageCount; i < this.max && this.luggageOwner[i]; i++) this.luggageOwner[i] = null;
    this.luggage.count = luggageCount;
    this.luggage.visible = luggageCount > 0;
    if (luggageCount) this.luggage.instanceMatrix.needsUpdate = true;
    if (luggageColorDirty) this.luggage.instanceColor!.needsUpdate = true;
    // chodci, kteří ze seznamu zmizeli: uvolnit postavu (id se může použít pro nového chodce)
    const dr = this.drawn;
    for (let i = dr.length - 1; i >= 0; i--) {
      const p = dr[i];
      if (p.draw && p.draw.stamp === f) continue;
      if (p.draw) { people.remove(p.draw.id); p.draw.id = -1; }
      dr[i] = dr[dr.length - 1];
      dr.pop();
    }
    for (let i = un; i < this.max && this.umbOwner[i]; i++) this.umbOwner[i] = null;
    if (un && ultraPeople()) {
      const fine = this.umbrellaShapes.fine ??= umbrellaGeometry().setAttribute('iOpen', new THREE.InstancedBufferAttribute(this.umbrellaOpen, 1).setUsage(THREE.DynamicDrawUsage));
      this.umbrellas.geometry = fine; this.umbrellas.material = this.umbrellaMaterials.fine ??= foldingUmbrellaMaterial();
      fine.getAttribute('iOpen').needsUpdate = true;
    } else if (un) { this.umbrellas.geometry = this.umbrellaShapes.simple; this.umbrellas.material = this.umbrellaMaterials.simple; }
    this.umbrellas.count = un;
    this.umbrellas.visible = un > 0;
    if (un) this.umbrellas.instanceMatrix.needsUpdate = true;
    if (umbCol) this.umbrellas.instanceColor!.needsUpdate = true;
    this.phones.count = pn;
    this.phones.visible = pn > 0;
    if (pn) this.phones.instanceMatrix.needsUpdate = true;
    this.crosiers.count = staffs;
    this.crosiers.visible = staffs > 0;
    if (staffs) this.crosiers.instanceMatrix.needsUpdate = true;
  }

  /** otevřené deštníky do 6 m od kamery (z minulého snímku), nejbližší první: x, výška středu střechy, z a poloměr; vrací počet */
  dryNear(cam: { x: number; y: number; z: number }, out: THREE.Vector4[]): number {
    const away = (c: CanopySpot) => (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2;
    const near = this.canopies.filter((c) => c.own.open > 0.9 && away(c) < 36 && Math.abs(c.y - cam.y) < 6);
    if (near.length > out.length) near.sort((a, b) => away(a) - away(b));
    const n = Math.min(near.length, out.length);
    for (let i = 0; i < n; i++) { const c = near[i], s = c.own.shift; out[i].set(c.x + (s?.dodgeX ?? 0), c.y + 0.25, c.z + (s?.dodgeZ ?? 0), c.r * (s?.open ?? 1)); }
    return n;
  }

  private putPhone(i: number, id: number, heading: number, height: number): void {
    this.people.handPoint(id, this.hand);
    const k = Math.min(1.05, Math.max(0.72, height / 1.75));
    this.phonePos.copy(this.hand);
    this.phonePos.y += 0.09 * k;
    this.phonePos.z += 0.04 * k;
    this.e.set(-0.12, heading, 0, 'YXZ');
    this.phones.setMatrixAt(i, this.m.compose(this.phonePos, this.q.setFromEuler(this.e), this.sc.set(k, k, k)));
  }

  /** Zůstal složený deštník u člověka vidět? Určí i ruku, ve které visí; do tašky zmizí, až když do ní dojde. */
  private keeps(c: UmbrellaHand, id: number, state: PersonState, bag: boolean, rightTaken: boolean): boolean {
    c.side = undefined;
    if (!c.kept || HANDS_BUSY.has(state) || (bag && (c.rest ?? 0) >= 1)) return false;
    const link = this.people.slots.link[id];
    if (bag) return true;
    if (!rightTaken && link <= 2) c.side = 'right'; else if (link !== 1 && link !== 2) c.side = 'left';
    return c.side !== undefined;
  }

  /** Jak daleko pravá ruka složený deštník spustila (pro `setHold`); `undefined` = už ho nese volně nebo ho má v levé. */
  private lowering(c: UmbrellaHand, bag: boolean): number | undefined {
    const rest = c.rest ?? 0;
    return rest >= 1 || c.side === 'left' ? undefined : foldedPose(rest, bag).way * (bag ? -1 : 1);
  }

  /** složený deštník: po zavření se spustí do volné ruky a visí špičkou dolů, nebo se zasune do tašky */
  private putFolded(i: number, id: number, heading: number, height: number, c: UmbrellaHand, bag: boolean, swing: number): void {
    this.people.setCarried(id, c.side === 'left' ? 'left' : 'right');
    this.folded.push({ i, id, heading, height, c, bag, swing });
    this.placeFolded(this.folded[this.folded.length - 1]);
  }

  /** Po `people.update`: složené deštníky posune do dlaní v póze tohoto snímku, jinak by při chůzi zůstávaly kus za rukou. */
  followHands(): void {
    for (const f of this.folded) this.placeFolded(f);
    if (this.folded.length) this.umbrellas.instanceMatrix.needsUpdate = true;
  }

  private placeFolded({ i, id, heading, height, c, bag, swing }: Folded): void {
    const { people } = this, k = Math.min(1.05, Math.max(0.72, height / 1.75)), left = c.side === 'left', { tilt, length, way } = foldedPose(left ? 1 : c.rest ?? 0, bag);
    c.shift = undefined;
    // celou cestu dolů ho drží skutečná dlaň, i když je paže v půlce pohybu
    people.posedHandPoint(id, this.hand, left, 0.8);
    if (bag) {
      // na boku za pasem, kde mají batoh i kabelka otvor nejblíž
      const s = people.slots, side = -0.2 * k, back = -0.12 * k, cos = Math.cos(heading), sin = Math.sin(heading);
      this.up.set(s.x[id] + side * cos + back * sin, s.y[id] + height * 0.6, s.z[id] - side * sin + back * cos);
      this.hand.lerp(this.up, smoothstep(0.65, 1, way));
    } else {
      const out = (left ? 1 : -1) * 0.012 * k * way; // hůl jde pěstí, jen kousek od nohy
      this.hand.x += Math.cos(heading) * out; this.hand.z -= Math.sin(heading) * out;
    }
    this.umbrellaOpen[i] = 0;
    this.e.set(tilt + swing * way, heading, 0);
    this.umbrellas.setMatrixAt(i, this.m.compose(this.hand, this.q.setFromEuler(this.e), this.sc.set(k, k * length, k)));
  }

  private putUmbrella(i: number, id: number, heading: number, height: number, tilt: number, open: number, own?: UmbrellaHand, dt = 0, close = false, p?: PedPose): void {
    this.people.handPoint(id, this.hand);
    const k = Math.min(1.05, Math.max(0.72, height / 1.75));
    this.e.set(openingTilt(tilt, open), heading, 0);
    this.q.setFromEuler(this.e);
    let spread = open;
    if (own) {
      const s = this.steer(own, id, heading, k, dt, close, p), reach = CANOPY.top * k, a = Math.hypot(s.x, s.z);
      if (a > 1e-4) this.q.premultiply(this.qLean.setFromAxisAngle(this.axis.set(s.z / a, 0, -s.x / a), Math.asin(Math.min(0.6, a / reach)) * open));
      spread = Math.min(open, s.open);
    }
    this.umbrellaOpen[i] = spread;
    this.umbrellas.setMatrixAt(i, this.m.compose(this.hand, this.q, this.sc.set(k, k, k)));
  }

  /** Ultra: plynulý odklon střechy proti větru nebo nad druhého člověka a od sloupů, cizích deštníků a hlav. */
  private steer(own: UmbrellaHand, id: number, heading: number, k: number, dt: number, close: boolean, p?: PedPose): NonNullable<UmbrellaHand['shift']> {
    const reach = CANOPY.top * k, x = this.people.slots.x[id], z = this.people.slots.z[id], other = p?.shelters;
    const fresh = !own.shift, s = own.shift ??= { x: 0, z: 0, open: 1, toX: 0, toZ: 0, toOpen: 1, check: (id % 8) / 8 * DODGE_EVERY };
    // místo nad hlavou bez vyhýbání: ruka, základní sklon a vítr, nebo střed mezi oběma
    this.up.set(0, reach, 0).applyEuler(this.e.set(UMBRELLA_TILT, heading, 0)).add(this.hand);
    let bx = this.lean[0] * reach, bz = this.lean[1] * reach;
    if (other) {
      const child = other.look.height < 1.5, t = sharedSpot({ x, z }, heading, other, child), most = child ? LEAN_CHILD : LEAN_ADULT;
      bx = t.x - this.up.x; bz = t.z - this.up.z;
      const d = Math.hypot(bx, bz); if (d > most) { bx *= most / d; bz *= most / d; }
    }
    s.check -= dt;
    if (!close) { s.toX = s.toZ = 0; s.toOpen = 1; } else {
      const at = { x: this.up.x + bx, z: this.up.z + bz, r: CANOPY.radius * k, y: this.hand.y + CANOPY.edge * k, own };
      this.canopies.push(at);
      if (fresh || s.check <= 0) {
        s.check = DODGE_EVERY;
        const people: CanopySpot[] = this.canopiesBefore.filter((c) => c.own !== own && Math.abs(c.y - at.y) < 0.4 && Math.abs(c.x - at.x) < 1.4 && Math.abs(c.z - at.z) < 1.4);
        for (const h of this.heads) if (h !== p && Math.abs(h.x - at.x) < 1 && Math.abs(h.z - at.z) < 1 && Math.abs(h.y + h.look.height - at.y) < 0.4) people.push({ x: h.x, z: h.z, r: 0.12 });
        const d = dodgeCanopy(at, this.posts?.(at.x, at.z, at.r + 0.6, at.y - 0.1) ?? [], people);
        s.toX = d.x; s.toZ = d.z; s.toOpen = d.open;
      }
    }
    const step = fresh ? 1 : Math.min(1, dt * 6);
    s.x += (bx + s.toX - s.x) * step; s.z += (bz + s.toZ - s.z) * step; s.open += (s.toOpen - s.open) * step;
    s.dodgeX = s.x - bx; s.dodgeZ = s.z - bz;
    return s;
  }

  private writeCarried(peds: readonly PedPose[], count: number, cam: { x: number; y: number; z: number }): void {
    let n = 0, recolored = false;
    for (let i = 0; i < count && n < this.max; i++) {
      const p = peds[i], d = p.draw;
      if (!p.carried || !d || d.id < 0 || d.gone || p.luggage || HANDS_BUSY.has(p.state) || p.fall?.handle?.active || Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) > CARRIED_DIST) continue;
      // volná ruka: druhou se může držet dítěte, v pravé mít deštník nebo telefon
      const link = this.people.slots.link[d.id], rightBusy = link > 2 || p.phone || p.greeting || holdsRight(d.canopy), leftBusy = link === 1 || link === 2 || d.canopy?.side === 'left';
      if (rightBusy && leftBusy) continue;
      const left = rightBusy || (!leftBusy && (p.seed & 1) === 1);
      if (this.carriedKind !== p.carried) {
        if (n) continue;
        this.carriedKind = p.carried;
        this.carried.geometry = this.carriedShapes[p.carried] ??= p.carried === 'gift' ? giftGeometry() : willowGeometry();
      }
      const k = Math.min(1.05, Math.max(0.66, p.look.height / 1.75)), swing = Math.sin(d.phase) * (isGait(p.state) ? 0.09 : 0);
      this.people.setCarried(d.id, left ? 'left' : 'right');
      this.people.posedHandPoint(d.id, this.hand, left);
      // taška visí svisle těsně vedle nohy, pomlázka míří šikmo dopředu
      const out = (left ? 1 : -1) * 0.035 * k;
      if (p.carried === 'gift') { this.hand.x += Math.cos(d.heading) * out; this.hand.z -= Math.sin(d.heading) * out; }
      this.e.set(p.carried === 'gift' ? swing : 0.95 + swing, d.heading, 0);
      this.m.compose(this.hand, this.q.setFromEuler(this.e), this.sc.set(k, k, k));
      this.carried.setMatrixAt(n, this.m);
      if (this.carriedOwner[n] !== p) {
        this.carriedOwner[n] = p; recolored = true;
        this.carried.setColorAt(n, this.col.set(p.carried === 'gift' ? GIFT_COLORS[(Math.imul(p.seed, 0x45d9f3b) >>> 0) % GIFT_COLORS.length] : 0xffffff));
      }
      n++;
    }
    for (let i = n; i < this.max && this.carriedOwner[i]; i++) this.carriedOwner[i] = null;
    this.carried.count = n;
    this.carried.visible = n > 0;
    if (n) this.carried.instanceMatrix.needsUpdate = true;
    if (recolored) this.carried.instanceColor!.needsUpdate = true;
  }

  /** počet chodců s postavou */
  get count(): number { return this.drawn.length; }

  /** skrytí chodců (prototyp C0): postavy se při dalším zápisu uvolní, po zobrazení vzniknou znovu se stejným vzhledem */
  setVisible(v: boolean): void {
    this.hidden = !v;
    if (this.hidden) { this.write([], false, 0, { x: 0, y: 0, z: 0 }); }
  }
}
