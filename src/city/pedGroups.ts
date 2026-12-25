import type { TextLanguage } from './chatLanguage';
import type { ChatPlace } from './chatLogic';
import type { Ped } from './Pedestrians';

/** Lidé, kteří jdou spolu. První člen vede, ostatní drží své místo kolem něj; jazyk mají společný po celou dobu. */
export interface PedGroup {
  members: Ped[];
  /** odkud jsou: `local`, nebo země z tabulky hostů Prahy */
  origin: string;
  language: TextLanguage;
  place: ChatPlace;
  /** do kdy stojí a povídají si (čas chodců, s) */
  standUntil: number;
  /** kdo právě mluví a gestikuluje */
  speaker: Ped | null;
  /** dřív si znovu povídat nezačnou */
  quietUntil: number;
}

/** Vyřadí člena; dvojice, ze které zbyl jeden, přestává být skupinou. */
export function leaveGroup(ped: Ped): void {
  const group = ped.group;
  if (!group) return;
  ped.group = undefined; ped.play = undefined;
  group.members = group.members.filter((p) => p !== ped);
  if (group.speaker === ped) group.speaker = null;
  if (group.members.length === 1) { group.members[0].group = undefined; group.members = []; }
}

/** Smí parta čekající u přechodu vykročit? Nikoho nezdržuje pád, řeč ani úlek z auta. */
export function partyReady(group: PedGroup): boolean {
  return group.members.every((p) => !p.fall && !p.reaction && !p.returnFromFall && !p.hazard.active && !(p.talkLeft && p.talkLeft > 0));
}

/** Může skupina společně vykročit na přechod nebo se dát do řeči? Nikdo nechybí a nikdo není zaměstnaný něčím jiným. */
export function groupTogether(group: PedGroup, reach = 4): boolean {
  const lead = group.members[0];
  return group.members.every((p) => !p.xing && !p.fall && !p.favourStep && !p.missionHold && !p.reaction && !p.returnFromFall && !p.hazard.active
    && !(p.talkLeft && p.talkLeft > 0) && Math.hypot(p.x - lead.x, p.z - lead.z) < reach);
}
