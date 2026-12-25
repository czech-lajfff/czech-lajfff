// Materiály podrobných předmětů Ultra: jeden pro dřevo, kov, sklo ozdob a zboží, jeden pro jehličí a jeden pro žárovky.
// Vycházejí z MeshStandardMaterial, takže mají stejné slunce, stíny, mlhu, sníh a pouliční lampy jako zbytek města.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';
import { surfaceUniforms } from '../../world/surfaceWeather';
import { applyDusting, dimLamps, SNOW_FULL, SNOW_GRAIN } from './ultraSnow';

/** teplé bílé světlo řetězů a lampy ve stánku */
export const WARM = new THREE.Color(1, 0.6, 0.27);

/** lampa uvnitř a řetěz pod okapem v místních souřadnicích předmětu */
export interface LocalLights { lamp: THREE.Vector3; lampPower: number; eaveA: THREE.Vector3; eaveB: THREE.Vector3; eavePower: number }

/**
 * Předměty z `UltraBuilder`: barva vrcholu × kresba dřeva, drsnost, kovovost a svit z atributu `aSurf`. Kov a lak
 * odrážejí okolní světýlka; oblohu a okolí dává v Ultra mapa odlesků (docs/ULTRA.md), bez ní náhradní výpočet.
 * `lights` přidá světlo vlastních svítidel po pixelech, `glow` řídí jas svítících dílů (lampy), `sparkle` = kolem jsou
 * světýlka trhu, `worn` = nerovnoměrné zašednutí a tmavší pata předmětů na ulici.
 */
