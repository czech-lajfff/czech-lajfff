import type { RoadVehicleSpec } from './roadPhysics';

// Tabulka karoserií osobních aut, dodávek, taxi a vozidel IZS (C4b): rozměry, kola, sedadlo, kolizní kapsle,
// kotvy světel a tvar karoserie. Čtou ji modely (`carGeometry.ts`, `models.ts`), fyzika hráčova auta
// (`Vehicles.ts`), dopravní AI (odstup, náraz) i vykreslení provozu (`TrafficRender.ts`). Čistá data bez DOM.

/** druh auta podle chování (hráčova i AI): stejné názvy jako `VehicleKind` ve Vehicles.ts */
export type CarKind = 'car' | 'van' | 'taxi';
/** Tvar karoserie: osobní auta, dodávky, IZS a třínápravový svozový vůz. */
export type CarBody = 'mpv' | 'liftback' | 'coupe' | 'hatchback' | 'sedan' | 'estate' | 'suv' | 'van' | 'taxi' | 'ambulance' | 'fire' | 'police' | 'responseVan' | 'wasteTruck';
/** klíč cisterny u zásahu: dveře kabiny otevřené, přední rolety vytažené */
export const OPEN_TENDER = 'fire-open';
/** vozidlo IZS v provozu: sanitka (ZZS), hasiči (HZS), policie */
export type EmergencyKind = 'ambulance' | 'fire' | 'police';
export const EMERGENCY_KINDS: readonly EmergencyKind[] = ['ambulance', 'fire', 'police'];
type V3 = readonly [number, number, number];

/**
 * Profil karoserie z boku (výšky v m nad vozovkou, délky v m). Spodek karoserie je konvexní hranol z obrysu
 * zádi, linie oken a zkosené kapoty s čelem; prosklená nástavba je lichoběžník (čelní sklo, střecha, záď).
 */
export interface CarShape {
  /** spodní hrana karoserie (světlá výška) */
  sill: number;
  /** horní hrana svislého čela (světlomety pod ní) a přední hrana zkosené kapoty */
  nose: number;
  hoodFront: number;
  /** linie oken (pata čelního skla, spodní hrana bočních oken) */
  belt: number;
  /** délka kapoty od čela k patě čelního skla */
  hood: number;
  /** vodorovný průmět čelního skla a výška střechy */
  screen: number;
  roof: number;
  /** vzdálenost paty a horní hrany zadního okna od zádi (sedan: délka kufru) */
  rearBase: number;
  rearTop: number;
  /** horní hrana svislé zádi (zadní světla pod ní) */
  tail: number;
  /** zúžení střechy proti linii oken (na každé straně) */
  taper: number;
}

/**
 * Rozměry a kotvy jedné karoserie. Souřadnice v prostoru modelu: x doleva z pohledu řidiče, y nahoru od vozovky,
 * z dopředu (čelo +z).
 */
export interface CarSpec extends RoadVehicleSpec {
  /** chování (dopravní AI, hráčova vozidla): IZS se chová jako dodávka, sirénu a majáky řídí `izs` v provozu */
  kind: CarKind;
  body: CarBody;
  /** délka, šířka (bez zrcátek) a výška karoserie (m) */
  length: number;
  width: number;
  height: number;
  /** rozvor pro řízení (m); hlavní nápravy modelu stojí na ±axleZ */
  wheelbase: number;
  axleZ: number;
  /** poloha další zadní nápravy; používá ji třínápravová svozová karoserie */
  extraAxleZ?: number;
  wheelRadius: number;
  /** počet stran kol LOD0; těžký svozový vůz používá jednodušší 8stranné ráfky kvůli limitu geometrie */
  wheelSegments?: number;
  /** šířka pneumatiky a vzdálenost středu kola od osy auta */
  wheelWidth: number;
  track: number;
  /** výška sedadla nad podlahou vozidla (postava řidiče) */
  seatY: number;
  /** souřadnice kabiny: kamera, volant a palubní deska v prostoru modelu; čelo auta míří k +z */
  cockpit: {
    camera: V3;
    driverX: number;
    seatZ: number;
    wheel: V3;
    dashboard: V3;
    windshield: { lower: V3; upper: V3; lowerHalf: number; upperHalf: number };
  };
  /** kolizní poloměr se světem (hráčovo auto) */
  radius: number;
  /** kolizní kapsle při nárazu: úsečka ±capsuleHalf podél osy auta s poloměrem capsuleRadius (= width/2 + 0,05) */
  capsuleHalf: number;
  capsuleRadius: number;
  /** kotvy světel: přední a zadní světla (levé, pravé) */
  lights: { head: readonly V3[]; tail: readonly V3[] };
  /** majáky IZS na střeše (±x, y, z); jen vozidla IZS */
  beacon?: { x: number; y: number; z: number };
  /** maska laku: díly v barvě PAINT_KEY se v provozu barví barvou instance (taxi a IZS mají pevnou barevnost) */
  paintMask: boolean;
  shape: CarShape;
}

