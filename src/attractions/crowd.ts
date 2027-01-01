// Diváci (C2b #65): dav z postav C1a na statické úrovni (≤ 48 trojúhelníků) s pózou upečenou na CPU (stání,
// tleskání, sezení, hovor…) v jednom BatchedMesh = jeden draw call na dav, bez stínu. Svítí na něj pouliční lampy.
//
// - Varianty: `CROWD_LOOKS` vzhledů z generátoru (oblečení podle počasí) × pózy. Posed geometrie archetypu se drží
//   v cache modulu (sdílená, `userData.shared`), barvy z palety se doplní na variantu. Stavba jedné postavy trvá
//   ~0,75 ms, proto se varianty pečou postupně v `update` s časovým rozpočtem na snímek (`BAKE_MS`); diváci dané
//   varianty se objeví, až je upečená (dav se staví ~1,4 km před hráčem, takže to není vidět).
// - Culling po skupinách: buňky mřížky (`crowdCells`) s obalovou koulí, frustum a úroveň podle vzdálenosti
//   (`LOD_DIST.crowd`: všichni, řídnutí, skrytí) se počítají v onBeforeRender se skutečnou kamerou průchodu;
//   buňka celá v záběru se kreslí celá, buňka na okraji záběru (i ta, ve které stojí kamera) po postavách
//   (`sphereInFrustum` s koulí postavy, #115). Do BatchedMesh se zapisuje jen při změně viditelnosti postavy.
// - Mezistupeň (do `CROWD_MID.rIn`, nejvýš `CROWD_MID.max` nejbližších v zorném poli hlavní kamery; za zády by trojúhelníky nic nepřinesly): instance dostane geometrii varianty
//   z LOD1 (C1a, ~200 trojúhelníků, stejná jako animovaný LOD1), v téže dávce (bez draw callu navíc). Varianty LOD1
//   se pečou po statických.
// - Skupinky (`company`, Silvestr): většina má ruce podél těla, zvláštní pózy (sklenička, prskavka, telefon, držení za ruku) má
//   jen část vzhledů, aby variant nepřibylo násobkem póz. Předměty kreslí `crowdProps.ts` jedním voláním u živých a v mezistupni.
// - Oblečení: `dressFor` převlékne tytéž lidi, když se změní počasí nebo datum; po skoku v čase hned, jinak mimo záběr.
// - Nablízku (do `CROWD_LIVE.rIn`) se nejbližší diváci předají sdílenému animovanému vykreslovači `game.people`
//   (C1b): statická instance se skryje a postava stejného vzhledu stojí, tleská nebo sedí v LOD0–2.
// - Ultra: živých je nejvýš `CROWD_LIVE_ULTRA.max`, přednost mají lidé v záběru (`CROWD_ULTRA`) a při výměně se živý objeví přes
//   statickou postavu. Mezi živými a 45 m má dav bližší model LOD0 (`CROWD_NEAR`), LOD1 začíná až za ním.
//   Statické postavy mají v Ultra zaoblenou podobu a stejné barvy jako živí.
//   Po přepnutí Ultra se statická úroveň a mezistupeň upečou znovu (`rebake`); do výměny je vidět dosavadní podoba.
// - Dav do `UNIQUE_CROWD` lidí nemá dva stejně oblečené.
// - Úsporný dav (`thrifty`) dává mimo Ultra obě podrobnější úrovně jen lidem v záběru do 20 m.
// - Výběr obou úrovní (`selectLive`, hystereze ve vzdálenosti) běží jednou za `TIER_EVERY` s nad kandidáty
//   z buněk do `CROWD_MID.rOut` (v Ultra `CROWD_MID_ULTRA.rOut`).
// - Úklid: materiál je sdílený (`userData.shared`), BatchedMesh uvolní `disposeObject` (geometrie i textury),
//   živé postavy vrátí `dispose` (volá ho `disposeObject` přes `userData.onDispose`).
import * as THREE from 'three';
import { compactGeometry } from '../people/peopleGeometry';
import { LEVEL, posedFigure } from '../people/figure';
import { BODIES, PIVOTS, handHoldOffset } from '../people/archetypes';
import { needsRedress, wornFor } from '../people/wardrobe';
import { generatePerson, type DressWeather, type PersonLook } from '../people/generator';
import { LINK, LIPS, LIP_TINT, PART, STATE, seatHeight, type PersonState } from '../people/rig';
import { ultraPeople } from '../people/ultra/ultraFlag';
import { CROWD_LIVE, CROWD_MID, CROWD_MID_ULTRA, CROWD_NEAR, CROWD_POSE, CROWD_THRIFTY, CROWD_ULTRA, FIGURE_SPHERE, cellDistance, crowdCells, outsideView, selectLive, selectLiveInView, shownCount, sphereInFrustum, spotState, type CrowdCell, type CrowdSpot } from '../people/crowdLayout';
import { carries, extraTexel, withExtras } from '../people/carried';
import { roundShape, shownPalette, type PeopleRenderer } from '../people/PeopleRenderer';
import { applyLampLight } from '../world/lampLight';
import { LOD_DIST, lodLevelHyst } from '../world/viewLod';
import { CrowdProps, type PropKind } from './crowdProps';

/** počet vzhledů v davu (varianty se opakují, liší se natočením a výškou) */
export const CROWD_LOOKS = 32;
/** časový rozpočet pečení variant na snímek (ms) */
const BAKE_MS = 2.5;
/** totéž za zatmavenou obrazovkou (`settle`) */
const SETTLE_BAKE_MS = 12;
/** jak často se přepočítají živí diváci a mezistupeň (s) */
const TIER_EVERY = 0.2;
/** úrovně variant: statická (≤ 48 trojúhelníků), mezistupeň z LOD1 a bližší model z LOD0 (jen Ultra) */
const TIER_STATIC = 0, TIER_MID = 1, TIER_NEAR = 2;
const LEVEL_OF = [LEVEL.STATIC, LEVEL.LOD1, LEVEL.LOD0] as const;
/** v davu do tolika lidí je každý oblečený jinak */
export const UNIQUE_CROWD = 12;
/** okraj zorného pole pro výběr mezistupně (poloměr koule kolem pasu, m) */
const MID_MARGIN = 2.5;
/** Ultra: bližší podobu mají i lidé tolik mimo záběr (rad), aby při rychlém otočení nebyli chvíli hranatí */
const TURN_MARGIN = 0.6;
/** kosinus otočení kamery, po kterém úsporný dav vybírá znovu (5°) */
const TURNED = Math.cos(5 * Math.PI / 180);
/** podíl stojících, kteří při oslavě (`setCheer`) tleskají */
const CHEER_SHARE = 0.65;

