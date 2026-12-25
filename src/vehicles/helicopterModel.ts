// Vyhlídkový vrtulník: sestaví trup, rotory, světla a pilota. V Ultra má lak a sklo podrobných aut s odrazem oblohy,
// v ostatních úrovních úsporný model s barvami vrcholů. Stahuje se až s prvním letem (HelicopterTour.ts).
import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import { BONE, type RideRig } from '../player/avatarPose';
import { GLOW_BLENDING } from '../render/displaySpace';
import { lightInFogGLSL } from '../world/fogLight';
import { applyLampLight } from '../world/lampLight';
import { ColorGeo, vcMesh } from './colorGeo';
import { carBodyMaterial, carGlassUltra, carLook } from './ultra/carMaterials';
import { COLLECTIVE, CYCLIC, HELI_FLOOR, HELI_LAMPS, HELI_SEAT, helicopterShell, MAIN_ROTOR, PEDALS, TAIL_ROTOR, type V3 } from './ultra/helicopterShell';
import { INNER, MAT } from './ultra/parts';

export { HELI_SEAT } from './ultra/helicopterShell';

/** od této tmy (0–1) svítí poziční světla, přístroje a přistávací světlomet */
export const HELI_DUSK = 0.08;
const PAINT = '#123a6b';

/** barvy dílů pro ostatní úrovně; co chybí, je tmavý plast */
const FLAT: Partial<Record<keyof typeof MAT, string>> = {
  PAINT: '#24528a', LAK_WHITE: '#e4e4e0', LAK_RED: '#b8241c', LAK_GREY: '#83888c', LAK_DARK: '#33373b', STEEL: '#8f979b', CHROME: '#c3c8cb', POLE: '#d8a520', LINER: '#a89d88',
  LEATHER: '#3a3633', FLOOR: '#4a4d50', RUBBER: '#1b1c1e', GAP: '#0c0d0e', TRIM_SOFT: '#5a5c60', TRIM_DARK: '#34363a', DASH: '#2c2e31', SIGNAL_RED: '#d0241a', SIGNAL_GREEN: '#128a4a', REFLECTOR: '#b01812', HEAD: '#dfe3e6',
};
function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const id = g.getAttribute('aMat'), c = new Float32Array(id.count * 3), names = new Map(Object.entries(MAT).map(([k, v]) => [v as number, k as keyof typeof MAT])), color = new THREE.Color();
  for (let i = 0; i < id.count; i++) color.set(FLAT[names.get(id.getX(i) % INNER)!] ?? '#2a2c2f').toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  for (const k of ['aMat', 'aLamp', 'aWindow', 'uv']) g.deleteAttribute(k);
  return g;
}

/** barvy vrcholů i pro vnitřek kabiny: rub laku je šedé čalounění, konce trubek nejsou průhledné */
function plainMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide });
  m.name = 'helicopter-plain';
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.07, 0.068, 0.064);'); };
  m.customProgramCacheKey = () => 'helicopter-plain';
  applyLampLight(m, 'object');
  return m;
}

/**
 * Rozmazané rotory za letu, hlavní i vyrovnávací v jedné síti: šedý opar, dvě měkké stopy listů a světlejší kruh od jejich
 * konců. `aSpin` = poloha v kotouči vůči poloměru a který rotor to je. Kotouč se tahem listů zvedá do mělkého kužele.
 */
