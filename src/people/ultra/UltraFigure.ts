// Postava Ultra připojená ke kostře `Avatar`: kůže, oči, obočí, řasy, vlasy a oděvy jako samostatné SkinnedMesh se
// společnou kostrou. Hra dál nastavuje jen svých 14 kostí a paletu, takže fungují všechny pózy i výměna vzhledu.
import * as THREE from 'three';
import type { HandGrip } from '../../player/crewPose';
import { irisColor } from '../iris';
import { shadowDepth } from '../../world/colorBatch';
import { nearShadowOnly } from '../../render/nearShadow';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import type { HairStyle } from '../archetypes';
import { PART } from '../rig';
import { COVERS_HAIR, type Wear } from '../wear';
import { shapedBody } from './ultraBuild';
import { prepareTuck, tuckUnderScarf } from './ultraTuck';
import { endsOnCollar, layHair, prepareHair, wearHair, type HairBed } from './ultraHairLay';
import { headAngle, skullOutline } from './ultraPillow';
import { layScarf, prepareScarf } from './ultraScarf';
import { bagOf, bandOf, headWearSteps, isBand, prepareBag, wearMeshes } from './ultraWear';
import { atOnce, nextOrder, paced } from './ultraPace';
import { mergeParts } from './ultraMerge';
import { ShadeMesh, shadePart, simplify, type ShadePart } from './ultraShade';
import { hoodiePart, hoodieSteps } from './ultraHoodie';
import { robeMesh } from './ultraRobe';
import { isLight, LIGHT, LIGHT_BODIES, beardGeometry, beardSteps, edgedHairSteps, farFurGeometry, furSteps, hairySkinSteps, looseHairSteps, loadUltraBody, loadUltraTexture, maskedGeometry, maskedSteps, skinAboveShoe, trimmedSteps, type TankCut, type UltraBodyData, type UltraPart } from './ultraAssets';
import { garmentMask, ultraHairColor, ultraOutfit, type Garment, type UltraOutfit } from './ultraLook';
import { CASTLE_COLORS, blankNormal, clothMaterial, fadeMaterial, featureMaterial, frontGap, lapelTip, guardMaterial, hairMaterial, hangDepth, seatDepth, shellMaterial, skinMaterial, tankDepth, trimMaterial, type SkirtLegs, type WearCut, type Bands, type BeardCut, type ClothStyle } from './ultraMaterials';
import { beltHeight, UltraGearMeshes } from './ultraGear';
import type { UltraGear } from './ultraGearLook';
import { guardParts } from './ultraGuard';
import { skateMeshes } from './ultraSkates';
import { aimHand, curlHand, curlRim, graspWrist, palmPoint, PINCH, pinchOffset, pinchPoint, reachArm, rimHand, RimHands, trunkOf, type Trunk } from './ultraReach';
import { mirrorImage, type MirrorImage } from './ultraMirror';
import { UltraMotion, type MotionInput } from './ultraMotion';
import { glassesMesh, glassesSteps, type GlassesKind } from './ultraGlasses';
import { collarMesh, collarOf, collarSteps } from './ultraCollar';
import { sandalMesh } from './ultraSandals';
import { extendSkeleton, ultraBone, type UltraSkeleton } from './ultraRig';
import { PLAIN_FACE } from '../features';
import { earOutline, lipsOf, skullSide } from './ultraScalp';
import { BENCH_BACK, closeKnees, RECLINE, SEAT_HIP } from './ultraPedPose';

/** průměrná barva obličeje v textuře kůže (lineární); odstín z palety ji nahradí */
const SKIN = { 'skin-m': [0.78, 0.43, 0.27], 'skin-f': [0.75, 0.48, 0.33], 'skin-om': [0.79, 0.45, 0.27], 'skin-of': [0.69, 0.42, 0.295] } as const;
/** opakování vazby na šířku textury a síla */
const CLOTH: Partial<Record<Garment, { weave: number; bump: number; leather?: boolean }>> = {
  tee: { weave: 84, bump: 0.2 }, shirt: { weave: 90, bump: 0.14 }, hoodie: { weave: 64, bump: 0.26 }, jacket: { weave: 70, bump: 0.2 }, coat: { weave: 48, bump: 0.35 },
  jeans: { weave: 80, bump: 0.2 }, shorts: { weave: 80, bump: 0.2 }, skirt: { weave: 60, bump: 0.15 }, shoes: { weave: 14, bump: 0.1, leather: true }, cap: { weave: 8, bump: 0 }, hat: { weave: 20, bump: 0.12 },
};

const LEGS: ReadonlySet<Garment> = new Set<Garment>(['jeans', 'shorts', 'skirt']);
const TORSO: ReadonlySet<Garment> = new Set<Garment>(['tee', 'shirt', 'hoodie', 'jacket', 'coat']);
/** díl na bocích, o který se opírá taška přes tělo */
const bottomOf = (worn: readonly Garment[], body: UltraBodyData): Garment | undefined => worn.find((g) => (g === 'skirt' || g === 'jeans' || g === 'shorts') && body.parts.has(g));

/** krátké střihy mají objem ze slupek, dlouhé vlasy jsou už v síti z pramenů */
const FUR = new Set(['hair-short', 'hair-crop']);

export interface UltraLookInput { arch: number; hair: HairStyle | undefined; palette: readonly number[]; swim: boolean; wetHair?: boolean; face?: FaceShape; cloth?: ClothStyle; gear?: UltraGear; /** osobní styl z generátoru */ wear?: Wear; /** barva očí; bez ní podle pleti a vlasů */ eyes?: number; /** na nohou má brusle */ skates?: boolean; /** batoh a tašku nese jen ten, kdo stojí nebo jde */ bag?: boolean; /** zjednodušené sítě a textury pro hráče mimo Ultra (public/people-light); vlastní stín nevrhá */ light?: boolean }
/** osobní rysy obličeje; není-li uvedeno jinak, −1 až 1 a 0 = tvář z dat */
export interface FaceShape {
  jaw: number; chin: number;
  /** jak nos vyčnívá, jeho šířka a délka */
  nose: number; noseWidth: number; noseLength: number;
  /** propadlé až plné tváře a tenké až plné rty */
  cheeks: number; lips: number;
  /** stavba těla −1 (štíhlá) až 1 (silná), viz ultraBuild.ts */
  build?: number;
  /** šířka a výška celé hlavy */
  width: number; height: number;
  /** obočí: níž až výš u kořene nosu */
  brows: number;
  /** obočí řidší až hustší */
  browDensity?: number;
  /** pihy na nose a tvářích 0–1 */
  freckles?: number;
  /** víčka 0–1: o kolik jsou v klidu přivřená */
  lids: number;
  /** vrásky dospělých 0–1 (senioři je mají v textuře) */
  age: number;
  /** hustota vousů 0–1 a jejich střih */
  beard: number; beardCut: BeardCut;
  /** délka rozpuštěných vlasů: 0 = k lopatkám, 1 = po pás */
  hairLength?: number;
  /** saze na tváři čerta 0–1 */
  soot?: number;
  glasses: GlassesKind | null;
  /** ústup vlasů na spáncích a pleš na temeni 0–1, objem krátkého střihu (1 = běžný) */
  recede: number; crown: number; volume: number;
  /** strniště a obočí oholené hlavy */
  stubble: number;
}

interface Loaded { outfit: UltraOutfit; body: UltraBodyData; tex: Map<string, THREE.Texture>; /** vrátí tělo dané stavby */ release: () => void }

function textureNames(o: UltraOutfit, body: UltraBodyData): [string, boolean][] {
  const sex = o.female ? 'f' : 'm', list: [string, boolean][] = [[`skin-${o.senior ? 'o' : ''}${sex}`, true], ['eye', true], [`brows-${sex}`, false], ['lashes', false], [hairTexture(o.hair), false]];
  for (const g of o.garments) if (body.parts.has(g)) for (const k of ['d', 'n']) list.push([`${clothTexture(g, o.female)}-${k}`, false]);
  if (o.scarf) list.push(['knit-d', false], ['knit-n', false]);
  return list;
}
/** drdol je z culíku a má jeho kresbu */
const hairTexture = (h: HairStyle): string => `hair-${h === 'bun' ? 'ponytail' : h}`;
const clothTexture = (g: Garment, female: boolean): string => (g === 'cap' ? 'knit' : g === 'hoodie' ? 'shirt' : g === 'coat' ? 'jacket' : g === 'shorts' ? clothTexture('jeans', female) : female && (g === 'tee' || g === 'jeans') ? `${g}-f` : g);