/** póza místa: stav postavy, jeho fáze a amplituda pro nehybnou podobu, předmět v pravé ruce a držení za ruku */
interface SpotPose { state: PersonState; phase: number; amp?: number; hold?: boolean; link?: number; prop?: PropKind }
/** tleskání s dlaněmi u sebe (fáze 0,5 rad), hovor uprostřed gesta, ostatní v klidu */
const POSES: Readonly<Record<number, SpotPose>> = {
  [STATE.STAND]: { state: STATE.STAND, phase: 0 },
  [STATE.WAIT]: { state: STATE.WAIT, phase: 0 },
  [STATE.CLAP]: { state: STATE.CLAP, phase: 0.5 },
  [STATE.SIT]: { state: STATE.SIT, phase: 0 },
  [STATE.WAVE]: { state: STATE.WAVE, phase: 1.2 },
  [STATE.TALK]: { state: STATE.TALK, phase: 1.2 },
  [STATE.LISTEN]: { state: STATE.LISTEN, phase: 0 },
  [STATE.FOLDED]: { state: STATE.FOLDED, phase: 0 },
  [CROWD_POSE.GLASS]: { state: STATE.LISTEN, phase: 0, hold: true, prop: 'glass' },
  [CROWD_POSE.SPARKLER]: { state: STATE.STAND, phase: 0, hold: true, prop: 'sparkler' },
  [CROWD_POSE.PHONE]: { state: STATE.PHOTO, phase: 0, amp: 1, prop: 'phone' },
  [CROWD_POSE.HAND_L]: { state: STATE.STAND, phase: 0, link: LINK.L_LOW },
  [CROWD_POSE.HAND_R]: { state: STATE.STAND, phase: 0, link: LINK.R_LOW },
};
const poseOf = (code: number): SpotPose => POSES[code] ?? POSES[STATE.STAND];
/** pořadí póz v klíči varianty */
const CODES = Object.keys(POSES).map(Number), POSE_SLOTS = 32;
/**
 * Pózy, které má jen část vzhledů (každý vzhled nejvýš jednu): skupinkám stačí `CROWD_LOOKS` × 3 až 4 varianty, ne násobek všech
 * póz. Sklenička a dvojice za ruce jsou jen pro dospělé.
 */
const SPECIAL = [CROWD_POSE.GLASS, CROWD_POSE.PHONE, CROWD_POSE.HAND_L, CROWD_POSE.HAND_R, CROWD_POSE.SPARKLER, STATE.TALK, STATE.FOLDED] as const;
const GROWN: ReadonlySet<number> = new Set([CROWD_POSE.GLASS, CROWD_POSE.HAND_L, CROWD_POSE.HAND_R]);
/** bez multi_draw má každý vzhled jedinou pózu, bez předmětů */
const FEW_POSES: readonly number[] = [STATE.STAND, STATE.LISTEN, STATE.STAND, STATE.FOLDED, STATE.STAND, STATE.LISTEN];

const materials: (THREE.MeshStandardMaterial | undefined)[] = [];
/** Sdílený materiál davů. Lampy na něj svítí ve všech úrovních stejně jako na živé, jinak je dav v noci jen černý obrys. */
function crowdMaterial(ultra: boolean): THREE.MeshStandardMaterial {
  let m = materials[+ultra];
  if (!m) {
    m = materials[+ultra] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ultra ? 0.85 : 0.9, metalness: 0 });
    m.name = ultra ? 'crowd-ultra' : 'crowd';
    m.userData.shared = true;
    applyLampLight(m, 'object');
  }
  return m;
}

const posedCache = new Map<string, THREE.BufferGeometry>();
/** posed geometrie archetypu na úrovni davu (s aRig kvůli barvám), sdílená mezi davy */
function posed(arch: number, code: number, tier: number, round: boolean, kinds = 0): THREE.BufferGeometry {
  const key = `${arch}:${code}:${tier}:${round}:${kinds}`;
  let g = posedCache.get(key);
  if (!g) {
    g = compactGeometry(posedFigure(arch, LEVEL_OF[tier], poseOf(code), { keepRig: true, round, shaped: !round, ...(kinds && { dress: (q) => withExtras(arch, q, roundShape(arch), tier !== TIER_NEAR, kinds) }) }));
    g.userData.shared = true;
    posedCache.set(key, g);
  }
  return g;
}

