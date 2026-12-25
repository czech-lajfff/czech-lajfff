/** počet různých semínek značek; prvočíslo, aby se posuny druhu a barvy nesešly (shader `plateInk` snese hodnoty do 8 tisíc přesně) */
const PLATES = 7919;
const textHash = (s: string): number => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % PLATES; return h; };

/** semínko registrační značky: stejný vůz na stejném místě má vždy stejnou, jiný druh nebo barva na témže místě jinou */
export function plateSeed(type: string, color: string, x: number, z: number): number {
  const place = Math.abs(Math.round(x * 7 + z * 13)) % PLATES;
  return (place + textHash(type) * 97 + textHash(color.toLowerCase()) * 389) % PLATES + 1;
}
