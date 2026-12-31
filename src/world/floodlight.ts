// Noční slavnostní nasvícení památek: teplé světlo reflektorů na fasádách budov v zónách src/data/floodlit.ts
// (Pražský hrad, katedrála, Týn, Národní divadlo, …) a na všech vlastních modelech památek (věže, kopule, sochy).
// Shader: maska zón po vrcholech (natočené obdélníky ve světových souřadnicích, měkký okraj), ve fragmentu se
// k vyzařování přičte albedo × barva reflektorů (nasvícený kámen má svou barvu), stěny víc než střechy, u budov
// slábne s výškou nad terénem (reflektory svítí zdola). Svítí od soumraku do svítání (uNight).
import * as THREE from 'three';
import { nightOnly, withNightVariant } from './nightVariant';
import { siteZone } from './landmarkRules';
import { FRAME } from './castle/castlePlan';
import { BARE_WALL } from './castle/castleFacade';
import { PASSAGE_PLASTER, passageGLSL } from './passageShape';
import { FENCE_BLUE, FENCE_GLASS } from './fencePaint';
import { LIT_GLOBE, LIT_HALL, LIT_SHOP } from './nightGlass';
import { THEATRE_NIGHT_GLSL } from './theatreNightProfile';
import { lampFragmentGlsl, bridgeLampUniforms } from './lampLight';
import { FLOODLIT, type FloodZone } from '../data/floodlit';

/** teplá bílá reflektorů (kolem 3000 K) */
export const FLOOD_COLOR = new THREE.Color(1.0, 0.8, 0.56);
/**
 * Reflektory památek (běžné i podrobné modely) stojí na zemi po třech stranách a svítí šikmo vzhůru: pata a podhledy
 * říms jsou jasné, vršky a střechy tmavé, výš jasu ubývá. Věže nad 24 m mají vlastní reflektory ze střech, proto nezhasnou. `n` = normála, `rise` = výška nad patou v metrech.
 * Bílou omítku (Strahov, Loreta) by plný výkon přepálil a smazal její kresbu, proto na ni míří slabší světlo.
 */
export const UPLIGHT_GLSL = `
float uplight(vec3 n, float rise) {
  float e = 0.95 * max(0.0, dot(n, vec3(-0.7436, -0.5205, 0.4193))) + 0.6 * max(0.0, dot(n, vec3(0.5367, -0.5814, 0.6112))) + 0.75 * max(0.0, dot(n, vec3(0.3216, -0.4949, -0.8073))) + 0.05;
  return e * (0.36 + 0.86 * exp(-max(rise, 0.0) / 13.0) + 0.5 * smoothstep(24.0, 44.0, rise));
}
float uplightCap(vec3 albedo) { return 1.0 - 0.62 * smoothstep(0.35, 0.8, dot(albedo, vec3(0.2126, 0.7152, 0.0722))); }`;
/**
 * Běžné modely památek mají plochy jedné barvy: světlejší pilastr nebo římsa musí i v noci zůstat světlejší než stěna.
 * `uplightCap` ubírá světlým barvám tolik, že pořadí obrátí, proto tu odraz nad prahem jen roste pomaleji.
 */
const PLASTER = { knee: 0.3, slope: 0.2 };
const PLASTER_GLSL = `
float plasterCap(vec3 albedo) { float l = dot(albedo, vec3(0.2126, 0.7152, 0.0722)); return l > ${PLASTER.knee} ? (${PLASTER.knee} + ${PLASTER.slope} * (l - ${PLASTER.knee})) / l : 1.0; }`;
/** odražený jas povrchu se světlostí `l` (stejně jako PLASTER_GLSL; unit test) */
export const plasterGlow = (l: number): number => (l > PLASTER.knee ? PLASTER.knee + PLASTER.slope * (l - PLASTER.knee) : l);
/** jas svislé stěny v dané výšce proti patě (stejně jako UPLIGHT_GLSL; unit test) */
export const uplightFall = (rise: number): number => 0.36 + 0.86 * Math.exp(-Math.max(rise, 0) / 13) + 0.5 * THREE.MathUtils.smoothstep(rise, 24, 44);

/**
 * Pouliční lampy svítí na podrobné památky jen dole: svítidla jsou ve 4–8 m, nad nimi světlo rychle slábne (jako u domů
 * v lampLight.ts). Svislá stěna dostane méně než dlažba a světlá omítka ještě méně, aby zůstala pod prahem záře.
 */
export const LAMP_FALL_GLSL = `
float lampFall(float rise, vec3 albedo, float upward) {
  float up = max(rise - 4.0, 0.0) / 5.5;
  return exp(-up * up) * mix(0.62 * mix(1.0, uplightCap(albedo), 0.6), 1.0, smoothstep(0.3, 0.8, upward));
}`;
/** podíl světla lamp ve výšce nad patou (stejně jako LAMP_FALL_GLSL; unit test) */
export const lampFall = (rise: number): number => Math.exp(-((Math.max(rise - 4, 0) / 5.5) ** 2));

