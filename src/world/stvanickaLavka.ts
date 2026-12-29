// Štvanická lávka. DI 500186 (30. 11. 2026), 1000414311609,
// 1000414311819 a 1000414312547, výšky nad 185,1 m Bpv.
// Dvě části severního ramene sdílejí řez nad řekou. Tři ramena
// mají v rozpletu na ostrově jedinou výšku 7,20 m.
const junction = 7.2;
// Terén na holešovickém konci je přibližně o 2,6 m pod výškou DI.
// Do prvního společného řezu tak vede sklon 7,8 %, pak se vracíme na profil DI.
const northernSeam = 4.65;
export const northBank = 1109599005;
export const southBank = 1094085137;
export const island = 1020334256;
export const north = 1020334254;
export const litDecks = new Set([northBank, southBank, island, north]);
// Odbočka má šířku 4,1 m. V celé ploše překryvu se musí shodovat
// i výšky uvnitř pásu, jinak při přepnutí desek vznikne druhý schod.
export const landing = 3;

export function applyProfile(id: number, points: number[], s: number[], ground: number[], heights: number[]) {
  if (!litDecks.has(id)) return;
  const last = s.length - 1;
  const length = s[last];
  for (let i = 0; i <= last; i++) {
    const t = s[i] / length;
    if (id === northBank) {
      heights[i] = ground[0] + (northernSeam - ground[0]) * t;
    } else if (id === island) {
      // Výjezd z ostrova je v terénu níže než v DI. Konec u rozpletu
      // se překrývá s hlavním pásem, proto ho položíme vodorovně.
      heights[i] = ground[0] + (junction - ground[0]) * Math.min(1, s[i] / (length - 4.1));
    } else if (id === southBank) {
      heights[i] = junction + (ground[last] - junction) * Math.max(0, (s[i] - landing) / (length - landing));
    } else {
      const along = points[2 * i + 1];
      if (length - s[i] <= landing + 0.001) {
        heights[i] = junction;
        continue;
      }
      heights[i] =
        along < -1074
          ? northernSeam + ((7.25 - northernSeam) * (along - points[1])) / (-1074 - points[1])
          : along < -1021.27
            ? 7.25 + (0.37 * (along + 1074)) / 52.73
            : junction + (0.42 * (points[2 * last + 1] - along)) / (points[2 * last + 1] + 1021.27);
    }
  }
}
