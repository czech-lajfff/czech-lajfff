import { fmtMoney, fmtNum, t, type TKey } from '../i18n';
import { careerRank } from '../missions/career';
import { ratingKinds, type RatingBook, type RatingKind } from '../missions/rating';
import type { PhoneApp } from './Phone';

export const careerNames: Record<RatingKind, TKey> = {
  taxi: 'mission.taxi', courier: 'courier.app', tram: 'tram.title', race: 'career.race',
  ambulance: 'career.ambulance', police: 'career.police', fire: 'career.fire', tactical: 'career.tactical', izs: 'career.izs',
  waste: 'waste.title', inspector: 'inspector.title',
  bus: 'career.bus', trolleybus: 'career.trolleybus', ferry: 'ferry.title',
};

const serviceTitles: Partial<Record<'ambulance' | 'police', readonly [TKey, TKey, TKey]>> = {
  ambulance: ['career.ambulance.rankI', 'career.ambulance.rankII', 'career.ambulance.rankIII'],
  police: ['career.police.rankI', 'career.police.rankII', 'career.police.rankIII'],
};

export function phoneCareer(read: () => RatingBook): PhoneApp {
  return {
    id: 'career', icon: '📋', get label() { return t('career.title'); },
    open() {
      const book = read();
      const cards = ratingKinds.flatMap(kind => {
        const row = book[kind], completed = row?.completed ?? 0, cancelled = row?.cancelled ?? 0, rated = completed + cancelled;
        // Nenabízet nehratelné služby; staré společné výsledky IZS zachovat pod původním názvem.
        if (!rated && !['taxi', 'courier', 'tram', 'inspector', 'race'].includes(kind)) return [];
        const rank = careerRank(row), record = row?.career;
        const summary = t('career.summary', { shifts: fmtNum(completed),
          avg: rated && row ? fmtNum(row.stars / rated, 1) : '—' }) + (cancelled ? t('career.cancelled', { n: fmtNum(cancelled) }) : '');
        const best = record ? t('career.record', { stars: record.bestStars, pay: fmtMoney(record.bestPay) }) : t('career.noRecord');
        const recent = record?.recent ?? [];
        const history = recent.length ? t('career.recent', { scores: recent.join(' · ') }) : '';
        const progress = rank === 1 ? t('career.toII', { left: 5 - completed })
          : rank === 2 ? t('career.toIII', { left: Math.max(0, 15 - completed) }) : t('career.top');
        const titleKeys = kind === 'ambulance' || kind === 'police' ? serviceTitles[kind] : undefined;
        const rankLabel = titleKeys ? t('career.rankNamed', { rank: ['I', 'II', 'III'][rank - 1], title: t(titleKeys[rank - 1]) })
          : t('career.rank', { rank: ['I', 'II', 'III'][rank - 1] });
        const unlock = kind === 'ambulance' ? t('career.ambulance.unlocks') : kind === 'police' ? t('career.police.unlocks')
          : kind === 'inspector' ? t('inspector.unlocks') : '';
        return [`<section class="courier-card" data-career="${kind}"><b>${t(careerNames[kind])}</b> · ${rankLabel}<br>${summary}<br>${best}${history ? '<br>' + history : ''}<br><small>${progress}${unlock ? '<br>' + unlock : ''}</small></section>`];
      });
      return [this.label, cards.join('')];
    },
  };
}
