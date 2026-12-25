// Materiály místností Ultra: jeden pro stěny, dřevo, kov, látky a nádobí (atribut `aSurf` z UltraBuilder), jeden pro sklo.
// Venkovní materiál předmětů se dovnitř nehodí: čte sníh a mapu pouličních lamp.
import * as THREE from 'three';

/** nejvýš tolik oken na jedné straně místnosti */
export const MAX_WINDOWS = 6;

/** denní světlo z oken: na obou bočních stěnách (x = ±half) okna se středy `z` ve výšce `y` */
export interface RoomLight {
  uDay: { value: THREE.Color };
  uWindows: { value: THREE.Vector4 };
  uWindowZ: { value: number[] };
  /** okno v severní zdi: x, z, plocha (0 = žádné) */
  uNorth: { value: THREE.Vector3 };
  /** jas svítících dílů, v divadle při představení klesne */
  uGlow: { value: number };
}
export function roomLightUniforms(): RoomLight {
  return { uDay: { value: new THREE.Color(0, 0, 0) }, uWindows: { value: new THREE.Vector4(5, 1.97, 2.8, 0) }, uWindowZ: { value: new Array<number>(MAX_WINDOWS).fill(0) }, uNorth: { value: new THREE.Vector3() }, uGlow: { value: 1 } };
}

const NOISE = `
float grit(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 113.0) * 43758.5453);
  vec4 z = mix(a, b, f.z); vec2 y = mix(z.xy, z.zw, f.y); return mix(y.x, y.y, f.x);
}`;

/** vitráž kostela v souřadnicích okna (m, střed okna v počátku): kosočtverce, dva medailony v každém poli, barevná bordura a olovo */
const LEADED = `
float lancetEdge(vec2 g) { return g.y > 1.75 ? 1.25 - length(g - vec2(0.0, 1.75)) : min(1.25 - abs(g.x), g.y + 3.0); }
float shard(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
vec3 leaded(vec2 g, float blur) {
  bool rose = g.y > 6.0;
  float edge = rose ? 0.95 - length(g - vec2(0.0, 10.0)) : lancetEdge(g);
  vec2 q = rose ? vec2(g.x, g.y - 10.0) : vec2(abs(g.x) - 0.6, g.y);
  vec2 d = vec2(q.x / 0.17 + q.y / 0.27, q.x / 0.17 - q.y / 0.27), c = floor(d), f = abs(fract(d) - 0.5);
  float pick = shard(c + step(0.0, g.x) * 7.0), lead = smoothstep(0.5 - 0.055 - blur * 3.0, 0.5 - 0.02, max(f.x, f.y));
  vec3 col = pick < 0.42 ? vec3(0.09, 0.2, 0.72) : pick < 0.6 ? vec3(0.13, 0.42, 0.8) : pick < 0.74 ? vec3(0.72, 0.06, 0.07) : pick < 0.86 ? vec3(0.95, 0.6, 0.12) : vec3(0.08, 0.45, 0.24);
  // medailony: osm okvětních lístků kolem zlatého středu
  float cy = rose ? 0.0 : 1.5 * floor(q.y / 1.5 + 0.5);
  vec2 r2 = vec2(q.x, q.y - cy);
  float r = length(r2), a = atan(r2.y, r2.x) * 1.2732395, petal = abs(fract(a) - 0.5);
  float size = rose ? 0.62 : 0.44;
  if (r < size) {
    float ring = r / size;
    float odd = mod(floor(a) + 8.0, 2.0);
    col = ring < 0.3 ? vec3(1.0, 0.78, 0.3) : ring < 0.74 ? mix(vec3(0.8, 0.05, 0.08), vec3(0.96, 0.84, 0.62), odd) : ring < 0.86 ? vec3(0.98, 0.68, 0.16) : vec3(0.06, 0.14, 0.6);
    lead = max(smoothstep(0.03 + blur, 0.005, min(min(abs(ring - 0.3), abs(ring - 0.74)), abs(ring - 0.86)) * size), ring > 0.3 && ring < 0.74 ? smoothstep(0.5 - 0.035 / max(ring, 0.2) - blur, 0.5, petal) : 0.0);
  } else lead = max(lead, smoothstep(0.03 + blur, 0.005, r - size));
  if (edge < 0.13) {
    float k = (rose ? atan(g.x, g.y - 10.0) * 0.9 : g.y > 1.75 ? atan(g.x, g.y - 1.75) * 1.25 : g.y) / 0.21;
    col = mod(floor(k), 2.0) < 0.5 ? vec3(0.78, 0.05, 0.07) : vec3(0.96, 0.82, 0.5);
    lead = max(smoothstep(0.44 - blur * 2.0, 0.5, abs(fract(k) - 0.5)), smoothstep(0.02 + blur, 0.004, abs(edge - 0.115)));
  }
  return col * (0.78 + 0.44 * shard(c * 1.7 + 3.0)) * (1.0 - 0.94 * clamp(lead, 0.0, 1.0));
}`;

