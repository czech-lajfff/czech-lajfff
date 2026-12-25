// Sníh na vozovkách mostů v nízké až vysoké kvalitě: rozježděný stejně jako v ulicích (`roadSnow` v roads/RoadMeshes.ts)
// a pod lampami mírně ztlumený. Chodníky, římsy a zábradlí zůstávají bílé. Ultra má vlastní povrch (ultra/bridgeSurface.ts).
import * as THREE from 'three';
import { toLocal } from '../geo/proj';
import { deckFrame } from './bridgeEdges';
import { HISTORIC_DECKS, LEGII } from './historicBridgeLayout';
import { PALACKEHO_FRAME as palackeho, PALACKEHO_ROAD as ROAD } from './palackehoLayout';
import { snowTame } from './ultra/snowTame';

const spec = HISTORIC_DECKS.find((d) => d.name === LEGII)!, [ax, az] = toLocal(...spec.a), [bx, bz] = toLocal(...spec.b), legii = deckFrame(ax, az, bx, bz);
const start = palackeho.at(0), v2 = (x: number, y: number) => `vec2(${x.toFixed(6)}, ${y.toFixed(6)})`;

/**
 * Směr jízdy na mostě v bodě `vBW`: `along` podél, `turn` = směr napříč a podél ve světě, `q` = poloha v těchto osách v metrech,
 * `lanes` = směr je známý (Palackého most a most Legií), `lane` = šířka pruhu.
 */
export const bridgeLanes = /* glsl */ `vec2 along = ${v2(palackeho.ux, palackeho.uz)}, d = vBW.xz - ${v2(start.x, start.z)}, dl = vBW.xz - ${v2(ax, az)}; float sl = dot(dl, ${v2(legii.ux, legii.uz)});
  bool legii = sl > -8.0 && sl < ${(legii.length + 8).toFixed(1)} && abs(dot(dl, ${v2(-legii.uz, legii.ux)})) < ${(spec.hw + 1).toFixed(2)};
  if (legii) { along = ${v2(legii.ux, legii.uz)}; d = dl; }
  mat2 turn = mat2(vec2(-along.y, along.x), along);
  vec2 q = d * turn; float lane = legii ? 3.2 : ${(ROAD / 2).toFixed(3)};
  bool lanes = legii || abs(q.x) < ${(ROAD + 0.2).toFixed(2)} && q.y > -1.0 && q.y < ${(palackeho.length + 1).toFixed(1)};`;

const plowed = /* glsl */ `
#ifndef BRIDGE_ULTRA
if (uSnowTop > 0.0) {
  ${bridgeLanes}
  float px = max(fwidth(vBW.x), fwidth(vBW.z));
  if (normalize(vBN).y > 0.7) {
    if (bridgeTone(vColor.rgb, uBridgeRoad[1])) bridgeKeep = 0.1; // hlavu kolejnice kola čistí
    bool kampa = bridgeTone(vColor.rgb, uKampa) && kampaSpot(vBW.xz).z < 0.0; // mostek na Kampu: jeden pár stop uprostřed vozovky
    if (kampa) { lane = 3.8; lanes = true; q.x = kampaSpot(vBW.xz).x + 1.9; }
    if (kampa || bridgeTone(vColor.rgb, uBridgeRoad[0])) {
      float drift = bridgeCloud(mod(vBW.xz * 0.83, 256.0));
      // kde se směr jízdy nezná a v dálce, zůstává průměr stop
      float wheel = abs(q.x) > 2.0 * lane ? 0.8 : abs(abs(mod(q.x, lane) - lane * 0.5) - 0.76);
      float slush = mix(lanes ? smoothstep(0.08, 0.39, wheel + 0.19 * (drift - 0.5)) : 0.6, 0.6, smoothstep(0.15, 0.6, px));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.115, 0.09), uSnowTop * slush * (0.25 + 0.35 * drift));
      bridgeKeep = 0.015 + slush * (0.035 + drift * 0.12);
    }
  }
}
#endif`;

/** barvy vozovky a kolejnic v dávce mostů */
const ROAD_TONES = ['#48484a', '#77767a'];

/** volat po `applySnow(mat, 0.8)` a `applyLampLight` */
export function plowBridges(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uBridgeRoad = { value: ROAD_TONES.map((c) => new THREE.Color(c)) };
    const put = (from: string, to: string): void => {
      if (sh.fragmentShader.split(from).length !== 2) throw new Error(`Sníh na mostech: v shaderu není právě jednou ${from}`);
      sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
    };
    put('void main() {', 'uniform vec3 uBridgeRoad[2]; float bridgeKeep = 0.8;\nvoid main() {');
    put('#include <roughnessmap_fragment>', `${plowed}\n#include <roughnessmap_fragment>`);
    put('snowTop = uSnowTop * 0.80;', 'snowTop = uSnowTop * bridgeKeep;');
    put('#include <emissivemap_fragment>', `#ifndef BRIDGE_ULTRA\n${snowTame('uSnowTop * 0.5 * smoothstep(0.3, 0.62, normalize(vBN).y)')}\n#endif\n#include <emissivemap_fragment>`);
  };
  mat.customProgramCacheKey = () => `${key}|most-snih`;
}