function discGeometry(around: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], spin: number[] = [], idx: number[] = [], rows = [0.075, 0.3, 0.7, 0.9, 1];
  for (const k of [0, 1]) {
    const { at, r } = k ? TAIL_ROTOR : MAIN_ROTOR, base = pos.length / 3;
    for (const q of rows) for (let i = 0; i <= around; i++) {
      const a = i / around * Math.PI * 2, c = Math.cos(a) * q, s = Math.sin(a) * q;
      pos.push(...(k ? [at[0], at[1] + c * r, at[2] + s * r] : [at[0] + c * r, at[1] + 0.17 * q * q, at[2] + s * r]));
      nor.push(k, 1 - k, 0); spin.push(c, s, k);
    }
    for (let j = 1; j < rows.length; j++) for (let i = 0; i < around; i++) { const a = base + (j - 1) * (around + 1) + i, b = a + around + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aSpin', new THREE.Float32BufferAttribute(spin, 3)); g.setIndex(idx);
  return g;
}
/** `fine` = Ultra: silnější světlo by šedou zjasnilo na úroveň oblohy, proto je tam tmavší a list je u náboje zřetelný */
function discMaterial(turn: { value: THREE.Vector2 }, fine: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, transparent: true, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true });
  m.name = 'helicopter-disc';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTurn = turn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSpin; varying vec3 vSpin;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSpin = aSpin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uTurn; varying vec3 vSpin;').replace('#include <color_fragment>', `
  {
    float r = length(vSpin.xy), a = vSpin.z > 0.5 ? uTurn.y : uTurn.x, along = abs(dot(vSpin.xy / max(r, 0.01), vec2(cos(a), sin(a))));
    // stopa listu se dozadu vytrácí jako na snímku s delší závěrkou; u hlavního rotoru je užší
    float streak = pow(along, vSpin.z > 0.5 ? 10.0 : 26.0), tip = smoothstep(0.955, 0.97, r) * (1.0 - smoothstep(0.985, 1.0, r));
    // hlavní rotor v Ultra: list se skutečnou šířkou, který vychází z náboje a ke konci se ztrácí v oparu
    float blade = vSpin.z > 0.5 ? 0.0 : 1.0 - smoothstep(0.012, 0.034, abs(vSpin.x * sin(a) - vSpin.y * cos(a))), root = blade * (1.0 - smoothstep(0.16, 0.42, r));
    diffuseColor.rgb = mix(vec3(${fine ? 'mix(0.05, 0.012, max(root, blade * 0.5))' : '0.12'}), vSpin.z > 0.5 ? vec3(0.5) : vec3(0.55, 0.42, 0.16), tip * 0.25);
    // z boku se díváme skrz delší dráhu listů, kotouč je hustší
    float edge = clamp(0.4 / max(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.05), 1.0, 1.7);
    // stopa ke konci listu řídne. Krytí musí zůstat pod 1: cíl Ultra ho neořízne a obloha za listem by šla do záporných barev
    diffuseColor.a = min(edge * ((${fine ? 'vSpin.z < 0.5 ? 0.06 + 0.1 * smoothstep(0.1, 0.6, r) + 0.16 * streak * (1.0 - 0.5 * r) + 0.3 * blade * (1.0 - 0.6 * r) + 0.3 * root : ' : ''}0.12 + 0.36 * streak * (1.1 - 0.65 * r)) + 0.02 * tip), ${fine ? '0.46' : '0.42'}) * smoothstep(${fine ? '0.07, 0.085' : '0.075, 0.13'}, r) * (1.0 - smoothstep(0.985, 1.0, r));
  }`);
  };
  m.customProgramCacheKey = () => `helicopter-disc${fine ? '|ultra' : ''}`;
  applyLampLight(m, 'object');
  return m;
}

/** `arc` = výseč vodorovně (rad od přídě, + vlevo), ve které je světlo vidět naplno; `kind` 0 = poziční, 1 = maják, 2 = světlomet */
interface Lamp { at: V3; color: V3; size: number; kind: 0 | 1 | 2; arc?: readonly [number, number] }
const SIDE = 110 / 180 * Math.PI, [SX, SY, SZ] = HELI_LAMPS.side, [LX, LY, LZ] = HELI_LAMPS.landing;
export const HELI_LIGHTS: readonly Lamp[] = [
  { at: [SX, SY, SZ], color: [1, 0.04, 0.03], size: 0.3, kind: 0, arc: [0, SIDE] }, { at: [-SX, SY, SZ], color: [0.04, 1, 0.3], size: 0.3, kind: 0, arc: [-SIDE, 0] },
  { at: HELI_LAMPS.tail, color: [1, 0.95, 0.85], size: 0.26, kind: 0, arc: [SIDE, 2 * Math.PI - SIDE] }, { at: HELI_LAMPS.beacon, color: [1, 0.05, 0.03], size: 0.6, kind: 1 },
  { at: [LX, LY, LZ], color: [1, 0.95, 0.82], size: 0.75, kind: 2, arc: [-1.1, 1.1] }, { at: [-LX, LY, LZ], color: [1, 0.95, 0.82], size: 0.75, kind: 2, arc: [-1.1, 1.1] },
];
/** rudý maják: měkký pulz zhruba 55krát za minutu */
export function beaconPulse(time: number): number { const t = time % 1.1, s = THREE.MathUtils.smoothstep; return s(t, 0, 0.07) * (1 - s(t, 0.12, 0.36)); }

/** Záře svítilen: z dálky by samy byly menší než bod obrazu, proto obdélníky otočené ke kameře v jednom volání. */
function glowMesh(on: { value: THREE.Vector3 }): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const pos: number[] = [], at: number[] = [], col: number[] = [], look: number[] = [], idx: number[] = [];
  HELI_LIGHTS.forEach((l, i) => {
    const [a, b] = l.arc ?? [0, 2 * Math.PI];
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, l.size); at.push(...l.at); col.push(...l.color); look.push((a + b) / 2, (b - a) / 2, l.kind); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 3));
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.4, -2), 7);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uOn: on, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, fog: true, transparent: true, depthWrite: false, ...GLOW_BLENDING,
    vertexShader: `
