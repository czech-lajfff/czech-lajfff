import { describe, expect, it } from 'vitest';
import { floodScenario } from '../../src/data/scenarios/floodCatalog';
import type { FloodYear } from '../../src/data/scenarios/floodSources';
import { fmtNum, locale, t } from '../../src/i18n';
import { peakRange } from '../../src/sim/floodTimeline';
import { floodArchiveApp } from '../../src/ui/floodArchive';

function series(year: FloodYear) {
  const values = floodScenario(year).hydro.tsList.find(item => item.tsConID === 'QH')!.tsData.data.values;
  const flows = values.map(([, flow]) => flow);
  return { values, flows, peak: peakRange(flows)! };
}

const formatTime = (utc: string) =>
  new Intl.DateTimeFormat(locale(), {
    timeZone: 'Europe/Prague', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(utc));

describe('floodArchiveApp', () => {
  it('má identitu archivové aplikace a lokalizovaný titulek', () => {
    const app = floodArchiveApp();
    expect(app.id).toBe('flood-archive');
    expect(app.icon).toBe('🗄️');
    expect(app.label).toBe(t('flood.app'));
    expect(app.open()![0]).toBe(t('flood.title'));
  });

  it('výchozí rok 2002 je stisknutý a vybraný bod je první maximum průtoku', () => {
    const app = floodArchiveApp();
    const [, body] = app.open()!;
    const { values, flows, peak } = series(2002);
    expect(body).toContain('data-v="2002" aria-pressed="true"');
    expect(body).toContain('data-v="2013" aria-pressed="false"');
    expect(body).toContain(`value="${peak.first}"`);
    expect(body).toContain(`<span data-flood-value>${fmtNum(flows[peak.first])}</span>`);
    expect(body).toContain(formatTime(values[peak.first][0]));
    expect(body).toContain(`${fmtNum(peak.value)} m³/s`);
  });

  it('přepnutí na rok 2013 změní stisknuté tlačítko i vybrané maximum', () => {
    const app = floodArchiveApp();
    const page = app.act!('flood-year', '2013');
    expect(page).toBeDefined();
    const [, body] = page!;
    const { peak } = series(2013);
    expect(body).toContain('data-v="2013" aria-pressed="true"');
    expect(body).toContain('data-v="2002" aria-pressed="false"');
    expect(body).toContain(t('flood.chartLabel', { year: 2013 }));
    expect(body).toContain(`value="${peak.first}"`);
    expect(body).toContain(`${fmtNum(peak.value)} m³/s`);
  });

  it('posun jezdce nastaví vybraný vzorek (hodnota se zaokrouhlí na nejbližší)', () => {
    const app = floodArchiveApp();
    const [, body] = app.act!('flood-seek', '1.6')!;
    const { flows } = series(2002);
    expect(body).toContain('value="2"');
    expect(body).toContain(`<span data-flood-value>${fmtNum(flows[2])}</span>`);
  });

  it('posun jezdce za konec řady se ořízne na poslední vzorek', () => {
    const app = floodArchiveApp();
    const [, body] = app.act!('flood-seek', '999999')!;
    const { flows } = series(2002);
    expect(body).toContain(`value="${flows.length - 1}"`);
    expect(body).toContain(`<span data-flood-value>${fmtNum(flows[flows.length - 1])}</span>`);
  });

  it('skok na maximum vrátí výběr na vrchol a neznámé akce nechávají stav beze změny', () => {
    const app = floodArchiveApp();
    const { peak } = series(2002);
    app.act!('flood-seek', '0');
    const [, peakBody] = app.act!('flood-peak')!;
    expect(peakBody).toContain(`value="${peak.first}"`);
    expect(app.act!('nope')).toBeUndefined();
    expect(app.act!('flood-year', '1999')).toBeUndefined();
    const [, body] = app.open()!;
    expect(body).toContain('data-v="2002" aria-pressed="true"');
    expect(body).toContain(`value="${peak.first}"`);
  });
});