/** Zjednodušená postava zatím nemá všechno oblečení ani těla: kdo ji chtěl, zůstane u jednoduché. */
export class MissingPart extends Error { override readonly name = 'MissingPart'; }

async function load(look: UltraLookInput): Promise<Loaded> {
  const outfit = ultraOutfit(look.arch, look.hair, look.palette, look.swim, look.wear);
  if (look.gear?.castle) { outfit.garments = ['tee', 'shirt', 'jeans', 'shoes']; outfit.scarf = false; }
  // drdol by přilbou prošel: pod ní jsou vlasy schované
  if (outfit.hair === 'bun' && (look.gear?.head === 'fire' || look.gear?.head === 'helmet')) outfit.hair = 'short';
  // k uniformě patří košile
  if (look.gear?.uniform || look.gear?.hivis) outfit.garments = outfit.garments.map((g) => (g === 'hoodie' ? 'shirt' : g));
  if (look.light) {
    // bez téhle kontroly by se pro ostatní těla žádal neexistující soubor
    if (!LIGHT_BODIES.includes(outfit.body)) throw new MissingPart(`Zjednodušená postava nemá tělo ${outfit.body}`);
    outfit.body = LIGHT + outfit.body;
  }
  const light = !!look.light, base = await loadUltraBody(outfit.body);
  const missing = light && [...outfit.garments, ...(outfit.scarf ? ['scarf'] : [])].find((g) => !base.parts.has(g === 'hoodie' ? 'shirt' : g));
  if (missing) throw new MissingPart(`Zjednodušená postava nemá díl ${missing}`);
  const { id, body, release } = shapedBody(outfit.body, base, look.face?.build);
  outfit.body = id;
  const tex = new Map<string, THREE.Texture>();
  try {
    // mikina se šije na tělo dané stavby, ne na předlohu
    if (outfit.garments.includes('hoodie') && !body.parts.has('hoodie')) { await paced(hoodieSteps(body)); body.parts.set('hoodie', hoodiePart(body)); }
    await Promise.all(textureNames(outfit, body).map(async ([n, c]) => { tex.set(n, await loadUltraTexture(n, c, light)); }));
  } catch (e) { release(); throw e; }
  return { outfit, body, tex, release };
}

/** textury, které postava potřebuje, stažené; sdílí je se všemi ostatními */
export async function ultraTextures(look: UltraLookInput): Promise<THREE.Texture[]> {
  const { tex, release } = await load(look);
  release();
  return [...tex.values()];
}

/** nejpřednější bod hrudníku v podílu výšky; přes něj vede vyrovnaná látka plavek */
function chestFront(body: UltraBodyData, height: number): number {
  const p = body.parts.get('skin')!.geometry.getAttribute('position');
  let front = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.68 * height && p.getY(i) < 0.77 * height && Math.abs(p.getX(i)) < 0.12 * height) front = Math.max(front, p.getZ(i));
  return front / height;
}

const toFigure = new THREE.Matrix4(), neck = new THREE.Vector3();
/** popruh na svršku: síť s vahami je v klidové póze těla, tuhá vůči své kosti */
const strapOn = (g: THREE.BufferGeometry, body: UltraBodyData, bone: number) => ({ origin: g.getAttribute('skinWeight') ? [0, 0, 0] : body.bones[bone], above: 0.008 });

const wrist = new THREE.Vector3(), fingers = new THREE.Vector3(), palm = new THREE.Vector3(), hand = new THREE.Quaternion();

const depths = new WeakMap<THREE.BufferGeometry, number>();
/** nejzazší bod zad mezi pasem a lopatkami */
export function backDepth(g: THREE.BufferGeometry, d: AvatarDims): number {
  let far = depths.get(g);
  if (far !== undefined) return far;
  const p = g.getAttribute('position'), low = d.hipY + 0.01 * d.height, high = d.hipY + 0.28 * d.height;
  far = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.12 && p.getY(i) > low && p.getY(i) < high) far = Math.max(far, -p.getZ(i));
  depths.set(g, far);
  return far;
}

const benches = new WeakMap<THREE.BufferGeometry, readonly [number, number]>();
/** nejzazší bod těla od sedu po lopatky vůči zakloněnému opěradlu lavičky: rovně sedící a opřený */
export function benchDepth(g: THREE.BufferGeometry, d: AvatarDims): readonly [upright: number, back: number] {
  const known = benches.get(g);
  if (known) return known;
  const p = g.getAttribute('position'), far: [number, number] = [0, 0];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) - d.hipY;
    if (Math.abs(p.getX(i)) > 0.07 * d.height || y < 0.01 * d.height || y > 0.24 * d.height) continue;
    for (const [k, lean] of [0, RECLINE].entries()) far[k] = Math.max(far[k], -p.getZ(i) - (BENCH_BACK.tilt - lean) * y);
  }
  benches.set(g, far);
  return far;
}

const sides = new WeakMap<UltraBodyData, number>();
/** kam od osy stehna do strany sahá u kyčle nohavice, s centimetrem na látku přes ni (m) */
export function thighSide(body: UltraBodyData): number {
  const known = sides.get(body);
  if (known !== undefined) return known;
  const [x, y] = body.bones[BONE.L_THIGH], p = body.parts.get('jeans')?.geometry.getAttribute('position');
  let side = 0.1 * y - 0.012;
  for (let i = 0; i < (p?.count ?? 0); i++) if (p!.getY(i) < y + 0.02 && p!.getY(i) > y - 0.15) side = Math.max(side, Math.abs(p!.getX(i)) - Math.abs(x));
  sides.set(body, side + 0.012);
  return side + 0.012;
}