export function objectMaterial(wood: THREE.Texture, woodNormal: THREE.Texture, opts: { lights?: LocalLights; glow?: { value: number }; sparkle?: boolean; worn?: boolean } = {}): THREE.MeshStandardMaterial {
  const { lights, glow, sparkle, worn } = opts;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: wood, normalMap: woodNormal, roughness: 1, metalness: 1 });
  m.normalScale.set(1.3, 1.3);
  // `w` = výkon lampy, za provozu se dá zhasnout
  const lamp = lights && (m.userData.lamp = new THREE.Vector4(...lights.lamp, lights.lampPower));
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWarm = { value: WARM };
    if (glow) sh.uniforms.uGlow = glow;
    if (lights) Object.assign(sh.uniforms, {
      uLampP: { value: lamp }, uEaveA: { value: new THREE.Vector4(...lights.eaveA, lights.eavePower) }, uEaveB: { value: lights.eaveB },
    });
    const head = `\nvarying vec4 vSurf;\nuniform vec3 uWarm;\nvarying vec3 vPlace;${glow ? '\nuniform float uGlow;' : ''}${lights ? '\nvarying vec3 vToLamp;\nvarying vec3 vToEave;\nuniform vec4 uLampP;\nuniform vec4 uEaveA;\nuniform vec3 uEaveB;' : ''}`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>${head}\nattribute vec4 aSurf;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vSurf = aSurf; vPlace = position;${lights ? `
  {
    vec3 ab = uEaveB - uEaveA.xyz;
    vec3 near = uEaveA.xyz + ab * clamp(dot(position - uEaveA.xyz, ab) / dot(ab, ab), 0.0, 1.0);
    mat3 toView = mat3(modelViewMatrix);
    #ifdef USE_BATCHING
    toView = toView * mat3(batchingMatrix);
    #endif
    #ifdef USE_INSTANCING
    toView = toView * mat3(instanceMatrix);
    #endif
    vToLamp = toView * (uLampP.xyz - position);
    vToEave = toView * (near - position);
  }` : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${head}${worn ? `
float grit(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 113.0) * 43758.5453);
  vec4 z = mix(a, b, f.z); vec2 y = mix(z.xy, z.zw, f.y); return mix(y.x, y.y, f.x);
}` : ''}`)
      // střední barva textury je v barvě vrcholu, textura nese jen kresbu
      .replace('#include <map_fragment>', `diffuseColor.rgb *= mix(vec3(1.0), min(texture2D(map, vMapUv).rgb / vec3(0.12, 0.076, 0.05), vec3(3.0)), vSurf.x);${worn ? `
  float wear = grit(vPlace * 9.0) * 0.6 + grit(vPlace * 31.0) * 0.4;
  diffuseColor.rgb *= mix(0.72, 1.18, wear) * mix(0.72, 1.0, smoothstep(0.0, 0.3, vPlace.y + 0.12 * wear));` : ''}`)
      .replace('#include <roughnessmap_fragment>', worn ? 'float roughnessFactor = clamp(vSurf.y + (wear - 0.45) * 0.3 * smoothstep(0.1, 0.3, vSurf.y), 0.05, 1.0);' : 'float roughnessFactor = vSurf.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.z;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 plainNormal = normal;')
      // díly bez dřeva mají konstantní UV, normála z mapy tam není definovaná a mix by ji přenesl i s nulovou vahou
      .replace('#include <emissivemap_fragment>', `normal = vSurf.x > 0.001 ? normalize(mix(plainNormal, normal, vSurf.x)) : plainNormal;
  totalEmissiveRadiance += vColor.rgb * vSurf.w${glow ? ' * uGlow * vec3(3.0, 2.3, 1.45)' : ''};
  #include <emissivemap_fragment>`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    vec3 ev = normalize(vViewPosition), er = reflect(-ev, normal);
    float gloss = 1.0 - roughnessFactor;
    float fres = pow(1.0 - saturate(dot(normal, ev)), 5.0);
    vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
    vec3 fr = f0 + (vec3(max(gloss, 0.04)) - f0) * fres * step(0.3, gloss);
    // v lesklých plochách roztroušená světýlka trhu, která v mapě odlesků nejsou
    vec3 env = vec3(0.0);
#ifndef USE_ENVMAP
    // bez mapy: obloha nahoře, tmavší domy a dlažba dole
    env = irradiance * RECIPROCAL_PI * mix(0.35, 1.5, smoothstep(-0.15, 0.55, (vec4(er, 0.0) * viewMatrix).y));
#endif
${sparkle ? `    float spots = pow(saturate(sin(er.x * 8.0 + 1.3) * sin(er.y * 10.0) * sin(er.z * 7.0 + 0.7)), 9.0);
    env += uWarm * (0.05 + 4.0 * spots * gloss * gloss);` : ''}
    reflectedLight.indirectSpecular += env * fr * smoothstep(0.0, 0.5, gloss + metalnessFactor * 0.4);
${lights ? `
    vec3 lamp = vec3(0.0), hot = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      vec3 l = i == 0 ? vToLamp : vToEave;
      float power = i == 0 ? uLampP.w : uEaveA.w, d2 = dot(l, l);
      l /= sqrt(d2 + 1e-5);
      float a = power / (d2 + 0.12);
      lamp += a * max(0.0, dot(normal, l) * 0.85 + 0.15 * step(0.0, dot(plainNormal, l)));
      hot += a * pow(saturate(dot(er, l)), mix(4.0, 160.0, gloss * gloss)) * (0.2 + 3.0 * gloss);
    }
    reflectedLight.directDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * uWarm * lamp;
    reflectedLight.directSpecular += fr * uWarm * hot;` : ''}
  }`);
  };
  m.customProgramCacheKey = () => `ultra-object-${lights ? 'lit' : 'plain'}-${glow ? 'glow' : ''}-${sparkle ? 'sparkle' : ''}-${worn ? 'worn' : ''}`;
  applyDusting(m, 'plainNormal', 'vSurf.w');
  applyLampLight(m, 'object');
  // kov světlo lamp z mapy skoro nerozptyluje, jinak by měď a koule v noci vypadaly jako matná barva
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    compile.call(m, sh, renderer);
    sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb * vLampL;', 'diffuseColor.rgb * vLampL * (1.0 - 0.75 * metalnessFactor);');
  };
  return m;
}

/** čiré sklo přístřešků: skoro průhledné, na šikmém pohledu zrcadlí oblohu */
export function paneMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#dfeaec', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    vec3 ev = normalize(vViewPosition), er = reflect(-ev, normal);
    float fres = 0.04 + 0.96 * pow(1.0 - saturate(abs(dot(normal, ev))), 5.0);
#ifndef USE_ENVMAP
    float up = (vec4(er, 0.0) * viewMatrix).y;
    reflectedLight.indirectSpecular += irradiance * RECIPROCAL_PI * mix(0.5, 1.8, smoothstep(-0.1, 0.5, up)) * fres * 4.0;
#endif
    diffuseColor.a = clamp(diffuseColor.a + fres * 0.7, 0.0, 0.85);
  }`);
  };
  m.customProgramCacheKey = () => 'ultra-pane';
  applyLampLight(m, 'object');
  // čiré sklo světlo zářivky nerozptyluje, jinak by v noci vypadalo jako mléčné
  const lit = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    lit.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb * vLampL;', 'diffuseColor.rgb * vLampL * 0.06;');
  };
  return m;
}

