// Pořadatel pro rok 2026 uvádí soboty 31. ledna až 19. prosince.
// V ostatních letech používáme obvyklé období únor až poslední sobota před Vánoci.
export function riversideMarket(date: Date, hour: number): boolean {
  const m = date.getMonth(), d = date.getDate();
  const season = (m > 0 || (date.getFullYear() === 2026 && d === 31)) && (m !== 11 || d < 24);
  return season && date.getDay() === 6 && hour >= 8 && hour < 14;
}

// Letní paluby a posezení u vody; nejde o provozní dobu konkrétního podniku.
export const riversideSummer = (date: Date) => date.getMonth() >= 4 && date.getMonth() <= 9;
