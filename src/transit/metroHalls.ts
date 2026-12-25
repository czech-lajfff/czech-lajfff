// Které stanice metra mají v Ultra podrobnou halu (transit/ultra/UltraStation.ts). Typ haly odpovídá skutečnosti, zdroje jsou
// v docs/ULTRA.md; barvy obkladu a kamene jsou vlastní. Klíč je název a linka, přestupní stanice má pro každou linku jinou halu.

/** boční nástupiště, ostrovní bez sloupů, trojlodní sloupová a trojlodní pilířová (prostupy v tlustých stěnách) */
export type HallType = 'side' | 'island' | 'columns' | 'pillars';
export interface HallLook { hall: HallType; tile: string; stone: string }

export const ULTRA_HALLS: Readonly<Record<string, HallLook>> = {
  'Hlavní nádraží:C': { hall: 'side', tile: '#d9d0bd', stone: '#2f2c2b' },
  'Můstek:A': { hall: 'columns', tile: '#cdd5d0', stone: '#33434d' },
  'Můstek:B': { hall: 'columns', tile: '#dfd8c6', stone: '#4b4f52' },
  'Muzeum:A': { hall: 'pillars', tile: '#ccd2d6', stone: '#a39a8a' },
  'Muzeum:C': { hall: 'island', tile: '#d3ccbd', stone: '#3b3f45' },
  'Florenc:B': { hall: 'columns', tile: '#d2d9da', stone: '#2f4239' },
  'Florenc:C': { hall: 'island', tile: '#c9d0d2', stone: '#4a3d38' },
  'Staroměstská:A': { hall: 'pillars', tile: '#d8cdb6', stone: '#5a4a3f' },
  'Malostranská:A': { hall: 'pillars', tile: '#c6d1c4', stone: '#4d5148' },
  'Hradčanská:A': { hall: 'pillars', tile: '#d6c4b4', stone: '#6b5f55' },
  'Náměstí Míru:A': { hall: 'pillars', tile: '#c3cfda', stone: '#3a4250' },
  'Jiřího z Poděbrad:A': { hall: 'pillars', tile: '#dbd3bf', stone: '#7a7468' },
  'Náměstí Republiky:B': { hall: 'pillars', tile: '#d0cbc6', stone: '#54393a' },
  'Národní třída:B': { hall: 'pillars', tile: '#cfd6cb', stone: '#8a8578' },
  'Karlovo náměstí:B': { hall: 'pillars', tile: '#c5d3d6', stone: '#5b6266' },
  'Anděl:B': { hall: 'pillars', tile: '#ddd2c4', stone: '#474340' },
  'Křižíkova:B': { hall: 'pillars', tile: '#cbc9d3', stone: '#6a5c50' },
  'Vltavská:C': { hall: 'island', tile: '#c4d2d2', stone: '#566068' },
  'Nádraží Holešovice:C': { hall: 'island', tile: '#dad0c0', stone: '#33403f' },
};

export const hallOf = (station: string, line: string): HallLook | undefined => ULTRA_HALLS[`${station}:${line}`];
/** u bočních nástupišť je haly vidět oběma okny; jinak leží nástupiště vlevo, protože se jezdí vpravo */
export const platformLeft = (hall: HallLook | undefined): boolean => !!hall && hall.hall !== 'side';
