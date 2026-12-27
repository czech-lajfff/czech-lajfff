import { floodScenario } from '../data/scenarios/floodCatalog';
import type { FloodYear } from '../data/scenarios/floodSources';
import { hydrographGeometry, peakRange, timelineIndex } from '../sim/floodTimeline';
import { fmtNum, locale, t } from '../i18n';
import type { PhoneApp } from './Phone';

const YEARS: readonly FloodYear[] = [2002, 2013];
const FLOW_MAX = 6000;
const PLOT_WIDTH = 266;
const PLOT_HEIGHT = 120;

interface Sample { readonly utc: string; readonly flow: number }

function samplesFor(year: FloodYear): Sample[] {
  const series = floodScenario(year).hydro.tsList.find((item) => item.tsConID === 'QH');
  return (series?.tsData.data.values ?? []).map(([utc, flow]) => ({ utc, flow }));
}

function formatTime(utc: string): string {
  return new Intl.DateTimeFormat(locale(), {
    timeZone: 'Europe/Prague', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(utc));
}

function formatPeakPeriod(samples: readonly Sample[], peak: NonNullable<ReturnType<typeof peakRange>>): string {
  const start = samples[peak.first].utc;
  const end = samples[peak.last].utc;
  const date = new Intl.DateTimeFormat(locale(), {
    timeZone: 'Europe/Prague', day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(start));
  const clock = new Intl.DateTimeFormat(locale(), {
    timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return peak.first === peak.last
    ? t('flood.peakAt', { date, time: clock.format(new Date(start)) })
    : t('flood.peakBetween', { date, start: clock.format(new Date(start)), end: clock.format(new Date(end)) });
}

function chartMarkup(samples: readonly Sample[], selectedIndex: number, year: FloodYear): string {
  const values = samples.map(({ flow }) => flow);
  const geometry = hydrographGeometry(values, selectedIndex, FLOW_MAX, PLOT_WIDTH, PLOT_HEIGHT);
  const ticks = [6000, 3000, 0].map((flow) => {
    const y = PLOT_HEIGHT * (1 - flow / FLOW_MAX);
    return `<line class="flood-archive__grid" x1="0" x2="${PLOT_WIDTH}" y1="${y}" y2="${y}"></line>
      <text class="flood-archive__tick" x="-5" y="${y + 3}">${fmtNum(flow)}</text>`;
  }).join('');
  const first = samples[0], last = samples[samples.length - 1];
  const dates = new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Prague', day: 'numeric', month: 'short' });
  return `<figure class="flood-archive__figure">
    <figcaption class="flood-archive__axis">${t('flood.axisLabel')}</figcaption>
    <svg class="flood-archive__chart" viewBox="0 0 320 152" role="img" aria-label="${t('flood.chartLabel', { year })}">
      <g transform="translate(43 12)">${ticks}
        <polygon class="flood-archive__area" points="${geometry.area}"></polygon>
        <polyline class="flood-archive__line" points="${geometry.line}"></polyline>
        <line class="flood-archive__cursor" data-flood-cursor x1="${geometry.selected.x}" x2="${geometry.selected.x}" y1="0" y2="${PLOT_HEIGHT}"></line>
        <circle class="flood-archive__point" data-flood-point cx="${geometry.selected.x}" cy="${geometry.selected.y}" r="4.5"></circle>
      </g>
    </svg>
    <div class="flood-archive__dates" aria-hidden="true"><span>${dates.format(new Date(first.utc))}</span><span>${dates.format(new Date(last.utc))}</span></div>
  </figure>`;
}

function updateReading(root: HTMLElement, samples: readonly Sample[], index: number): void {
  const sample = samples[index];
  if (!sample) return;
  const geometry = hydrographGeometry(samples.map(({ flow }) => flow), index, FLOW_MAX, PLOT_WIDTH, PLOT_HEIGHT);
  const cursor = root.querySelector<SVGLineElement>('[data-flood-cursor]');
  const point = root.querySelector<SVGCircleElement>('[data-flood-point]');
  if (cursor) {
    cursor.setAttribute('x1', String(geometry.selected.x));
    cursor.setAttribute('x2', String(geometry.selected.x));
  }
  if (point) {
    point.setAttribute('cx', String(geometry.selected.x));
    point.setAttribute('cy', String(geometry.selected.y));
  }
  const flow = root.querySelector<HTMLElement>('[data-flood-value]');
  if (flow) flow.textContent = fmtNum(sample.flow);
  const time = formatTime(sample.utc);
  const stamp = root.querySelector<HTMLElement>('[data-flood-time]');
  if (stamp) stamp.textContent = time;
  const slider = root.querySelector<HTMLInputElement>('[data-a="flood-seek"]');
  if (slider) slider.setAttribute('aria-valuetext', time);
}

/** Prohlížeč hodinových měření průtoku, nikoli odhad hladiny nebo simulace rozlivu. */
export function floodArchiveApp(): PhoneApp {
  let year: FloodYear = 2002;
  let samples = samplesFor(year);
  let peak = peakRange(samples.map(({ flow }) => flow))!;
  let selectedIndex = peak.first;

  const page = (): [string, string] => {
    const selected = samples[selectedIndex];
    const start = samples[0], end = samples[samples.length - 1];
    const url = floodScenario(year).source.url;
    const peakPeriod = formatPeakPeriod(samples, peak);
    return [t('flood.title'), `<div class="flood-archive">
      <p class="flood-archive__intro">${t('flood.intro')}</p>
      <div class="flood-archive__years" role="group" aria-label="${t('flood.chooseYear')}">
        ${YEARS.map((y) => `<button class="secondary" data-a="flood-year" data-v="${y}" aria-pressed="${year === y}">${t(`flood.year.${y}`)}</button>`).join('')}
      </div>
      ${chartMarkup(samples, selectedIndex, year)}
      <label class="flood-archive__slider">${t('flood.timeline')}
        <input type="range" min="0" max="${samples.length - 1}" step="1" value="${selectedIndex}" data-a="flood-seek" aria-label="${t('flood.timeline')}" aria-valuetext="${formatTime(selected.utc)}">
      </label>
      <div class="flood-archive__reading">
        <span>${t('flood.reading')}</span>
        <strong><span data-flood-value>${fmtNum(selected.flow)}</span> <small>m³/s</small></strong>
        <time data-flood-time>${formatTime(selected.utc)}</time>
      </div>
      <div class="flood-archive__peak">
        <div><span>${t('flood.archiveMaximum')}</span><strong>${fmtNum(peak.value)} m³/s</strong><small>${peakPeriod}</small></div>
        <button class="secondary" data-a="flood-peak">${t('flood.jumpPeak')}</button>
      </div>
      <p class="flood-archive__period">${t('flood.period', { start: formatDateOnly(start.utc), end: formatDateOnly(end.utc) })}</p>
      <p class="flood-archive__note">${t('flood.disclaimer')}</p>
      <p class="flood-archive__source"><a href="${url}" target="_blank" rel="noopener">${t('flood.sourceLink')}</a><br><small>${t('flood.attribution')}</small></p>
    </div>`];
  };

  return {
    id: 'flood-archive', icon: '🗄️',
    get label() { return t('flood.app'); },
    open: page,
    refresh: page,
    act(action, value, context) {
      if (action === 'flood-year' && (value === '2002' || value === '2013')) {
        year = Number(value) as FloodYear;
        samples = samplesFor(year);
        peak = peakRange(samples.map(({ flow }) => flow))!;
        selectedIndex = peak.first;
        return page();
      }
      if (action === 'flood-peak') {
        selectedIndex = peak.first;
        return page();
      }
      if (action === 'flood-seek') {
        selectedIndex = timelineIndex(Number(value), samples.length);
        if (context?.live) updateReading(context.root, samples, selectedIndex);
        else return page();
      }
      return;
    },
  };
}

function formatDateOnly(utc: string): string {
  return new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Prague', day: 'numeric', month: 'short' }).format(new Date(utc));
}
