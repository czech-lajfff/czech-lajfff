/**
 * Foreign guests in Prague's collective accommodation in 2025, % of non-resident guests.
 * Czech Statistical Office, 9 February 2026; Q4 is preliminary. Values are rounded (sum 100.1).
 * https://csu.gov.cz/pha/cestovni-ruch-v-praze-v-roce-2025-opet-posunul-rekordy-v-poctu-hostu-i-poctu-prenocovani
 * Languages are game-design defaults, not a claim that every guest speaks that language.
 */
export const VISITOR_ORIGINS = [
  { id: 'germany', share: 14.7, language: 'de' },
  { id: 'usa', share: 7.6, language: 'en-US' },
  { id: 'uk', share: 7.5, language: 'en-GB' },
  { id: 'poland', share: 5.7, language: 'pl' },
  { id: 'slovakia', share: 5.6, language: 'sk' },
  { id: 'italy', share: 5.3, language: 'it' },
  { id: 'spain', share: 3.6, language: 'es' },
  { id: 'france', share: 3.4, language: 'fr' },
  { id: 'ukraine', share: 3.1, language: 'uk' },
  { id: 'israel', share: 3.1, language: 'he' },
  { id: 'south-korea', share: 2.8, language: 'ko' },
  { id: 'other-asia', share: 2.6, language: 'en' },
  { id: 'austria', share: 2.3, language: 'de' },
  { id: 'netherlands', share: 2.3, language: 'nl' },
  { id: 'china', share: 2.0, language: 'zh' },
  { id: 'other', share: 28.5, language: 'en' },
] as const;
export type VisitorOrigin = (typeof VISITOR_ORIGINS)[number];
export type ChatLanguage = 'cs' | VisitorOrigin['language'];
export const VISITOR_SHARE_TOTAL = VISITOR_ORIGINS.reduce((sum, item) => sum + item.share, 0);