attribute vec3 aAt; attribute vec3 aCol; attribute vec3 aLook;
uniform vec3 uOn;
varying vec2 vUv; varying vec3 vCol; varying float vDepth;
void main() {
  vec3 c = (modelMatrix * vec4(aAt, 1.0)).xyz, to = cameraPosition - c;
  float d = length(to);
  // vodorovný směr ke kameře v osách vrtulníku
  float off = atan(dot(to, modelMatrix[0].xyz), dot(to, modelMatrix[2].xyz)) - aLook.x;
  off = abs(off - 6.2831853 * floor(off / 6.2831853 + 0.5));
  float seen = aLook.y > 3.1 ? 1.0 : mix(aLook.z > 1.5 ? 0.0 : 0.25, 1.0, 1.0 - smoothstep(aLook.y - 0.2, aLook.y + 0.1, off));
  float power = seen * (aLook.z < 0.5 ? uOn.x : aLook.z < 1.5 ? uOn.y : uOn.z);
  float size = power > 0.001 ? max(position.z, d * 0.012) : 0.0;
  vec3 cx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), cy = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec4 mv = viewMatrix * vec4(c + (cx * position.x + cy * position.y) * size + to / max(d, 0.1) * min(0.15, d * 0.3), 1.0);
  vUv = position.xy; vCol = aCol * power; vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `
uniform float fogNear; uniform float fogFar;
varying vec2 vUv; varying vec3 vCol; varying float vDepth;
void main() {
  float d2 = dot(vUv, vUv), core = exp(-d2 * 70.0), a = (exp(-d2 * 9.0) * 0.4 + core * 1.4) * (1.0 - smoothstep(0.7, 1.0, d2));
  a *= ${lightInFogGLSL('vDepth', 0.15)};
  float peak = max(vCol.r, max(vCol.g, vCol.b));
  if (a * peak < 0.002) discard;
  gl_FragColor = vec4((vCol + core * 0.35 * peak) * a, 1.0);
  #include <display_color>
}`,
  }));
  m.name = 'helicopter-lights'; m.renderOrder = 3;
  return m;
}

