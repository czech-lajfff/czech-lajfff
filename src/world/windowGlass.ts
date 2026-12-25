// Společné sklo oken pro celé město: domy a Hrad (Buildings.ts, castle/castleFacade.ts), fasády Ultra (ultra/facadeShader.ts)
// a podrobné památky (ultra/landmarks/stone.ts). Neosvětlené okno je tmavé a vidět je na něm hlavně odraz.
//
// Reflektory a lampy přičítají barvu plochy krát světlo. Sklo světlo propustí dovnitř a nerozptýlí ho, proto má v noci
// tak malou odrazivost: jinak by z nasvíceného průčelí byla jednolitě šedá okna.

/** barva skla ve dne bez odrazu (lineární), k ní náhodně 0–`GLASS_VARIES` okno od okna */
export const GLASS_DAY = [0.05, 0.062, 0.075] as const;
export const GLASS_VARIES = 0.05;
/** nejvyšší odrazivost skla a toho, co je za ním, při plné noci */
export const GLASS_NIGHT_MAX = 0.014;
/** totéž pro místnost nakreslenou shaderem Ultra: záclony a závěsy jsou za tmavým sklem slabě znát */
export const GLASS_ROOM_MAX = 0.028;
/** rozsvícená místnost za sklem (lineární): na ní se drží světlo reflektorů a lamp, samotná záře okna je zvlášť (`lit`) */
export const GLASS_LIT = [0.21, 0.165, 0.115] as const;
/** odrazivost dvojitého skla při kolmém pohledu ve dne a v noci */
export const GLASS_MIRROR = { day: 0.16, night: 0.1 } as const;

const f = (v: number): string => v.toFixed(4);
export const GLASS_DAY_GLSL = `vec3(${GLASS_DAY.map(f).join(', ')})`;

/**
 * GLSL bez závislostí:
 *  - `glassNight(barva, kolik)` ztmaví sklo v noci (`kolik` = podíl skla × noc),
 *  - `glassNight(barva, kolik, svítí, místnost)` totéž, ale za rozsvíceným oknem (`svítí` > 0) je vidět světlá místnost;
 *    kde už ji shader nakreslil (`místnost` ≥ 1), zůstane beze změny a za tmavým sklem se jen zeslabí,
 *  - `glassMirror(noc, grazing)` = podíl odrazu, `grazing` = 1 − cos úhlu pohledu,
 *  - `paneTilt(id)` = náklon jedné tabulky: skla nejsou v rámech usazená stejně, každé zrcadlí kousek jiné oblohy.
 */
export const GLASS_GLSL = /* glsl */ `
vec3 glassNight(vec3 c, float amount) { return mix(c, min(c * 0.25, vec3(${f(GLASS_NIGHT_MAX)})), amount); }
vec3 glassNight(vec3 c, float amount, float lit, float room) {
  vec3 dim = c * min(0.3, ${f(GLASS_ROOM_MAX)} / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4));
  return mix(room > 0.5 ? mix(c, dim, amount) : glassNight(c, amount), mix(c, vec3(${GLASS_LIT.map(f).join(', ')}), amount * step(room, 0.5)), step(0.001, lit));
}
float glassMirror(float night, float grazing) { float g2 = grazing * grazing; return mix(${f(GLASS_MIRROR.day)}, ${f(GLASS_MIRROR.night)}, night) + 0.78 * g2 * g2 * grazing; }
vec2 paneTilt(vec3 id) {
  if (id == vec3(0.0)) return vec2(0.0);
  vec3 q = fract(id * vec3(0.1031, 0.1130, 0.1237)); q += dot(q, q.yzx + 33.33);
  return (fract(vec2(q.x + q.y, q.x + q.z) * q.zy) - 0.5) * 0.06;
}`;

/**
 * Odraz ve skle bez mapy odlesků (nízká až vysoká úroveň): silueta protějších střech, nad ní obloha, v noci dole světla ulice.
 * Všechny směry jsou v prostoru kamery; `up` = svislice, `side` = vodorovně podél stěny, `sky` = barva mlhy u obzoru.
 */
export const STREET_MIRROR_GLSL = /* glsl */ `
vec3 streetMirror(vec3 rd, vec3 up, vec3 side, vec3 sky, float height, float night, float seed) {
  float ry = dot(rd, up), az = dot(rd, side) * 4.0 + seed;
  float roofs = 0.27 + 0.13 * sin(az * 2.1) * sin(az * 0.9 + 1.3) - 0.012 * min(height, 20.0);
  vec3 above = mix(sky * 1.05, sky * vec3(0.50, 0.68, 0.98), smoothstep(0.0, 0.75, ry));
  vec3 street = sky * vec3(0.36, 0.33, 0.29) * (0.85 + 0.15 * sin(az * 7.0));
  float lamp = pow(max(0.0, sin(az * 3.7)), 12.0) * smoothstep(0.16, 0.02, abs(ry - 0.04));
  street = mix(street, vec3(0.045, 0.030, 0.016) + vec3(0.55, 0.38, 0.20) * lamp, night);
  return mix(street, above, smoothstep(roofs - 0.04, roofs + 0.04, ry));
}`;
