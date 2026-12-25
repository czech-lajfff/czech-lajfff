import { nightOnly } from './nightVariant';
import { INDOOR_FLOOR } from './passageFloor';
import { PASSAGE_PLASTER, passageGLSL } from './passageShape';

/**
 * Denní světlo v průchodech Hradu (#1411): značka omítky v aFac nese v rámci tolerance passageGLSL i vzdálenost od obou
 * ústí v metrech. Podél chodby roste lineárně, přechod proto nestojí žádný vrchol navíc.
 */
export const DAY_CODE = 0.002;
/** Koncová zeď je k vlastnímu ústí zády: ozáří ji jen odraz, jako by ležela o tolik metrů dál. */
export const DAY_BACK = 4;
/** útlum od ústí v metrech, jas hluboko uvnitř a přírůstek u ústí */
const REACH = 3, DEEP = 0.65, GAIN = 0.6;
/** Rozpětí šumu, asi jeden stupeň osmibitového obrazu: pozvolný přechod by jinak na hladké zdi kreslil svislé pruhy. */
const GRAIN = 0.03;
export const passageMark = (a: number, b: number): [number, number] => [PASSAGE_PLASTER[0] + a * DAY_CODE, PASSAGE_PLASTER[1] + b * DAY_CODE];
/** násobek barvy omítky ve dne podle vzdálenosti od obou ústí, stejný výpočet jako v shaderu, jen bez šumu */
export const passageDaylight = (a: number, b: number): number => {
  const e = (d: number): number => 1 / (1 + (Math.max(d, 0) / REACH) ** 2);
  return DEEP + GAIN * Math.min(e(a) + e(b), 1.1);
};
const f = (x: number): string => x.toFixed(3);
/** jen stěny a stropy chodeb Hradu (vWal.z = výška nad dlažbou + 1, tedy 0,5 až 50), v noci beze změny; v Ultra světlo uvnitř stíní AO, proto se nepoužije */
export const passageDayGLSL = `
if ${passageGLSL(PASSAGE_PLASTER)} if (vWal.z > 0.5 && vWal.z < 50.0 && !${INDOOR_FLOOR}) {
  vec2 d = max((vFac.xy - vec2(${f(PASSAGE_PLASTER[0])}, ${f(PASSAGE_PLASTER[1])})) / ${f(DAY_CODE)}, 0.0) / ${f(REACH)};
  float day = ${f(DEEP)} + ${f(GAIN)} * min(1.0 / (1.0 + d.x * d.x) + 1.0 / (1.0 + d.y * d.y), 1.1);
  day *= 1.0 + ${f(GRAIN)} * (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5);
  ${nightOnly('day = mix(day, 1.0, uNight);')}
  diffuseColor.rgb *= day;
}
`;
