import * as THREE from 'three';

/** Jeden pár na vrchol; všechny vrcholy trojúhelníku mají stejnou původní hodnotu materiálu. */
export function addLandmarkSurface(g: THREE.BufferGeometry, surface: { roughness: number; metalness: number }): void {
  const values = new Float32Array(g.attributes.position.count * 2);
  for (let i = 0; i < values.length; i += 2) {
    values[i] = surface.roughness;
    values[i + 1] = surface.metalness;
  }
  g.setAttribute('landmarkSurface', new THREE.BufferAttribute(values, 2));
}

/**
 * Hladké zdi radniční věže a skříně orloje (barvy STONE v townHall.ts a orlojModel.ts) mají zblízka jemné spáry kvádrů,
 * od 30 do 42 m od kamery zmizí. Podstavce soch Karlova mostu (PEDESTAL_STONES v charlesStatues.ts) mají řady ve stejné
 * výšce jako zdivo mostu (charlesWall v Bridges.ts) a jsou čitelné i z břehu. Kreslí je jen shader podle barvy vrcholů.
 */
export const ASHLAR_WALLS = ['#a49679', '#c4b493', '#70665a', '#776c5e', '#574f45', '#857a66'].map((c) => new THREE.Color(c));

const ASHLAR_GLSL = `{
  bool pier = all(lessThan(abs(vColor.rgb - uAshlar[2]), vec3(0.0006))), pedestal = pier || all(lessThan(abs(vColor.rgb - uAshlar[3]), vec3(0.0006))) || all(lessThan(abs(vColor.rgb - uAshlar[4]), vec3(0.0006))) || all(lessThan(abs(vColor.rgb - uAshlar[5]), vec3(0.0006)));
  float away = 1.0 - (pedestal ? smoothstep(110.0, 160.0, length(vViewPosition)) : smoothstep(30.0, 42.0, length(vViewPosition)));
  vec3 n = normalize(vAshlarN);
  if (away > 0.0 && abs(n.y) < 0.3 && (pedestal || all(lessThan(abs(vColor.rgb - uAshlar[0]), vec3(0.0006))) || all(lessThan(abs(vColor.rgb - uAshlar[1]), vec3(0.0006))))) {
    // řada 0,42 m (podstavce 0,44 m jako most), kvádr 0,7–1,1 m podle řady, spára 1 cm (podstavce 3 cm)
    float high = pedestal ? 0.44 : 0.42, wide = pedestal ? 0.016 : 0.007;
    float along = dot(vAshlarP.xz, normalize(vec2(-n.z, n.x))), px = max(fwidth(along), fwidth(vAshlarP.y)), row = floor(vAshlarP.y / high);
    float len = 0.7 + 0.4 * fract(sin(row * 12.99) * 437.5), u = along / len + fract(row * 0.618), v = vAshlarP.y / high, w = max(wide, px * 0.6);
    vec2 e = vec2(min(fract(u), 1.0 - fract(u)) * len, min(fract(v), 1.0 - fract(v)) * high);
    float joint = (1.0 - smoothstep(w * 0.5, w * 1.5, min(e.x, e.y))) * min(1.0, (pedestal ? 0.04 : 0.012) / w), tone = fract(sin(floor(u) * 78.2 + row * 37.7) * 437.5);
    float black = pier && tone > 0.92 ? -0.26 : 0.0; // ojedinělé zčernalé kvádry jako ve zdi pod podstavcem
    diffuseColor.rgb *= 1.0 + away * ((pedestal ? 0.24 : 0.12) * (tone - 0.5) + black - (pedestal ? 0.26 : 0.3) * joint);
  }
}`;

/** Dávka má jen neprůhledné povrchy bez map. Přebírá přesné faktory původních materiálů. */
export function withLandmarkSurface(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|landmarkSurface';
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.vertexShader = 'attribute vec2 landmarkSurface; flat varying vec2 vLandmarkSurface;\n' +
      sh.vertexShader.replace('void main() {', 'void main() {\nvLandmarkSurface = landmarkSurface;');
    sh.fragmentShader = 'flat varying vec2 vLandmarkSurface;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vLandmarkSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLandmarkSurface.y;');
  };
}

/** Šikmé sklo světlíků (barva SKYLIGHT ve stationHall.ts): sníh po něm sjíždí, drží se ho jen třetina toho co na plechu. */
export const SKYLIGHT_GLASS = '#6e7b83';
const glass = new THREE.Color(SKYLIGHT_GLASS), LIE = 'snowTop * snowLie);';
/** Volat až po `applySnow`: upraví její výsledek jen na světlících. */
export function withGlassSnow(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|glassSnow';
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.fragmentShader = sh.fragmentShader.replace(LIE, `snowTop * snowLie * (all(lessThan(abs(vColor.rgb - vec3(${glass.toArray().map((v) => v.toFixed(5)).join(', ')})), vec3(0.0006))) ? 0.35 : 1.0));`);
  };
}

/** Přidá spáry kvádrů ASHLAR_WALLS do materiálu dávky s barvami vrcholů. */
export function withAshlar(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|ashlar';
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.uniforms.uAshlar = { value: ASHLAR_WALLS };
    sh.vertexShader = 'varying vec3 vAshlarP; varying vec3 vAshlarN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vAshlarP = transformed; vAshlarN = normal;
#ifdef USE_BATCHING
vAshlarP = (batchingMatrix * vec4(transformed, 1.0)).xyz; vAshlarN = mat3(batchingMatrix) * normal;
#endif`);
    sh.fragmentShader = 'uniform vec3 uAshlar[6]; varying vec3 vAshlarP; varying vec3 vAshlarN;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + ASHLAR_GLSL);
  };
}
