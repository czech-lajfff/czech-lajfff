import { applyGroundWeather } from '../../src/city/Weather';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Metro, metroPassengerCount, metroRideDuration, metroRideProgress, metroRideVisualDistance } from '../../src/transit/Metro';
import { tunnelMesh } from '../../src/roads/tunnelMesh';

describe('metro cutscene path', () => {
  it.each([
    ['Můstek', ['A', 'B'], 'Národní třída', ['B'], 'B'],
    ['Muzeum', ['A', 'C'], 'I. P. Pavlova', ['C'], 'C'],
    ['Florenc', ['B', 'C'], 'Vltavská', ['C'], 'C'],
    ['Národní třída', ['B'], 'Staroměstská', ['A'], 'B'],
  ] as const)('pruh vozu bez Ultra při odjezdu z %s odpovídá prvnímu úseku', async (name, lines, dest, target, first) => {
    let built: string | undefined, ready: Promise<void> | undefined;
    const fake = {
      ctx: {
        time: { seconds: 0 }, player: {}, audio: { announce() {} }, economy: { hasValidTicket: () => true },
        fade: (fn: () => Promise<void>) => { ready = fn(); },
      },
      buildTunnel(_length: number, line: string) {
        built = line;
        return { scene: new THREE.Scene(), carriage: new THREE.Group() };
      },
      dressStations() { return {}; },
      setPassengerCamera() {},
    };
    const station = { name, lines }, to = { name: dest, lines: target };
    type Start = (this: typeof fake, from: typeof station, end: typeof to, info: { stops: string[] }) => void;
    (Metro.prototype as unknown as { start: Start }).start.call(fake, station, to, { stops: [dest] });
    await ready;
    expect(built).toBe(first);
  });

  it('keeps the existing stop-count timing while clamping visual progress', () => {
    expect(metroRideDuration(1)).toBeCloseTo(4.6);
    expect(metroRideDuration(4)).toBeCloseTo(9.4);
    expect(metroRideDuration(8)).toBe(10);
    expect(metroRideProgress(-1, 5)).toBe(0);
    expect(metroRideProgress(2.5, 5)).toBe(0.5);
    expect(metroRideProgress(6, 5)).toBe(1);
    expect(metroRideProgress(2, 0)).toBe(1);
  });

  it('uses the shared tunnel generator for an open metro lining, without road portal caps', () => {
    const bore = {
      id: -1,
      halfWidth: 3.2,
      axis: [{ x: 0, z: 0, y: 0 }, { x: 0, z: -80, y: 0 }],
    };
    const road = tunnelMesh(bore);
    const metro = tunnelMesh(bore, undefined, { value: 0 }, { appearance: 'metro', openEnds: true });

    expect(metro.name).toBe('Silniční tunel');
    expect(metro.geometry.getAttribute('section').count).toBeGreaterThan(0);
    expect(metro.geometry.index!.count).toBeLessThan(road.geometry.index!.count);
    expect(metro.geometry.index!.count).toBeGreaterThan(0);
    expect(metro.visible).toBe(false); // The caller explicitly enables it in the metro scene.
  });

  it('maps visible track length to the unchanged cutscene duration', () => {
    expect(metroRideVisualDistance(metroRideDuration(1))).toBeCloseTo(92);
    expect(metroRideVisualDistance(10)).toBe(200);
  });

  it('uses the hour of day to vary the shared carriage crowd', () => {
    expect(metroPassengerCount(8)).toBeGreaterThan(metroPassengerCount(2));
    expect(metroPassengerCount(18)).toBeGreaterThan(metroPassengerCount(12));
    expect(metroPassengerCount(12)).toBeGreaterThanOrEqual(6);
    expect(metroPassengerCount(12)).toBeLessThanOrEqual(11);
  });

  it('po jízdě uvolní geometrie, materiály i instancované buffery scény metra', () => {
    const scene = new THREE.Scene();
    const disposed: string[] = [];
    const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshStandardMaterial();
    const inst = new THREE.InstancedMesh(geo, mat, 2);
    geo.addEventListener('dispose', () => disposed.push('geo'));
    mat.addEventListener('dispose', () => disposed.push('mat'));
    inst.addEventListener('dispose', () => disposed.push('inst'));
    scene.add(inst);
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1), sharedMat = new THREE.MeshBasicMaterial();
    sharedGeo.userData.shared = true;
    sharedMat.userData.shared = true;
    sharedGeo.addEventListener('dispose', () => disposed.push('shared-geo'));
    sharedMat.addEventListener('dispose', () => disposed.push('shared-mat'));
    const shared = new THREE.Mesh(sharedGeo, sharedMat);
    shared.userData.shared = true;
    scene.add(shared);
    const fake = {
      scene: scene as THREE.Scene | null,
      passengers: { clear: () => disposed.push('people') },
      passengerPeople: { mesh: new THREE.Object3D() },
    };
    (Metro.prototype as unknown as { disposeRideScene(this: typeof fake): void }).disposeRideScene.call(fake);
    expect(disposed).toContain('people');
    expect(disposed).toContain('inst');
    expect(disposed.filter((x) => x === 'geo')).toHaveLength(1);
    expect(disposed.filter((x) => x === 'mat')).toHaveLength(1);
    expect(disposed).not.toContain('shared-geo');
    expect(disposed).not.toContain('shared-mat');
    expect(fake.scene).toBeNull();
  });
});