const SHAPES: Readonly<Record<CarBody, CarShape>> = {
  mpv: { sill: 0.30, nose: 0.78, hoodFront: 0.91, belt: 1.02, hood: 0.72, screen: 0.94, roof: 1.77, rearBase: 0.06, rearTop: 0.24, tail: 0.94, taper: 0.12 },
  liftback: { sill: 0.28, nose: 0.73, hoodFront: 0.83, belt: 0.97, hood: 1.18, screen: 0.84, roof: 1.46, rearBase: 0.22, rearTop: 1.45, tail: 0.93, taper: 0.15 },
  coupe: { sill: 0.27, nose: 0.65, hoodFront: 0.76, belt: 0.87, hood: 1.35, screen: 0.87, roof: 1.32, rearBase: 0.42, rearTop: 1.34, tail: 0.83, taper: 0.18 },
  hatchback: { sill: 0.3, nose: 0.74, hoodFront: 0.85, belt: 0.95, hood: 1.0, screen: 0.78, roof: 1.47, rearBase: 0.06, rearTop: 0.34, tail: 0.9, taper: 0.15 },
  sedan: { sill: 0.3, nose: 0.72, hoodFront: 0.83, belt: 0.95, hood: 1.22, screen: 0.82, roof: 1.45, rearBase: 0.95, rearTop: 1.5, tail: 0.9, taper: 0.16 },
  estate: { sill: 0.3, nose: 0.73, hoodFront: 0.84, belt: 0.96, hood: 1.15, screen: 0.8, roof: 1.49, rearBase: 0.1, rearTop: 0.26, tail: 0.94, taper: 0.14 },
  suv: { sill: 0.4, nose: 0.92, hoodFront: 1.03, belt: 1.12, hood: 1.12, screen: 0.72, roof: 1.69, rearBase: 0.08, rearTop: 0.26, tail: 1.08, taper: 0.13 },
  van: { sill: 0.38, nose: 0.98, hoodFront: 1.1, belt: 1.2, hood: 0.72, screen: 0.62, roof: 2.3, rearBase: 0, rearTop: 0.02, tail: 1.2, taper: 0.05 },
  responseVan: { sill: 0.38, nose: 0.98, hoodFront: 1.1, belt: 1.2, hood: 0.72, screen: 0.62, roof: 2.18, rearBase: 0, rearTop: 0.02, tail: 1.2, taper: 0.05 },
  taxi: { sill: 0.3, nose: 0.72, hoodFront: 0.83, belt: 0.95, hood: 1.22, screen: 0.82, roof: 1.45, rearBase: 0.95, rearTop: 1.5, tail: 0.9, taper: 0.16 },
  police: { sill: 0.3, nose: 0.73, hoodFront: 0.84, belt: 0.96, hood: 1.15, screen: 0.8, roof: 1.49, rearBase: 0.1, rearTop: 0.26, tail: 0.94, taper: 0.14 },
  // skříňová sanitka: kabina dodávky, skříň za ní do výšky `roof` (kabina končí ve 2,2 m)
  ambulance: { sill: 0.4, nose: 1.0, hoodFront: 1.12, belt: 1.22, hood: 0.78, screen: 0.6, roof: 2.75, rearBase: 0, rearTop: 0, tail: 1.2, taper: 0.06 },
  // hasičský vůz: kabina nad nápravou (čelo bez kapoty), skříň s rolety do výšky `roof`
  fire: { sill: 0.5, nose: 1.45, hoodFront: 1.45, belt: 1.5, hood: 0, screen: 0.14, roof: 2.85, rearBase: 0, rearTop: 0, tail: 1.3, taper: 0 },
  // Kabina nad přední nápravou a hranatá svozová nástavba; zvláštní geometrii skládá `wasteTruckBody`.
  wasteTruck: { sill: 0.52, nose: 1.3, hoodFront: 1.35, belt: 1.4, hood: 0.45, screen: 0.48, roof: 3.25, rearBase: 0, rearTop: 0, tail: 1.25, taper: 0.04 },
};