/**
 * Památky bez reflektorů: na fotografiích z let 2009–2016 svítí na Staronovou synagogu a Židovskou radnici jen pouliční
 * lampy, věž a střechy jsou tmavé, Letohrádek královny Anny slavnostní nasvícení nemá. Běžné modely světlo lamp nečtou, proto jim zůstává slabý díl u země (`streetGlow`).
 */
export const STREET_LIT = ['staronovaSynagogue', 'jewishTownHall', 'stationHall', 'belvedere'] as const;
/** podíl nasvícení stěny památky bez reflektorů ve výšce nad patou (stejně jako shader; unit test) */
export const streetGlow = (rise: number): number => 0.05 + 0.4 * Math.exp(-((Math.max(rise - 3, 0) / 5.5) ** 2));
/** východní štít Staronové synagogy (první v STREET_LIT) má jeden slabší reflektor od Pařížské (fotografie z roku 2019); směr = normála štítu ve světě */
export const GABLE_LIGHT = { x: 0.9975, z: -0.0707, level: 0.42 } as const;
export const GABLE_GLSL = `
float gableLight(vec3 wn, float rise) { return ${GABLE_LIGHT.level} * smoothstep(0.75, 0.95, dot(wn.xz, vec2(${GABLE_LIGHT.x}, ${GABLE_LIGHT.z}))) * (0.5 + 0.5 * exp(-max(rise, 0.0) / 13.0)); }`;
const STREET_GLSL = `${GABLE_GLSL}
float streetGlow(float rise) { float up = max(rise - 3.0, 0.0) / 5.5; return 0.05 + 0.4 * exp(-up * up); }`;

/** sytý nátěr kovu v šeru: oko barvu ztrácí, zbude tmavý kov s nádechem odstínu */
export const NIGHT_PAINT_GLSL = `
vec3 nightPaint(vec3 c, float night) { return mix(c, vec3(0.9, 1.0, 1.2) * dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.6, 0.75 * night); }`;
/**
 * Ultra: nasvícená památka je z dálky orientační bod. Zblízka zůstává jas beze změny (bílé průčelí se nepřepálí),
 * od 250 m ho přibývá, od 1 100 m je `1 + uFloodUltra` násobný. Závisí jen na vzdálenosti, takže úrovně detailu navazují.
 */
export const FAR_FLOOD_GLSL = `
float floodFar(float dist, float k) { return 1.0 + k * smoothstep(250.0, 1100.0, dist); }`;
/** zesílení z dálky v Ultra (mimo Ultra 0) */
export const FAR_FLOOD = 1;
/** Bílou omítku barví teplé reflektory a lampy víc, než by vyšlo po převodu jasu na obrazovku (jinak vychází do modra). */
export const WARM_PLASTER_GLSL = `
vec3 warmPlaster(vec3 albedo) { return mix(vec3(1.0), vec3(1.05, 0.86, 0.6), smoothstep(0.35, 0.7, dot(albedo, vec3(0.2126, 0.7152, 0.0722)))); }`;

/** areál Pražského hradu od Matyášovy brány po Černou věž, bez Arcibiskupského paláce */
export const CASTLE_AREA: FloodZone = { name: 'Pražský hrad', x: -1407, z: -392.4, angle: -0.22, hx: 296, hz: 131 };
/**
 * Hrad svítí do půlnoci (Novinky.cz 4. 9. 2022: „Do půlnoci svítí jen Pražský hrad.“); po ní až do dalšího soumraku ne.
 * Na Nový rok ho v simulaci necháváme svítit do 2:00, aby nezhasl během ohňostroje.
 */
export const castleLit = (hour: number, month: number, day: number): boolean => hour >= 12 || (month === 1 && day === 1 && hour < 2);

export const HACK_FLOOD_COLOR = new THREE.Color(0.47, 0.68, 1.0);

/** zóny jako uniformy: a = (střed x, střed z, cos, sin), b = (poloviční rozměry) */
export function zoneUniforms(zones: FloodZone[]): { a: THREE.Vector4[]; b: THREE.Vector2[] } {
  return {
    a: zones.map((z) => new THREE.Vector4(z.x, z.z, Math.cos(z.angle), Math.sin(z.angle))),
    b: zones.map((z) => new THREE.Vector2(z.hx, z.hz)),
  };
}

/** maska zóny v bodě (x, z): 1 uvnitř, k 0 do `soft` m za okrajem (stejně jako shader; unit test) */
export function zoneMask(zones: FloodZone[], x: number, z: number, soft = 3): number {
  let m = 0;
  for (const q of zones) {
    const c = Math.cos(q.angle), s = Math.sin(q.angle), dx = x - q.x, dz = z - q.z;
    const u = Math.max(Math.abs(dx * c + dz * s) - q.hx, 0), v = Math.max(Math.abs(-dx * s + dz * c) - q.hz, 0);
    m = Math.max(m, 1 - Math.min(1, Math.hypot(u, v) / soft));
  }
  return m;
}