/** varianta pro BatchedMesh: sdílená poloha, normála a index posed geometrie, barvy z palety */
function variantGeometry(src: THREE.BufferGeometry, palette: readonly number[]): THREE.BufferGeometry {
  const rig = src.attributes.aRig, n = rig.count;
  const cols: THREE.Color[] = [];
  for (let k = 0; k < palette.length; k++) cols.push(new THREE.Color().setHex(palette[k]));
  const col = new Float32Array(n * 3), lips = cols[PART.SKIN].clone().multiply(new THREE.Color(...LIP_TINT));
  for (let i = 0; i < n; i++) { const c = rig.getY(i) === LIPS ? lips : cols[Math.round(rig.getY(i))], lit = 1 - Math.max(0, rig.getZ(i)); col[i * 3] = c.r * lit; col[i * 3 + 1] = c.g * lit; col[i * 3 + 2] = c.b * lit; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', src.attributes.position);
  g.setAttribute('normal', src.attributes.normal);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(src.index);
  g.boundingSphere = src.boundingSphere;
  g.boundingBox = src.boundingBox;
  return g;
}

export interface CrowdOpts {
  /** počasí pro oblečení (výchozí chladný podzim, 8 °C) */
  weather?: DressWeather;
  /** podíl stojících míst bez explicitního stavu ve statickém tleskání */
  clap?: number;
  /** připravit i tleskající varianty pro oslavu (`setCheer`) */
  cheer?: boolean;
  /** animovaný vykreslovač pro diváky nablízku (game.people); bez něj jen statická úroveň */
  people?: PeopleRenderer | null;
  /** místa jdou po skupinkách: sousedé nejsou stejně oblečení, pózy se dělí mezi vzhledy a kdo něco drží, má to v ruce (`crowdProps.ts`) */
  company?: boolean;
  /** vlastní výběr vzhledu místo běžného generátoru */
  person?: (seed: number, weather: DressWeather) => PersonLook;
  /** počet vzhledů */
  looks?: number;
  /** vzhledy se střídají po řadě míst: sousedé ve skupince nejsou stejně oblečení */
  mixed?: boolean;
  /**
   * méně různých geometrií (prohlížeč bez WEBGL_multi_draw: každá varianta v záběru = vlastní draw call,
   * core/multiDrawFallback.ts): nejvýš `FEW_LOOKS` vzhledů a bez mezistupně LOD1
   */
  fewerVariants?: boolean;
  /** mimo Ultra podrobnější jen lidé v záběru do 20 m (`CROWD_THRIFTY`), kde je scéna na hraně rozpočtu trojúhelníků */
  thrifty?: boolean;
}

/** vzhledů v davu bez multi_draw (2 pózy na Silvestra = 12 variant; živí diváci nablízku přebírají vzhled z davu) */
export const FEW_LOOKS = 6;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _cam = new THREE.Vector3(), _sphere = new THREE.Sphere(), _frustum = new THREE.Frustum(), _view = new THREE.Frustum();
const _pv = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _dir = new THREE.Vector3();
const NONE: Set<number> = new Set();

/** Pořadí `n` vzhledů s různým oblečením: žádní dva nemají stejnou barvu svršku, a kdyby došly, aspoň ne stejný oděv. */
function distinctLooks(n: number, make: (k: number) => PersonLook): number[] {
  const out: number[] = [], tops = new Set<number>(), outfits = new Set<string>();
  for (let k = 0; out.length < n && k < 400; k++) {
    const look = make(k), top = look.palette[PART.TOP], outfit = `${look.cut}:${top}:${look.palette[PART.BOTTOM]}`;
    if (k < 200 ? tops.has(top) : outfits.has(outfit)) continue;
    tops.add(top); outfits.add(outfit); out.push(k);
  }
  while (out.length < n) out.push(400 + out.length);
  return out;
}

/**
 * Dav diváků. Vlastník volá každý snímek `update(kamera, dt)` (pečení variant, živí a mezistupeň nablízku); culling
 * buněk běží sám při vykreslení. Místa viz `CrowdSpot`, ve světových souřadnicích: culling, živí i mezistupeň je
 * porovnávají s kamerou, takže dav nesmí být potomkem posunuté skupiny.
 */
export class Crowd extends THREE.Group {
  /** postavené davy (statická místa nejsou v game.people) */
  static readonly built = new Set<Crowd>();
  readonly mesh: THREE.BatchedMesh;
  readonly cells: CrowdCell[];
  looks: PersonLook[];
  /** poloha [x, y, z] a natočení postav (y = počátek postavy, u sezení pod sedákem) */
  readonly pos: Float32Array;
  private heading: Float32Array;
  private lookOf: Uint8Array;
  private state: Uint8Array;
  /** stav při oslavě (stojící vybraní tleskají) */
  private cheerState: Uint8Array;
  /** jak silná musí oslava být, aby místo tleskalo (0–1) */
  private cheerFrom: Float32Array;
  /** id instance v BatchedMesh (-1 = varianta ještě není upečená) */
  private inst: Int32Array;
  /** zobrazeno ve statické úrovni (zápis do BatchedMesh jen při změně) */
  private shown: Uint8Array;
  /** id živé postavy v game.people (-1 = statická) */
  private liveId: Int32Array;
  private live = new Set<number>();
  /** 1 = místo kreslí jen živá postava, statická je skrytá */
  private covered: Uint8Array;
  /** Ultra: noví živí, kteří se teprve objevují přes statickou postavu */
  private arriving = new Set<number>();
  /** Ultra: živí, kteří mizí a za nimi už stojí statická postava (id v game.people) */
  private leaving = new Map<number, number>();
  /** mezistupeň: 1 = instance má geometrii LOD1, 2 = LOD0 (Ultra) */
  private mid: Uint8Array;
  private midSet = new Set<number>();
  private nearSet = new Set<number>();
  /** varianty bližšího modelu už jsou ve frontě */
  private nearQueued = false;
  private disposed = false;
  private readonly variants: number[];
  /** varianty potřebné až při oslavě (`setCheer`), aby neblokovaly stavbu davu mimo půlnoc */
  private readonly cheerVariants: number[] = [];
  private cheerQueued = false;
  /** místa podle vzhledu, aby `bake` neprocházel celý dav */
  private byLook: number[][];
  /** pracovní pole výběru úrovní (bez alokací každých 0,2 s) */
  private candIds: number[] = [];
  private candDist: number[] = [];
  private candAside: number[] = [];
  private midIds: number[] = [];
  private midDist: number[] = [];
  private midAside: number[] = [];
  private cellOf: Uint16Array;
  /** pořadí místa v buňce (řídnutí ukáže prvních `cellShown`) */
  private rank: Uint16Array;
  /** úroveň (0–2) a počet zobrazených členů buňky */
  private cellLevel: Uint8Array;
  private cellShown: Int32Array;
  /** buňka na okraji záběru: členové se cullují po jednom (`inView`) */
  private cellPartial: Uint8Array;
  /** místo v záběru (platí jen v buňce na okraji záběru) */
  private inView: Uint8Array;
  /** id geometrie varianty (vzhled × stav × úroveň), chybí = neupečená */
  private variant = new Map<number, number>();
  /** úroveň podle id geometrie */
  private tierOf = new Map<number, number>();
  /** podoba, se kterou se varianta upekla (`form`): Ultra nebo jednoduchá a kolikáté oblečení */
  private formOf = new Map<number, number>();
  /** kolikrát se dav převlékl a podle jaké pocitové teploty je oblečený */
  private outfit = 0;
  private worn: number;
  /** stejní lidé oblečení podle počasí */
  private dressed: (w: DressWeather) => PersonLook[];
  private props: CrowdProps | null = null;
  /** místa s předmětem v ruce a dvojice za ruce (místo, partner) */
  private holders: number[] = [];
  private couples: [number, number][] = [];
  /** podoba, pro kterou je sestavená fronta */
  private ultra = ultraPeople();
  private queue: number[] = [];
  private bySpotVariant = new Map<number, number[]>();
  private people: PeopleRenderer | null;
  /** síla oslavy 0–1 */
  private cheering = 0;
  /** bez mezistupně LOD1 (`fewerVariants`) */
  private noMid = false;
  /** mimo Ultra podrobnější jen lidé v záběru do 20 m (`CrowdOpts.thrifty`) */
  private thrifty = false;
  private tierT = 0;
  /** směr kamery při posledním výběru úrovní */
  private tierDir = new THREE.Vector3();
  private lodScale = 1;
  private maxVertices: number;
  private maxIndices: number;
  private vertices = 0;
  private indices = 0;
  /** místo po uvolněných geometriích, které dávka ještě nesrovnala */
  private freeVertices = 0;
  private freeIndices = 0;

  constructor(spots: readonly CrowdSpot[], rnd: () => number, opts: CrowdOpts = {}) {
    super();
    Crowd.built.add(this);
    this.name = 'crowd';
    const n = spots.length;
    const weather = opts.weather ?? { temp: 8 };
    const unique = n > 0 && n <= UNIQUE_CROWD;
    const nLooks = unique ? n : Math.max(1, Math.min(opts.looks ?? CROWD_LOOKS, opts.fewerVariants ? FEW_LOOKS : 255));
    this.noMid = !!opts.fewerVariants;
    this.thrifty = !!opts.thrifty;
    const seed0 = Math.floor(rnd() * 1e9);
    const make = opts.person ?? generatePerson, person = (k: number, w: DressWeather) => make(seed0 + k * 7919, w);
    // výběr lidí platí i po převlečení
    const order = unique ? distinctLooks(n, (k) => person(k, weather)) : Array.from({ length: nLooks }, (_, k) => k);
    this.dressed = (w) => order.map((k) => person(k, w));
    this.looks = this.dressed(weather);
    this.worn = wornFor(weather);
    this.people = opts.people ?? null;
    this.pos = new Float32Array(n * 3);
    this.heading = new Float32Array(n);
    this.lookOf = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.cheerState = new Uint8Array(n);
    this.cheerFrom = new Float32Array(n);
    this.inst = new Int32Array(n).fill(-1);
    this.shown = new Uint8Array(n);
    this.liveId = new Int32Array(n).fill(-1);
    this.covered = new Uint8Array(n);
    this.mid = new Uint8Array(n);
    const clap = opts.clap ?? 0;
    const used = new Set<number>();
    const cheerOnly = new Set<number>();
    this.byLook = Array.from({ length: nLooks }, () => []);
    const pools = opts.company && !opts.fewerVariants ? this.sharePoses() : null;
    spots.forEach((s, i) => {
      let st = spotState(s, clap, rnd), look = unique || opts.mixed ? i % nLooks : Math.floor(rnd() * nLooks);
      if (opts.company) {
        const pool = pools?.get(st);
        // kdo stojí vedle, má jiné oblečení
        for (let k = 0; k < 6; k++) {
          look = pool?.length ? pool[Math.floor(rnd() * pool.length)] : Math.floor(rnd() * nLooks);
          if (this.lookOf.subarray(Math.max(0, i - 3), i).indexOf(look) < 0) break;
        }
        if (!pools) st = FEW_POSES[look % FEW_POSES.length];
      }
      this.pos[i * 3] = s[0]; this.pos[i * 3 + 2] = s[2];
      this.heading[i] = s[3] ?? 0;
      this.lookOf[i] = look;
      this.byLook[look].push(i);
      this.state[i] = st;
      this.stand(i, s[1]);
      if (st === CROWD_POSE.HAND_R && i && this.state[i - 1] === CROWD_POSE.HAND_L) this.couples.push([i - 1, i]);
      this.cheerState[i] = opts.cheer && (st === STATE.STAND || st === STATE.LISTEN) && rnd() < CHEER_SHARE ? STATE.CLAP : st;
      this.cheerFrom[i] = opts.cheer ? rnd() : 0;
      if (pools && poseOf(st).prop) this.holders.push(i);
      const k = this.key(look, st);
      used.add(k);
      const ck = this.key(look, this.cheerState[i]);
      if (ck !== k) cheerOnly.add(ck);
      let list = this.bySpotVariant.get(k);
      if (!list) this.bySpotVariant.set(k, (list = []));
      list.push(i);
    });
    for (const k of used) cheerOnly.delete(k);
    this.cheerVariants = [...cheerOnly];
    this.joinHands();
    if (this.holders.length) this.add((this.props = new CrowdProps(this.holders.map((i) => poseOf(this.state[i]).prop!))).mesh);
    // varianty se pečou v pořadí podle počtu diváků (nejčastější první), statické před mezistupněm
    const common = [...used].sort((a, b) => (this.bySpotVariant.get(b)?.length ?? 0) - (this.bySpotVariant.get(a)?.length ?? 0));
    this.variants = common;
    this.queue = this.noMid ? [...common] : [...common, ...common.map((k) => k + TIER_MID)];
    this.cells = crowdCells(spots, rnd);
    this.cellOf = new Uint16Array(n);
    this.rank = new Uint16Array(n);
    this.cells.forEach((c, ci) => c.members.forEach((i, k) => { this.cellOf[i] = ci; this.rank[i] = k; }));
    this.cellLevel = new Uint8Array(this.cells.length).fill(2);
    this.cellShown = new Int32Array(this.cells.length);
    this.cellPartial = new Uint8Array(this.cells.length);
    this.inView = new Uint8Array(n).fill(1);

    // statická úroveň má do 48 trojúhelníků a kvůli plochým normálám do ~150 vrcholů; LOD1 do 250 trojúhelníků
    // a po zhuštění kolem 270 vrcholů (kapacita roste sama)
    const totalVariants = common.length + this.cheerVariants.length;
    this.maxVertices = Math.max(256, totalVariants * (this.noMid ? 150 : 440));
    this.maxIndices = Math.max(256, totalVariants * (this.noMid ? 150 : 900));
    const mesh = (this.mesh = new THREE.BatchedMesh(Math.max(1, n), this.maxVertices, this.maxIndices, crowdMaterial(ultraPeople())));
    mesh.name = 'crowd-static';
    mesh.sortObjects = false;
    // culling po buňkách a v buňkách na okraji záběru po postavách dělá `cull` (three by jinak procházel všech
    // ~2 400 instancí v každém snímku)
    mesh.perObjectFrustumCulled = false;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const before = THREE.BatchedMesh.prototype.onBeforeRender;
    mesh.onBeforeRender = (renderer, scene, camera, geometry, mat, group) => {
      this.cull(camera);
      before.call(mesh, renderer, scene, camera, geometry, mat, group);
    };
    this.add(mesh);
    this.userData.onDispose = () => this.dispose();
  }

  /** klíč varianty: vzhled × póza × úroveň */
  private key(look: number, code: number, tier = TIER_STATIC): number { return (look * POSE_SLOTS + Math.max(0, CODES.indexOf(code))) * 4 + tier; }

  /** rozdělí zvláštní pózy mezi vzhledy: každý vzhled jde k té, která jich má zatím nejméně */
  private sharePoses(): Map<number, number[]> {
    const pools = new Map<number, number[]>(SPECIAL.map((c) => [c, []]));
    this.looks.forEach((l, k) => {
      const child = BODIES[l.body].kind === 'child';
      let best: number[] | null = null;
      for (const [c, pool] of pools) if (!(child && GROWN.has(c)) && (!best || pool.length < best.length)) best = pool;
      best!.push(k);
    });
    return pools;
  }

  /** výška počátku postavy: na zemi, u sezení pod sedákem ve výšce `ground` */
  private stand(i: number, ground: number): void {
    const l = this.looks[this.lookOf[i]];
    this.pos[i * 3 + 1] = this.state[i] === STATE.SIT ? ground - seatHeight(PIVOTS, l.body, l.scale) : ground;
  }

  /** druhý z dvojice stojí tak, aby se dlaně potkaly */
  private joinHands(): void {
    for (const [a, b] of this.couples) {
      const o = handHoldOffset(this.looks[this.lookOf[a]], this.looks[this.lookOf[b]], 'left'), h = (this.heading[b] = this.heading[a]), c = Math.cos(h), s = Math.sin(h);
      this.pos[b * 3] = this.pos[a * 3] + c * o.x + s * o.z; this.pos[b * 3 + 2] = this.pos[a * 3 + 2] - s * o.x + c * o.z;
    }
  }

  /**
   * Oblékne dav podle počasí `w`, když se změnilo dost (`needsRedress`): po skoku v čase hned, jinak až ho nikdo nevidí.
   * Lidé zůstávají stejní, varianty se upečou znovu a do té doby platí dosavadní.
   */
  dressFor(w: DressWeather, camera: THREE.Camera): boolean {
    if (!needsRedress(this.worn, w) || (!w.jumped && this.inSight(camera))) return false;
    this.worn = wornFor(w);
    const seats = this.looks.map((l) => seatHeight(PIVOTS, l.body, l.scale));
    this.releaseLive();
    this.looks = this.dressed({ ...w });
    for (let i = 0; i < this.state.length; i++) this.stand(i, this.pos[i * 3 + 1] + (this.state[i] === STATE.SIT ? seats[this.lookOf[i]] : 0));
    this.joinHands();
    for (let i = 0; i < this.inst.length; i++) if (this.inst[i] >= 0) this.placeInstance(i);
    this.outfit++;
    const active = this.cheerQueued ? [...this.variants, ...this.cheerVariants] : this.variants;
    this.queue = [...active, ...(this.noMid ? [] : active.map((k) => k + TIER_MID)), ...(this.nearQueued ? active.map((k) => k + TIER_NEAR) : [])];
    this.tierT = 0;
    return true;
  }

  /** je z davu něco v záběru hlavní kamery */
  private inSight(camera: THREE.Camera): boolean {
    if (!this.visible) return false;
    camera.updateMatrixWorld();
    _view.setFromProjectionMatrix(_pv.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix));
    camera.getWorldPosition(_cam);
    return this.cells.some((c) => lodLevelHyst(cellDistance(c, _cam.x, _cam.y, _cam.z), LOD_DIST.crowd, this.lodScale, 2) < 2 && sphereInFrustum(_view.planes, c.x, c.y, c.z, c.r) >= 0);
  }

  /** všechny varianty upečené */
  get ready(): boolean { return this.queue.length === 0; }
  get persons(): number { return this.pos.length / 3; }
  get liveCount(): number { return this.live.size; }
  get midCount(): number { return this.midSet.size; }

  /**
   * Počty pro měření: zobrazení v dávce (z toho v mezistupni), živí, vybraní do mezistupně, buňky podle úrovně
   * a trojúhelníky zobrazených instancí dávky.
   */
  stats(): { persons: number; variants: number; shown: number; shownMid: number; shownNear: number; live: number; mid: number; near: number; cells: number[]; tris: number } {
    let shown = 0, shownMid = 0, shownNear = 0, tris = 0;
    const mesh = this.mesh;
    for (let i = 0; i < this.shown.length; i++) {
      if (!this.shown[i]) continue;
      shown++;
      const g = mesh.getGeometryIdAt(this.inst[i]);
      tris += mesh.getGeometryRangeAt(g)!.count / 3;
      const tier = this.tierOf.get(g);
      if (tier === TIER_MID) shownMid++; else if (tier === TIER_NEAR) shownNear++;
    }
    const cells = [0, 0, 0];
    for (const l of this.cellLevel) cells[l]++;
    return { persons: this.persons, variants: this.variant.size, shown, shownMid, shownNear, live: this.live.size, mid: this.midSet.size, near: this.nearSet.size, cells, tris };
  }

  private cheerQueue(): number[] {
    return [...this.cheerVariants, ...(this.noMid ? [] : this.cheerVariants.map((k) => k + TIER_MID)), ...(this.nearQueued ? this.cheerVariants.map((k) => k + TIER_NEAR) : [])];
  }

  /** Zařadí tleskající varianty na konec běžné fronty (před půlnocí s předstihem, během oslavy hned při stavbě davu). */
  prepareCheer(): void {
    if (this.cheerQueued || !this.cheerVariants.length) return;
    this.cheerQueued = true;
    this.queue.push(...this.cheerQueue());
  }

  /** oslava silná 0–1: podle ní tleská víc nebo méně vybraných stojících (nehybná póza; živí animovaně) */
  setCheer(on: boolean | number): void {
    const was = this.cheering, now = +on;
    if (now === was) return;
    if (now > 0 && !this.cheerQueued && this.cheerVariants.length) {
      this.cheerQueued = true;
      this.queue.unshift(...this.cheerQueue());
    }
    for (let i = 0; i < this.state.length; i++) {
      if (this.cheerState[i] === this.state[i] || now > this.cheerFrom[i] === was > this.cheerFrom[i]) continue;
      this.cheering = now;
      this.refresh(i);
      if (this.liveId[i] >= 0) this.people?.setState(this.liveId[i], poseOf(this.stateOf(i)).state);
    }
    this.cheering = now;
  }

  private stateOf(i: number): number { return this.cheering > this.cheerFrom[i] ? this.cheerState[i] : this.state[i]; }

  /** živé postavě nastaví pózu místa */
  private poseLive(i: number, id: number): void {
    const p = poseOf(this.stateOf(i)), people = this.people!;
    if (p.amp) people.setGait(id, p.phase, p.amp);
    if (p.hold) people.setHold(id, true);
  }

  /** dvojice za ruce: jsou-li živí oba, dlaně se opravdu potkají; samotný drží ruku u boku */
  private holdLive(): void {
    for (const [a, b] of this.couples) {
      const x = this.liveId[a], y = this.liveId[b], s = this.people!.slots;
      if (x >= 0 && y >= 0) { if (s.partner.get(x) !== y) this.people!.holdHands(x, y, 'left'); }
      else if (x >= 0) s.link[x] = LINK.L_LOW;
      else if (y >= 0) s.link[y] = LINK.R_LOW;
    }
  }

  /** předměty v ruce: u živých podle jejich ruky, u nehybných v mezistupni na místě, dál se nekreslí */
  private showProps(dt: number): void {
    const props = this.props!;
    props.tick(dt);
    this.holders.forEach((i, k) => {
      const id = this.liveId[i], kind = poseOf(this.state[i]).prop!;
      if (id >= 0 && !this.arriving.has(i)) {
        if (kind === 'phone') { this.people!.posedHandPoint(id, _p); _p.add(this.people!.posedHandPoint(id, _s, true)).multiplyScalar(0.5); } else this.people!.handPoint(id, _p);
        props.place(k, _p, this.heading[i]);
      } else if (this.mid[i] && this.shown[i]) props.stand(k, this.looks[this.lookOf[i]], this.pos, i * 3, this.heading[i]);
      else props.hide(k);
    });
  }

  /** geometrie místa: varianta podle stavu a úrovně; dokud není upečená, nižší úroveň nebo výchozí stav */
  private geomFor(i: number): number | undefined {
    const look = this.lookOf[i], st = this.stateOf(i), v = this.variant;
    return (this.mid[i] === TIER_NEAR ? v.get(this.key(look, st, TIER_NEAR)) : undefined) ?? (this.mid[i] ? v.get(this.key(look, st, TIER_MID)) : undefined) ?? v.get(this.key(look, st)) ?? v.get(this.key(look, this.state[i]));
  }

  /** zapíše geometrii instance podle stavu a úrovně */
  private refresh(i: number): void {
    const id = this.inst[i];
    if (id < 0) return;
    const g = this.geomFor(i);
    if (g !== undefined && g !== this.mesh.getGeometryIdAt(id)) this.mesh.setGeometryIdAt(id, g);
  }

  /** zapnutí a vypnutí davu (např. tribuna jen během show); vypnutý dav vrátí živé postavy */
  setActive(on: boolean): void {
    if (this.visible === on) return;
    this.visible = on;
    if (!on) this.releaseLive();
  }

  /** každý snímek: pečení variant (časový rozpočet), živí diváci a mezistupeň nablízku; `lodScale` podle dohledu */
  update(camera: THREE.Camera, dt: number, lodScale = 1): void {
    this.lodScale = lodScale;
    this.enqueue();
    if (this.queue.length) this.bake();
    if (!this.visible) return;
    this.mesh.material = crowdMaterial(ultraPeople());
    this.arrive();
    if (this.props) this.showProps(dt);
    this.tierT -= dt;
    // úsporný dav vybírá podle záběru: po otočení kamery hned, ne až za `TIER_EVERY`
    if (this.tierT > 0 && !(this.thrifty && camera.getWorldDirection(_dir).dot(this.tierDir) < TURNED)) return;
    camera.getWorldDirection(this.tierDir);
    this.tierT = TIER_EVERY;
    this.updateTiers(camera);
  }

  /**
   * Ultra za zatmavenou obrazovkou: dopeče varianty, vybere úrovně pro nové místo kamery a připraví podrobné postavy,
   * takže se dav po rozsvícení už nemění. Čeká nejvýš `ms`; co se nestihne, doběhne běžně. Jinde a mimo dosah nic nedělá.
   */
  async settle(camera: THREE.Camera, ms: number): Promise<void> {
    if (!ultraPeople() || !this.visible) return;
    const cam = camera.getWorldPosition(new THREE.Vector3()), until = performance.now() + ms;
    if (!this.cells.some((c) => cellDistance(c, cam.x, cam.y, cam.z) <= CROWD_MID_ULTRA.rOut)) return;
    this.enqueue();
    while (this.queue.length) {
      this.bake(SETTLE_BAKE_MS);
      await new Promise<void>((r) => { setTimeout(r); });
      // mezitím mohl dav zmizet (konec oslav) nebo se vypnout Ultra
      if (this.disposed || !this.visible || !ultraPeople() || performance.now() >= until) return;
    }
    this.updateTiers(camera, false);
    this.tierT = TIER_EVERY;
    await this.people?.settle(camera, Math.max(0, until - performance.now()));
  }

  /** zařadí do fronty varianty, které současná podoba potřebuje */
  private enqueue(): void {
    if (this.ultra !== ultraPeople()) this.rebake();
    if (!this.nearQueued && !this.noMid && ultraPeople()) {
      this.nearQueued = true;
      const active = this.cheerQueued ? [...this.variants, ...this.cheerVariants] : this.variants;
      this.queue.push(...active.map((k) => k + TIER_NEAR));
    }
  }

  /** po přepnutí Ultra zařadí znovu statickou úroveň a mezistupeň; varianty, které podobu už mají, `bake` přeskočí */
  private rebake(): void {
    this.ultra = ultraPeople();
    const active = this.cheerQueued ? [...this.variants, ...this.cheerVariants] : this.variants;
    const mids = active.map((k) => k + TIER_MID).filter((k) => this.variant.has(k));
    this.queue = [...new Set([...active, ...mids, ...this.queue])];
  }

  /** místo v dávce pro další geometrii: nejdřív po uvolněných, je-li ho aspoň čtvrtina, jinak dávka povyroste */
  private reserve(v: number, ix: number): void {
    const mesh = this.mesh, full = (): boolean => this.vertices + v > this.maxVertices || this.indices + ix > this.maxIndices;
    if (full() && (this.freeVertices * 4 >= this.maxVertices || this.freeIndices * 4 >= this.maxIndices)) {
      mesh.optimize();
      this.vertices -= this.freeVertices; this.indices -= this.freeIndices;
      this.freeVertices = this.freeIndices = 0;
    }
    if (full()) {
      this.maxVertices = Math.max(this.maxVertices * 1.5, this.vertices + v) | 0;
      this.maxIndices = Math.max(this.maxIndices * 1.5, this.indices + ix) | 0;
      mesh.setGeometrySize(this.maxVertices, this.maxIndices);
    }
    this.vertices += v; this.indices += ix;
  }

  private bake(ms = BAKE_MS): void {
    const t0 = performance.now(), mesh = this.mesh;
    while (this.queue.length && performance.now() - t0 < ms) {
      const key = this.queue.shift()!, tier = key % 4, look = Math.floor(key / (POSE_SLOTS * 4)), st = CODES[Math.floor(key / 4) % POSE_SLOTS];
      const ultra = this.ultra || tier === TIER_NEAR, form = this.outfit * 2 + +ultra, l = this.looks[look], old = this.variant.get(key);
      if (old !== undefined && this.formOf.get(key) === form) continue;
      // v Ultra má dav tašky a klobouky jako podrobné postavy, které ho nablízku střídají; vzor trička tu zůstává průměrem.
      // Nejvzdálenější síť je bez nich: batoh by měl dva body obrazu a v tlačenici by přidal tisíce trojúhelníků
      const [bag, head, , sort] = extraTexel(l.arch, l.palette, l.wear, 0, carries(poseOf(st).state)), kinds = ultra && tier !== TIER_STATIC ? sort - sort % 8 : 0;
      const g = variantGeometry(posed(l.arch, st, tier, ultra, kinds), [...shownPalette(l.arch, l.scale, l.palette, ultra, false, l.wear), bag, bag, bag, head, head]);
      this.reserve(g.attributes.position.count, g.index!.count);
      const id = mesh.addGeometry(g);
      this.variant.set(key, id);
      this.tierOf.set(id, tier);
      this.formOf.set(key, form);
      // instance diváků, kteří tuto statickou variantu potřebují hned (podle výchozího stavu)
      if (tier === TIER_STATIC) for (const i of this.bySpotVariant.get(key) ?? []) if (this.inst[i] < 0) this.addInstance(i);
      // ostatní instance téhož vzhledu (oslava, mezistupeň, obnova podoby) dostanou novou variantu, pokud ji chtějí
      if (old !== undefined || tier !== TIER_STATIC || this.cheering > 0) {
        for (const i of this.byLook[look]) if (this.inst[i] >= 0) this.refresh(i);
      }
      // starou podobu už žádná instance nemá (deleteGeometry by je smazala také)
      if (old !== undefined) {
        const range = mesh.getGeometryRangeAt(old)!;
        this.freeVertices += range.vertexCount; this.freeIndices += range.indexCount;
        mesh.deleteGeometry(old);
        this.tierOf.delete(old);
      }
    }
  }

  private addInstance(i: number): void {
    this.inst[i] = this.mesh.addInstance(this.geomFor(i)!);
    this.placeInstance(i);
    // nová instance je viditelná; skutečný stav určí buňka
    this.shown[i] = 1;
    this.syncSpot(i);
  }

  private placeInstance(i: number): void {
    _m.compose(_p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]), _q.setFromAxisAngle(_up, this.heading[i]), _s.setScalar(this.looks[this.lookOf[i]].scale));
    this.mesh.setMatrixAt(this.inst[i], _m);
  }

  /** má být místo `i` vidět ve statické úrovni (podle buňky, záběru a živých) */
  private want(i: number): boolean {
    if (this.covered[i]) return false;
    const ci = this.cellOf[i];
    return this.rank[i] < this.cellShown[ci] && (!this.cellPartial[ci] || this.inView[i] === 1);
  }

  private syncSpot(i: number, want = this.want(i)): void {
    const id = this.inst[i];
    if (id < 0) return;
    const w = want ? 1 : 0;
    if (this.shown[i] !== w) { this.mesh.setVisibleAt(id, want); this.shown[i] = w; }
  }

  /**
   * culling pro kameru průchodu: úroveň buňky podle vzdálenosti, frustum po buňkách a v buňkách na okraji záběru
   * po postavách; do BatchedMesh se zapisuje jen při změně viditelnosti postavy
   */
  private cull(camera: THREE.Camera): void {
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    camera.getWorldPosition(_cam);
    const cells = this.cells, planes = _frustum.planes, p = this.pos, inView = this.inView;
    const fy = FIGURE_SPHERE.y, fr = FIGURE_SPHERE.r;
    for (let ci = 0; ci < cells.length; ci++) {
      const c = cells[ci];
      const level = lodLevelHyst(cellDistance(c, _cam.x, _cam.y, _cam.z), LOD_DIST.crowd, this.lodScale, this.cellLevel[ci]);
      this.cellLevel[ci] = level;
      let count = shownCount(c.members.length, level), partial = 0;
      if (count > 0) {
        const f = sphereInFrustum(planes, c.x, c.y, c.z, c.r);
        if (f < 0) count = 0; else if (f === 0) partial = 1;
      }
      // buňka celá v záběru nebo mimo něj: zápis jen při změně počtu (nebo po okraji záběru)
      if (!partial && !this.cellPartial[ci] && count === this.cellShown[ci]) continue;
      this.cellShown[ci] = count;
      this.cellPartial[ci] = partial;
      const m = c.members;
      for (let k = 0; k < m.length; k++) {
        const i = m[k];
        let w = k < count && !this.covered[i];
        if (partial && k < count) {
          inView[i] = sphereInFrustum(planes, p[i * 3], p[i * 3 + 1] + fy, p[i * 3 + 2], fr) >= 0 ? 1 : 0;
          w = w && inView[i] === 1;
        }
        this.syncSpot(i, w);
      }
    }
  }

  /** výběr živých a mezistupně z kandidátů v buňkách do `rOut` mezistupně (jednou za `TIER_EVERY`); `fade` = v Ultra s prolnutím */
  private updateTiers(camera: THREE.Camera, fade = true): void {
    const cam = camera.getWorldPosition(_cam);
    // záběr hlavní kamery, ne posledního průchodu: odraz ve Vltavě (Ultra) kreslí dav z kamery pod hladinou
    _view.setFromProjectionMatrix(_pv.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix));
    const ultra = ultraPeople(), thrifty = this.thrifty && !ultra, p = this.pos;
    const inSight = (i: number) => _view.intersectsSphere(_sphere.set(_p.set(p[i * 3], p[i * 3 + 1] + 1, p[i * 3 + 2]), MID_MARGIN));
    const ids = this.candIds, dist = this.candDist, aside = this.candAside, rMax = Math.max(ultra && !this.noMid ? CROWD_MID_ULTRA.rOut : CROWD_MID.rOut, CROWD_LIVE.rOut);
    ids.length = 0; dist.length = 0; aside.length = 0;
    const pe = camera instanceof THREE.PerspectiveCamera ? camera.projectionMatrix.elements : null, tanX = pe ? 1 / pe[0] : 1, tanY = pe ? 1 / pe[5] : 1;
    if (ultra) _inv.copy(camera.matrixWorld).invert();
    for (const c of this.cells) {
      if (cellDistance(c, cam.x, cam.y, cam.z) > rMax) continue;
      for (const i of c.members) {
        if (this.inst[i] < 0 || (thrifty && !inSight(i))) continue;
        ids.push(i);
        dist.push(Math.hypot(this.pos[i * 3] - cam.x, this.pos[i * 3 + 1] + 1 - cam.y, this.pos[i * 3 + 2] - cam.z));
        if (ultra) { _p.set(this.pos[i * 3], this.pos[i * 3 + 1] + 1, this.pos[i * 3 + 2]).applyMatrix4(_inv); aside.push(outsideView(_p.x, _p.y, _p.z, tanX, tanY)); }
      }
    }
    if (this.people) this.applyLive(ids.length || this.live.size ? ultra ? selectLiveInView(ids, dist, aside, this.live) : selectLive(ids, dist, this.live, thrifty ? CROWD_THRIFTY[this.noMid ? 'liveOnly' : 'live'] : CROWD_LIVE) : this.live, ultra && fade);
    // mezistupeň jen pro ty, kdo nejsou živí (živým se statická instance skryje) a jsou v zorném poli (s okrajem
    // MID_MARGIN, aby se při mírném otočení nepřepínali na okraji obrazu)
    const mIds = this.midIds, mDist = this.midDist, mAside = this.midAside;
    mIds.length = 0; mDist.length = 0; mAside.length = 0;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      // kdo se teprve objevuje, tomu statická postava drží podobu až do výměny
      if (this.liveId[i] >= 0 && !this.arriving.has(i)) continue;
      if (ultra ? aside[k] > TURN_MARGIN : !inSight(i)) continue;
      mIds.push(i); mDist.push(dist[k]);
      if (ultra) mAside.push(aside[k]);
    }
    if (this.noMid) return;
    if (!mIds.length && !this.midSet.size) return;
    if (!ultra) { this.applyMid(selectLive(mIds, mDist, this.midSet, thrifty ? CROWD_THRIFTY.mid : CROWD_MID), NONE); return; }
    // v Ultra mají přednost lidé v záběru, okraj pro otočení dostane jen volná místa; bližší model je podmnožina mezistupně
    const near = selectLiveInView(mIds, mDist, mAside, this.nearSet, CROWD_NEAR, 0), mid = selectLiveInView(mIds, mDist, mAside, this.midSet, CROWD_MID_ULTRA, 0);
    for (const i of near) mid.add(i);
    this.applyMid(mid, near);
  }

  private applyLive(next: Set<number>, fade: boolean): void {
    if (next === this.live) return;
    const people = this.people!;
    for (const i of this.live) if (!next.has(i)) {
      const id = this.liveId[i];
      this.liveId[i] = -1;
      this.arriving.delete(i);
      if (fade) { this.leaving.set(i, id); people.vanish(id, () => { this.leaving.delete(i); }, CROWD_ULTRA.fade); } else people.remove(id);
      this.covered[i] = 0;
      this.syncSpot(i);
    }
    for (const i of next) if (!this.live.has(i)) {
      const p = this.pos, look = this.looks[this.lookOf[i]], back = this.leaving.get(i);
      // kdo ještě nestihl zmizet, se vrátí od současné plnosti
      if (back !== undefined) { this.leaving.delete(i); people.setState(back, poseOf(this.stateOf(i)).state); }
      const id = this.liveId[i] = back ?? people.add(look, p[i * 3], p[i * 3 + 1], p[i * 3 + 2], this.heading[i], poseOf(this.stateOf(i)).state);
      this.poseLive(i, id);
      if (fade || back !== undefined) { people.appear(id, CROWD_ULTRA.fade); this.arriving.add(i); } else { this.covered[i] = 1; this.syncSpot(i, false); }
    }
    this.live = next;
    if (this.couples.length) this.holdLive();
  }

  /** Ultra: statická postava zmizí, až je živá přes ni celá */
  private arrive(): void {
    if (!this.arriving.size) return;
    const show = this.people!.slots.show;
    for (const i of this.arriving) {
      // plnost, ne čas: přechod vede vykreslovač a při pomalém snímku by se hodiny rozešly
      if (show[this.liveId[i]] < 1) continue;
      this.arriving.delete(i);
      this.covered[i] = 1;
      this.syncSpot(i, false);
    }
  }

  private applyMid(next: Set<number>, near: Set<number>): void {
    const set = (i: number, tier: number): void => { if (this.mid[i] !== tier) { this.mid[i] = tier; this.refresh(i); } };
    for (const i of this.midSet) if (!next.has(i)) set(i, TIER_STATIC);
    for (const i of next) set(i, near.has(i) ? TIER_NEAR : TIER_MID);
    this.midSet = next; this.nearSet = near;
  }

  private releaseLive(): void {
    for (const id of this.leaving.values()) this.people?.remove(id);
    this.leaving.clear(); this.arriving.clear();
    for (const i of this.live) {
      this.people?.remove(this.liveId[i]);
      this.liveId[i] = -1;
      this.covered[i] = 0;
      this.syncSpot(i);
    }
    this.live.clear();
  }

  /** přidá do `out` všechna místa davu do `r` metrů od bodu */
  peopleWithin(x: number, z: number, r: number, out: { x: number; y: number; z: number }[]): void {
    for (let i = 0; i < this.pos.length; i += 3)
      if (Math.hypot(this.pos[i] - x, this.pos[i + 2] - z) < r) out.push({ x: this.pos[i], y: this.pos[i + 1], z: this.pos[i + 2] });
  }

  /** vrátí živé postavy (geometrii a textury BatchedMesh uvolní disposeObject) */
  override dispose(): void {
    Crowd.built.delete(this);
    this.disposed = true;
    this.releaseLive();
    super.dispose();
  }
}
