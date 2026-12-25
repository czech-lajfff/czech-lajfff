// Potřeby postavy (#257): únava, odpočinek na lavičce, opilost a její následky.
import type { Mirror } from '../core';

export const cs = {
  'condition.workDrunk': 'Do práce se pod vlivem alkoholu nesmí. Počkej, až vystřízlivíš.',
  'condition.workTired': 'Na směnu je postava příliš unavená. Nejdřív se vyspi.',
  'condition.exhausted': 'Postavě se zavírají oči. Najdi postel nebo lavičku, jinak usne.',
  'condition.hangover': 'Kocovina: do odeznění nemá postava plnou sílu.',
  'condition.hangoverLabel': 'Kocovina',
  'condition.refused': 'Obsluha už ti další alkohol nenalije. Zjevně opilému ho prodat nesmí.',
  'nap.offer': 'Zdřímnout si na lavičce',
  'nap.title': 'Spánek na lavičce',
  'nap.text': 'Energie se obnovuje poloviční rychlostí a nejvýš na {max}. Pořádně se postava vyspí jen v posteli.',
  'nap.collapsed': 'Postava usnula vyčerpáním. Energie se obnovuje poloviční rychlostí a nejvýš na {max}.',
  'detox.title': 'Záchytná stanice',
  'detox.text': 'Postava zkolabovala opilostí a probírá se v areálu nemocnice na Bulovce. Noc na záchytné stanici stojí {price}. Vystřízliví přibližně {time}, do té doby nesmí řídit.',
  'detox.bill': 'Záchytná stanice',
  'detox.failed': 'Převoz na záchytnou stanici se nepodařil.',
} as const;

export const en: Mirror<typeof cs> = {
  'condition.workDrunk': 'You can’t start work under the influence of alcohol. Wait until you’re sober.',
  'condition.workTired': 'You’re too tired to start a shift. Get some sleep first.',
  'condition.exhausted': 'You can barely keep your eyes open. Find a bed or a bench before you fall asleep.',
  'condition.hangover': 'Hangover: you won’t have your full strength until it passes.',
  'condition.hangoverLabel': 'Hangover',
  'condition.refused': 'The staff won’t serve you any more alcohol. Selling it to someone visibly drunk is illegal.',
  'nap.offer': 'Take a nap on the bench',
  'nap.title': 'Sleeping on a bench',
  'nap.text': 'Energy returns at half speed, up to {max}. Only a bed gives you a proper night’s sleep.',
  'nap.collapsed': 'You fell asleep from exhaustion. Energy returns at half speed, up to {max}.',
  'detox.title': 'Sobering-up station',
  'detox.text': 'You collapsed from drinking and are coming round on the Bulovka hospital grounds. A night at the sobering-up station costs {price}. You’ll be sober at about {time} and must not drive until then.',
  'detox.bill': 'Sobering-up station',
  'detox.failed': 'The transfer to the sobering-up station failed.',
};