/** Closest edge of a map-derived zone, suitable for a player-visible terminal target point. */
export function nearestFloodZonePoint(zone: FloodZone, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(zone.angle), s = Math.sin(zone.angle), dx = x - zone.x, dz = z - zone.z;
  let u = dx * c + dz * s, v = -dx * s + dz * c;
  const inside = Math.abs(u) <= zone.hx && Math.abs(v) <= zone.hz;
  u = Math.max(-zone.hx, Math.min(zone.hx, u)); v = Math.max(-zone.hz, Math.min(zone.hz, v));
  if (inside) {
    if (zone.hx - Math.abs(u) < zone.hz - Math.abs(v)) u = Math.sign(u || 1) * zone.hx;
    else v = Math.sign(v || 1) * zone.hz;
  }
  return { x: zone.x + u * c - v * s, z: zone.z + u * s + v * c };
}

// Kostel je vlastní model i na obzoru, takže svítí materiálem dávky památek. Původní OSM zóna
// podél společné severní zdi jinak přisvěcuje i sousednímu domu (zejména střechu).
const BUILDING_ZONES = FLOODLIT.filter((z) => z.name !== 'sv. Mikuláš (Staré Město)');
const eastPalace = BUILDING_ZONES.findIndex(z => z.name === 'Pražský hrad: Lobkowiczký palác');
const blackTower = BUILDING_ZONES.findIndex(z => z.name === 'Pražský hrad: Černá věž');
const zones = zoneUniforms(BUILDING_ZONES);
const inCastle = BUILDING_ZONES.map((q) => zoneMask([CASTLE_AREA], q.x, q.z) === 1);
const cathedral = FLOODLIT.find((q) => q.name === 'Katedrála sv. Víta')!;
const museum = FLOODLIT.find(q => q.name === 'Národní muzeum')!;
const tyn = FLOODLIT.find(q => q.name === 'Týnský chrám')!;
const glslZone = (q: FloodZone, grow = 0): string => `vec4(${[q.x, q.z, Math.cos(q.angle), Math.sin(q.angle)].map((v) => v.toFixed(4)).join(', ')}), vec2(${(q.hx + grow).toFixed(1)}, ${(q.hz + grow).toFixed(1)})`;
const FLOOD_ZONE_GLSL = `
// maska natočeného obdélníku (a = střed x, z, cos, sin; b = poloviční rozměry), měkký okraj 3 m (zoneMask)
float floodZone(vec2 p, vec4 a, vec2 b) {
  if (b.x <= 0.0) return 0.0;
  vec2 d = p - a.xy;
  vec2 o = max(abs(vec2(d.x * a.z + d.y * a.w, -d.x * a.w + d.y * a.z)) - b, 0.0);
  return 1.0 - min(1.0, length(o) / 3.0);
}`;
// V dálce splývají tmavá okna s omítkou a opar tlumí obrys Hradu. Zesílit jen
// příspěvek reflektorů, nikoli okna, lampy nebo denní barvu. Na mostě je věž
// už po několika stech metrech drobná. Oba modely používají stejný náběh.
// Donald Judge, 25. 12. 2022, Commons: File:25.12.22_Prague_60_(52587334022).jpg.
// Nad chladnějšími paláci je katedrála zlatá. Změna RGB má nulový jas podle Rec. 709.
const cathedralShift = new THREE.Color(0.16, (0.0722 * 0.24 - 0.2126 * 0.16) / 0.7152, -0.24);
const rgb = (c: THREE.Color) => `vec3(${c.toArray().map(v => v.toFixed(5)).join(', ')})`;
export const SKYLINE_VERTEX = `${FLOOD_ZONE_GLSL}
varying float vSkyline;
varying vec3 vFloodTint;
// Obrys horní lodi a křížení podle cathedralPlan.ts. Náběh z dálky zachovává nasvícení z nádvoří.
float cathedralNaveShade(vec3 p, float up, float dist) {
  if (dist <= 250.0 || p.y <= 88.7 || p.y >= 126.0) return 1.0;
  vec2 rel = p.xz - vec2(${FRAME.x.toFixed(1)}, ${FRAME.z.toFixed(1)});
  vec2 axis = vec2(${Math.cos(FRAME.a).toFixed(7)}, ${Math.sin(FRAME.a).toFixed(7)});
  vec2 uv = vec2(dot(rel, axis), dot(rel, vec2(-axis.y, axis.x)));
  bool nave = uv.x > -39.2 && uv.x < 72.1 && uv.y > -19.8 && uv.y < -7.0;
  bool crossWing = uv.x > 15.5 && uv.x < 27.8 && uv.y > -35.9 && uv.y < 13.0;
  if (!nave && !crossWing) return 1.0;
  // Lucerna má svislý plášť o poloměru 2,5 m už od výšky 118 m. Šikmá
  // střecha pod ní do stejného půdorysu zasahuje a dál potřebuje útlum.
  if (p.y > 117.9 && abs(up) < 0.16 && distance(uv, vec2(21.5, -13.0)) < 2.75) return 1.0;
  float distant = smoothstep(250.0, 750.0, dist) * smoothstep(88.7, 97.0, p.y);
  float roof = smoothstep(0.16, 0.30, up) * smoothstep(108.8, 110.6, p.y);
  return mix(1.0, mix(0.65, 0.23, roof), distant);
}
float skylineGain(vec2 p, float dist) {
  vFloodTint = ${rgb(FLOOD_COLOR)};
  if (dist <= 100.0) return 1.0;
  float tower = floodZone(p, ${glslZone(siteZone('lesserBridge')!, 1)});
  float castle = floodZone(p, ${glslZone(CASTLE_AREA)});
  if (castle > 0.0 && dist > 250.0) {
    vFloodTint += ${rgb(cathedralShift)} * floodZone(p, ${glslZone(cathedral, 4)}) * smoothstep(250.0, 1700.0, dist);
  }
  return 1.0 + tower * 2.4 * smoothstep(100.0, 360.0, dist)
    + castle * (1.1 * smoothstep(250.0, 950.0, dist) + 4.0 * smoothstep(950.0, 1950.0, dist));
}`;
/** Kolik reflektorů svítí v bodě (x, z): po půlnoci (`off` = 1) zhasne jen areál Hradu, ostatní památky svítí dál. */
export const CASTLE_OFF_GLSL = `${FLOOD_ZONE_GLSL}
float castleOn(vec2 p, float off) { return 1.0 - off * floodZone(p, ${glslZone(CASTLE_AREA)}); }`;
/**
 * sdílené uniformy: noc 0–1 (Game podle oblohy), zóny a zóna ztlumení modelů památek (sochy na Karlově mostě mají
 * jen slabý díl reflektorů a teplé světlo luceren ze strany a zespodu; nastaví Landmarks, nulová velikost = bez ztlumení)
 */
