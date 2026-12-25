// Počasí pro samostatný život (#259). Každý pražský den má vlastní sled z klimatického modelu podle data, takže
// výsledek nezávisí na tom, kdy a po jakých částech se počítá. Skutečné počasí za uplynulé dny simulace neukládá.
import { mulberry32 } from '../core/util';
import { pragueClock } from '../core/GameTime';
import { extendSegments, segmentAt, type WeatherSegment, type WeatherType } from '../city/weatherModel';

const days = new Map<number, WeatherSegment[]>();
export function autoWeather(ms: number): WeatherType {
  const { day, seconds } = pragueClock(ms);
  let segs = days.get(day);
  if (!segs) {
    segs = [];
    const month = new Date(day * 86_400_000).getUTCMonth();
    extendSegments(segs, (day + 1) * 24, mulberry32(day * 7919), () => month, day * 24);
    if (days.size > 40) days.clear();
    days.set(day, segs);
  }
  return segs[Math.max(0, segmentAt(segs, day * 24 + seconds / 3600))].type;
}
export const autoWet = (ms: number) => { const w = autoWeather(ms); return w === 'rain' || w === 'snow'; };
