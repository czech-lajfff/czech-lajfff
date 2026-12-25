import * as THREE from 'three';
import { bestPhotoPoint, sanitizeAtlasFinds } from './faunaAtlasLogic';
import type { Waterfowl, WaterfowlKind } from './waterfowl';
import type { PhotoPass } from '../activities/Activities';
import type { GameCtx } from '../core/ctx';
import { t, type TKey } from '../i18n';
import type { Phone, PhoneApp } from '../ui/Phone';

interface AtlasEntry {
  id: WaterfowlKind;
  latin: string;
  title: TKey;
  fact: TKey;
  when: TKey;
  where: TKey;
  source: TKey;
  url: string;
  art: string;
}

const ENTRIES: readonly AtlasEntry[] = [
  { id: 'swan', latin: 'Cygnus olor', title: 'faunaAtlas.swan', fact: 'faunaAtlas.fact.swan', when: 'faunaAtlas.when.common', where: 'faunaAtlas.where.waterfowl', source: 'faunaAtlas.source.iwc', url: 'https://www.waterbirdmonitoring.info/localities/34020-vltava-podoli-manesuv-most/', art: 'swan' },
  { id: 'mallard', latin: 'Anas platyrhynchos', title: 'faunaAtlas.mallard', fact: 'faunaAtlas.fact.mallard', when: 'faunaAtlas.when.common', where: 'faunaAtlas.where.waterfowl', source: 'faunaAtlas.source.ziva', url: 'https://ziva.avcr.cz/files/ziva/pdf/prazska-vltava-zimoviste-vodnich-ptaku.pdf', art: 'mallard' },
  { id: 'coot', latin: 'Fulica atra', title: 'faunaAtlas.coot', fact: 'faunaAtlas.fact.coot', when: 'faunaAtlas.when.common', where: 'faunaAtlas.where.waterfowl', source: 'faunaAtlas.source.iwc', url: 'https://www.waterbirdmonitoring.info/localities/34020-vltava-podoli-manesuv-most/', art: 'coot' },
  { id: 'gull', latin: 'Chroicocephalus ridibundus', title: 'faunaAtlas.gull', fact: 'faunaAtlas.fact.gull', when: 'faunaAtlas.when.gull', where: 'faunaAtlas.where.gull', source: 'faunaAtlas.source.iwc', url: 'https://www.waterbirdmonitoring.info/localities/34020-vltava-podoli-manesuv-most/', art: 'gull' },
  { id: 'cormorant', latin: 'Phalacrocorax carbo', title: 'faunaAtlas.cormorant', fact: 'faunaAtlas.fact.cormorant', when: 'faunaAtlas.when.cormorant', where: 'faunaAtlas.where.cormorant', source: 'faunaAtlas.source.ziva', url: 'https://ziva.avcr.cz/files/ziva/pdf/prazska-vltava-zimoviste-vodnich-ptaku.pdf', art: 'cormorant' },
];

const IDS = new Set(ENTRIES.map((entry) => entry.id));

function illustration(kind: AtlasEntry['art']): string {
  const bird = {
    swan: `<ellipse cx="139" cy="79" rx="41" ry="20" fill="#f4f1e6"/><path d="M125 74c-9-13-8-27-1-36 5-6 12-6 15 0 3 6-1 14-7 18-3 3-4 9-1 16" fill="none" stroke="#f4f1e6" stroke-width="10" stroke-linecap="round"/><path d="M134 39l10 2-7 5z" fill="#da8147"/><path d="M115 73q23-19 47 2" fill="none" stroke="#d3d0c6" stroke-width="4"/>`,
    mallard: `<ellipse cx="137" cy="82" rx="44" ry="17" fill="#8c8272"/><ellipse cx="146" cy="76" rx="17" ry="15" fill="#8a4c32"/><circle cx="111" cy="64" r="14" fill="#24634f"/><path d="M98 65l-17 4 16 4z" fill="#e2b746"/><path d="M103 80q31-23 64 1" fill="none" stroke="#4c8b87" stroke-width="7"/><path d="M127 95v9m24-10v9" stroke="#c69645" stroke-width="3"/>`,
    coot: `<ellipse cx="139" cy="82" rx="44" ry="18" fill="#272d30"/><circle cx="108" cy="69" r="15" fill="#22282a"/><path d="M94 67h-19l7 8h13z" fill="#f0eee7"/><path d="M104 61q8-10 15 1l-2 17h-10z" fill="#eeeae0"/><path d="M119 96v8m26-10v12" stroke="#d0443b" stroke-width="3"/>`,
    gull: `<path d="M85 80q30-29 54-3 20-26 56-10-28-3-54 18-29-12-56-5z" fill="#e8e8df"/><path d="M87 80q25-13 51 3l-9 10q-21-9-42-5z" fill="#7e898c"/><path d="M138 81q25-18 54-14l-11 13q-19-3-39 10z" fill="#7e898c"/><circle cx="137" cy="80" r="3" fill="#bf4b3b"/><path d="M139 82l15 3-14 3z" fill="#c75b43"/><path d="M132 91l-4 12m13-11 4 10" stroke="#bc5141" stroke-width="2"/>`,
    cormorant: `<ellipse cx="142" cy="86" rx="31" ry="14" fill="#303b39"/><path d="M124 81q-4-25 6-37 8-10 16-2 6 6 0 13-6 6-2 25" fill="none" stroke="#303b39" stroke-width="11" stroke-linecap="round"/><circle cx="141" cy="43" r="2.5" fill="#d5b36c"/><path d="M146 44l14 3-12 4z" fill="#b68a50"/><path d="M120 79q-18-11-31 6 20-6 35 9m15-16q19-16 38-1-22-3-37 12" fill="#45514c"/><path d="M135 98v9m17-10v10" stroke="#84735e" stroke-width="3"/>`,
  }[kind];
  return `<svg viewBox="0 0 280 130" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><defs><linearGradient id="atlas-water-${kind}" x2="0" y2="1"><stop stop-color="#9bc2c3"/><stop offset="1" stop-color="#426771"/></linearGradient></defs><rect width="280" height="130" rx="12" fill="url(#atlas-water-${kind})"/><path d="M0 81q35-9 70 0t70 0 70 0 70 0v49H0z" fill="#416873" opacity=".55"/><path d="M0 103q20-6 40 0t40 0 40 0 40 0 40 0 40 0 40 0M14 117q22-5 44 0t44 0 44 0 44 0 44 0" fill="none" stroke="#c2dad5" stroke-width="2" opacity=".62"/>${bird}<path d="M12 30q12-8 24 0m205 13q10-6 20 0" fill="none" stroke="#e9f1e9" stroke-width="2" opacity=".65"/></svg>`;
}