it('mlhu podle hloubky počítá jen silniční tunel a jen ve scéně s mlhou, metro ji nemá', () => {
  const bore = { id: -1, halfWidth: 4, axis: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 60 }] };
  const fragment = (options?: Parameters<typeof tunnelMesh>[3]) => {
    const material = tunnelMesh(bore, undefined, { value: 0 }, options).material as THREE.MeshStandardMaterial;
    const shader = { uniforms: {}, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    return shader.fragmentShader;
  };
  const metro = fragment({ appearance: 'metro', openEnds: true });
  expect(metro).not.toContain('vFogDepth');
  expect(metro).not.toContain('gl_FragColor.a');
  const road = fragment(), from = road.indexOf('#ifdef USE_FOG'), to = road.indexOf('#endif', from);
  expect(road.slice(from, to)).toContain('vFogDepth - ');
  expect(road.slice(from, to)).toContain('uTunnelAhead > 0.0 ? 0.0'); // kamera uvnitř: celý paprsek po troubě je bez mlhy
  expect(road).toContain('gl_FragColor.a = 64.0 + vSection.w'); // průchod oparu Ultra podle ní pozná hloubku v tunelu
  expect(road.slice(0, from) + road.slice(to)).not.toContain('vFogDepth');
});

it('vozovka v zářezu moká jako silnice a uvnitř tunelu osychá, metro mokro nemá', () => {
  const bore = { id: -1, halfWidth: 4, axis: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 60 }] };
  const uniforms = { uWet: { value: 1 }, uSnowCover: { value: 0 }, uWetSky: { value: new THREE.Color() }, uWetNight: { value: 0 }, uRoof: { value: null }, uRoofAt: { value: new THREE.Vector3() }, uRoofBase: { value: new THREE.Vector2() } };
  const build = (appearance: 'road' | 'metro', wet = true) => {
    const material = tunnelMesh(bore, undefined, { value: 0 }, { appearance, wet: wet ? (m) => applyGroundWeather(m, uniforms, false) : undefined }).material as THREE.MeshStandardMaterial;
    const shader = { uniforms: {} as Record<string, unknown>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    return { ...shader, key: material.customProgramCacheKey() };
  };
  const road = build('road');
  expect(road.uniforms.uWet).toBe(uniforms.uWet);
  expect(road.vertexShader).toContain('vBW=position');
  // venku film a kaluže z `applyGroundWeather`, uvnitř útlum podle hloubky za ústím
  expect(road.fragmentShader).toContain('bridgeWetClass = k > 4.5 ? 1.00 : 0.0');
  expect(road.fragmentShader).toContain('wetMask = wetHere * wetSurfaceClass');
  expect(road.fragmentShader).toMatch(/float damp = road \? uWet \* 1\.00 \* \(1\.0 - smoothstep\(0\.0, 14\.0, vSection\.w\)\)/);
  // sníh vozovku skládá znovu z barvy uložené před mokrem, ztmavení se nesmí ztratit
  const repaint = (s: string) => s.match(/if \(k > 4\.5\) diffuseColor\.rgb = [^;]*;/)![0];
  expect(repaint(road.fragmentShader)).toContain('* (1.0 - wetMask * 0.36 - puddleWet * 0.16)');
  expect(road.fragmentShader.indexOf('puddleWet = wetPuddleMask')).toBeLessThan(road.fragmentShader.indexOf('if (k > 4.5) diffuseColor.rgb'));
  expect(repaint(build('road', false).fragmentShader)).not.toContain('wetMask');
  expect(build('road', false).key).not.toBe(road.key);
  expect(build('metro').fragmentShader).not.toContain('uWet');
});