const tops = new WeakMap<UltraBodyData, number>();
/** kam od osy stehna sahá nohavice dopředu i s vůlí pro látku kabátu (m) */
export function thighTop(body: UltraBodyData): number {
  let top = tops.get(body);
  if (top !== undefined) return top;
  const [, y, z] = body.bones[BONE.L_THIGH], p = body.parts.get('jeans')?.geometry.getAttribute('position');
  top = 0.08 * y;
  for (let i = 0; i < (p?.count ?? 0); i++) if (p!.getY(i) < y - 0.06 && p!.getY(i) > y - 0.22) top = Math.max(top, p!.getZ(i) - z);
  tops.set(body, top += 0.012);
  return top;
}
/** výřez tílka; stejný pro kůži, látku i stín */
const tankOf = (o: Loaded['outfit'], body: UltraBodyData, wear: Wear | undefined, k: number): TankCut | undefined => (wear?.tank ? { shoulder: body.bones[BONE.L_UPPER_ARM] as [number, number, number], k, strap: o.female ? 0.052 : 0.066, skin: body.parts.get('skin') } : undefined);
/** které tvary postava potřebuje; příprava předem i konstruktor si je berou odsud, takže se počítají jen jednou */
function shapes({ outfit: o, body }: Loaded, dims: AvatarDims, look: UltraLookInput) {
  const wear = look.wear, worn = o.garments.filter((g) => body.parts.has(g)), eye = body.bones[ultraBone('L_EYE')], k = dims.height / 1.78;
  // pod kšiltovkou, kapucí, baretem a ušankou zmizí stejné vlasy jako pod čepicí
  const mask = garmentMask(wear?.head && COVERS_HAIR.has(wear.head) ? [...worn, 'cap'] : worn);
  // nízké ponožky: nad `low` je holá noha, s punčocháči ponožka není; vyšší boty nohu zakrývají
  const tights = look.palette[PART.SHIN] !== look.palette[PART.SKIN], plain = !look.gear?.castle && !look.gear?.uniform && !look.gear?.hivis, shod = !!wear && plain && !worn.includes('jeans') && (wear.shoes === 'sneaker' || wear.shoes === 'leather');
  const low = shod && (tights || wear.sock !== 'crew') ? (tights || wear.sock === 'none' ? 0.02 : 0.128) * k : undefined, tank = plain && worn.includes('tee') ? tankOf(o, body, wear, k) : undefined;
  const uncovered = { shoes: low === undefined ? Infinity : skinAboveShoe(low, k), tank: tank && { ...tank, tee: body.parts.get('tee')! },
    ...(worn.includes('hoodie') && !worn.some((g) => LEGS.has(g)) && { hem: (body.parts.get('hoodie')!.geometry.userData.hem as number) + 0.07 * k }) };
  const covered = (mask & garmentMask(['cap', 'hat'])) !== 0 || look.gear?.head !== undefined || look.gear?.castle !== undefined, fur = FUR.has(`hair-${o.hair}`), pulled = !covered && hairTexture(o.hair) === 'hair-ponytail', loose = !covered && (o.hair === 'long' || o.hair === 'bob');
  const steps = function* (name: string, part: UltraPart, hide: number): Generator<void, THREE.BufferGeometry> {
    if (name.startsWith('hair-') && fur) return yield* furSteps(o.body, name, part, hide, body.parts.get('skin')!, eye);
    if (name === `hair-${o.hair}` && pulled) return yield* edgedHairSteps(o.body, name, part, hide, eye, body.parts.get('skin')!, dims.chinY);
    if (name === `hair-${o.hair}` && loose) return yield* looseHairSteps(o.body, name, part, hide, body.parts.get('skin')!, eye, dims.chinY);
    if (name === 'skin') return yield* o.bald ? maskedSteps(o.body, name, part, hide, uncovered) : hairySkinSteps(o.body, body, `hair-${o.hair}`, hide, eye, uncovered);
    return yield* trimmedSteps(o.body, name, part, hide, name === 'shoes' && low !== undefined ? low : Infinity, name === 'tee' ? tank : undefined);
  };
  // co se kreslí jedním voláním: nohavice s botami (reflexní pruhy mají vlastní barvy nohavic) a pletená čepice se šálou
  const pants = isLight(o.body) && worn.includes('shorts') ? 'shorts' : 'jeans', boots = worn.includes(pants) && worn.includes('shoes') && !look.gear?.castle && !look.gear?.hivis;
  const knit = o.scarf && worn.includes('cap') && body.parts.has('scarf') && !look.gear?.castle;
  const part = (n: string, hide = 0) => atOnce(steps(n, body.parts.get(n)!, hide));
  return {
    worn, mask, plain, low, covered, fur, pulled, loose, steps, boots, knit, pants,
    features: () => mergeParts(['eyes', 'brows', 'lashes'].map((n) => body.parts.get(n)!.geometry)),
    legs: () => mergeParts([part(pants), part('shoes', mask)]),
    wool: () => mergeParts([part('scarf'), part('cap')], [undefined, PART.HAIR]),
  };
}
/** Tvary do společných mezipamětí, každý jako jeden krok: první člověk svého druhu pak nezdrží snímek. */
function* shapeSteps(data: Loaded, dims: AvatarDims, look: UltraLookInput, torso: Garment | undefined): Generator<void> {
  const { outfit: o, body } = data, s = shapes(data, dims, look), eye = body.bones[ultraBone('L_EYE')], skin = body.parts.get('skin')!, hair = body.parts.get(`hair-${o.hair}`), hide = look.swim ? s.mask & ~garmentMask(['shorts']) : s.mask;
  for (const g of s.worn) { if (!look.gear?.castle || g === 'shoes') yield* s.steps(g, body.parts.get(g)!, g === 'shoes' ? s.mask : 0); yield; }
  s.features(); yield;
  if (s.boots) { s.legs(); yield; }
  if (s.knit) { s.wool(); yield; }
  if (s.worn.includes('skirt')) { skirtLegs(body); yield; }
  yield* s.steps('skin', skin, hide); yield;
  if (hair && !o.bald) { yield* maskedSteps(o.body, `hair-${o.hair}`, hair, s.mask); yield; yield* s.steps(`hair-${o.hair}`, hair, s.mask); yield; }
  if (look.face && look.face.beard > 0.5 && !isLight(o.body)) { yield* beardSteps(o.body, skin, eye); yield; }
  if (look.wear?.head && !look.gear?.castle && !look.gear?.head) { yield* headWearSteps(look.wear.head, o.body, body, dims, o.bald ? undefined : o.hair); yield; }
  if (look.face?.glasses && !look.gear?.head && !look.gear?.castle) { yield* glassesSteps(look.face.glasses, body, look.face); yield; }
  if (rollneck(look, torso)) yield* collarSteps(o.body, body, dims);
}
/** rolák vyčnívá jen z bundy a kabátu */
/** zapnutá bunda nebo kabát; stejnokroj a pracovní oděv zapínání podle osobního stylu nemají */
const closedUp = (look: UltraLookInput, torso: string | undefined): boolean => !!look.wear?.closed && !look.gear?.uniform && !look.gear?.hivis && (torso === 'jacket' || torso === 'coat');
const rollneck = (look: UltraLookInput, torso: string | undefined): boolean => look.wear?.under.kind === 'turtleneck' && !look.gear?.uniform && !look.gear?.hivis && !look.gear?.castle && (torso === 'jacket' || torso === 'coat');

type Shapes = ReturnType<typeof shapes>;
/** šála (s pletenou čepicí v jedné síti), oděv nebo kůže pod ní, výška ramene a měřítko; stejné pro přípravu předem i pro konstruktor */
function scarfFit({ outfit: o, body }: Loaded, s: Shapes, height: number): Parameters<typeof layScarf> {
  const under = (['coat', 'jacket', 'hoodie', 'shirt', 'tee'] as const).find((g) => s.worn.includes(g)) ?? 'skin';
  return [s.knit ? s.wool() : maskedGeometry(o.body, 'scarf', body.parts.get('scarf')!, 0), body.parts.get(under)!.geometry, body.bones[BONE.L_UPPER_ARM][1], height / 1.78];
}
/** účesy, které sahají na ramena */
const LONG_HAIR: ReadonlySet<string> = new Set(['long', 'ponytail', 'bob']);
/** dlouhé vlasy a všechno, přes co leží; jiný účes nemá nic */
function hairFit({ outfit: o, body }: Loaded, s: Shapes, look: UltraLookInput, dims: AvatarDims): Parameters<typeof layHair> | null {
  const name = `hair-${o.hair}`, part = body.parts.get(name);
  if (o.bald || !part || !LONG_HAIR.has(o.hair)) return null;
  const k = dims.height / 1.78, torso = s.worn.find((g) => TORSO.has(g));
  const bed: HairBed[] = [{ geometry: body.parts.get('skin')!.geometry, below: body.bones[BONE.L_UPPER_ARM][1] + 0.02 * k }];
  if (torso) bed.push({ geometry: body.parts.get(torso)!.geometry, collar: endsOnCollar(o.hair, torso) });
  if (o.scarf && body.parts.has('scarf')) bed.push({ geometry: body.parts.get('scarf')!.geometry, scarf: true });
  if (rollneck(look, torso)) bed.push({ geometry: collarOf(o.body, body, dims) });
  if (torso && look.wear?.bag && look.bag !== false && !look.swim && !look.gear?.castle) {
    const bag = bagOf(look.wear.bag, o.body, body, torso, dims, bottomOf(o.garments, body), closedUp(look, torso));
    bed.push({ geometry: bag, bag: true, origin: bag.getAttribute('skinWeight') ? undefined : body.bones[BONE.CHEST] });
  }
  return [atOnce(s.steps(name, part, s.mask)), bed, k, o.hair === 'long' ? { from: body.bones[BONE.L_UPPER_ARM][1], keep: look.face?.hairLength ? 1 : 0.5 } : undefined];
}

const legs = new WeakMap<UltraBodyData, SkirtLegs>();
/** tvar stehna ve čtvrtině a ve čtyřech pětinách cesty ke kolenu: kam od osy sahá dopředu, k druhé noze a ven (m) */
export function skirtLegs(body: UltraBodyData): SkirtLegs {
  const known = legs.get(body);
  if (known) return known;
  const [x, y] = body.bones[BONE.L_THIGH], len = y - body.bones[BONE.L_SHIN][1], g = body.parts.get('skin')!.geometry;
  const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const at = (t: number): [number, number, number] => {
    const r: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - y + t * len) > 0.06 * len) continue;
      let w = 0;
      for (let c = 0; c < 4; c++) if (bone.getComponent(i, c) === BONE.L_THIGH) w += weight.getComponent(i, c);
      if (w < 0.4) continue;
      r[0] = Math.max(r[0], p.getZ(i)); r[1] = Math.max(r[1], x - p.getX(i)); r[2] = Math.max(r[2], p.getX(i) - x);
    }
    return r;
  };
  const out: SkirtLegs = { len, near: at(0.25), far: at(0.8) };
  legs.set(body, out);
  return out;
}