/** jehličí: atlas větviček s průhledností, měkké stínování do koule a světlo žárovek z atributu `aLeaf` (jas, teplo) */
export function sprigMaterial(map: THREE.Texture, normal: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, roughness: 0.75, side: THREE.DoubleSide, alphaTest: 0.35 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWarm = { value: WARM };
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLeaf;\nattribute float aSnow;\nvarying vec2 vLeaf;\nvarying vec4 vFlake;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLeaf = aLeaf; vFlake = vec4(position, aSnow);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vLeaf;\nvarying vec4 vFlake;\nuniform vec3 uWarm;\nuniform float uSnowTop;${SNOW_GRAIN}`)
      // vzdálené mipmapy průhlednost ředí: práh klesá, ať koruna z dálky neřídne
      .replace('#include <map_fragment>', `
  vec4 leaf = texture2D(map, vMapUv);
  vec2 texel = fwidth(vMapUv) * 1024.0;
  leaf.a *= 1.0 + 0.35 * max(0.0, log2(max(max(texel.x, texel.y), 1.0)));
  // sníh drží v chomáčích na větvičkách, nad kterými už nic není, a zalepí mezery mezi jehlicemi
  float patchy = snowGrain(vFlake.xyz * 3.1) * 0.45 + snowGrain(vFlake.xyz * 14.0) * 0.27 + snowGrain(vFlake.xyz * 48.0) * 0.28, snowy = uSnowTop > 0.0 ? smoothstep(0.0, 0.32, ${SNOW_FULL} * vFlake.w * 1.2 - patchy * 0.95) : 0.0;
  leaf.a *= 1.0 + 0.45 * snowy;
  diffuseColor = vec4(mix(leaf.rgb * vec3(0.62, 0.8, 0.66) * vLeaf.x, vec3(0.88, 0.91, 0.96) * (0.62 + 0.38 * min(1.0, vLeaf.x)) * clamp(0.42 + 2.9 * leaf.g, 0.45, 1.0), snowy * 0.86), leaf.a);`)
      // karty se stínují jako objem koruny, ne podle toho, kterou stranu ukazují
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += (diffuseColor.rgb * mix(1.6, 0.16, snowy) + 0.004) * uWarm * vLeaf.y;');
  };
  m.customProgramCacheKey = () => 'ultra-sprig';
  applyLampLight(m, 'object');
  dimLamps(m, '1.0 - 0.6 * snowy');
  return m;
}

export interface Bulb { x: number; y: number; z: number; /** poloměr (m) */ r: number; color: THREE.Color; /** fáze blikání, 0 = svítí stále */ twinkle?: number }

/** poloha, barva a [poloměr, fáze blikání] žárovek */
export interface BulbArrays { pos: Float32Array; col: Float32Array; info: Float32Array }
export function bulbArrays(bulbs: readonly Bulb[]): BulbArrays {
  const n = bulbs.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), info = new Float32Array(n * 2);
  bulbs.forEach((b, i) => { pos.set([b.x, b.y, b.z], i * 3); col.set([b.color.r, b.color.g, b.color.b], i * 3); info.set([b.r, b.twinkle ?? 0], i * 2); });
  return { pos, col, info };
}

/** žárovky všech řetězů v jednom draw callu; z dálky mají aspoň bod a poměrně menší jas, aby neblikaly */
export function bulbPoints({ pos, col, info }: BulbArrays): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aInfo', new THREE.BufferAttribute(info, 2));
  const m = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uHeight: { value: 720 }, uTime: { value: 0 } }, fog: true, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aCol; attribute vec2 aInfo;
uniform float uHeight; uniform float uTime;
varying vec3 vCol; varying float vCore;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // žárovka se nezanoří do větvičky, na které visí
  gl_Position.z -= 0.0002 * gl_Position.w / max(1.0, -mvPosition.z * 0.05);
  float px = aInfo.x * projectionMatrix[1][1] * uHeight / max(0.05, -mvPosition.z);
  // kotouč s halo je 5× větší než žárovka; pod 1,3 px se jas ředí plochou
  float size = max(px * 5.0, 2.6);
  gl_PointSize = min(size, 180.0);
  float k = min(1.0, px * 5.0 / 2.6);
  vCol = aCol * k * (aInfo.y > 0.0 ? 0.55 + 0.45 * sin(uTime * 1.7 + aInfo.y * 40.0) : 1.0);
  vCore = smoothstep(3.0, 9.0, size);
  #include <fog_vertex>
}`,
    fragmentShader: `
#include <common>
#include <fog_pars_fragment>
varying vec3 vCol; varying float vCore;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = 1.0 - smoothstep(0.17, 0.24, r), halo = pow(1.0 - r, 3.0) * 0.12;
  float a = mix(1.0 - r * 0.6, core, vCore);
  gl_FragColor = vec4(vCol * mix(a, core + halo, vCore), a);
  #ifdef USE_FOG
  gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor.a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const p = new THREE.Points(g, m), size = new THREE.Vector2();
  p.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    m.uniforms.uHeight.value = target ? target.height : renderer.getDrawingBufferSize(size).y;
    m.uniforms.uTime.value = performance.now() / 1000;
    m.uniformsNeedUpdate = true;
  };
  return p;
}