/** Atlas běžných vodních ptáků: fotografie se přijme jen pro právě vykreslený kus na pražské Vltavě. */
export class FaunaAtlas {
  private readonly discovered = new Set<WaterfowlKind>();
  private readonly app: PhoneApp;
  private readonly direction = new THREE.Vector3();

  constructor(
    private readonly ctx: GameCtx,
    private readonly birds: Waterfowl,
    phone: Phone,
    photos: PhotoPass,
    private readonly save: () => void,
  ) {
    this.app = {
      id: 'fauna-atlas', icon: '🪶', first: true,
      get label() { return t('faunaAtlas.app'); },
      open: () => this.page(), refresh: () => this.page(),
    };
    phone.extraApps.push(this.app);
    photos.handlers.push((camera) => this.photograph(camera));
  }

  private page(): [string, string] {
    const count = this.discovered.size, total = ENTRIES.length;
    const cards = ENTRIES.map((entry) => {
      const found = this.discovered.has(entry.id);
      return `<article class="fauna-card ${found ? 'found' : ''}" aria-label="${t('faunaAtlas.cardAria', { name: t(entry.title), status: t(found ? 'faunaAtlas.found' : 'faunaAtlas.notFound') })}">
        <div class="fauna-card-head"><h3>${t(entry.title)}</h3><span>${t(found ? 'faunaAtlas.found' : 'faunaAtlas.notFound')}</span></div>
        <div class="fauna-card-art">${illustration(entry.art)}</div>
        <p class="fauna-card-latin"><i>${entry.latin}</i></p>
        <p>${t(entry.fact)}</p>
        <p><b>${t('faunaAtlas.whenLabel')}</b> ${t(entry.when)}</p>
        <p><b>${t('faunaAtlas.whereLabel')}</b> ${t(entry.where)}</p>
        <small>${t('faunaAtlas.sourceLabel')} <a href="${entry.url}" target="_blank" rel="noopener noreferrer">${t(entry.source)}</a></small>
      </article>`;
    }).join('');
    return [t('faunaAtlas.title', { count, total }), `<p class="fauna-atlas-intro">${t('faunaAtlas.intro')}</p><div class="fauna-atlas-cards">${cards}</div>`];
  }

  photograph(camera: THREE.PerspectiveCamera): boolean {
    if (!this.ctx.outdoors) return false;
    camera.getWorldDirection(this.direction);
    const target = bestPhotoPoint(this.birds.photoTargets, {
      position: camera.position,
      direction: this.direction,
    });
    if (!target) return false;
    const entry = ENTRIES.find((item) => item.id === target.id);
    if (!entry) return false;
    if (this.discovered.has(entry.id)) {
      this.ctx.hud.notify(t('faunaAtlas.already', { name: t(entry.title) }), 'info');
      return true;
    }
    this.discovered.add(entry.id);
    this.save();
    this.ctx.audio.coin();
    this.ctx.hud.notify(t('faunaAtlas.discovered', { name: t(entry.title), count: this.discovered.size, total: ENTRIES.length }), 'good', 5000);
    return true;
  }

  serialize(): string[] { return [...this.discovered]; }

  load(value: unknown): void {
    this.discovered.clear();
    for (const id of sanitizeAtlasFinds(value, IDS)) this.discovered.add(id as WaterfowlKind);
  }

  has(id: WaterfowlKind): boolean { return this.discovered.has(id); }
}