/** palubní budíky: rychlost (km/h), výška (m) a otáčky rotoru (%), dole číslem; `uAlt` = výška nad Vltavou */
const DIALS = `
uniform float uAlt;
vec3 heliGauge(vec2 p) {
  vec2 q = (p - 0.5) * vec2(3.0, 1.0), dx = dFdx(p), dy = dFdy(p);
  float aa = fwidth(q.y) * 1.2;
  vec3 col = vec3(0.006, 0.007, 0.009);
  for (int i = 0; i < 3; i++) {
    float v = i == 0 ? vCarX.y : i == 1 ? uAlt : 100.0 * step(0.01, vCarX.z), top = i == 0 ? 250.0 : i == 1 ? 1000.0 : 120.0;
    vec2 o = q - vec2(float(i) - 1.0, 0.0);
    float r = length(o), a = atan(o.x, o.y) / 2.4, at = clamp(v / top, 0.0, 1.0) * 2.0 - 1.0, inside = 1.0 - smoothstep(0.45, 0.45 + aa, r);
    col = mix(col, vec3(0.018, 0.02, 0.024), inside);
    col += (1.0 - smoothstep(0.008, 0.008 + aa, abs(r - 0.455))) * vec3(0.3, 0.32, 0.34);
    float on = step(abs(a), 1.01), major = 1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(a * 5.0 + 0.5) - 0.5) * r * 0.48), minor = 1.0 - smoothstep(0.006, 0.006 + aa, abs(fract(a * 25.0 + 0.5) - 0.5) * r * 0.096);
    col += on * inside * (major * step(0.33, r) + minor * step(0.385, r) * 0.6) * step(r, 0.43) * vec3(0.85, 0.88, 0.9);
    // provozní rozsah otáček zeleně
    if (i == 2) col += on * step(0.55, a) * step(a, 0.75) * (1.0 - smoothstep(0.012, 0.012 + aa, abs(r - 0.42))) * vec3(0.05, 0.8, 0.2);
    vec2 n = vec2(sin(at * 2.4), cos(at * 2.4));
    float along = dot(o, n), across = abs(dot(o, vec2(n.y, -n.x)));
    float ink = 0.0;
    for (int k = 0; k < 3; k++) {
      float unit = pow(10.0, float(2 - k)), shown = floor(v + 0.5);
      if (k < 2 && shown < unit) continue;
      vec2 g = vec2((o.x + 0.17 - float(k) * 0.115) / 0.11, (o.y + 0.36) / 0.2);
      ink = max(ink, carDigit(g, mod(floor(shown / unit), 10.0), dx * vec2(2.1, 5.0), dy * vec2(2.1, 5.0)));
    }
    col += ink * vec3(0.8, 0.9, 1.0);
    col = mix(col, vec3(1.0, 0.93, 0.8), (1.0 - smoothstep(0.012, 0.012 + aa, across)) * step(-0.06, along) * step(along, 0.37));
    col = mix(col, vec3(0.06), 1.0 - smoothstep(0.045, 0.045 + aa, r));
  }
  return col;
}
`;

/** Vrtulník letí volně: v laku se zrcadlí jen obloha a země, ne domy ulice; přístroje a světlo v kabině řídí `cabin`. */
function airborne<M extends THREE.MeshStandardMaterial>(m: M, cabin: { value: THREE.Vector4 }, altitude: { value: number }): M {
  const base = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.uniforms.uCabin = cabin; sh.uniforms.uAlt = altitude;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uCabin;').replace('vCarX = vec4(0.0);', 'vCarX = uCabin;');
    sh.fragmentShader = sh.fragmentShader.replace('float top = 4.5 + 3.0 * seed', 'float top = -60.0')
      .replace('/** střední displej', `${DIALS}/** střední displej`).replace('? carGauge(vCarUv)', '? heliGauge(vCarUv)');
  };
  m.customProgramCacheKey = () => `${key}|vrtulník`;
  return m;
}