/** Segment reference values, not model-specific specifications; see docs/VEHICLE-DYNAMICS.md for sources. */
const BODY_DYNAMICS: Readonly<Record<CarBody, RoadVehicleSpec>> = {
  mpv: { massKg: 1700, payloadCapacityKg: 500, powerKw: 115, cgHeightM: 0.68, payloadCgHeightM: 0.76, maxSteerAngleRad: 0.47, grossBrakeDecelerationMps2: 6.43 },
  liftback: { massKg: 1500, payloadCapacityKg: 450, powerKw: 115, cgHeightM: 0.58, payloadCgHeightM: 0.66, maxSteerAngleRad: 0.48, grossBrakeDecelerationMps2: 6.43 },
  coupe: { massKg: 1400, payloadCapacityKg: 400, powerKw: 110, cgHeightM: 0.48, payloadCgHeightM: 0.58, maxSteerAngleRad: 0.50, grossBrakeDecelerationMps2: 6.43 },
  hatchback: { massKg: 1325, payloadCapacityKg: 450, powerKw: 96, cgHeightM: 0.55, payloadCgHeightM: 0.63, maxSteerAngleRad: 0.48, grossBrakeDecelerationMps2: 6.43 },
  sedan: { massKg: 1554, payloadCapacityKg: 450, powerKw: 115, cgHeightM: 0.59, payloadCgHeightM: 0.67, maxSteerAngleRad: 0.47, grossBrakeDecelerationMps2: 6.43 },
  estate: { massKg: 1600, payloadCapacityKg: 500, powerKw: 115, cgHeightM: 0.60, payloadCgHeightM: 0.68, maxSteerAngleRad: 0.46, grossBrakeDecelerationMps2: 6.43 },
  suv: { massKg: 2125, payloadCapacityKg: 500, powerKw: 182, cgHeightM: 0.82, payloadCgHeightM: 0.91, maxSteerAngleRad: 0.45, grossBrakeDecelerationMps2: 6.43 },
  van: { massKg: 2217, payloadCapacityKg: 1208, powerKw: 106, cgHeightM: 0.89, payloadCgHeightM: 0.74, maxSteerAngleRad: 0.42, grossBrakeDecelerationMps2: 6.43 },
  responseVan: { massKg: 2450, payloadCapacityKg: 900, powerKw: 110, cgHeightM: 0.92, payloadCgHeightM: 0.82, maxSteerAngleRad: 0.41, grossBrakeDecelerationMps2: 6.43 },
  taxi: { massKg: 1650, payloadCapacityKg: 450, powerKw: 115, cgHeightM: 0.59, payloadCgHeightM: 0.67, maxSteerAngleRad: 0.47, grossBrakeDecelerationMps2: 6.43 },
  police: { massKg: 1700, payloadCapacityKg: 450, powerKw: 115, cgHeightM: 0.61, payloadCgHeightM: 0.69, maxSteerAngleRad: 0.47, grossBrakeDecelerationMps2: 6.43 },
  ambulance: { massKg: 2800, payloadCapacityKg: 500, powerKw: 97, cgHeightM: 0.96, payloadCgHeightM: 1.12, maxSteerAngleRad: 0.44, grossBrakeDecelerationMps2: 6.43 },
  fire: { massKg: 11500, payloadCapacityKg: 4000, powerKw: 298, cgHeightM: 1.27, payloadCgHeightM: 1.45, maxSteerAngleRad: 0.42, grossBrakeDecelerationMps2: 5.0 },
  wasteTruck: { massKg: 15800, payloadCapacityKg: 10200, powerKw: 235, cgHeightM: 1.27, payloadCgHeightM: 1.70, maxSteerAngleRad: 0.38, grossBrakeDecelerationMps2: 5.0 },
};

interface BodyDims {
  kind: CarKind; length: number; width: number; wheelbase: number; wheelRadius: number; seatY: number; radius: number; paintMask: boolean;
  wheelWidth?: number;
  /** výška světlometů a zadních světel, když neodpovídá profilu (hasičský vůz s kabinou nad nápravou) */
  headY?: number; tailY?: number;
  /** poloha třetí nápravy (kladné z je vpřed) a počet stran kola LOD0 */
  extraAxleZ?: number; wheelSegments?: number;
}

