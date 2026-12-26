import { expect, it } from 'vitest';
import { projectLinks } from '../../src/core/links';

it('bez adres i s prázdnými argumenty Dockeru používá veřejný web a repozitář', () => {
  const repo = 'https://github.com/czech-lajfff/czech-lajfff';
  for (const value of [undefined, '', '  ']) {
    expect(projectLinks(value, value, value)).toEqual({
      repo, report: repo, site: 'https://czech-lajfff.rhiz3k.dev/',
      bug: repo + '/issues/new?template=1-chyba.yml',
    });
  }
});

it('hlášení používá repozitář projektu nebo vlastní cíl', () => {
  const repo = 'https://github.com/example/project';
  expect(projectLinks('', repo, '').report).toBe(repo);
  const links = projectLinks('https://example.org/', repo, repo + '-bugs/');
  expect(links.site).toBe('https://example.org/');
  expect(links.bug).toBe(repo + '-bugs/issues/new?template=1-chyba.yml');
});