/** Stropní směrové světlo je první (jediné se stínem). Bodová světla lamp stín nemají, pod desku stolu je pustí jen slabě
 * a zblízka je mírní, jinak by se vnitřek stínidla přepálil. */
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin
  .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\t{ vec3 near = pointLight.position - geometryPosition; float q = dot( near, near ); directLight.color *= open * q / ( q + 0.3 ); }')
  .replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX > 0
		directLight.color = vec3( 0.0 );
		#endif`);

/** slunce vitrážemi: směr k němu, rovina oken x, rozteč, výška středu skla, měřítko skla a posun dvojice lancet od osy okna, zesílení */
export interface StainedSun { dir: THREE.Vector3; x?: number; step: number; y?: number; scale?: number; pair?: number; gain?: number; /** zdi z kvádrů se spárami */ ashlar?: boolean }

/**
 * Vlastní povrch a denní světlo sálu: `vec3 zoneDay(vec3 p, vec3 n)`, omítka `vec3 zoneWall(vec3 barva, vec3 p, vec3 n)` a sníh
 * s barvou trávy `vec3 zoneCover(vec3 barva, vec3 p, vec3 n, float zrnitost)`. `relief` je povrch s kresbou podél vlastních UV
 * (úhel kolem větve a délka v jejích poloměrech): `aSurf.x` a název funkce `float f(vec2 q)` s výškou 0–1 a střední hodnotou asi 0,7,
 * `bare` výraz s podílem holého povrchu (pod sněhem kresba zmizí; zná `facing`).
 */
export interface RoomZone { key: string; glsl: string; uniforms: Record<string, { value: unknown }>; relief?: { kind: number; fn: string; bare: string } }

