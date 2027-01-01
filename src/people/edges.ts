// Okraje oděvu na nízké až vysoké (#1778): límec, manžety a spodní lemy mají o jemný krok jinou barvu než látka.
// Bez trojúhelníků navíc: sítě LOD0 a LOD1 nesou ve třetí složce `aRig` jen polohu okraje (záporná hodnota), barvu spočítá
// vertex shader. LOD2 a statická úroveň okraj nemají, v pixelu stojí okraj jedno porovnání. V Ultra se do programu nepřeloží.
import { PART } from './rig';

const clampInside = (inside: number): number => Math.max(-1, Math.min(0.5, inside));
/** síla `aRig.z` pro límec a manžety; `inside` = o kolik metrů leží vrchol v pruhu (záporné = mimo něj) */
export const edgeCode = (inside: number): number => -(2 + clampInside(inside));
/** totéž pro spodní lem, který má vlastní pravidlo barvy */
export const hemCode = (inside: number): number => -(6 + clampInside(inside));
/** konec předloktí LOD1, který má barvu dlaně nebo rukavic */
export const handCode = (inside: number): number => -(10 + clampInside(inside));

/** kroky jasu od nejjemnějšího, meze a nejmenší odstup od kůže a vlasů (vše v odmocnině lineárního jasu) */
const STEPS = [0.09, 0.2, 0.31], LOW = 0.06, HIGH = 0.97, CLEAR = 0.05;
/** látka tmavší než tohle se u límce a manžet zkouší nejdřív zesvětlit, ostatní ztmavit */
const DARK = 0.3;
/**
 * skoro černá látka (odmocnina nejsilnější lineární složky; podle jasu by sem spadl i sytý vínový kabát a jeho
 * světlejší lem svítil): lem je nepatrně světlejší, sukně zůstane bez lemu
 */
const NEAR_BLACK = 0.22, HEM_LIFT = 0.06;

/**
 * Jas límce a manžet k látce o jasu `cloth`: nejjemnější krok, který nesplyne s kůží ani s vlasy. Tmavá látka se
 * nejdřív zesvětlí, ostatní ztmaví, opačný směr přijde na řadu jen kvůli kůži a vlasům. Shoduje se s `edgePick`.
 */
export function edgeLevel(cloth: number, skin: number, hair: number): number {
  const way = cloth < DARK ? 1 : -1;
  let best = cloth, score = -1;
  for (const d of STEPS) {
    for (const x of [cloth + way * d, cloth - way * d]) {
      if (x < LOW || x > HIGH) continue;
      const s = Math.min(Math.abs(x - skin), Math.abs(x - hair));
      if (s >= CLEAR) return x;
      if (s > score) { score = s; best = x; }
    }
  }
  return best;
}

/**
 * Jas spodního lemu k látce o jasu `cloth` a nejsilnější složce `peak`: o krok tmavší, u skoro černé nepatrně
 * světlejší; `null` = bez lemu. Shoduje se s `edgeHem`.
 */
export function hemLevel(cloth: number, peak: number, skirt: boolean): number | null {
  return peak >= NEAR_BLACK ? cloth - STEPS[0] : skirt ? null : cloth + HEM_LIFT;
}

/** jeden vektor: barva okraje a v `w` poloha v pruhu (kladná = v okraji) */
export const EDGE_VARYINGS = 'varying vec4 vEdge;';

export const EDGE_GLSL = /* glsl */ `
float edgeLevel(vec3 c) { return sqrt(dot(c, vec3(0.2126, 0.7152, 0.0722))); }
float edgePick(float v, float vs, float vh) {
  float best = v, score = -1.0, way = v < ${DARK} ? 1.0 : -1.0;
  for (int i = 0; i < ${2 * STEPS.length} && score < ${CLEAR}; i++) {
    float d = i < 2 ? ${STEPS[0]} : i < 4 ? ${STEPS[1]} : ${STEPS[2]};
    float x = v + (i == 0 || i == 2 || i == 4 ? way : -way) * d;
    if (x < ${LOW} || x > ${HIGH}) continue;
    float s = min(abs(x - vs), abs(x - vh));
    if (s > score) { score = s; best = x; }
  }
  return best;
}
float edgeHem(vec3 c, float v, bool skirt) { return sqrt(max(c.r, max(c.g, c.b))) >= ${NEAR_BLACK} ? v - ${STEPS[0]} : skirt ? -1.0 : v + ${HEM_LIFT}; }
// poměr barev drží odstín; šedá se přidá jen tam, kde by některá složka přetekla
vec3 edgeTint(vec3 cloth, float v, float to) {
  float k = min(to * to / max(v * v, 0.00001), 1.0 / max(max(cloth.r, max(cloth.g, cloth.b)), 0.00001));
  return cloth * k + max(0.0, to * to - v * v * k);
}`;

/**
 * Po výpočtu `vPeopleColor`; čte `RIG`, `part`, `tone`, `suit` a paletu přes `base` (texel 0: kůže, vlasy, svršek,
 * spodek). Holá paže (rukáv v barvě kůže) ani holá či jinak barevná holeň okraj nemají. Lem spodku má jen sukně
 * (nohavice ho mají na holeni).
 */
export const edgeVertex = (base: string, extra: string): string => /* glsl */ `
    vEdge = vec4(0.0, 0.0, 0.0, -1.0);
    if (RIG.z < -0.5 && suit == 0.0) {
      vec4 base = ${base};
      float skin = base.x < 0.0 ? -base.x - 1.0 : base.x, own = tone < 0.0 ? -tone - 1.0 : tone;
      if (RIG.z < -8.5) {
        vec4 ext = ${extra};
        vEdge = vec4(peopleUnpack(ext.z > 0.5 && glovesDrawn(int(ext.w + 0.5)) ? ext.z : skin), -RIG.z - 10.0);
      } else if (!(sleeve && own == skin) && (part != ${PART.SHIN} || own == base.w)) {
        bool hem = RIG.z < -4.5;
        float v = edgeLevel(vPeopleColor);
        float to = hem ? edgeHem(vPeopleColor, v, part == ${PART.BOTTOM}) : edgePick(v, edgeLevel(peopleUnpack(skin)), edgeLevel(peopleUnpack(base.y)));
        if (to >= 0.0) vEdge = vec4(edgeTint(vPeopleColor, v, to), -RIG.z - (hem ? 6.0 : 2.0));
      }
    }`;

export const EDGE_FRAGMENT = /* glsl */ `
  if (vEdge.w > 0.0) peopleTone = vEdge.rgb;
`;
