// Větší pole pro shadery země: hřiště a mapa střech. Uniformů zaručuje WebGL 2 ve fragmentu jen 224 a volnou texturu země
// v Ultra nemá, proto leží v řádcích za polohami vozidel v tabulce, kterou země čte tak jako tak (vehicles/contactShade.ts).
import type { Vector4 } from 'three';

/** texelů v řádku tabulky a kolik řádků zabírají vozidla */
export const TABLE_ROW = 256, CAR_ROWS = 16;
/** první texel hřišť a střech, počítáno za vozidly; střechy mají čtyři uzly v texelu */
export const PITCH_AT = 0, ROOF_AT = TABLE_ROW;
export const EXTRA_ROWS = 4;
/** řádek lidí (skvrny u nohou) je za hřišti a střechami; celá tabulka má TABLE_ROWS řádků */
export const FEET_ROW = CAR_ROWS + EXTRA_ROWS, TABLE_ROWS = FEET_ROW + 1;

export const groundTable = {
  data: new Float32Array(TABLE_ROW * EXTRA_ROWS * 4),
  /** roste při každém přepsání řádku */
  versions: new Uint32Array(EXTRA_ROWS),
  touch(at: number, texels: number): void {
    for (let r = Math.floor(at / TABLE_ROW); r * TABLE_ROW < at + texels; r++) this.versions[r]++;
  },
  vectors(at: number, list: readonly Vector4[]): void {
    list.forEach((v, i) => v.toArray(this.data, (at + i) * 4));
    this.touch(at, list.length);
  },
};

/** deklarace tabulky; vkládá ji víc úprav téhož shaderu, platí první */
export const CAR_POSES = /* glsl */ `
#ifndef CAR_POSES
#define CAR_POSES
uniform highp sampler2D uCarPoses;
#endif
`;
export const groundTableGLSL = /* glsl */ `${CAR_POSES}
#ifndef GROUND_TABLE
#define GROUND_TABLE
vec4 groundTable(int i) { return texelFetch(uCarPoses, ivec2(i & ${TABLE_ROW - 1}, ${CAR_ROWS} + i / ${TABLE_ROW}), 0); }
#endif
`;