/** sál s více lampami počítá v každém bodě jen ty, které na něj dosáhnou; výsledek je stejný */
const NEAR_LIGHTS = LIGHTS.replace(/RE_Direct\( directLight, geometryPosition/, 'if ( max( directLight.color.r, max( directLight.color.g, directLight.color.b ) ) > 0.0 ) RE_Direct( directLight, geometryPosition');

/**
 * `aSurf`: x > 0 podíl kresby dřeva, x < 0 zrnitost omítky, látky a kamene, dál drsnost, kovovost a vlastní svit.
 * Světlo oken se počítá po pixelech jako světlo malých ploch, takže od okna přirozeně slábne.
 * `zone` je sál, který má okna jinde než ve dvou bočních stěnách.
 */
export function roomObjectMaterial(wood: THREE.Texture, woodNormal: THREE.Texture, light: RoomLight, stained?: StainedSun, zone?: RoomZone): THREE.MeshStandardMaterial {
  const sun = stained?.dir, f = (v: number) => v.toFixed(5), relief = zone?.relief;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: wood, normalMap: woodNormal, roughness: 1, metalness: 1 });
  m.userData.shared = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, light, zone?.uniforms);
    const head = '\nvarying vec4 vSurf;\nvarying vec3 vPlace;\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvarying vec4 vOpen;\n#endif';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>${head}\nattribute vec4 aSurf;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSurf = aSurf;')
      .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
  vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  // zastřešení se hledá kus před povrchem, ať přesah desky neztmaví celé čelo pultu
  vOpen = directionalShadowMatrix[0] * vec4(vPlace + shadowWorldNormal * 0.3, 1.0);
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${head}
uniform vec3 uDay; uniform vec4 uWindows; uniform float uWindowZ[${MAX_WINDOWS}]; uniform vec3 uNorth; uniform float uGlow;${NOISE}${sun ? LEADED : ''}${zone?.glsl ?? ''}`)
      .replace('#include <map_fragment>', `
  float grain = max(vSurf.x, 0.0), stone = max(-vSurf.x, 0.0);
  diffuseColor.rgb *= mix(vec3(1.0), min(texture2D(map, vMapUv).rgb / vec3(0.12, 0.076, 0.05), vec3(3.0)), grain * 0.8);
  if (stone > 0.0) diffuseColor.rgb *= mix(1.0, 0.86 + 0.2 * grit(vPlace * 0.9) + 0.06 * grit(vPlace * 60.0), stone);${stained?.ashlar ? `
  if (stone > 0.4 && vSurf.y > 0.7) {
    // kvádrové zdivo: řady po 46 cm, každý kvádr má vlastní odstín; klenby a vodorovné plochy zůstávají hladké
    vec3 face = abs(normalize(cross(dFdx(vPlace), dFdy(vPlace))));
    float row = floor(vPlace.y / 0.46), along = (face.x > face.z ? vPlace.z : vPlace.x) / 0.94 + 0.5 * mod(row, 2.0) + 0.23 * fract(row * 0.618);
    vec2 cell = vec2(fract(along) * 0.94, fract(vPlace.y / 0.46) * 0.46), gap = min(cell, vec2(0.94, 0.46) - cell);
    float wide = 0.007 + max(fwidth(vPlace.y), 0.001) * 0.7, joint = (1.0 - smoothstep(0.35 * wide, wide, min(gap.x, gap.y))) * min(1.0, 0.012 / wide), flat_ = smoothstep(0.55, 0.35, face.y);
    float tone = fract(sin(dot(vec2(floor(along), row), vec2(12.9898, 78.233))) * 43758.5453);
    diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.8, 0.76, 0.7), vec3(1.06, 1.05, 1.02), tone) * (1.0 - 0.5 * joint), flat_);
  }` : ''}${zone ? '\n  vec3 facing = normalize(cross(dFdx(vPlace), dFdy(vPlace)));' : ''}${relief ? `
  // z dálky, kde by se kresba třepila, reliéf zmizí
  vec2 reliefX = dFdx(vMapUv), reliefY = dFdy(vMapUv); vec3 reliefSlope = vec3(0.0);
  if (abs(vSurf.x - ${f(relief.kind)}) < 0.002) {
    float near = (1.0 - smoothstep(0.04, 0.13, max(length(reliefX), length(reliefY)))) * (${relief.bare});
    if (near > 0.0) {
      float h = ${relief.fn}(vMapUv);
      reliefSlope = vec3(${relief.fn}(vMapUv + reliefX) - h, ${relief.fn}(vMapUv + reliefY) - h, near);
      diffuseColor.rgb *= mix(1.0, 0.72 + 0.42 * h, near);
    }
  }` : ''}${zone ? '\n  if (stone > 0.395 && stone < 0.405) diffuseColor.rgb = zoneWall(diffuseColor.rgb, vPlace, facing);\n  diffuseColor.rgb = zoneCover(diffuseColor.rgb * vColor.rgb, vPlace, facing, stone);' : ''}`)
      // zoneCover maluje skutečnými barvami (sníh, hlína, malta), barva vrcholů proto musí být v povrchu už před ním
      .replace('#include <color_fragment>', zone ? '' : '#include <color_fragment>')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.y + (grit(vPlace * 14.0) - 0.5) * 0.14 * step(0.12, vSurf.y), 0.03, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.z;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 plainNormal = normal;')
      // díly bez dřeva mají konstantní UV, normála z mapy tam není definovaná
      .replace('#include <emissivemap_fragment>', `
  if (vSurf.x > 0.001) normal = normalize(mix(plainNormal, normal, vSurf.x * 0.8));
  else {
    normal = plainNormal;
    if (stone > 0.0) {
      vec3 q = vPlace * 90.0; float n0 = grit(q);
      vec3 bump = vec3(grit(q + vec3(0.6, 0.0, 0.0)), grit(q + vec3(0.0, 0.6, 0.0)), grit(q + vec3(0.0, 0.0, 0.6))) - n0;
      normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz * 0.16 * stone * smoothstep(0.25, 0.7, vSurf.y) * smoothstep(9.0, 2.0, length(vViewPosition)));
    }${relief ? `
    if (reliefSlope.z > 0.0) {
      // výška je v poloměrech větve; poloměr vyjde z poměru změn polohy a UV
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1), radius = sqrt((dot(sx, sx) + dot(sy, sy)) / max(dot(reliefX, reliefX) + dot(reliefY, reliefY), 1e-9));
      normal = normalize(abs(det) * normal - sign(det) * 0.045 * radius * reliefSlope.z * (reliefSlope.x * r1 + reliefSlope.y * r2));
    }` : ''}
  }
  totalEmissiveRadiance += vColor.rgb * vSurf.w * uGlow;`)
      .replace('#include <lights_fragment_begin>', `float open = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  open = mix(0.14, 1.0, getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, 1.0, directionalLightShadows[0].shadowBias, 7.0, vOpen));