function carSpec(body: CarBody, d: BodyDims): CarSpec {
  const shape = SHAPES[body];
  const L = d.length, W = d.width, half = L / 2;
  const capsuleRadius = +(W / 2 + 0.05).toFixed(3);
  const wheelWidth = d.wheelWidth ?? 0.22;
  const headY = d.headY ?? +(shape.nose - 0.12).toFixed(3), tailY = d.tailY ?? +(shape.tail - 0.14).toFixed(3);
  const hx = +(W / 2 - 0.28).toFixed(3), tx = +(W / 2 - 0.2).toFixed(3);
  const windshield = body === 'fire'
    ? { lower: [half, shape.belt, 0] as V3, upper: [half - 0.14, 2.62, 0] as V3, lowerHalf: W / 2 - 0.06, upperHalf: W / 2 - 0.12 }
    : body === 'wasteTruck'
      ? { lower: [half - 0.16, 2.10, 0] as V3, upper: [half - 0.48, 2.79, 0] as V3, lowerHalf: 0.86, upperHalf: 0.81 }
      : { lower: [half - shape.hood, shape.belt, 0] as V3,
          upper: [half - shape.hood - shape.screen, body === 'ambulance' ? 2.2 : shape.roof, 0] as V3,
          lowerHalf: W / 2 - 0.09, upperHalf: W / 2 - shape.taper - 0.14 };
  const driverX = +(W * 0.17).toFixed(3);
  const seatZ = +(windshield.lower[0] - (body === 'fire' ? 0.78 : body === 'wasteTruck' ? 1.05
    : body === 'ambulance' || body === 'van' || body === 'responseVan' ? 1.15 : 1.25)).toFixed(3);
  const cameraY = d.seatY + 0.68;
  const dashTop = Math.min(cameraY - 0.24, windshield.lower[1] - 0.025);
  const dashY = dashTop - 0.09, dashZ = windshield.lower[0] - 0.19;
  const wheelZ = Math.min(dashZ - 0.16, seatZ + 0.48);
  const cockpit = {
    camera: [driverX, +cameraY.toFixed(3), seatZ] as V3,
    driverX, seatZ,
    wheel: [driverX, +(d.seatY + 0.37).toFixed(3), wheelZ] as V3,
    dashboard: [0, +dashY.toFixed(3), dashZ] as V3,
    windshield,
  };
  const spec: CarSpec = {
    ...BODY_DYNAMICS[body],
    kind: d.kind, body, length: L, width: W, height: shape.roof,
    wheelbase: d.wheelbase, axleZ: d.wheelbase / 2, wheelRadius: d.wheelRadius, wheelWidth,
    track: +(W / 2 - wheelWidth / 2 + 0.01).toFixed(3),
    seatY: d.seatY, cockpit, radius: d.radius,
    capsuleRadius, capsuleHalf: +(half - capsuleRadius + 0.05).toFixed(3),
    lights: { head: [[-hx, headY, half + 0.01], [hx, headY, half + 0.01]], tail: [[-tx, tailY, -half - 0.01], [tx, tailY, -half - 0.01]] },
    paintMask: d.paintMask, shape,
  };
  if (d.extraAxleZ !== undefined) spec.extraAxleZ = d.extraAxleZ;
  if (d.wheelSegments !== undefined) spec.wheelSegments = d.wheelSegments;
  if (body === 'responseVan') spec.beacon = { x: 0.5, y: shape.roof + 0.06, z: half - 1.65 };
  else if (body === 'police') spec.beacon = { x: 0.36, y: shape.roof + 0.11, z: -0.25 };
  else if (body === 'ambulance') spec.beacon = { x: 0.62, y: shape.roof + 0.1, z: half - shape.hood - shape.screen - 0.25 };
  else if (body === 'fire') spec.beacon = { x: 0.62, y: 2.62 + 0.1, z: half - 0.55 };
  return spec;
}