export const floodUniforms = {
  uFloodNight: { value: 0 },
  uFloodA: { value: zones.a },
  uFloodB: { value: zones.b },
  /** Ultra: zesílení z dálky a 1 = Hrad po půlnoci zhasl (jinak obojí 0) */
  uFloodUltra: { value: new THREE.Vector2(0, 0) },
  uFloodDimA: { value: new THREE.Vector4(0, 0, 1, 0) },
  uFloodDimB: { value: new THREE.Vector2(0, 0) },
  /** památky, na které reflektory nesvítí (setStreetLit) */
  uFloodStreetA: { value: STREET_LIT.map(() => new THREE.Vector4(0, 0, 1, 0)) },
  uFloodStreetB: { value: STREET_LIT.map(() => new THREE.Vector2(0, 0)) },
  /** One local, temporary colour change; only the night shader variant reads these values. */
  uFloodHackA: { value: new THREE.Vector4(0, 0, 1, 0) },
  uFloodHackB: { value: new THREE.Vector2(0, 0) },
  uFloodHackColor: { value: HACK_FLOOD_COLOR.clone() },
  uFloodHackOn: { value: 0 },
};

/**
 * Reflektory za modré hodiny (blue 0–1): proti ještě světlé obloze nesmí průčelí svítit naplno jako v noci, jinak se
 * na ně obraz přizpůsobí a zem i lidé pod nimi zčernají.
 */
export const floodAtDusk = (blue: number): number => 1 - 0.55 * Math.min(1, Math.max(0, blue));
/** Kolik světla vrátí nasvícená průčelí na zem a na lidi u nich (do 30 m od zóny, jen za modré hodiny). */
export function floodFill(x: number, z: number, blue: number, out: THREE.Color): THREE.Color {
  const k = blue > 0 ? 0.3 * blue * floodUniforms.uFloodNight.value * zoneMask(BUILDING_ZONES, x, z, 30) : 0;
  return out.copy(FLOOD_COLOR).multiplyScalar(k);
}

/** Reflektory pro jeden snímek Ultra; vrácená funkce je vrátí. Nízká až vysoká kvalita zůstává beze změny. */
export function ultraFlood(hour: number, month: number, day: number, blue = 0): () => void {
  const night = floodUniforms.uFloodNight.value;
  floodUniforms.uFloodNight.value = night * floodAtDusk(blue);
  const off = !castleLit(hour, month, day), half = floodUniforms.uFloodB.value;
  floodUniforms.uFloodUltra.value.set(FAR_FLOOD, off ? 1 : 0);
  if (off) inCastle.forEach((c, i) => { if (c) half[i].x = 0; });
  return () => {
    floodUniforms.uFloodNight.value = night;
    floodUniforms.uFloodUltra.value.set(0, 0);
    if (off) inCastle.forEach((c, i) => { if (c) half[i].x = BUILDING_ZONES[i].hx; });
  };
}

let floodHackEffect: { startedAt: number; until: number } | null = null;

/** Change one real map-derived floodlight zone in the fictional sports-mode simulation. */
export function setFloodlightColorEffect(zone: FloodZone, now: number, duration: number): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(duration) || duration <= 0 || (floodHackEffect && floodHackEffect.until > now)) return false;
  floodUniforms.uFloodHackA.value.set(zone.x, zone.z, Math.cos(zone.angle), Math.sin(zone.angle));
  floodUniforms.uFloodHackB.value.set(zone.hx, zone.hz);
  floodUniforms.uFloodHackColor.value.copy(HACK_FLOOD_COLOR);
  floodHackEffect = { startedAt: now, until: now + duration };
  floodUniforms.uFloodHackOn.value = 0;
  return true;
}