#endif
${zone ? NEAR_LIGHTS : LIGHTS}
  {
    vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz), day = vec3(0.0);
    for (int i = 0; i < ${MAX_WINDOWS}; i++) {
      if (float(i) >= uWindows.w) break;
      for (int s = 0; s < 2; s++) {
        vec3 l = vec3(s == 0 ? uWindows.x : -uWindows.x, uWindows.y, uWindowZ[i]) - vPlace;
        float d2 = dot(l, l), d = sqrt(d2);
        day += uDay * uWindows.z * max(0.0, dot(wn, l) / d * 0.9 + 0.1) * (abs(l.x) / d) / (d2 + 0.7);
      }
    }
    if (uNorth.z > 0.0) {
      vec3 l = vec3(uNorth.x, uWindows.y, uNorth.y) - vPlace;
      float d2 = dot(l, l), d = sqrt(d2);
      day += uDay * uNorth.z * 1.3 * max(0.0, dot(wn, l) / d * 0.9 + 0.1) * (abs(l.z) / d) / (d2 + 0.7);
    }
${sun ? `    {
      // paprsek z bodu ke Slunci protne rovinu oken na západní straně, ostrost klesá se vzdáleností
      float plane = ${stained.x === undefined ? '-uWindows.x' : f(stained.x)}, far = (plane - vPlace.x) / ${f(sun.x)};
      vec3 sun = vec3(${sun.toArray().map(f).join(', ')}), hit = vPlace + sun * far;
      float i = clamp(floor((hit.z - uWindowZ[0]) / ${f(stained.step)} + 0.5), 0.0, uWindows.w - 1.0), soft = 0.03 + far * 0.012;
      vec2 g = vec2(hit.z - uWindowZ[int(i)], hit.y - ${stained.y === undefined ? 'uWindows.y' : f(stained.y)});
      ${stained.pair ? `g.x = abs(g.x) - ${f(stained.pair)};` : ''}${stained.scale ? `g /= ${f(stained.scale)};` : ''}
      float inside = smoothstep(-soft, soft, lancetEdge(g)) * step(0.2, far);
      if (inside > 0.0) day += uDay * ${f(stained.gain ?? 2.6)} * inside * max(dot(wn, sun), 0.0) * leaded(g, soft * 1.6);
    }
` : ''}${zone ? '    day += zoneDay(vPlace, wn);\n' : ''}    reflectedLight.directDiffuse += day * mix(0.45, 1.0, open) * BRDF_Lambert(material.diffuseContribution);
  }`);
  };
  m.customProgramCacheKey = () => zone ? `ultra-room-${zone.key}` : stained ? `ultra-room-church-${stained.step}` : 'ultra-room';
  return m;
}

/** sklenice, lahve a vitríny: téměř průhledné, na hraně zrcadlí místnost */
export function roomGlassMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  m.userData.shared = true;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  diffuseColor.a = clamp(diffuseColor.a + 0.75 * pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), 3.0), 0.0, 0.9);`);
  };
  m.customProgramCacheKey = () => 'ultra-room-glass';
  return m;
}

