import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyContactShade, ContactShade } from '../../src/vehicles/contactShade';
import { CAR_ROWS, EXTRA_ROWS, FEET_ROW, groundTable, PITCH_AT, ROOF_AT, TABLE_ROW, TABLE_ROWS } from '../../src/world/groundTable';
import { PITCH_HEAD, PITCH_MARKS, PITCH_MAX } from '../../src/world/pitchMarks';
import { NODES, putRoofNodes } from '../../src/world/roofs';
import { programsLinked } from '../../src/world/ultra/prepare';
import { giveUpGround, ultraGround, watchGroundErrors } from '../../src/world/ultra/groundPatch';
import { roadMaterial } from '../../src/roads/RoadMeshes';
import { ultraMode } from '../../src/render/ultraMode';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => new THREE.Texture() }));
vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceStack: async () => new THREE.DataArrayTexture() }));
afterEach(() => { ultraMode.set(false); vi.restoreAllMocks(); });

describe('tabulka země', () => {
  it('hřiště a střechy se nepřekrývají a vejdou se', () => {
    expect(PITCH_AT + PITCH_MAX * PITCH_HEAD + PITCH_MARKS).toBeLessThanOrEqual(ROOF_AT);
    expect(ROOF_AT + NODES * NODES / 4).toBeLessThanOrEqual(TABLE_ROW * EXTRA_ROWS);
  });
  it('vozidla, hřiště se střechami a lidé mají vlastní řádky a každý nahrává jen své', () => {
    const s = new ContactShade(), t = s.uniforms.uCarPoses.value, data = t.image.data as Float32Array, sedan = { width: 1.8, length: 4.7 };
    expect([t.image.width, t.image.height, data.length]).toEqual([TABLE_ROW, TABLE_ROWS, TABLE_ROW * TABLE_ROWS * 4]);
    const written = (put: () => void) => {
      t.onUpdate?.(t); t.clearUpdateRanges();
      const before = data.slice(); put();
      const rows = new Set<number>(); data.forEach((v, i) => { if (v !== before[i]) rows.add(Math.floor(i / 4 / TABLE_ROW)); });
      const sent = new Set(t.updateRanges.map((r) => r.start / 4 / TABLE_ROW));
      return { rows: [...rows].sort((a, b) => a - b), sent: [...sent].sort((a, b) => a - b) };
    };
    s.flush(); s.beginParking(); s.endParking();
    // plný počet: vozidla až po poslední místo, nejvíc lidí a poslední texel střech
    const cars = written(() => { s.beginParking(); for (let i = 0; i < TABLE_ROW * CAR_ROWS; i++) s.add(i + 1, 1, 1, 1, sedan); s.endParking(); s.beginMoving(true); for (let i = 0; i < TABLE_ROW; i++) s.add(i + 1, 1, 1, 1, sedan); s.end(1); });
    const extra = written(() => { groundTable.vectors(0, Array.from({ length: TABLE_ROW * EXTRA_ROWS }, () => new THREE.Vector4(7, 7, 7, 7))); s.flush(); });
    const feet = written(() => { s.beginFeet(true, 0, 0); for (let i = 0; i < TABLE_ROW * 2; i++) s.addFeet(i + 1, 1, 1, 0.4, 1); s.endFeet(1); });
    const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
    expect(cars.rows).toEqual(range(0, CAR_ROWS));
    expect(extra).toEqual({ rows: range(CAR_ROWS, EXTRA_ROWS), sent: range(CAR_ROWS, EXTRA_ROWS) });
    expect(feet).toEqual({ rows: [FEET_ROW], sent: [FEET_ROW] });
    expect(FEET_ROW).toBe(TABLE_ROWS - 1);
  });
  it('shader země má tabulku deklarovanou jednou a čte z ní vozidla i lidi', () => {
    const mat = new THREE.MeshStandardMaterial(), sh = { uniforms: {}, vertexShader: '', fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    applyContactShade(mat, 'vWorld'); mat.onBeforeCompile(sh, {} as THREE.WebGLRenderer);
    expect(sh.fragmentShader.match(/uniform[^;]*uCarPoses;/g)).toHaveLength(1);
    expect(sh.fragmentShader).toContain('uniform vec3 uFeet;');
    expect(sh.fragmentShader).toContain(`ivec2(id, ${FEET_ROW})`);
    expect(sh.uniforms).toHaveProperty('uFeet');
  });
  it('do textury se dostanou až před kreslením, i bez vozidel, a jen změněné řádky', () => {
    const s = new ContactShade(), t = s.uniforms.uCarPoses.value;
    s.flush(); t.clearUpdateRanges(); t.onUpdate?.(t);
    const nodes = new Uint8Array(NODES * NODES).fill(51); nodes[5] = 255;
    putRoofNodes(nodes);
    s.beginMoving(false); s.end(0.5); s.flush();
    const at = (CAR_ROWS * TABLE_ROW + ROOF_AT) * 4, data = t.image.data as Float32Array;
    expect(data[at]).toBeCloseTo(0.2); expect(data[at + 5]).toBe(1);
    expect(t.updateRanges.every((r) => r.start >= at)).toBe(true);
    expect(t.updateRanges.length).toBe(Math.ceil(NODES * NODES / 4 / TABLE_ROW));
    const v = t.version; s.flush(); expect(t.version).toBe(v);
    groundTable.vectors(PITCH_AT, [new THREE.Vector4(1, 2, 3, 4)]); s.flush();
    expect([...data.slice(CAR_ROWS * TABLE_ROW * 4, CAR_ROWS * TABLE_ROW * 4 + 4)]).toEqual([1, 2, 3, 4]);
  });
});

describe('pojistka podrobné země', () => {
  it('pozná program, který se nesestavil', () => {
    const m = new THREE.Material(), r = (ok: boolean, lost = false) => ({
      getContext: () => ({ LINK_STATUS: 1, isContextLost: () => lost, getProgramParameter: () => ok }),
      properties: { get: () => ({ programs: new Map([['a', { program: {} }]]) }) },
    }) as unknown as THREE.WebGLRenderer;
    expect(programsLinked(r(true), [m])).toBe(true);
    expect(programsLinked(r(false), [m])).toBe(false);
    expect(programsLinked(r(false, true), [m])).toBe(true);
  });
  it('chyba za běhu vrátí běžnou zem natrvalo, cizí chyba se jen vypíše', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mat = roadMaterial(), r = { debug: {} } as THREE.WebGLRenderer;
    ultraGround(mat, () => undefined, () => null);
    const key = mat.customProgramCacheKey();
    ultraMode.set(true); await ultraMode.settled();
    await vi.waitFor(() => expect(mat.customProgramCacheKey()).not.toBe(key));
    watchGroundErrors(r);
    const fail = (source: string) => r.debug.onShaderError!({ getProgramInfoLog: () => 'too many uniforms', getShaderInfoLog: () => '', getShaderSource: () => source } as unknown as WebGLRenderingContext, {} as never, {} as WebGLShader, {} as WebGLShader);
    fail('void main() {}');
    expect(error).toHaveBeenCalledOnce();
    expect(mat.customProgramCacheKey()).not.toBe(key);
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(sh, r);
    fail(sh.fragmentShader);
    expect(mat.customProgramCacheKey()).toBe(key);
    expect(warn).toHaveBeenCalled();
    ultraMode.set(false); ultraMode.set(true); await ultraMode.settled(); giveUpGround();
    await new Promise((done) => setTimeout(done, 20));
    expect(mat.customProgramCacheKey()).toBe(key);
  });
});