export function floodlightEffectRemaining(now: number): number { return floodHackEffect ? Math.max(0, floodHackEffect.until - now) : 0; }

/** Restore the base warm-white floodlights after the temporary effect, including when the phone is closed. */
export function updateFloodlightEffect(now: number): void {
  if (!floodHackEffect) return;
  const { startedAt, until } = floodHackEffect;
  if (until <= now) { floodHackEffect = null; floodUniforms.uFloodHackOn.value = 0; return; }
  const fade = 2.4;
  const rise = Math.max(0, Math.min(1, (now - startedAt) / fade));
  const fall = Math.max(0, Math.min(1, (until - now) / fade));
  floodUniforms.uFloodHackOn.value = Math.min(rise, fall);
}

/** zóna ztlumení modelů památek (viz floodUniforms) */
export function setDimZone(z: FloodZone): void {
  floodUniforms.uFloodDimA.value.set(z.x, z.z, Math.cos(z.angle), Math.sin(z.angle));
  floodUniforms.uFloodDimB.value.set(z.hx, z.hz);
}

/** půdorysy památek bez reflektorů (STREET_LIT); chybějící zóna nic netlumí */
export function setStreetLit(list: Omit<FloodZone, 'name'>[]): void {
  STREET_LIT.forEach((_, i) => {
    const z = list[i];
    floodUniforms.uFloodStreetA.value[i].set(z?.x ?? 0, z?.z ?? 0, Math.cos(z?.angle ?? 0), Math.sin(z?.angle ?? 0));
    floodUniforms.uFloodStreetB.value[i].set(z?.hx ?? 0, z?.hz ?? 0);
  });
}

/** podíl jasu modelů památek v zóně ztlumení */
export const DIM_LEVEL = 0.12;

/**
 * Sochy na Karlově mostě: lucerny ve 4,35 m svítí ze strany a zespodu, vršky hlav zůstanou tmavé proti obloze.
 * `n` = světová normála, `toward` = směr k nejbližší lucerně z gradientu mapy lamp (nemusí být jednotkový).
 */
export const STATUE_LAMP = { side: 0.34, under: 0.48, crown: 0.58, gain: 2.4, floor: 0.2 } as const;
export const STATUE_LAMP_GLSL = `
float statueLamp(vec3 n, vec2 toward) {
  float side = ${STATUE_LAMP.side.toFixed(2)} + ${(1 - STATUE_LAMP.side).toFixed(2)} * max(dot(normalize(n.xz + 1e-4), toward), 0.0);
  float under = ${STATUE_LAMP.under.toFixed(2)} + ${(1 - STATUE_LAMP.under).toFixed(2)} * max(-n.y, 0.0);
  float crown = 1.0 - ${STATUE_LAMP.crown.toFixed(2)} * smoothstep(0.2, 0.9, n.y);
  return side * under * crown;
}
// zčernalý pískovec má albedo kolem 0,05; bez spodní meze by lucerna objem ani tvář neukázala
vec3 statueLampGlow(vec3 albedo, vec3 n, vec2 p) {
  vec3 lampC = lampAt(p);
  float lampL = dot(lampC, vec3(0.4));
  vec2 lampG = vec2(dot(lampAt(p + vec2(1.5, 0.0)), vec3(0.4)) - lampL, dot(lampAt(p + vec2(0.0, 1.5)), vec3(0.4)) - lampL);
  vec2 toward = length(lampG) > 1e-4 ? normalize(lampG) : vec2(0.0);
  vec3 stone = max(albedo, vec3(${STATUE_LAMP.floor.toFixed(2)}, ${(STATUE_LAMP.floor * 0.82).toFixed(2)}, ${(STATUE_LAMP.floor * 0.62).toFixed(2)}));
  return stone * lampC * (statueLamp(normalize(n), toward) * ${STATUE_LAMP.gain.toFixed(2)});
}`;
/** podíl světla lucerny na ploše sochy (stejně jako STATUE_LAMP_GLSL; unit test) */
export function statueLampGain(n: { x: number; y: number; z: number }, toward: { x: number; z: number }): number {
  const len = Math.hypot(n.x, n.z) || 1e-4, tlen = Math.hypot(toward.x, toward.z);
  const side = STATUE_LAMP.side + (1 - STATUE_LAMP.side) * Math.max(tlen > 1e-4 ? (n.x * toward.x + n.z * toward.z) / (len * tlen) : 0, 0);
  const under = STATUE_LAMP.under + (1 - STATUE_LAMP.under) * Math.max(-n.y, 0);
  const t = Math.min(1, Math.max(0, (n.y - 0.2) / 0.7)), crown = 1 - STATUE_LAMP.crown * (t * t * (3 - 2 * t));
  return side * under * crown;
}