export const BODY_SPECS: Readonly<Record<CarBody, CarSpec>> = {
  mpv: carSpec('mpv', { kind: 'car', length: 4.52, width: 1.83, wheelbase: 2.80, wheelRadius: 0.33, seatY: 0.71, radius: 1.02, paintMask: true }),
  liftback: carSpec('liftback', { kind: 'car', length: 4.66, width: 1.81, wheelbase: 2.68, wheelRadius: 0.33, seatY: 0.54, radius: 1.00, paintMask: true }),
  coupe: carSpec('coupe', { kind: 'car', length: 4.46, width: 1.84, wheelbase: 2.62, wheelRadius: 0.32, seatY: 0.48, radius: 1.0, paintMask: true }),
  hatchback: carSpec('hatchback', { kind: 'car', length: 4.1, width: 1.78, wheelbase: 2.56, wheelRadius: 0.32, seatY: 0.55, radius: 1.0, paintMask: true }),
  sedan: carSpec('sedan', { kind: 'car', length: 4.7, width: 1.82, wheelbase: 2.74, wheelRadius: 0.33, seatY: 0.55, radius: 1.0, paintMask: true }),
  estate: carSpec('estate', { kind: 'car', length: 4.7, width: 1.82, wheelbase: 2.7, wheelRadius: 0.33, seatY: 0.55, radius: 1.0, paintMask: true }),
  suv: carSpec('suv', { kind: 'car', length: 4.5, width: 1.86, wheelbase: 2.68, wheelRadius: 0.37, seatY: 0.72, radius: 1.03, paintMask: true }),
  van: carSpec('van', { kind: 'van', length: 5.0, width: 1.92, wheelbase: 3.1, wheelRadius: 0.34, seatY: 0.78, radius: 1.1, paintMask: true }),
  responseVan: carSpec('responseVan', { kind: 'van', length: 5.35, width: 1.92, wheelbase: 3.35, wheelRadius: 0.34, seatY: 0.78, radius: 1.1, paintMask: false }),
  taxi: carSpec('taxi', { kind: 'taxi', length: 4.7, width: 1.82, wheelbase: 2.74, wheelRadius: 0.33, seatY: 0.55, radius: 1.0, paintMask: false }),
  police: carSpec('police', { kind: 'van', length: 4.7, width: 1.82, wheelbase: 2.7, wheelRadius: 0.33, seatY: 0.55, radius: 1.0, paintMask: false }),
  ambulance: carSpec('ambulance', { kind: 'van', length: 5.9, width: 2.0, wheelbase: 3.5, wheelRadius: 0.36, seatY: 0.82, radius: 1.15, paintMask: false }),
  fire: carSpec('fire', { kind: 'van', length: 6.8, width: 2.1, wheelbase: 4.1, wheelRadius: 0.47, seatY: 1.25, radius: 1.2, paintMask: false, wheelWidth: 0.3, headY: 0.95, tailY: 1.0 }),
  // Rozměry jsou herní odhad obecného svozového vozu, nikoli technický list konkrétní pražské flotily.
  wasteTruck: carSpec('wasteTruck', { kind: 'van', length: 8.2, width: 2.5, wheelbase: 4.1, wheelRadius: 0.48, seatY: 1.55, radius: 1.42, paintMask: false, wheelWidth: 0.32, headY: 1.28, tailY: 0.82, extraAxleZ: -2.9, wheelSegments: 8 }),
};

/** výchozí karoserie podle druhu (hráčovo auto bez určené karoserie, `Traffic.spawnAt`) */
export const CAR_SPECS: Readonly<Record<CarKind, CarSpec>> = { car: BODY_SPECS.hatchback, van: BODY_SPECS.van, taxi: BODY_SPECS.taxi };
/** karoserie vozidel IZS */
export const EMERGENCY_SPECS: Readonly<Record<EmergencyKind, CarSpec>> = { ambulance: BODY_SPECS.ambulance, fire: BODY_SPECS.fire, police: BODY_SPECS.police };
/** všechny karoserie (pořadí geometrií v dávce aut) */
export const CAR_BODIES = Object.keys(BODY_SPECS) as CarBody[];

/** Modelové váhy osobních karoserií; zdroje, rok a omezení viz docs/visuals/karoserie.md. */
export const PASSENGER_BODIES: readonly (readonly [CarBody, number])[] = [['hatchback', 0.25], ['estate', 0.29], ['suv', 0.19], ['mpv', 0.11], ['liftback', 0.06], ['coupe', 0.02], ['sedan', 0.08]];

/** Zaokrouhlený podíl N1 mezi lehkými vozidly, Žitná a Vinohradská (průzkum 2020). */
export const VAN_SHARE = 0.12;

/** karoserie osobního auta pro náhodné číslo r ∈ [0, 1) */
export function passengerBody(r: number): CarBody {
  let acc = 0;
  for (const [b, p] of PASSENGER_BODIES) { acc += p; if (r < acc) return b; }
  return PASSENGER_BODIES[PASSENGER_BODIES.length - 1][0];
}

/** zástupná barva laku v prototypech provozu (aPaint = 1) */
export const PAINT_KEY = '#ff00ff';
/** barva taxi (model i provoz) */
export const TAXI_COLOR = '#f2c418';
