// Led kluziště: vlastní plocha mimo společnou dávku mobiliáře, aby na ní neležela souvislá sněhová pokrývka
// (rolba ji shrne). Stopy po nožích kreslí shader: oválné podél jízdy, k tomu krátké oblouky od zatáčení a brzdění.
// Po úpravě ledu jich je málo a do konce bloku přibývají (`wear`). U mantinelu se drží nahrnutá ledová tříšť.
// V Ultra led matně zrcadlí mantinely, lampy i bruslaře: podíl odrazu zapíše do alfy a obraz doplní UltraPipeline.
import * as THREE from 'three';
import { WET_FRESNEL } from '../render/wetFresnel';
import { applyLampLight } from '../world/lampLight';
import { surfaceUniforms } from '../world/surfaceWeather';

export interface RinkIce { mesh: THREE.Mesh; wear: { value: number } }

const GLSL = `
uniform float uWear; uniform vec2 uHalf; uniform float uSnowTop; varying vec2 vIce;
float iceHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float iceNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iceHash(i), iceHash(i + vec2(1.0, 0.0)), f.x), mix(iceHash(i + vec2(0.0, 1.0)), iceHash(i + 1.0), f.x), f.y);
}
// tenké čáry v pásech šířky 1/scale: každý pás je po délce rozdělený na úseky a jen některé mají stopu.
// Rýha je široká necelý centimetr a každá jinak hluboká. Užší než pixel slábne až k průměrné světlosti, v dálce se netřepotá.
float iceLines(float across, float along, float scale, float amount, float seed) {
  float q = across * scale, id = floor(q), px = fwidth(q);
  float a = along * 0.22 + iceHash(vec2(id, seed)) * 17.0, cell = floor(a), t = fract(a);
  float on = step(iceHash(vec2(id * 1.7 + seed, cell)), amount) * smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.88, t);
  float at = 0.25 + 0.5 * iceHash(vec2(cell, id + seed * 3.0)), width = 0.05;
  float h = iceHash(vec2(cell * 2.3 + seed, id)), deep = 0.12 + 0.88 * h * h * h, soft = max(px, 0.03);
  float line = (1.0 - smoothstep(width, width + soft, abs(fract(q) - at))) * min(1.0, 2.0 * width / soft) * deep;
  return mix(line * on, amount * width * 0.7, smoothstep(0.35, 1.1, px));
}
// v každé buňce jeden oblouk náhodného poloměru
float iceArcs(vec2 p, float size, float amount, float seed) {
  vec2 c = floor(p / size), f = p - (c + 0.5) * size;
  float h = iceHash(c + seed), g = iceHash(c * 1.9 + seed + 7.0), ang = g * 6.2832, r = size * (0.7 + 2.2 * h);
  vec2 dir = vec2(cos(ang), sin(ang)), o = f + dir * r;
  float d = abs(length(o) - r), px = max(length(fwidth(p)) * 0.7, 0.004);
  float fade = smoothstep(size * 0.5, size * 0.3, max(abs(f.x), abs(f.y)));
  float line = (1.0 - smoothstep(0.003, 0.003 + px, d)) * min(1.0, 0.008 / px + 0.1) * (0.12 + 0.88 * g * g);
  return line * fade * step(iceHash(c + seed * 2.3), amount);
}
`;