/** ruce na cyklické páce (pravá) a kolektivu (levá), nohy na pedálech */
const pilotRig = (): RideRig => {
  const rel = (p: V3, dx = 0, dy = 0): V3 => [p[0] + HELI_SEAT.x + dx, p[1] - HELI_SEAT.y + dy, p[2] - HELI_SEAT.z];
  const [lx, ly, lz] = rel(COLLECTIVE, 0, 0.035), [rx, ry, rz] = rel(CYCLIC, -0.035);
  return {
    crank: null, crankR: 0, grip: null, recline: 0.06, footwell: [HELI_FLOOR + 0.03 - HELI_SEAT.y, PEDALS.z - HELI_SEAT.z - 0.12],
    hands: [{ at: [lx, ly, lz], fingers: [-0.25, -0.35, 0.9], palm: [-0.15, -1, -0.2], curl: 0.95 }, { at: [rx, ry, rz - 0.02], fingers: [0.75, -0.1, 0.65], palm: [0.75, -0.2, -0.6], curl: 0.95 }],
  };
};
/** pasažér má ruce v klíně a nohy na podlaze */
export const HELI_GUEST: RideRig = { crank: null, crankR: 0, grip: null, recline: 0.1, footwell: [HELI_FLOOR - HELI_SEAT.y, 0.46],
  hands: [{ at: [0.11, 0.17, 0.3], fingers: [-0.35, -0.15, 0.9], palm: [0, -1, -0.1], curl: 0.35 }, { at: [-0.11, 0.17, 0.3], fingers: [0.35, -0.15, 0.9], palm: [0, -1, -0.1], curl: 0.35 }] };

/** sluchátka s mikrofonem na kosti hlavy; `eye` = oko podrobné postavy Ultra, bez něj hlava běžné postavy (širší o vlasy) */
export function headset(eye?: THREE.Vector3): THREE.BufferGeometry {
  // ucho, vzdálenost mušle od osy, výška oblouku nad uchem a mikrofon před ústy
  const y = eye ? eye.y - 0.015 : 0.165, z = eye ? eye.z - 0.08 : 0, w = eye ? 0.102 : 0.12, high = eye ? 0.165 : 0.152, mouth: V3 = eye ? [0.03, eye.y - 0.07, eye.z + 0.026] : [0.035, 0.105, 0.128];
  const g = new ColorGeo(), dark = '#1d1f22', r = w + 0.008, band = new THREE.TorusGeometry(r, 0.008, 6, 20, Math.PI); band.deleteAttribute('uv');
  g.add(band.scale(1, high / r, 2).translate(0, y, z), dark);
  for (const s of [-1, 1]) { g.cyl(0.04, 0.03, 14, s * w, y, z, '#5b6166', 'x'); g.cyl(0.036, 0.022, 12, s * (w - 0.018), y, z, dark, 'x'); }
  g.bar([w, y - 0.02, z + 0.02], [mouth[0] + 0.02, mouth[1], mouth[2] - 0.006], 0.007, dark).box(0.026, 0.016, 0.016, ...mouth, dark);
  return g.build();
}

/** výchozí stav: na zemi stojí listy, `flying` je vymění za rozmazané kotouče */
export class HelicopterModel {
  readonly group = new THREE.Group();
  readonly pilot = new Avatar({ shirt: '#2c3a4e', pants: '#23262c', skin: '#d2a27f' });
  private readonly head: THREE.Mesh;
  private readonly blades: THREE.Mesh;
  private readonly disc: THREE.Mesh;
  private readonly glow: ReturnType<typeof glowMesh>;
  private readonly rig = pilotRig();
  private readonly turn = { value: new THREE.Vector2(0.4, 1.1) };
  private readonly on = { value: new THREE.Vector3() };
  private readonly cabin = { value: new THREE.Vector4() };
  private readonly altitude = { value: 0 };
  private readonly look = carLook(new THREE.Color(PAINT), 0);
  private readonly own: { dispose(): void }[] = [];
  private readonly phones = vcMesh(headset());
  private eye: THREE.Vector3 | undefined;
  private time = 0;