export class UltraFigure {
  readonly group = new THREE.Group();
  /** šířka a výška hlavy podle rysů; kost sdílí i jednoduchá postava, proto ji po skrytí hlavy obnovuje Avatar */
  readonly headScale = new THREE.Vector3(1, 1, 1);
  private meshes: THREE.SkinnedMesh[] = [];
  private fur: { mesh: THREE.SkinnedMesh; geometry: THREE.BufferGeometry } | null = null;
  private readonly fade = { value: 1 };
  /** ve voze: světlo kabiny 0–1 a 1 = lampy z ulice svítí jen okny (`CABIN_GLSL`) */
  private readonly cabin = { value: new THREE.Vector2() };
  /** jede uvnitř vozu MHD (stíny viz nearShadow.ts) */
  private readonly aboard = { value: false };
  private readonly first = { value: new THREE.Vector4(), arm: { value: new THREE.Vector4() } };
  /** výstroj na hrudi, kterou skryl pohled z první osoby */
  private readonly tucked: [THREE.Object3D, number][] = [];
  private readonly wheel = new RimHands();
  private rig: UltraSkeleton;
  private motion: UltraMotion;
  private readonly rigid: UltraGearMeshes | null;
  private trims: THREE.Mesh[] = [];
  private glasses: THREE.Mesh | null = null;
  /** řasy se zdálky nekreslí */
  private readonly lashes = { value: 1 };
  /** jak moc postava sedí (0–1): šos kabátu pak leží na stehnech */
  private readonly lap = { value: 0 };
  private readonly seatDepths: THREE.Material[] = [];
  /** zapnutá bunda, kabát nebo klopy: předek se v obraze i ve stínu posune (`FRONT_SHIFT`) */
  private front: { name: string; cut: WearCut } | null = null;
  /** stín jedním voláním (jen dav): společná síť, díly v ní, svršek, který si vsedě a vleže vrhá stín sám, a co ve společné síti být nemůže */
  private shade: { mesh: ShadeMesh; hull: THREE.Mesh[]; seat: THREE.Mesh[]; rest: THREE.Mesh[] } | null = null;
  private readonly held: THREE.Mesh[] = [];
  private readonly light: boolean;
  private casts = true;
  private sitting = false;
  /** puška Hradní stráže: u nohy, nebo na pravém rameni */
  private rifle: THREE.Mesh | null = null;
  /** výstroj, kterou tahle postava nese místo jednoduché */
  readonly gear: UltraGear;
  private readonly rest: number[][];
  /** jak daleko za osou těla jsou záda i se svrškem (m v měřítku kostry) */
  readonly backDepth: number;
  /** střed rtů v soustavě kosti hlavy */
  readonly lips = new THREE.Vector3();
  /** obrys trupu i s oděvem, kterému se ruce sedícího vyhnou */
  readonly trunk: Trunk;
  readonly benchDepth: readonly [upright: number, back: number];
  /** má na sobě kabát, který vsedě leží na stehnech */
  readonly coat: boolean;
  /** obrys týlu pro ležícího (viz `restHead`) */
  private skull: Float32Array | null = null;
  /** má sukni nebo šaty: sedí s koleny u sebe */
  private readonly skirt: boolean;

  private readonly release: () => void;
  /** odloží položené vlasy (ultraHairLay.ts) */
  private hairDown = () => {};

