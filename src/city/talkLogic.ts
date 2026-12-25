type Place = 'park' | 'square' | 'street';

/** Semínko postavy vybírá téma a obměnu; místo, hodina i srážky pocházejí z právě hrané scény. */
export function dialogue(seed: number, hour: number, place: Place, rain: number, snow: number) {
  const hello = hour < 5 ? 'night' : hour < 10 ? 'morning' : hour < 18 ? 'day' : 'evening';
  const n = seed >>> 0;
  let topic: Place | 'rain' | 'snow' | 'early' | 'late' = place;
  if (n % 3 !== 0 && snow > 0.25) topic = 'snow';
  else if (n % 3 !== 0 && rain > 0.25) topic = 'rain';
  else if (n % 3 === 1 && hello !== 'day') topic = hello === 'morning' ? 'early' : 'late';
  const variant = Math.floor(n / 3) % 3 as 0 | 1 | 2;
  return { hello: `talk.${hello}`, reply: `talk.${topic}${variant}` } as const;
}