  constructor(readonly fine: boolean) {
    const shell = helicopterShell(fine);
    this.group.name = 'sightseeing-helicopter';
    const paint = fine ? airborne(carBodyMaterial(this.look), this.cabin, this.altitude) : plainMaterial();
    const solid = (g: THREE.BufferGeometry, name: string) => { const m = new THREE.Mesh(fine ? g : flat(g), paint); m.name = name; m.castShadow = true; m.receiveShadow = fine; this.own.push(g); return m; };
    const body = solid(shell.body, 'helicopter-body');
    this.head = solid(shell.head, 'helicopter-head'); this.head.position.set(...MAIN_ROTOR.at); this.head.rotation.y = Math.PI / 2;
    this.blades = solid(shell.blades, 'helicopter-blades');
    if (!fine) shell.glass.deleteAttribute('aMat');
    const pane = fine ? airborne(carGlassUltra(this.look), this.cabin, this.altitude) : new THREE.MeshStandardMaterial({ color: '#9fb8c4', transparent: true, opacity: 0.2, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    const glass = new THREE.Mesh(shell.glass, pane); glass.name = 'helicopter-glass'; glass.renderOrder = 1;
    this.disc = new THREE.Mesh(discGeometry(fine ? 56 : 32), discMaterial(this.turn, fine)); this.disc.name = 'helicopter-disc'; this.disc.renderOrder = 2; this.disc.visible = false;
    this.glow = glowMesh(this.on);
    this.pilot.root.position.set(-HELI_SEAT.x, HELI_SEAT.y, HELI_SEAT.z);
    this.pilot.animate(1, 0, 'sit', this.rig);
    this.phones.name = 'pilot-headset'; this.pilot.bones[BONE.HEAD].add(this.phones);
    this.own.push(paint, shell.glass, pane, this.disc.geometry, this.disc.material as THREE.Material, this.glow.geometry, this.glow.material, { dispose: () => this.phones.geometry.dispose() });
    this.group.add(body, this.head, this.blades, glass, this.disc, this.glow, this.pilot.root);
  }

  /** `night` = tma 0–1, `speed` v m/s a `altitude` v m nad Vltavou pro přístroje */
  update(dt: number, flying: boolean, night: number, speed = 0, altitude = 0): void {
    this.altitude.value = Math.max(0, altitude);
    this.time += dt;
    if (flying) {
      this.turn.value.x = (this.turn.value.x - dt * 42) % (Math.PI * 2); this.turn.value.y = (this.turn.value.y + dt * 190) % (Math.PI * 2);
      this.head.rotation.y = -this.turn.value.x;
    }
    // podrobná postava se načte až po chvíli, sluchátka se jí přizpůsobí
    const eye = this.pilot.detailed?.eye;
    if (eye !== this.eye) { this.eye = eye; this.phones.geometry.dispose(); this.phones.geometry = headset(eye); }
    this.blades.visible = !flying; this.disc.visible = flying;
    const dark = night >= HELI_DUSK ? 0.55 + 0.45 * THREE.MathUtils.smoothstep(night, HELI_DUSK, 0.4) : 0, power = flying ? 1 : 0;
    this.on.value.set(dark * power, beaconPulse(this.time) * (0.35 + 0.65 * dark) * power, dark * power);
    this.look.lampA.value.x = dark * power;
    this.cabin.value.set(0, speed * 3.6, power * (1 - 0.6 * dark), 0.05 * dark * power);
    this.pilot.animate(dt, 0, 'sit', this.rig);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.pilot.dispose();
    for (const o of this.own) o.dispose();
  }
}