  private constructor(private readonly game: readonly THREE.Bone[], private readonly palette: THREE.Color[], data: Loaded, private readonly dims: AvatarDims, look: UltraLookInput) {
    this.group.name = 'avatar-ultra';
    this.release = data.release;
    this.light = isLight(data.outfit.body);
    this.rest = data.body.bones;
    this.first.value.set(...(this.rest[BONE.SPINE] as [number, number, number]), 0);
    const [ax, ay] = this.rest[BONE.L_UPPER_ARM], [ex, ey] = this.rest[BONE.L_FOREARM], al = Math.hypot(ex - ax, ey - ay);
    this.first.arm.value.set(ax, ay, (ex - ax) / al, (ey - ay) / al);
    this.rig = extendSkeleton(game, data.body.bones);
    const height = dims.height;
    this.motion = new UltraMotion(this.rig.bones, dims, look.palette.reduce((a, c) => Math.imul(a, 31) + c, look.arch + 7));
    this.motion.girth = Math.max(0, look.face?.build ?? 0);
    const { outfit: o, body, tex } = data, sex = o.female ? 'f' : 'm';
    const s = shapes(data, dims, look), { worn, mask, plain, low, covered, fur, pulled, loose, boots, knit, pants } = s, wear = look.wear;
    this.coat = worn.includes('coat');
    const back = body.parts.get(worn.find((g) => TORSO.has(g)) ?? 'skin')!.geometry;
    this.trunk = trunkOf(back, dims);
    this.lips.set(...lipsOf(body.parts.get('skin')!.geometry.getAttribute('position'), this.rest[ultraBone('L_EYE')])).sub(wrist.fromArray(this.rest[BONE.HEAD]));
    this.backDepth = backDepth(back, dims); this.benchDepth = benchDepth(back, dims);
    const sphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.35, 0), height * 0.95);
    const add = (name: string, material: THREE.Material, shadow: boolean, hide = 0, shape?: THREE.BufferGeometry, label = name) => {
      const part = body.parts.get(name);
      if (!part) return;
      const mesh = new THREE.SkinnedMesh(shape ?? atOnce(s.steps(name, part, hide)), material);
      if (!shape && o.scarf && TORSO.has(name as Garment)) mesh.geometry = tuckUnderScarf(mesh.geometry, body.parts.get('scarf')!, body.bones[BONE.L_UPPER_ARM][1], height / 1.78);
      mesh.name = `ultra-${label}`;
      fadeMaterial(material as THREE.MeshStandardMaterial, this.fade, this.first, this.cabin);
      mesh.bind(this.rig.skeleton, new THREE.Matrix4());
      mesh.boundingSphere = sphere;
      mesh.castShadow = shadow;
      if (shadow) nearShadowOnly(mesh, this.aboard);
      mesh.receiveShadow = !(fur && name.startsWith('hair-'));
      if (shadow && !(material as THREE.MeshStandardMaterial).alphaTest) mesh.customDepthMaterial = mesh.geometry.morphAttributes.position ? shadowDepth.skinnedMorph : shadowDepth.skinned;
      if (fur && name.startsWith('hair-')) this.fur = { mesh, geometry: mesh.geometry };
      this.meshes.push(mesh);
      this.group.add(mesh);
    };
    const skin = `skin-${o.senior ? 'o' : ''}${sex}` as keyof typeof SKIN;
    const gear = this.gear = look.gear ?? {};
    const face = look.face ?? PLAIN_FACE;
    // vlasy v barvě kůže by splynuly s čelem, zbytek palety zůstává společný se hrou
    const head = palette.slice();
    head[PART.HAIR] = new THREE.Color(ultraHairColor(look.palette[PART.HAIR], look.palette[PART.SKIN], o.senior ? undefined : face.stubble));
    if (wear?.swim) head[PART.TOP] = new THREE.Color(wear.swim.color);
    const suit = look.swim ? { height, style: wear?.swim?.style ?? (o.female ? 'onepiece' as const : 'trunks' as const), front: o.female ? chestFront(body, height) : 0 } : null;
    if (suit && !o.swimsuit) head[PART.TOP] = palette[PART.BOTTOM];
    // tílko nechává ramena holá, tam kůže ustoupit nesmí
    const looks = { ...face, eye: body.bones[ultraBone('L_EYE')], female: o.female, cap: covered, under: wear?.tank ? 0 : garmentMask(worn.filter((g) => TORSO.has(g))), legs: wear?.leggings && look.palette[PART.SHIN] !== look.palette[PART.SKIN] && !look.swim ? body.bones[BONE.PELVIS][1] + 0.07 * height / 1.78 : 0 }, flesh = new THREE.Color(...SKIN[skin]);
    add('skin', skinMaterial(head, tex.get(skin)!, flesh, blankNormal(), suit, looks, gear.castle || gear.workGloves || wear?.gloves ? { below: body.bones[ultraBone('L_HAND')][1] + 0.03, color: gear.castle ? new THREE.Color(0.8, 0.79, 0.76) : new THREE.Color(gear.workGloves ?? wear!.gloves!), cropped: gear.castle !== undefined } : undefined), true, suit ? mask & ~garmentMask(['shorts']) : mask);
    // delší vousy mají chloupky v několika slupkách; strniště stačí nakreslené
    if (face.beard > 0.5 && !isLight(o.body)) add('skin', skinMaterial(head, tex.get(skin)!, flesh, blankNormal(), null, looks, undefined, true), false, 0, beardGeometry(o.body, body.parts.get('skin')!, looks.eye), 'beard');
    add('eyes', featureMaterial(head, { eye: tex.get('eye')!, brows: tex.get(`brows-${sex}`)!, lashes: tex.get('lashes')! }, new THREE.Color(look.eyes ?? irisColor(look.palette)), looks.eye, (o.female ? 0.17 : o.senior ? 0.09 : 0.12) + 0.08 * face.brows, face.browDensity, this.lashes), false, 0, s.features());
    if (!o.bald) add(`hair-${o.hair}`, hairMaterial(head, tex.get(hairTexture(o.hair))!, fur ? 'fur' : 'strands', covered ? body.bones[ultraBone('L_EYE')] : undefined, hairTexture(o.hair) === 'hair-ponytail' ? 0 : 1, pulled || loose, { eye: body.bones[ultraBone('L_EYE')], volume: covered ? 0.6 : face.volume, recede: face.recede, crown: face.crown, wet: look.wetHair, ear: earOutline(body.parts.get('skin')!.geometry.getAttribute('position'), body.bones[ultraBone('L_EYE')]), side: skullSide(body.parts.get('skin')!.geometry.getAttribute('position'), body.bones[ultraBone('L_EYE')]), band: wear && isBand(wear.head) && !look.gear?.head && !look.gear?.castle ? bandOf(wear.head, body, dims) : undefined, sparse: isLight(o.body) }, o.hair !== 'long' ? 0 : look.face?.hairLength ? 0.5 : 1), !fur, mask);
    const lying = hairFit(data, s, look, dims), hair = lying && this.meshes.find((m) => m.name === `ultra-hair-${o.hair}`);
    if (hair) this.hairDown = wearHair(hair.geometry = layHair(...lying));
    // bez kalhot je ponožka v barvě nohy nebo punčocháčů
    const legs = look.palette[PART.SHIN] === look.palette[PART.SKIN], sock = wear && legs ? wear.socks : null;
    // textura ponožky je světlejší než kůže
    const ankle = sock !== null ? new THREE.Color(sock) : wear && legs ? palette[PART.SHIN].clone().multiplyScalar(0.45) : palette[PART.SHIN];
    const bare = palette.map((c, i) => (i === PART.DETAIL ? ankle : c));
    const accent = (color: number) => palette.map((c, i) => (i === PART.ACCENT ? new THREE.Color(color) : c));
    const capPalette = wear?.head ? accent(wear.headColor) : palette;
    // pletená čepice má tutéž texturu i povrch jako šála, jen svou barvu: ta zabere v paletě místo, které pletenina nemá
    const wool = wear ? accent(wear.scarf!) : knit ? palette.slice() : palette;
    if (knit) wool[PART.HAIR] = capPalette[PART.ACCENT];
    if (o.scarf && body.parts.has('scarf')) {
      const hang = { y: body.bones[BONE.L_UPPER_ARM][1], k: height / 1.78 };
      add('scarf', clothMaterial(wool, tex.get('knit-d')!, tex.get('knit-n')!, { weave: 8, bump: 0, hang }), true, 0, layScarf(...scarfFit(data, s, height)));
      const scarf = this.meshes.find((m) => m.name === 'ultra-scarf');
      if (scarf) this.seatDepths.push(scarf.customDepthMaterial = hangDepth(hang));
    }
    const shoulder = body.bones[BONE.L_UPPER_ARM][1], knee = body.bones[BONE.L_SHIN][1], k = height / 1.78, away: [number, number] = [-9, -9];
    const torso = worn.find(g => TORSO.has(g));
    const bandsOf = (g: Garment): Bands | undefined => (!gear.hivis ? undefined
      : g === torso ? { body: [shoulder - 0.23 * k, shoulder - 0.36 * k], sleeve: gear.hivis !== 'vest' ? [shoulder - 0.2 * k, shoulder - 0.4 * k] : away, strap: gear.hivis === 'fire' ? 0 : 0.095 * k, trim: gear.hivis === 'fire', shoulder, seam: body.bones[BONE.L_UPPER_ARM][0] }
        : g === 'jeans' && gear.hivis !== 'vest' ? { body: [knee - 0.1 * k, knee - 0.18 * k], sleeve: away, strap: 0, trim: gear.hivis === 'fire', shoulder: 0, seam: 0 } : undefined);
    if (gear.castle) this.dressGuard(o.body, body, dims, tex, sphere, add);
    const skirt = worn.includes('skirt') ? body.parts.get('skirt')!.geometry.getAttribute('position') : null;
    let over: number | undefined;
    this.skirt = !!skirt;
    if (skirt) { over = 0; for (let i = 0; i < skirt.count; i++) over = Math.max(over, skirt.getY(i)); }
    const work = gear.uniform || gear.hivis;
    const tank = work ? undefined : tankOf(o, body, wear, k);
    const seat = { hip: body.bones[BONE.L_THIGH], drop: SEAT_HIP * height, side: thighSide(body), top: thighTop(body), legs: skirt ? skirtLegs(body) : undefined }, lap = { sit: this.lap, hip: body.bones[BONE.L_THIGH][1], k };
    const shoe = wear && !work && wear.shoes !== 'sandal' ? { kind: wear.shoes, cut: low ?? 9, k } : undefined;
    const cut: WearCut | undefined = wear && torso && !work && (torso !== 'shirt' || wear.fabric === 'knit') ? { fabric: wear.fabric, sweat: torso === 'hoodie' ? { zip: wear.hoodie === 'zip', hem: body.parts.get(torso)!.geometry.userData.hem as number } : undefined, pattern: wear.pattern, under: torso === 'jacket' || torso === 'coat' ? wear.under : undefined, closed: closedUp(look, torso) ? { color: palette[PART.TOP], buttons: torso === 'coat', gap: frontGap(body.parts.get(torso)!.geometry, shoulder, k), tip: lapelTip(body.parts.get(torso)!.geometry, shoulder, k) } : undefined, lapels: (torso === 'jacket' || torso === 'coat') && !o.scarf && !isLight(o.body), k, shoulder } : undefined;
    if (cut?.closed || cut?.lapels) this.front = { name: `ultra-${torso}`, cut };
    for (const g of worn) {
      if (gear.castle && g !== 'shoes' || boots && g === 'shoes' || knit && g === 'cap') continue;
      const t = clothTexture(g, o.female);
      add(g, clothMaterial((g === 'shoes' || g === 'shorts' && boots) && !worn.includes('jeans') ? bare : g === 'cap' || g === 'hat' ? capPalette : palette, tex.get(`${t}-d`)!, tex.get(`${t}-n`)!, { ...(CLOTH[g] ?? { weave: 30, bump: 0.2 }), plain: look.swim, bands: bandsOf(g), skirt: g === 'skirt' && wear && !work ? { top: over ?? 0, style: wear.skirt } : undefined,
        bib: wear?.bib && g === torso && !work ? { number: wear.bib, shoulder, k } : undefined, tank: g === 'tee' ? tank : undefined, print: wear?.print && !work && (g === 'tee' || g === 'shirt' || g === 'skirt') ? { color: wear.print, k } : undefined,
        loose: g === 'jeans' && wear?.trousers === 'linen' && !work ? { from: body.bones[BONE.L_THIGH][1] - 0.02 * k, leg: body.bones[BONE.L_THIGH][0], wide: o.female ? 0.32 : 0.12 } : undefined, shoe: g === 'shoes' ? shoe : undefined, boots: g === pants && boots ? { detail: tex.get('shoes-d')!, normal: tex.get('shoes-n')!, shoe } : undefined, welly: g === 'jeans' && !work && wear?.shoes === 'wellies' ? { y: 0.34 * k, color: look.palette[PART.SHOES] } : undefined, detail: g === 'jeans' ? (gear.uniform || gear.hivis ? 0.3 : look.cloth?.trousers === 'linen' ? 0.1 : look.cloth?.trousers === 'sport' ? 0.12 : look.cloth?.trousers === 'chino' ? 0.18 : 0.55) : g === 'shorts' && wear ? (wear.trousers === 'jeans' ? 0.6 : wear.trousers === 'sport' ? 0.1 : 0.25) : g === 'skirt' ? 0.5 : 1, smooth: (g === 'jeans' || g === 'shorts') && wear?.trousers === 'sport' && !work, wear: g === torso ? cut : undefined, shirt: g === 'shirt' && (work || wear?.fabric !== 'knit') ? { pattern: work ? 'plain' : look.cloth?.pattern ?? 'plain', pocket: !o.female, shoulder: body.bones[BONE.L_UPPER_ARM], hand: body.bones[ultraBone('L_HAND')], k } : undefined, over: g === 'tee' ? over : undefined, lightBack: g === 'tee' && isLight(o.body), tee: !!work && (g === 'jacket' || g === 'coat'), seat: g === 'jacket' || g === 'coat' || g === 'skirt' ? seat : undefined, lap: g === 'coat' ? lap : undefined, folds: g === torso ? { shoulder: body.bones[BONE.L_UPPER_ARM], hand: body.bones[ultraBone('L_HAND')] } : undefined }), true, g === 'shoes' ? mask : 0, g === pants && boots ? s.legs() : undefined);
    }
    const tee = tank && this.meshes.find((m) => m.name === 'ultra-tee');
    if (tee) tee.customDepthMaterial = tankDepth(o.body, tank!);
    for (const m of this.meshes) if (m.name === 'ultra-coat' || m.name === 'ultra-jacket' || m.name === 'ultra-skirt') this.seatDepths.push(m.customDepthMaterial = seatDepth(seat, m.name === 'ultra-coat' ? lap : undefined, m.name === `ultra-${torso}` ? cut : undefined));
    if (gear.lifeVest) add(torso ?? 'skin', shellMaterial('vest', shoulder - 0.37 * k, shoulder + 0.05 * k, 0.034, shoulder - 0.02), true);
    if (gear.duty === 'police' && torso) { const y = beltHeight(body, dims); add(torso, shellMaterial('belt', y - 0.022, y + 0.022, 0.008, 9), true); }
    if (gear.breathing && torso) { const y = beltHeight(body, dims) + 0.03 * k; add(torso, shellMaterial('belt', y - 0.022, y + 0.022, 0.014, 9), true); }
    const shoes = gear.castle && this.meshes.find((m) => m.name === 'ultra-shoes');
    if (shoes) (shoes.material as THREE.MeshStandardMaterial).roughness = 0.2; // vyleštěné do lesku
    if (look.face) {
      // šířka a výška hlavy: kost nese kůži, vlasy, oči i výstroj, takže se nic nerozejde
      this.rig.bones[BONE.HEAD].scale.set(1 + (o.female ? 0.055 : 0.068) * face.width, 1 + (o.female ? 0.04 : 0.05) * face.height, 1 + 0.02 * face.height);
      this.headScale.copy(this.rig.bones[BONE.HEAD].scale);
      this.motion.lids = face.lids;
    }
    if (face.glasses && !gear.head && !gear.castle) {
      const g = this.glasses = glassesMesh(face.glasses, body, face);
      fadeMaterial(g.material as THREE.MeshStandardMaterial, this.fade, this.first, this.cabin);
      this.rig.bones[BONE.HEAD].add(g); this.trims.push(g);
    }
    if (wear && !gear.castle) for (const { bone, mesh } of wearMeshes(gear.head ? { ...wear, head: null } : wear, o.body, body, dims, torso, { top: palette[PART.TOP], bag: look.bag !== false && !look.swim, closed: closedUp(look, torso) }, bottomOf(worn, body), o.bald ? undefined : o.hair)) {
      fadeMaterial(mesh.material as THREE.MeshStandardMaterial, this.fade, this.first, this.cabin);
      // popruh vede po svršku a pod smyčku šály, ne přes ni
      if (o.scarf && bone !== BONE.HEAD) mesh.geometry = tuckUnderScarf(mesh.geometry, body.parts.get('scarf')!, body.bones[BONE.L_UPPER_ARM][1], k, strapOn(mesh.geometry, body, bone));
      if (mesh instanceof THREE.SkinnedMesh) {
        // taška na boku: visí pod hrudníkem jako ostatní, tvar ale určují váhy kostí
        mesh.bind(this.rig.skeleton, new THREE.Matrix4());
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), height * 0.6);
        mesh.customDepthMaterial = shadowDepth.skinned;
      }
      this.rig.bones[bone].add(mesh); this.trims.push(mesh);
    }
    if (look.skates) for (const { bone, mesh } of skateMeshes(o.body, body)) {
      fadeMaterial(mesh.material as THREE.MeshStandardMaterial, this.fade, this.first, this.cabin);
      this.rig.bones[bone].add(mesh); this.trims.push(mesh);
    }
    if (wear?.shoes === 'sandal' && !work && !gear.castle && !look.swim && !worn.includes('shoes')) {
      const sandals = sandalMesh(o.body, body, dims, look.palette[PART.SHOES]);
      fadeMaterial(sandals.material, this.fade, this.first, this.cabin);
      sandals.bind(this.rig.skeleton, new THREE.Matrix4());
      this.meshes.push(sandals); this.group.add(sandals);
    }
    if (wear?.costume === 'mikulas' && worn.includes('jeans')) {
      const robe = robeMesh(o.body, body, dims, look.palette[PART.BOTTOM]);
      fadeMaterial(robe.material, this.fade, this.first, this.cabin);
      robe.bind(this.rig.skeleton, new THREE.Matrix4());
      this.meshes.push(robe); this.group.add(robe);
    }
    if (rollneck(look, torso)) {
      const collar = collarMesh(o.body, body, dims, wear!.under.color);
      if (o.scarf) collar.geometry = tuckUnderScarf(collar.geometry, body.parts.get('scarf')!, body.bones[BONE.L_UPPER_ARM][1], k);
      fadeMaterial(collar.material, this.fade, this.first, this.cabin);
      collar.bind(this.rig.skeleton, new THREE.Matrix4());
      this.meshes.push(collar); this.group.add(collar);
    }
    this.rigid = look.gear && !gear.castle ? new UltraGearMeshes(gear, body, this.rig.bones, dims, torso) : null;
    // stín zjednodušené postavy zastane jednoduchá síť
    if (this.light) this.cast(false);
  }

  private dressGuard(id: string, body: UltraBodyData, dims: AvatarDims, tex: Map<string, THREE.Texture>, sphere: THREE.Sphere, add: (name: string, material: THREE.Material, shadow: boolean, hide?: number) => void): void {
    const uniform = this.gear.castle!, parts = guardParts(id, body, dims, uniform), rest = body.bones, c = CASTLE_COLORS[uniform];
    const o = { puff: parts.puff, belt: parts.belt, hem: parts.hem, k: dims.height / 1.78, seam: rest[BONE.L_UPPER_ARM][0], shoulder: rest[BONE.L_UPPER_ARM][1], leg: rest[BONE.L_THIGH][0], cuff: rest[ultraBone('L_HAND')][1] + 0.115 };
    add('tee', guardMaterial('torso', uniform, tex.get('tee-n')!, o), true);
    add('shirt', guardMaterial('sleeve', uniform, tex.get('shirt-n')!, o), true);
    add('jeans', guardMaterial('trousers', uniform, tex.get('jeans-n')!, o), true);
    add('tee', shellMaterial('belt', parts.belt - 0.021, parts.belt + 0.021, parts.puff + 0.016, 9, c.belt), false);
    const skirt = new THREE.SkinnedMesh(parts.skirt, guardMaterial('skirt', uniform, blankNormal(), o));
    fadeMaterial(skirt.material, this.fade, this.first, this.cabin);
    skirt.name = 'ultra-guard-skirt'; skirt.boundingSphere = sphere; skirt.castShadow = skirt.receiveShadow = true; skirt.customDepthMaterial = shadowDepth.skinned;
    nearShadowOnly(skirt, this.aboard);
    skirt.bind(this.rig.skeleton, new THREE.Matrix4());
    this.meshes.push(skirt); this.group.add(skirt);
    const trim = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, name: string, material: THREE.MeshStandardMaterial, shadow = true) => {
      fadeMaterial(material, this.fade, this.first, this.cabin);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `ultra-gear-${name}`; mesh.castShadow = shadow; if (shadow) nearShadowOnly(mesh, this.aboard); mesh.receiveShadow = true;
      parent.add(mesh); this.trims.push(mesh);
      return mesh;
    };
    for (const r of parts.rigid) trim(this.rig.bones[r.bone], r.geometry, r.name, trimMaterial(r.name === 'cap' ? 0.6 : 0.85), r.name === 'cap' || r.name === 'tunic');
    this.rifle = trim(this.group, parts.rifle, 'rifle', trimMaterial(0.35));
    this.carryRifle(false);
  }

  /** puška: `march` na pravém rameni s rukou pod pažbou, jinak svisle u pravé nohy */
  carryRifle(march: boolean): void {
    const m = this.rifle;
    if (!m || (m.parent !== null && m.userData.march === march)) return;
    m.userData.march = march;
    const rest = this.rest;
    if (march) {
      const c = rest[BONE.CHEST], from = new THREE.Vector3(-0.165, rest[BONE.R_FOREARM][1] - 0.01, 0.31), over = new THREE.Vector3(-0.118, rest[BONE.L_UPPER_ARM][1] + 0.075, -0.01);
      this.rig.bones[BONE.CHEST].add(m);
      m.position.set(from.x - c[0], from.y - c[1], from.z - c[2]);
      const y = over.sub(from).normalize(), z = new THREE.Vector3(0, -1, 0).addScaledVector(y, y.y).normalize();
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    } else {
      const h = rest[ultraBone('R_HAND')];
      this.group.add(m);
      m.position.set(h[0] + 0.03, 0, h[2] + 0.018); m.rotation.set(0, 0, 0);
    }
  }

  /** stáhne data a sestaví postavu; `alive` = Avatar mezitím nezanikl ani nezměnil vzhled */
  static async create(look: UltraLookInput, bones: readonly THREE.Bone[], palette: THREE.Color[], dims: AvatarDims, alive: () => boolean, /** kdy sestavit: dav práci rozkládá do snímků */ run: (build: () => UltraFigure) => UltraFigure | null | Promise<UltraFigure | null> = (build) => build()): Promise<UltraFigure | null> {
    // k uniformě nepatří vlastní čepice ani šála, jen služební pokrývka hlavy z výstroje
    if (look.gear?.uniform && look.wear) look = { ...look, wear: { ...look.wear, head: null, scarf: null } };
    const order = nextOrder(), data = await load(look), torso = data.outfit.garments.find((g) => TORSO.has(g) && data.body.parts.has(g));
    let figure: UltraFigure | null = null;
    try {
      // stejná geometrie, jakou si vezme konstruktor
      if (data.outfit.scarf && data.body.parts.has('scarf')) await paced(maskedSteps(data.outfit.body, 'scarf', data.body.parts.get('scarf')!, 0), order);
      if (data.outfit.scarf && torso) await paced(maskedSteps(data.outfit.body, torso, data.body.parts.get(torso)!, 0), order);
      if (data.outfit.scarf && torso) await prepareTuck(maskedGeometry(data.outfit.body, torso, data.body.parts.get(torso)!, 0), data.body.parts.get('scarf')!, data.body.bones[BONE.L_UPPER_ARM][1], dims.height / 1.78, order);
      const { outfit: o, body } = data, scarf = o.scarf ? body.parts.get('scarf') : undefined, shoulder = body.bones[BONE.L_UPPER_ARM][1], k = dims.height / 1.78;
      await paced(shapeSteps(data, dims, look, torso), order);
      if (look.wear?.bag && torso && look.bag !== false && !look.swim && !look.gear?.castle) {
        const bottom = bottomOf(o.garments, body);
        await prepareBag(look.wear.bag, o.body, body, torso, dims, bottom, order, closedUp(look, torso));
        const bag = bagOf(look.wear.bag, o.body, body, torso, dims, bottom, closedUp(look, torso));
        if (scarf) await prepareTuck(bag, scarf, shoulder, k, order, strapOn(bag, body, BONE.CHEST));
      }
      if (scarf) await prepareScarf(...scarfFit(data, shapes(data, dims, look), dims.height), order);
      if (scarf && rollneck(look, torso)) await prepareTuck(collarOf(o.body, body, dims), scarf, shoulder, k, order);
      const hair = hairFit(data, shapes(data, dims, look), look, dims);
      if (hair) await prepareHair(...hair, order);
      if (alive()) figure = await run(() => new UltraFigure(bones, palette, data, dims, look));
      return figure;
    } finally { if (!figure) data.release(); }
  }

  /** objevení a zmizení 0–1 (tečkovaná maska, bez průhlednosti); `near` = plnost u kamery, na té stín nezávisí */
  setFade(k: number, near = 1): void {
    if (k * near === this.fade.value && this.group.visible === k > 0) return;
    this.fade.value = k * near;
    this.group.visible = k > 0;
    for (const m of this.trims) m.visible = k > 0;
  }

  /** drobnosti, které jsou zdálky menší než bod obrazu, se nekreslí */
  near(dist: number): void {
    // zjednodušená postava hráče nic hrubšího nemá a je vždycky blízko
    if (this.light) return;
    this.lashes.value = dist < 5 ? 1 : 0;
    for (const mesh of this.meshes) if (mesh.name === 'ultra-beard') mesh.visible = dist < 5;
    if (this.glasses) this.glasses.visible = this.group.visible && dist < 14;
    if (this.fur) this.fur.mesh.geometry = dist < 5 ? this.fur.geometry : farFurGeometry(this.fur.geometry);
  }

  /** po každé póze hry: dosednutí nohou, váha, prsty, oči a mrkání */
  move(input: MotionInput): void {
    const b = this.rig.bones;
    if (this.skirt && input.state === 'sit' && !input.pedals && !input.rim) closeKnees(b, this.dims, THREE.MathUtils.smoothstep(-b[BONE.PELVIS].rotation.x - (b[BONE.L_THIGH].rotation.x + b[BONE.R_THIGH].rotation.x) / 2, 0.6, 1.2));
    this.motion.update(input, this);
    if (input.pillow) this.restHead(input.pillow.y, input.pillow.weight);
    const rim = input.rim;
    this.aboard.value = !!input.aboard;
    this.lap.value = THREE.MathUtils.smoothstep(-(this.rig.bones[BONE.L_THIGH].rotation.x + this.rig.bones[BONE.R_THIGH].rotation.x) / 2, 0.6, 1.2);
    // níž než v polovině sedu šos ani sukně tvar nemění
    // v záklonu klesá i cíp šály na hruď (`hangDepth`)
    const back = b[BONE.PELVIS].rotation.x + b[BONE.SPINE].rotation.x + b[BONE.CHEST].rotation.x < -0.35;
    const sitting = back || b[BONE.L_THIGH].rotation.x + b[BONE.R_THIGH].rotation.x < -1;
    if (sitting !== this.sitting) { this.sitting = sitting; if (this.shade) this.applyCast(); }
    this.cabin.value.set(input.cabin ?? 0, input.cabin !== undefined || rim ? 1 : 0);
    if (!rim) { this.wheel.release(); return; }
    this.wheel.update(rim.turn, input.dt);
    for (let i = 0; i < 2; i++) {
      const { angle, lift } = this.wheel.at(i, rim.turn);
      rimHand(wrist, hand, this.rig.bones, i, rim.at, rim.radius, rim.tilt, angle, lift);
      reachArm(this.rig.bones, i, wrist, hand, rim.weight);
      curlRim(this.rig.bones, i, rim.weight, lift);
    }
  }

  /** hlava ležícího dolehne týlem, čepicí nebo drdolem na podložku */
  private restHead(pad: number, weight: number): void {
    const head = this.rig.bones[BONE.HEAD], group = this.group;
    this.skull ??= skullOutline(this.meshes.filter((m) => /^ultra-(skin|cap|hat|scarf|hair-bun)$/.test(m.name)).map((m) => m.geometry), this.rest[BONE.HEAD], this.rest[ultraBone('L_EYE')]);
    head.parent!.updateWorldMatrix(true, false);
    toFigure.copy(group.parent ? group.parent.matrixWorld : group.matrixWorld).invert().multiply(head.parent!.matrixWorld);
    neck.copy(head.position).applyMatrix4(toFigure);
    // sklon trupu v rovině předozadní: kam míří jeho osa vzhůru
    const e = toFigure.elements, lean = Math.atan2(e[6], e[5]);
    head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, headAngle(this.skull, neck.y - pad, lean), weight);
  }

  /** pohled očima postavy: zůstanou jen paže a nohy */
  setFirstPerson(on: boolean): void {
    if (on === this.first.value.w > 0) return;
    this.first.value.w = on ? 1 : 0;
    if (!on) { for (const [o, mask] of this.tucked.splice(0)) o.layers.mask = mask; return; }
    // výstroj na trupu se skryje vrstvami: `visible` patří tomu, kdo ji nasadil (batoh kurýra)
    for (const bone of [BONE.SPINE, BONE.CHEST]) for (const child of this.rig.bones[bone].children) if (!(child as THREE.Bone).isBone) child.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || (o as THREE.SkinnedMesh).isSkinnedMesh) return;
      this.tucked.push([o, o.layers.mask]); o.layers.disableAll();
    });
  }

  /** střed sevřené dlaně (0 levá, 1 pravá) v souřadnicích postavy podle posledního vykreslení; `root` = předek, ve kterém postava stojí */
  gripPoint(i: number, root: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    const bones = this.rig.bones, side = i ? 'R' : 'L';
    // mezi zápěstím a prsty, kus před dlaní: tam prochází držadlo sevřenou rukou
    out.copy(bones[ultraBone(`${side}_FINGERS`)].position); out.x += (i ? 1 : -1) * 0.028;
    const hand = bones[ultraBone(`${side}_HAND`)];
    hand.updateWorldMatrix(true, false); // póza se mohla od posledního kreslení změnit
    out.applyMatrix4(hand.matrixWorld);
    return root.worldToLocal(out);
  }

  /** sevře prsty kolem věci, kterou nese; volá se po `move` */
  clasp(i: number): void { curlHand(this.rig.bones, i, 1); }

  /** obraz postavy v zrcadle; `root` je skupina, ve které postava i s kostrou hry stojí */
  mirror(root: THREE.Object3D): MirrorImage {
    return mirrorImage(root, [this.rig.bones[BONE.SPINE], this.rig.bones[BONE.HEAD]], (o) => this.tucked.find(([hidden]) => hidden === o)?.[1] ?? o.layers.mask);
  }

  /** ruce na úchopy pracovní pózy (crewPose.ts): zápěstí, natočení dlaně a prsty; volá se po `move` */
  grasp(grips: readonly (HandGrip | null)[], w: number): void {
    grips.forEach((g, i) => {
      if (!g) return; // volná ruka zůstává, kde je
      fingers.set(...g.fingers).normalize(); palm.set(...g.palm).normalize();
      graspWrist(wrist, this.rig.bones, i, g.at, fingers, palm, !!g.ends);
      reachArm(this.rig.bones, i, wrist, aimHand(hand, this.rig.bones, i, fingers, palm), w, g.elbow);
      curlHand(this.rig.bones, i, g.curl, w, g.ends);
    });
  }

  /** střed předmětu v dlani (0 levá, 1 pravá) ve světě; matice kostí musí být čerstvé */
  palm(i: number, out: THREE.Vector3): THREE.Vector3 { return palmPoint(out, this.rig.bones, i); }

  /** Místo mezi palcem a ukazovákem, kde ruka drží drobnost: ve světě, od bodu úchopu a sevření, při kterém platí. */
  pinch(i: number, out: THREE.Vector3): THREE.Vector3 { return pinchPoint(out, this.rig.bones, i); }
  pinchHold(i: number): { pinch: [number, number, number]; curl: number } { return { pinch: pinchOffset(this.rig.bones, i), curl: PINCH }; }

  /** váhy výrazu ve tváři: mrknutí, úsměv, otevřená ústa, obočí (0–1) */
  setFace(blink: number, smile: number, open: number, brow: number): void {
    for (const m of this.meshes) {
      const w = m.morphTargetInfluences;
      if (!w) continue;
      if (w.length === 4) { w[0] = blink; w[1] = smile; w[2] = open; w[3] = brow; }
      else { w[0] = blink; w[1] = brow; }
    }
  }

  /** předmět, se kterým postava pracuje; objeví se a zmizí s ní, uvolní ho volající */
  hold(mesh: THREE.Mesh): void {
    fadeMaterial(mesh.material as THREE.MeshStandardMaterial, this.fade, this.first, this.cabin);
    this.group.add(mesh);
    if (mesh.castShadow) { nearShadowOnly(mesh, this.aboard); this.held.push(mesh); mesh.castShadow = this.casts; }
  }

  /** připraví stín jedním voláním; do té doby vrhají stín jednotlivé díly. Pušku Hradní stráže postava přendává, ta zůstává po dílech. */
  *shadeSteps(): Generator<void> {
    if (this.shade || this.rifle) return;
    const hull: THREE.Mesh[] = [], seat: THREE.Mesh[] = [], rest: THREE.Mesh[] = [], parts: ShadePart[] = [], seats = new Set<unknown>(this.seatDepths);
    const on = this.casts;
    this.cast(true);
    for (const m of [...this.meshes, ...this.trims, ...this.rigid?.meshes ?? []]) {
      if (!m.castShadow) continue;
      const part = shadePart(m, this.rig.bones, this.rig.skeleton.boneInverses, seats, this.front?.name);
      if (part) { parts.push(part); (part.seat ? seat : hull).push(m); } else rest.push(m);
    }
    this.cast(on);
    if (!parts.length) return;
    for (const p of parts) { simplify(p.geometry, p.front); yield; }
    // postava mezitím mohla zmizet
    if (!this.meshes.length) return;
    const height = this.dims.height, mesh = new ShadeMesh(parts, this.rig.skeleton, new THREE.Sphere(new THREE.Vector3(0, height * 0.35, 0), height * 0.95), this.aboard, this.front?.cut);
    this.shade = { mesh, hull, seat, rest };
    this.group.add(mesh);
    this.applyCast();
  }

  /** vrhá podrobná postava stín? Vypnutý za ni vrhá jednoduchá (`PeopleRenderer`). */
  cast(on: boolean): void { if (on !== this.casts) { this.casts = on; this.applyCast(); } }
  private readonly silenced: THREE.Mesh[] = [];
  private applyCast(): void {
    const on = this.casts, s = this.shade;
    for (const m of this.held) m.castShadow = on;
    if (!s) {
      if (on) for (const m of this.silenced.splice(0)) m.castShadow = true;
      else for (const m of [...this.meshes, ...this.trims, ...this.rigid?.meshes ?? []]) if (m.castShadow) { m.castShadow = false; this.silenced.push(m); }
      return;
    }
    this.silenced.length = 0;
    s.mesh.castShadow = on; s.mesh.seated = this.sitting;
    for (const m of s.hull) m.castShadow = false;
    for (const m of s.seat) m.castShadow = on && this.sitting;
    for (const m of s.rest) m.castShadow = on;
  }

  /** levé oko vůči kosti hlavy */
  get eye(): THREE.Vector3 { return this.rig.bones[ultraBone('L_EYE')].position; }
  get bones(): THREE.Bone[] { return this.rig.bones; }

  dispose(): void {
    this.release();
    this.hairDown();
    this.setFirstPerson(false);
    this.group.removeFromParent();
    for (const m of this.meshes) (m.material as THREE.Material).dispose();
    for (const m of this.seatDepths) m.dispose();
    this.meshes = [];
    for (const m of this.trims) { m.removeFromParent(); (m.material as THREE.Material).dispose(); }
    this.trims = [];
    this.rigid?.dispose();
    this.shade?.mesh.dispose(); this.shade = null;
    this.rig.dispose();
  }
}