/**
 * Pohled z okna: stejná poloha tabulek jako u běžného skla, za nimi rozostřená ulice s domy, římsami a večer rozsvícenými
 * okny. `tint` je barva světla venku (roomMaterials.ts), sklo přidává slabý odraz místnosti.
 */
export function streetWindowMaterial(tint: { value: THREE.Color }, day: { value: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial();
  m.userData.shared = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTint = tint; sh.uniforms.uDaylight = day;
    sh.vertexShader = 'varying vec3 pane;\nvarying float vNorth;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npane = position;\nvNorth = step(0.5, abs(normal.z));');
    sh.fragmentShader = `uniform vec3 uTint; uniform float uDaylight; varying vec3 pane; varying float vNorth;
float h1(float n) { return fract(sin(n * 91.7) * 4375.5); }
float slab(float v, float half_, float blur) { return 1.0 - smoothstep(half_ - blur, half_ + blur, abs(v)); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 ray = pane - cameraPosition;
  bool side = vNorth < 0.5;
  vec2 st = side ? pane.zy + 13.0 * ray.zy / max(0.3, abs(ray.x)) : pane.xy + 13.0 * ray.xy / max(0.3, abs(ray.z));
  st.x += pane.x > 0.0 ? 5.0 : 41.0;
  float blur = 0.09 + max(fwidth(st.x), fwidth(st.y)) * 0.7;
  float w = 9.0, id = floor(st.x / w), hx = fract(st.x / w) * w - w * 0.5;
  float eaves = 12.0 + 3.0 * h1(id), storey = 3.3, y = st.y + 0.6, row = floor(y / storey), fy = (fract(y / storey) - 0.5) * storey;
  float col = floor(hx / 2.25 + 2.0), fx = (fract(hx / 2.25) - 0.5) * 2.25;
  vec3 plaster = mix(mix(vec3(0.72, 0.6, 0.42), vec3(0.74, 0.7, 0.6), h1(id + 3.0)), vec3(0.62, 0.5, 0.42), h1(id + 7.0) * 0.5);
  float hole = slab(fx, 0.52, blur) * slab(fy, 0.95, blur), around = slab(fx, 0.74, blur) * slab(fy + 0.05, 1.22, blur);
  vec3 c = mix(plaster, plaster * 1.22 + 0.04, around);
  c *= 0.82 + 0.18 * smoothstep(-0.6, 0.9, fy);
  float sash = slab(fx, 0.035, blur * 0.6) + slab(fy - 0.35, 0.035, blur * 0.6);
  vec3 pan = mix(vec3(0.12, 0.15, 0.17), vec3(0.4, 0.46, 0.5), smoothstep(-1.0, 1.4, fy + 0.5 * h1(id * 7.0 + col + row * 3.0)));
  c = mix(c, mix(pan, vec3(0.72, 0.69, 0.62), min(sash, 1.0) * 0.8), hole);
  c = mix(c, plaster * 0.55, slab(fy + storey * 0.5, 0.09, blur) * 0.6);
  // parter: tmavší výkladce a sokl
  float ground = 1.0 - smoothstep(3.0 - blur, 3.0 + blur, st.y);
  c = mix(c, mix(plaster * 0.7, vec3(0.13, 0.12, 0.11), slab(fx, 0.8, blur) * slab(st.y - 1.3, 1.15, blur)), ground);
  float edge = slab(abs(hx) - w * 0.5, 0.07, blur);
  c *= 1.0 - 0.35 * edge;
  float roof = smoothstep(eaves - blur, eaves + blur, st.y);
  c = mix(c, vec3(0.36, 0.17, 0.11), roof);
  float sky = smoothstep(eaves + 2.6 - blur, eaves + 2.6 + blur, st.y);
  c = mix(vec3(0.34, 0.33, 0.32), c, smoothstep(-blur, blur, st.y));
  vec3 lit = c * uTint * (0.25 + 1.75 * uDaylight);
  // večer svítí část oken, výkladce a lampa před domem
  float on = step(0.62, h1(id * 13.0 + col * 5.0 + row * 17.0)) * hole * (1.0 - ground) + ground * 0.7 * slab(fx, 0.8, blur) * slab(st.y - 1.3, 1.15, blur) * step(0.4, h1(id + 21.0));
  float dark = 1.0 - smoothstep(0.05, 0.35, uDaylight);
  lit += dark * (vec3(1.0, 0.56, 0.24) * on * (0.1 + 0.3 * h1(id * 3.0 + col + row * 9.0)) * (0.45 + 0.55 * smoothstep(1.0, -0.8, fy)) * (0.7 + 0.3 * slab(fx, 0.2, blur * 2.0)) + c * vec3(0.16, 0.1, 0.05) * smoothstep(7.0, 0.0, st.y));
  vec3 air = mix(uTint * (0.35 + 2.3 * uDaylight), vec3(0.75, 0.86, 1.0) * uTint * (0.4 + 1.8 * uDaylight), 0.3);
  diffuseColor.rgb = mix(lit, air, sky);`);
  };
  m.customProgramCacheKey = () => 'ultra-room-window';
  return m;
}