export type FloodMode =
  /** budovy LOD0: zóny, slábne s výškou nad terénem (aFac.y) */
  | 'buildings'
  /** bloky LOD1: zóny */
  | 'blocks'
  /** vlastní modely památek: vše nasvícené */
  | 'landmarks';

/**
 * Doplní materiál o nasvícení (řetězí existující onBeforeCompile; volat před první kompilací). `strength` násobí jas
 * (stánky vánočního trhu jen slabě svítí vlastními světly).
 */
export function applyFloodlight(mat: THREE.MeshStandardMaterial, mode: FloodMode, strength = 1): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey();
  const n = BUILDING_ZONES.length;
  const theatre = mode === 'landmarks' && strength === 1;
  if (theatre) withNightVariant(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, floodUniforms);
    if (theatre) Object.assign(sh.uniforms, bridgeLampUniforms);
    if (theatre) {
      const fill = nightOnly('varying vec2 vFloodFill;');
      sh.vertexShader = fill + sh.vertexShader;
      sh.fragmentShader = fill + sh.fragmentShader;
    }
    const zoned = mode !== 'landmarks' && n > 0;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + nightOnly(`varying float vFlood; varying vec3 vFloodN; varying float vFloodHack;${theatre ? ` varying float vFloodY; varying float vFloodStreet; varying float vFloodGable; varying vec2 vFloodP; varying float vFloodDim; uniform vec4 uFloodStreetA[${STREET_LIT.length}]; uniform vec2 uFloodStreetB[${STREET_LIT.length}];` : ''}${zoned ? `
uniform vec4 uFloodA[${n}]; uniform vec2 uFloodB[${n}];` : `
uniform vec4 uFloodDimA; uniform vec2 uFloodDimB; uniform vec2 uFloodUltra;`}
uniform vec4 uFloodHackA; uniform vec2 uFloodHackB; uniform float uFloodHackOn;${SKYLINE_VERTEX}`))
      .replace('#include <project_vertex>', '#include <project_vertex>' + nightOnly(`{
  vFloodN = objectNormal;${theatre ? ' vFloodY = transformed.y; vFloodP = vec2(0.0); vFloodDim = 0.0;' : ''}
  vec4 fw = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
  fw = batchingMatrix * fw;
  #endif
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  fw = modelMatrix * fw;
  vSkyline = skylineGain(fw.xz, length(mvPosition.xyz));${zoned ? `
  vSkyline *= cathedralNaveShade(fw.xyz, objectNormal.y, length(mvPosition.xyz));
  float m = 0.0;
  // Na východě Hradu míří světlo pod římsu. Stínit jen příspěvek těchto dvou
  // zón před maximem, aby se ani v překryvu nezměnil jas okolních střech.
  float belowCornice = 1.0 - 0.96 * smoothstep(0.1, 0.4, vFloodN.y);
  for (int i = 0; i < ${n}; i++) {
    float zone = floodZone(fw.xz, uFloodA[i], uFloodB[i]);
    if (i == ${eastPalace} || i == ${blackTower}) zone *= belowCornice;
    m = max(m, zone);
  }
  vFlood = m;` : `
  vFlood = 1.0 - ${(1 - DIM_LEVEL).toFixed(3)} * floodZone(fw.xz, uFloodDimA, uFloodDimB);${theatre ? `
  vFloodP = fw.xz; vFloodDim = floodZone(fw.xz, uFloodDimA, uFloodDimB);` : ''}${theatre ? `
  // Ultra: na věže katedrály svítí i reflektory ze střech, vršky proto nehasnou; po půlnoci Hrad zhasne
  if (uFloodUltra.x > 0.0) vFlood *= (1.0 + 0.35 * smoothstep(8.0, 40.0, transformed.y) * floodZone(fw.xz, ${glslZone(cathedral, 4)})) * (1.0 - uFloodUltra.y * floodZone(fw.xz, ${glslZone(CASTLE_AREA)}));` : ''}`}
  vFloodHack = uFloodHackOn * floodZone(fw.xz, uFloodHackA, uFloodHackB);${theatre ? `
  // Běžné modely mají vrcholy ve světových souřadnicích. Odražené světlo na báně a bronz
  // dopadá i tam, kam přímý kužel zdola kvůli sklonu povrchu nedosáhne.
  vFloodFill = vec2(0.0);
  #ifdef USE_COLOR
  if (uFloodUltra.x == 0.0) {
    if (floodZone(fw.xz, ${glslZone(tyn, 3)}) > 0.0) {
      // Týn: zvýraznit štít a ochozy, štíhlé břidlicové helmice ponechat tmavší než kámen.
      float spire = smoothstep(56.0, 62.0, fw.y);
      vFlood *= 1.0 + 0.32 * smoothstep(26.0, 45.0, fw.y) + 0.65 * spire;
      vFloodFill.x = 0.16 * spire;
    } else if (floodZone(fw.xz, ${glslZone(museum, 2)}) > 0.0) {
      // Muzeum: výška od paty modelu. Skleněná báň začíná nad římsou tamburu.
      vFloodY = fw.y - 29.41;
      float dome = smoothstep(45.5, 47.4, vFloodY);
      vFlood *= 1.0 + 0.20 * smoothstep(16.0, 29.0, vFloodY);
      vFloodFill.x = 0.08 * smoothstep(32.0, 35.0, vFloodY) + 0.46 * dome;
    } else if (distance(fw.xz, vec2(603.03, 858.83)) < 7.0) {
      // Sv. Václav: patinovaný bronz má proti hnědé žule více zelené než červené.
      if (color.g > color.r) {
        vFlood *= 0.825;
        vFloodFill = vec2(0.42, 1.0); // odražené světlo a příměs teplejšího reflektoru
      } else vFlood *= 0.78;
    }
  }
  #endif
  vFloodStreet = 0.0; vFloodGable = floodZone(fw.xz, uFloodStreetA[0], uFloodStreetB[0]);
  for (int i = 0; i < ${STREET_LIT.length}; i++) vFloodStreet = max(vFloodStreet, floodZone(fw.xz, uFloodStreetA[i], uFloodStreetB[i]));
  #ifdef USE_COLOR
  ${THEATRE_NIGHT_GLSL}
  #endif` : ''}
}`));
    if (theatre) sh.vertexShader = sh.vertexShader.replace(
      '#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.rgb *= mix(vec3(1.0), vec3(-1.0), lessThan(color.rgb, vec3(0.0)));\n#endif',
    );
    // výška nad terénem: aFac.y u stěn budov LOD0 (vFac z shaderu oken), jinak bez útlumu
    // bloky LOD1 mají místo kresby fasády aspoň tmavá okna (lodWin z materiálu bloků)
    // holé kvádry Hradu (komíny, vikýře) nesou výšku v aFac.x, jinak by svítily víc než průčelí pod nimi
    const height = `(vFac.x > ${(BARE_WALL - 1).toFixed(1)} && abs(vFac.y + 1.0) < 0.001 && vFac.z < 0.25 ? vFac.x - ${BARE_WALL.toFixed(1)} : max(vFac.y, 0.0))`;
    const fade = mode === 'buildings' ? `mix(0.58, 0.26, smoothstep(0.0, 28.0, ${height}))` : mode === 'blocks' ? '(0.27 * (1.0 - 0.65 * lodWin))' : '0.5';
    const warmHack = 'mix(vFloodTint, uFloodHackColor, vFloodHack)';
    // jen Ultra: jinde je uFloodUltra nulové a barva zůstává
    const plaster = '* mix(vec3(1.0), warmPlaster(diffuseColor.rgb), step(0.001, uFloodUltra.x))';
    const tint = theatre ? `(vFlood < 0.0 ? vec3(0.36, 0.82, 1.0) : ${warmHack})` : warmHack;
    const key = (hex: string) => { const b = new THREE.Color(hex); return `vec3(${b.r.toFixed(5)}, ${b.g.toFixed(5)}, ${b.b.toFixed(5)})`; }, fenceBlue = key(FENCE_BLUE);
    // Obdélník paláce sahá i přes bránu, obdélník věže přes začátek předhradby.
    // Oříznout až v bodě stěny: na společných rozích by interpolace po vrcholech zhasla i líc věže.
    const east = zoned ? `
  float buildingFlood = vFlood;
  vec2 pos = ${mode === 'buildings' ? 'vFireWorldXZ' : 'vLodP.xz'};
  if (vFlood > 0.0 && abs(pos.x + 1160.0) < 30.0 && abs(pos.y + 485.0) < 30.0) {
    vec2 delta = pos - vec2(${FRAME.x.toFixed(1)}, ${FRAME.z.toFixed(1)});
    vec2 axis = vec2(${Math.cos(FRAME.a).toFixed(7)}, ${Math.sin(FRAME.a).toFixed(7)});
    float u = dot(delta, axis), v = dot(delta, vec2(-axis.y, axis.x));
    // Severní líc věže a šikmý líc paláce u brány (TOWER_RING a LOB_SOUTH).
    bool forewall = u > 352.0 && u < 369.0 && v < -9.9 + (u - 356.3) * (2.1 / 11.6) - 0.01;
    // Ohrada se napojuje na východní líc věže už v (366, 2.9).
    bool gate = ${mode === 'buildings' ? 'vHackWorld.y' : 'vLodP.y'} <= 60.8 && u > 364.9 && v > 2.85 && (v > 3.5 || u > 365.9 + (3.5 - v) * (2.0 / 11.3) - 0.01) && v < 7.7 + (u - 363.7) * (8.1 / 13.2) - 0.01;
    if (forewall || gate) buildingFlood = 0.0;
  }` : '';
    const gain = theatre ? 'abs(vFlood)' : zoned ? 'buildingFlood' : 'vFlood';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>' + nightOnly('varying float vSkyline; varying vec3 vFloodTint; uniform float uFloodNight; uniform vec2 uFloodUltra; uniform vec3 uFloodHackColor; varying float vFlood; varying vec3 vFloodN; varying float vFloodHack;' + FAR_FLOOD_GLSL + WARM_PLASTER_GLSL + (theatre ? NIGHT_PAINT_GLSL + ` varying float vFloodY; varying float vFloodStreet; varying float vFloodGable; varying vec2 vFloodP; varying float vFloodDim;${UPLIGHT_GLSL}${PLASTER_GLSL}${STREET_GLSL}\n${lampFragmentGlsl()}\n${STATUE_LAMP_GLSL}` : '')))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly(theatre ? `{
  // z dálky sílí jen reflektory, ne pouliční lampy u památek bez nasvícení
  float far = vSkyline * floodFar(length(vViewPosition), uFloodUltra.x);
  // modrá mříž Maiselovy synagogy stojí před průčelím, reflektory na ni nemíří a barva v šeru zešedne
  float coat = 1.0;
  #ifdef USE_COLOR
  if (all(lessThan(abs(vColor.rgb - ${fenceBlue}), vec3(0.0006)))) { coat = 0.25; diffuseColor.rgb = nightPaint(diffuseColor.rgb, uFloodNight); }
  // sklo luceren na téže mříži
  if (all(lessThan(abs(vColor.rgb - ${key(FENCE_GLASS)}), vec3(0.0006)))) { coat = 0.0; totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * (1.5 * uFloodNight); }
  // rozsvícené výlohy a vchod, sály v patře a koule u vchodu (nightGlass.ts)
  if (all(lessThan(abs(vColor.rgb - ${key(LIT_SHOP)}), vec3(0.0006)))) { coat = 0.0; totalEmissiveRadiance += vec3(1.0, 0.58, 0.22) * (0.42 * uFloodNight); }
  if (all(lessThan(abs(vColor.rgb - ${key(LIT_HALL)}), vec3(0.0006)))) { coat = 0.0; totalEmissiveRadiance += vec3(1.0, 0.54, 0.2) * (0.24 * uFloodNight); }
  if (all(lessThan(abs(vColor.rgb - ${key(LIT_GLOBE)}), vec3(0.0006)))) { coat = 0.0; totalEmissiveRadiance += vec3(1.0, 0.85, 0.6) * (0.9 * uFloodNight); }
  #endif
  vec3 floodTint = ${tint} * mix(vec3(1.0), vec3(1.18, 0.96, 0.85), vFloodFill.y);
  totalEmissiveRadiance += diffuseColor.rgb * floodTint ${plaster} * (${gain} * uFloodNight * coat * plasterCap(diffuseColor.rgb) * (uplight(normalize(vFloodN), vFloodY) * mix(far, streetGlow(vFloodY), vFloodStreet)
    + vFloodFill.x + vFloodGable * gableLight(normalize((vec4(normal, 0.0) * viewMatrix).xyz), vFloodY) * far));
  // sochy v zóně ztlumení: lucerny ze strany a zespodu, bez vlastních reflektorů a bez dalšího draw callu
  if (vFloodDim > 0.001 && uLampK.x + uLampK.y > 0.001) {
    totalEmissiveRadiance += statueLampGlow(diffuseColor.rgb, vFloodN, vFloodP) * (vFloodDim * uFloodNight);
  }
}` : `{${east}
  // stěny a strmé plochy (věže, jehlany) plně, ploché střechy slabě (reflektory míří na fasády), spodní plochy
  // (podhledy, římsy) středně; domy a paláce mají střechy kolem 45°, jejich krytina zůstává ve stínu římsy
  float face = 1.0 - 0.7 * smoothstep(${mode === 'buildings' || mode === 'blocks' ? '0.35, 0.7' : '0.6, 0.9'}, vFloodN.y) - 0.4 * smoothstep(0.5, 0.9, -vFloodN.y);
  // reflektory stojí po stranách: sousední stěny téže budovy nejsou stejně jasné, hrany a pilíře mají kresbu
  face *= 0.7 + 0.3 * abs(dot(normalize(vFloodN.xz + 1e-4), vec2(0.82, 0.57)));
${zoned ? '  // tmavší kámen (Národní divadlo) svítí silnější reflektory, bílá omítka Hradu se nepřepálí\n  face *= clamp(2.3 - 2.0 * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.85, 1.9);\n' : ''}${mode === 'buildings' ? `  // do průchodů reflektory nesvítí, mají vlastní svítidla\n  if ${passageGLSL(PASSAGE_PLASTER)} face = 0.0;\n` : ''}${mode === 'buildings' ? '  // rozsvícené okno je i na nasvícené fasádě jasnější a teplejší než omítka kolem\n  lit *= 1.0 - 0.3 * buildingFlood; litCol.gb *= 1.0 - vec2(0.2, 0.4) * buildingFlood;\n' : ''}  totalEmissiveRadiance += diffuseColor.rgb * ${tint} ${plaster} * (${gain} * uFloodNight * face * ${fade} * ${strength.toFixed(3)} * vSkyline * floodFar(length(vViewPosition), uFloodUltra.x));
}`));
  };
  mat.customProgramCacheKey = () => `${prevKey}|flood:${mode}:${strength}:${n}`;
}