export function createIce(w: number, l: number, name: string): RinkIce {
  const wear = { value: 0.1 };
  const geo = new THREE.PlaneGeometry(2 * w, 2 * l).rotateX(-Math.PI / 2);
  // Stejný posun hloubky jako u silnic (RoadMeshes.ts), ať o viditelnosti rozhoduje jen výška ledu.
  const mat = new THREE.MeshStandardMaterial({ color: '#b5d2df', roughness: 0.16, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = wear;
    sh.uniforms.uHalf = { value: new THREE.Vector2(w, l) };
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vIce;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIce = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float iceMark, iceDust;
{
  vec2 p = vIce;
  // vzdálenost od podélné osy = poloměr dráhy, délka podél ní
  float a = max(uHalf.y - uHalf.x, 0.0), k = clamp(p.y, -a, a);
  vec2 o = vec2(p.x, p.y - k);
  float r = length(o), s = k + r * atan(o.y, abs(o.x) + 1e-4);
  // délka po obvodu je spojitá, jen na jednom konci oválu na sebe začátek a konec nenavazují: tam se rýhy postupně ztratí
  if (p.x < 0.0) s = 2.0 * a + 3.14159 * r - s;
  float seam = p.y < -a ? smoothstep(0.0, 0.3 + 1.4 * iceNoise(vec2(r * 7.0, 2.0)), abs(p.x)) : 1.0;
  // ruka kreslí stopy vlnitě, ne jako kružítko
  float sway = 0.35 * sin(p.y * 0.42 + p.x * 0.31) + 0.6 * iceNoise(p * 0.35);
  float used = smoothstep(uHalf.x, uHalf.x - 0.7, r) * smoothstep(0.4, 1.8, r) * seam;
  iceMark = iceLines(r + sway, s, 13.0, 0.3 + 0.5 * uWear, 1.0) * used;
  iceMark = max(iceMark, 0.8 * iceLines(r - sway * 1.4, s * 0.8 + 9.0, 19.0, 0.15 + 0.5 * uWear, 5.0) * used);
  iceMark = max(iceMark, iceArcs(p, 1.9, 0.2 + 0.7 * uWear, 3.0));
  iceMark = max(iceMark, iceArcs(p.yx + 0.83, 2.7, 0.15 + 0.75 * uWear, 11.0));
  iceMark = max(iceMark, 0.8 * iceArcs(p + 5.31, 1.2, 0.6 * uWear, 23.0));
  // ledová tříšť: v nejježděnějším pásu, u mantinelu a po sněžení
  float wall = min(uHalf.x - abs(p.x), uHalf.y - abs(p.y)), edge = 1.0 - smoothstep(0.0, 0.9, wall);
  float n = iceNoise(p * 0.8) * 0.6 + iceNoise(p * 3.1) * 0.4;
  iceDust = clamp((0.12 + 0.5 * uWear) * smoothstep(0.35, 0.8, n) * (0.35 + 0.65 * used) + edge * (0.2 + 0.4 * uWear) * n + 0.35 * uSnowTop * smoothstep(0.4, 0.75, n), 0.0, 0.8);
  float rim = 0.2 + 0.1 * uWear + (0.16 + 0.26 * uWear) * iceNoise(p * 1.7 + 3.0) + 0.14 * iceNoise(p * 9.0), heap = 1.0 - smoothstep(rim * 0.55, rim, wall);
  iceDust = max(iceDust, 0.95 * heap);
  // nestejnoměrně zmrzlá voda pod povrchem
  diffuseColor.rgb *= 0.92 + 0.12 * iceNoise(p * 0.22 + 4.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.80, 0.85, 0.89), vec3(0.95, 0.96, 0.97) * (0.86 + 0.14 * iceNoise(p * 23.0)), heap), iceDust);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.97), iceMark * 0.75);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_ENVMAP
// odraz okolí dělá zrcadlení v obraze, tady zbývá lesk přímého světla
roughnessFactor = 0.32;
#endif
roughnessFactor = clamp(roughnessFactor + 0.55 * iceDust + 0.35 * iceMark, 0.05, 1.0);`)
      // světlo lamp: hladký led ho z větší části zrcadlí jinam, bílá plocha by jinak pod reflektory přepálila obraz
      .replace('#include <lights_physical_fragment>', 'totalEmissiveRadiance *= 0.4;\n#include <lights_physical_fragment>')
      .replace('#include <fog_fragment>', `#include <fog_fragment>
#if defined(USE_ENVMAP) && defined(OPAQUE)
{
  float grazing = 1.0 - saturate(dot(normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), normalize(vViewPosition)));
  float mirror = ${WET_FRESNEL('grazing')} * 0.78 * (1.0 - 0.9 * iceDust) * (1.0 - 0.6 * iceMark);
#ifdef USE_FOG
  mirror *= 1.0 - fogFactor;
#endif
  gl_FragColor = vec4(gl_FragColor.rgb * (1.0 - mirror), -16.0 * mirror);
}
#endif`);
  };
  mat.customProgramCacheKey = () => 'rink-ice';
  applyLampLight(mat, 'ground');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.visible = false;
  return { mesh, wear };
}