/** vitráž boční lodi a kruhových oken: ve dne září, v noci zůstane tmavá s matným odleskem svíček */
export function leadedGlassMaterial(tint: { value: THREE.Color }, day: { value: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  m.userData.shared = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTint = tint; sh.uniforms.uDaylight = day;
    sh.vertexShader = 'attribute vec2 glassCoord;\nvarying vec2 vGlass;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlass = glassCoord;');
    sh.fragmentShader = `uniform vec3 uTint; uniform float uDaylight; varying vec2 vGlass;${LEADED}\n` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 pane = leaded(vGlass, 0.004 + max(fwidth(vGlass.x), fwidth(vGlass.y)) * 0.7);
  // nerovné sklo a obloha: nahoře světlejší
  float wave = 0.88 + 0.2 * sin(vGlass.x * 9.0 + 3.0 * sin(vGlass.y * 5.0)) * sin(vGlass.y * 7.0);
  diffuseColor.rgb = pane * (uTint * uDaylight * 3.4 * wave * (0.8 + 0.12 * min(vGlass.y, 3.0)) + vec3(0.05, 0.035, 0.022));`);
  };
  m.customProgramCacheKey = () => 'ultra-room-leaded';
  return m;
}

/** sluneční paprsky ve vzduchu: slabé přičítané pláště, na hraně mizí a k zemi slábnou */
export function shaftMaterial(tint: { value: THREE.Color }, day: { value: number }): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTint: tint, uDaylight: day }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN, vV; varying float vK;
void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = p.xyz; vK = uv.x; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 uTint; uniform float uDaylight; varying vec3 vN, vV; varying float vK;
void main() {
  float face = abs(dot(normalize(vN), normalize(vV)));
  float a = 0.03 * uDaylight * face * face * (1.0 - vK) * smoothstep(0.0, 0.06, vK) * smoothstep(0.6, 3.0, length(vV));
  gl_FragColor = vec4(uTint * vec3(1.0, 0.9, 0.78) * a, a);
}`,
  });
  m.userData.shared = true;
  return m;
}
