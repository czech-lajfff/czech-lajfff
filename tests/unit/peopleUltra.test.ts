import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, BODIES, CUT, archetypeIndex } from '../../src/people/archetypes';
import { GARMENT_BITS, garmentMask, ultraOutfit } from '../../src/people/ultra/ultraLook';
import { ULTRA_BONES, extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { ultraPeople } from '../../src/people/ultra/ultraFlag';
import { BONE, BONE_COUNT } from '../../src/player/avatarPose';
import { bodyDims, makeBones, restJoints } from '../../src/player/avatarRig';
import { DEFAULT_LOOK, HAIR_STYLES, PLAYER_BODIES, lookArch, lookPalette } from '../../src/player/playerLook';

const DIR = 'public/people-ultra';
interface Gltf { asset: { extras: { bones: number[][]; boneNames: string[]; height: number } }; nodes: { name: string }[] }
function glb(id: string): Gltf {
  const b = readFileSync(`${DIR}/${id}.glb`);
  expect(b.toString('latin1', 0, 4)).toBe('glTF');
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as Gltf;
}
const outfit = (over: Partial<typeof DEFAULT_LOOK>, swim = false) => {
  const l = { ...DEFAULT_LOOK, ...over };
  return ultraOutfit(lookArch(l), l.hair === 'shaved' ? 'crop' : l.hair, lookPalette(l), swim);
};

describe('postavy Ultra', () => {
  it('bez přepínače jsou vypnuté', () => expect(ultraPeople()).toBe(false));

  it('prvních 14 kostí je kostra hry ve stejném pořadí', () => {
    for (const [name, i] of Object.entries(BONE)) expect(ULTRA_BONES[i]).toBe(name);
  });

  it.each(BODIES.map((b, i) => [b.id, i] as const))('soubor %s sedí na kostru hry a má všechny díly', (id, body) => {
    const g = glb(id), names = new Set(g.nodes.map(n => n.name)), joints = restJoints(bodyDims(body));
    expect(g.asset.extras.boneNames).toEqual([...ULTRA_BONES]);
    for (let i = 0; i < BONE_COUNT; i++) for (let k = 0; k < 3; k++) expect(g.asset.extras.bones[i][k], `${id} ${ULTRA_BONES[i]}`).toBeCloseTo(joints[i][k], 3);
    for (const n of ['skin', 'eyes', 'brows', 'lashes', 'scarf', ...HAIR_STYLES.map(h => `hair-${h}`)]) expect(names, n).toContain(n);
    // každý střih, který tělo ve hře nosí
    for (const cut of BODIES[body].cuts) for (const g2 of ultraOutfit(archetypeIndex(body, cut), undefined, lookPalette(DEFAULT_LOOK)).garments) expect(names, g2).toContain(g2);
  });

  it('délka rukávů a nohavic se pozná z palety, zimní střih má čepici a šálu', () => {
    expect(outfit({}).garments).toEqual(['shirt', 'jeans', 'shoes']);
    expect(outfit({ sleeves: 'short', legs: 'bare' }).garments).toEqual(['tee', 'shorts', 'shoes']);
    expect(outfit({ body: 'woman', cut: 'skirt' }).garments).toEqual(['shirt', 'skirt', 'shoes']);
    expect(outfit({ cut: 'coat-winter' })).toMatchObject({ garments: ['coat', 'jeans', 'shoes', 'cap'], scarf: true });
    expect(outfit({ body: 'senior-man', cut: 'jacket-winter' }).garments).toContain('hat');
    expect(outfit({}, true).garments).toEqual(['shorts']);
    expect(outfit({ body: 'woman' }, true)).toMatchObject({ garments: [], swimsuit: true });
  });

  it('všechna těla a účesy hráče mají díly', () => {
    for (const body of PLAYER_BODIES) for (const hair of HAIR_STYLES) expect(outfit({ body, hair })).toMatchObject({ body, hair });
    expect(ARCHETYPES.some(a => a.cut === CUT.SKIRT)).toBe(true);
  });

  it('bity zakrytí odpovídají nástroji, který data tvoří', () => {
    const src = readFileSync('tools/people-ultra/build.py', 'utf8');
    expect(src).toContain(`enumerate([${GARMENT_BITS.map(g => `'${g}'`).join(', ')}])`);
    expect(garmentMask(['tee', 'jeans'])).toBe(0b10001);
  });

  it('poloviční kosti jdou s kloubem napůl a po uklizení nezůstanou v kostře hry', () => {
    const dims = bodyDims(0), game = makeBones(dims), rest = glb('man').asset.extras.bones, root = new THREE.Group();
    root.add(game[BONE.PELVIS]);
    const count = () => { let n = 0; root.traverse(() => n++); return n; };
    const before = count(), rig = extendSkeleton(game, rest);
    root.updateMatrixWorld(true);
    // klidová póza nic nedeformuje
    const m = new THREE.Matrix4();
    rig.bones.forEach((b, i) => {
      m.multiplyMatrices(b.matrixWorld, rig.skeleton.boneInverses[i]);
      m.elements.forEach((v, k) => expect(v, ULTRA_BONES[i]).toBeCloseTo(k % 5 === 0 ? 1 : 0, 3));
    });
    game[BONE.L_SHIN].rotation.x = 1.2;
    root.updateMatrixWorld(true);
    expect(rig.bones[ultraBone('L_KNEE_HALF')].rotation.x).toBeCloseTo(0.6, 5);
    rig.dispose();
    expect(count()).toBe(before);
  });

  it('žádný soubor nepřesáhne 10 MB', () => {
    expect(existsSync(DIR)).toBe(true);
    for (const f of readdirSync(DIR)) expect(statSync(`${DIR}/${f}`).size, f).toBeLessThan(10 * 1024 * 1024);
  });
});
