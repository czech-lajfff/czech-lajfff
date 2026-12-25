// Jediný zdroj postupu: rozdíl plynulých sekund GameTime.abs, nikoli doba od vstupu.
export const MUNICIPAL_LATE = 120; // herní odhad; sraz skupiny ve vestibulu
export const MUNICIPAL_DURATION = 60 * 60;
export const MUNICIPAL_MAYOR_OPEN = 32 * 60;

export interface MunicipalTicket {
  start: number;
  minute: number;
  language: 'cs' | 'en' | 'fr';
  admitted: boolean;
}

export function municipalTicket(abs: number, seconds: number, [minute, language]: readonly [number, MunicipalTicket['language']]): MunicipalTicket {
  return { start: Math.round(abs - seconds + minute * 60), minute, language, admitted: false };
}

export function sanitizeMunicipalTicket(raw: unknown): MunicipalTicket | undefined {
  if (typeof raw !== 'object' || raw === null) return;
  const { start, minute, language, admitted } = raw as Partial<MunicipalTicket>;
  if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0 ||
      typeof minute !== 'number' || !Number.isInteger(minute) || minute < 0 || minute >= 1440 ||
      (language !== 'cs' && language !== 'en' && language !== 'fr') || typeof admitted !== 'boolean') return;
  return { start, minute, language, admitted };
}

export function municipalPhase(ticket: MunicipalTicket, abs: number) {
  const elapsed = abs - ticket.start;
  if (ticket.admitted) return elapsed < MUNICIPAL_DURATION ? 'tour' : 'finished';
  if (elapsed < 0) return 'waiting';
  return elapsed < MUNICIPAL_LATE ? 'boarding' : 'missed';
}

// Kompaktní trasa po volné ose kapesní scény. Shodné pozice jsou zastávky; přesun trvá jen
// tolik, kolik odpovídá chůzi. Časy jednotlivých zastávek jsou herní, ne rozpis pořadatele.
const route = [
  [0, 11.45, 'welcome'],
  [MUNICIPAL_LATE, 11.45, 'followHall'],
  [MUNICIPAL_LATE + 13, 1, 'hall'],
  [12 * 60, 1, 'followOrgan'],
  [12 * 60 + 13, -9.48, 'organ'],
  [28 * 60, -9.48, 'followLobby'],
  [28 * 60 + 26, 11.45, 'lobby'],
  [MUNICIPAL_MAYOR_OPEN, 11.45, 'followMayor'],
  [MUNICIPAL_MAYOR_OPEN + 10, 19.7, 'mayor'],
  [44 * 60, 19.7, 'ceiling'],
  [58 * 60, 19.7, 'followExit'],
  [58 * 60 + 10, 11.45, 'farewell'],
] as const;

export function municipalStop(elapsed: number) {
  let i = route.length - 1;
  while (i > 0 && elapsed < route[i][0]) i--;
  const [start, z, cue] = route[i], next = route[i + 1];
  const dz = next ? next[1] - z : 0;
  const f = next && dz !== 0 ? Math.max(0, (elapsed - start) / (next[0] - start)) : 0;
  return { z: z + dz * f, cue, walking: dz !== 0, heading: dz < 0 ? Math.PI : 0 };
}
