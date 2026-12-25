import type { ChatLanguage } from '../data/visitorOrigins';

/** Jazyk textu; tři podoby angličtiny z tabulky hostů mluví stejně. */
export type TextLanguage = 'cs' | 'en' | 'de' | 'sk' | 'pl' | 'it' | 'es' | 'fr' | 'uk' | 'he' | 'ko' | 'nl' | 'zh';
export function textLanguage(language: ChatLanguage): TextLanguage {
  return language === 'en-US' || language === 'en-GB' ? 'en' : language;
}
/** hodnota atributu `lang` podle BCP 47 (písmo a výslovnost čtečky) */
export const LANG_TAG: Record<TextLanguage, string> = {
  cs: 'cs', en: 'en', de: 'de', sk: 'sk', pl: 'pl', it: 'it', es: 'es', fr: 'fr', uk: 'uk', he: 'he', ko: 'ko', nl: 'nl', zh: 'zh-Hans',
};
export function textDirection(language: TextLanguage): 'ltr' | 'rtl' { return language === 'he' ? 'rtl' : 'ltr'; }
