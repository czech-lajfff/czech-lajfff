// Rozpis hodinové mzdy ve výplatě: „12 min × 200 Kč/h = 40 Kč“.
import { fmtMoney, fmtNum, t } from '../i18n';

export function wageLine(seconds: number, rate: number, pay: number): string {
  const all = Math.max(0, Math.round(seconds)), min = Math.floor(all / 60), s = all % 60;
  const time = !min ? t('wage.s', { s }) : s ? t('wage.minS', { min: fmtNum(min), s }) : t('wage.min', { min: fmtNum(min) });
  return t('wage.line', { time, rate: fmtNum(rate, 2), pay: fmtMoney(pay) });
}
