// Anonymní interiér vozu: palubní deska, volant, sloupky a zrcátka podle rozměrů čelního skla v CarSpec.
import * as THREE from 'three';
import { ColorGeo, vehicleVcMat } from './colorGeo';
import { dryCab } from '../city/dryRoom';
import type { CarSpec } from './carSpecs';

const DARK = '#25282b', SOFT = '#34383c', RUBBER = '#17191b', MIRROR = '#8d9ba4';
const cache = new Map<string, THREE.BufferGeometry>();

/** zadní stěna kabiny */
function cabinRear({ body, length, shape, cockpit: c }: CarSpec): number {
  const half = length / 2, upperZ = c.windshield.upper[0];
  const rearZ = body === 'fire' ? half - 1.65
    : body === 'ambulance' ? upperZ - 0.62
    : body === 'wasteTruck' ? half - 2.45
    : body === 'van' || body === 'responseVan' ? c.seatZ - 1.08
    : -half + shape.rearTop + 0.08;
  return Math.min(rearZ, c.seatZ - 0.35);
}

const dry = new Map<CarSpec, Map<boolean, readonly THREE.Matrix4[]>>();
/** Uzavřený vnitřek auta pro déšť a sníh; `cab` = jen kabina (za ní je korba). */
export function dryCabin(spec: CarSpec, cab: boolean): readonly THREE.Matrix4[] {
  let both = dry.get(spec);
  if (!both) dry.set(spec, both = new Map());
  let boxes = both.get(cab);
  if (!boxes) {
    const { shape: s, cockpit: { windshield: { lower, upper }, seatZ } } = spec;
    both.set(cab, boxes = dryCab(spec.width / 2 - 0.03, s.sill, s.roof, cab ? seatZ - 0.75 : -spec.length / 2 + (s.rearBase + s.rearTop) / 2, lower, upper));
  }
  return boxes;
}

/** suchý vnitřek podrobného letadla (`lightPlane.ts`) a krytá kormidelna člunu (`motorboat.ts`), za ní je otevřená záď */
export const DRY_PLANE = dryCab(0.57, 0.7, 2.14, -0.85, [1.47, 1.62], [0.88, 2.12]);
export const DRY_HELM = dryCab(1.04, 0.2, 2.18, -1.35, [1.7, 1.1], [0.98, 2.1]);

/** Dvě přední sedačky a, kde kabina dovoluje, zadní lavice; `drop` = o kolik níž sedí hráč při pohledu zvenku, `base` = výška sedáku. */
function addSeats(g: ColorGeo, spec: CarSpec, floorY: number, rearZ: number, drop: number, base = spec.seatY): void {
  const c = spec.cockpit, seatY = base - drop;
  const supportH = Math.max(0.08, base - floorY - 0.18);
  for (const x of [-c.driverX, c.driverX]) {
    if (!drop) g.box(0.16, supportH, 0.2, x, (floorY + base - 0.13) / 2, c.seatZ - 0.08, DARK);
    g.box(0.48, 0.13, 0.46, x, seatY - 0.075, c.seatZ - 0.08, SOFT)
      .box(0.48, 0.62, 0.14, x, seatY + 0.29, c.seatZ - 0.31, DARK)
      .box(0.31, 0.16, 0.12, x, seatY + 0.66, c.seatZ - 0.33, SOFT);
  }
  const cabinLength = Math.max(0.4, c.windshield.lower[0] - 0.1 - rearZ);
  if (cabinLength > 2.15 && !['van', 'responseVan', 'ambulance', 'fire', 'wasteTruck'].includes(spec.body)) {
    const backSeatZ = Math.max(rearZ + 0.48, c.seatZ - 0.76);
    if (!drop) g.box(0.3, supportH, 0.2, 0, (floorY + base - 0.13) / 2, backSeatZ, DARK);
    g.box(spec.width - 0.4, 0.13, 0.5, 0, seatY - 0.075, backSeatZ, SOFT)
      .box(spec.width - 0.4, 0.56, 0.14, 0, seatY + 0.25, backSeatZ - 0.28, DARK);
  }
}

/** o kolik níž než sedák z tabulky sedí hráč v nízkém voze, aby se hlava vešla pod střechu */
export const seatDrop = (spec: CarSpec): number => spec.shape.roof < 1.85 ? 0.22 : 0;
/** výška temene nad sedákem v podílu výšky postavy a místo pro čepici a tloušťku střechy (m) */
const SITTING = 0.56, HEADROOM = 0.07;
/** o kolik níž než tabulkový sedák sedí postava vysoká `height` m: vysoký řidič se v nízkém voze víc sesune */
export const driverDrop = (spec: CarSpec, height: number): number =>
  Math.max(seatDrop(spec), spec.seatY + SITTING * height - (spec.shape.roof - HEADROOM));

/** sedadla řízeného vozu při pohledu zvenku; bez nich je zadním oknem vidět jen trup řidiče */
export function seatsMesh(spec: CarSpec): THREE.Mesh {
  const key = `seats|${spec.body}`;
  let geo = cache.get(key);
  if (!geo) {
    const g = new ColorGeo();
    const floorY = Math.max(0.16, spec.shape.sill + 0.07), pan = spec.wheelbase - spec.wheelRadius * 2 - 0.16;
    addSeats(g, spec, floorY, cabinRear(spec), seatDrop(spec));
    // podvozek mezi koly zakryje nohy cestujících, které zjednodušené sezení pouští pod podlahu
    if (seatDrop(spec)) g.box(spec.width - 0.3, floorY - 0.1, pan, 0, (floorY + 0.1) / 2, spec.axleZ - spec.wheelbase / 2, RUBBER);
    geo = g.build();
    geo.userData.shared = true;
    cache.set(key, geo);
  }
  const mesh = new THREE.Mesh(geo, vehicleVcMat);
  mesh.name = 'car-seats';
  mesh.castShadow = false;
  return mesh;
}

export function cockpitGeometry(spec: CarSpec): THREE.BufferGeometry {
  const cached = cache.get(spec.body);
  if (cached) return cached;
  const g = new ColorGeo(), { cockpit: c } = spec, { windshield: w } = c;
  const [wheelX, wheelY, wheelZ] = c.wheel;
  const [lowerZ, lowerY] = w.lower, [upperZ, upperY] = w.upper;
  const hw = spec.width / 2, half = spec.length / 2, body = spec.body;
  const cowlWidth = spec.width + 0.04;
  const roofY = body === 'fire' ? 2.62 : body === 'ambulance' ? 2.2 : body === 'wasteTruck' ? 2.79 : spec.shape.roof;
  // Svozový vůz má pod kabinou plný díl karoserie do výšky 1,57 m: podlaha i sedačky patří nad něj, jinak prosvítá lak.
  const raised = body === 'wasteTruck';
  const floorY = raised ? 1.64 : Math.max(0.16, spec.shape.sill + 0.07);
  const seatY = raised ? floorY + 0.12 : spec.seatY;
  const frontZ = lowerZ - 0.1;
  const rearZ = cabinRear(spec);
  const cabinLength = Math.max(0.4, frontZ - rearZ);
  const cabinMidZ = (frontZ + rearZ) / 2;

  // Podlaha, vnitřní dveře a přepážka zakryjí lak i zem pod kabinou při pohledu do všech směrů.
  g.box(hw * 2 - 0.16, 0.12, cabinLength, 0, floorY, cabinMidZ, DARK);
  const doorTop = Math.max(floorY + 0.25, spec.shape.belt + (body === 'fire' ? 0.04 : -0.08));
  for (const side of [-1, 1]) {
    const doorFront = body === 'fire' ? half - 0.02 : frontZ;
    const doorRear = body === 'fire' ? half - 1.75 : rearZ;
    g.box(0.16, doorTop - floorY, doorFront - doorRear, side * (hw - 0.085), (doorTop + floorY) / 2,
      (doorFront + doorRear) / 2, SOFT);
  }
  // Přepážka navazuje na zvýšenou palubní desku, aby při pohledu dolů nezůstala mezera na kapotu.
  const dashHeight = 0.18, dashY = c.dashboard[1], dashZ = c.dashboard[2];
  const dashTop = dashY + dashHeight / 2;
  const firewallTop = Math.max(floorY + 0.18, dashTop + 0.03);
  g.box(cowlWidth, firewallTop - floorY, 0.1, 0, (firewallTop + floorY) / 2, lowerZ - 0.045, DARK);
  const clusterY = dashTop + 0.025, clusterZ = dashZ - 0.18;
  g.box(cowlWidth, dashHeight, 0.44, 0, dashY, dashZ, '#535c62')
    .box(0.32, 0.085, 0.1, c.driverX, clusterY, clusterZ, '#1d262b');
  for (const x of [-0.074, 0.074]) {
    const gaugeX = c.driverX + x, faceZ = clusterZ - 0.054;
    g.cyl(0.024, 0.012, 12, gaugeX, clusterY, faceZ, '#82959d', 'z')
      .bar([gaugeX, clusterY - 0.008, faceZ - 0.008],
        [gaugeX + 0.012, clusterY + 0.011, faceZ - 0.008], 0.004, '#e1c49b');
  }

  // Vnitřní cowl překryje lak kapoty viditelný těsně pod sklem; zvenku se používá dál běžná barva karoserie.
  const hoodLength = half - lowerZ;
  if (hoodLength > 0.12) {
    const zBreak = Math.max(lowerZ + 0.08, half - 0.24);
    const panel = (z0: number, z1: number, y0: number, y1: number) => {
      const length = z1 - z0;
      g.box(cowlWidth, 0.06, length + 0.04, 0, (y0 + y1) / 2 + 0.035, (z0 + z1) / 2,
        DARK, Math.atan2(y0 - y1, length));
    };
    panel(lowerZ, zBreak, lowerY, spec.shape.hoodFront);
    panel(zBreak, half, spec.shape.hoodFront, spec.shape.nose);
  }

  // Stropní čalounění a tmavá zadní výplň jsou uvnitř obrysu karoserie, ne vnější lak.
  const linerFront = Math.min(upperZ + 0.10, frontZ), linerLength = Math.max(0.3, linerFront - rearZ);
  const closedCab = ['fire', 'ambulance', 'wasteTruck'].includes(body);
  const rearWallTop = closedCab ? spec.shape.roof : spec.shape.belt;
  const rearWallBottom = closedCab ? 0.02 : floorY;
  const rearWallWidth = closedCab ? spec.width + 0.12 : spec.width - 0.2;
  g.box(spec.width - 0.2, 0.06, linerLength, 0, roofY - 0.03, (linerFront + rearZ) / 2, SOFT)
    .box(rearWallWidth, Math.max(0.28, rearWallTop - rearWallBottom), 0.12, 0,
      (rearWallTop + rearWallBottom) / 2, rearZ - 0.06, DARK);

  addSeats(g, spec, floorY, rearZ, 0, seatY);

  // Volant leží v rovině x–y; náboj a sloupek míří k řidiči.
  const ring = new THREE.TorusGeometry(0.19, 0.024, 6, 18);
  ring.deleteAttribute('uv');
  g.add(ring, RUBBER, new THREE.Matrix4().makeTranslation(wheelX, wheelY, wheelZ));
  g.cyl(0.045, 0.12, 8, wheelX, wheelY, wheelZ, SOFT, 'z')
    .bar([wheelX, wheelY - 0.03, wheelZ - 0.05], [wheelX, wheelY - 0.26, wheelZ + 0.2], 0.055, DARK);

  // A-sloupky propojí palubní desku se stropem; sloupky dveří dosednou na vnitřní výplně.
  for (const side of [-1, 1]) {
    g.bar([side * (w.lowerHalf + 0.035), lowerY - 0.12, lowerZ - 0.08],
      [side * (w.upperHalf + 0.035), roofY, upperZ + 0.035], 0.04, DARK);
    const vanCab = ['van', 'responseVan', 'ambulance'].includes(body);
    const bZ = Math.max(rearZ + 0.12, Math.min(frontZ - 0.12, c.seatZ - (vanCab ? 0 : 0.34)));
    g.bar([side * (hw - 0.075), floorY + 0.08, bZ],
      [side * (hw - spec.shape.taper - 0.08), roofY - 0.13, bZ - (vanCab ? 0 : 0.08)], vanCab ? 0.12 : 0.05, DARK);

    // Zadní sloupek propojí výplň a strop po obou stranách zadního okna.
    g.bar([side * (hw - 0.085), doorTop, rearZ + 0.04],
      [side * (hw - spec.shape.taper - 0.08), roofY, rearZ + 0.04], 0.07, DARK);

    // Zrcátko na krátkém rameni, umístěné u spodního rohu čelního skla.
    const mirrorX = side * (hw + 0.08);
    g.bar([side * (w.lowerHalf + 0.025), lowerY + 0.08, lowerZ - 0.13],
      [mirrorX, lowerY + 0.12, lowerZ - 0.12], 0.035, DARK)
      .box(0.15, 0.09, 0.055, mirrorX, lowerY + 0.15, lowerZ - 0.12, SOFT)
      .box(0.12, 0.062, 0.009, mirrorX, lowerY + 0.15, lowerZ - 0.153, MIRROR);
  }
  // Vnitřní zpětné zrcátko na horní hraně čelního skla.
  g.box(0.18, 0.045, 0.07, 0, upperY - 0.05, upperZ - 0.08, DARK)
    .box(0.14, 0.045, 0.012, 0, upperY - 0.055, upperZ - 0.122, MIRROR);

  const geo = g.build();
  geo.userData.shared = true;
  cache.set(spec.body, geo);
  return geo;
}

export function cockpitMesh(spec: CarSpec): THREE.Mesh {
  const mesh = new THREE.Mesh(cockpitGeometry(spec), vehicleVcMat);
  mesh.name = 'car-cockpit';
  mesh.castShadow = false;
  mesh.visible = false;
  return mesh;
}
