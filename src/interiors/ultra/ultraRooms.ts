// Zařízení místností v úrovni Ultra: modul a textury se stáhnou až při prvním vstupu do podniku v Ultra (docs/ULTRA.md).
import type * as THREE from 'three';
import { loadLate } from '../../core/loadLate';
import { ultraMode } from '../../render/ultraMode';
import { retryDelay } from '../../world/tileRetry';
import type { Piece } from '../museum';
import type { HomeKind } from './roomHome';
import type { RoomKit } from './ultraRoom';

const TYPES = ['pub', 'restaurant', 'cafe', 'shop', 'pharmacy', 'fast_food', 'hotel', 'bank', 'church', 'museum', 'theatre', 'library', 'cathedral', 'municipal', 'fanta', 'convent'] as const;
export type UltraRoomType = (typeof TYPES)[number];
export const isUltraRoom = (type: string): type is UltraRoomType => (TYPES as readonly string[]).includes(type);

export interface RoomInfo {
  type: UltraRoomType | HomeKind; W: number; D: number; H: number; seed: number;
  tables: readonly { x: number; z: number }[];
  /** hosté v místnosti, nápoje na stolech se řídí podle nich */
  guests?: readonly { x: number; z: number; child: boolean }[];
  /** běžné vybavení, které podrobná místnost nahradí */
  furniture: THREE.Object3D;
  /** tabulky oken v bočních stěnách; v Ultra dostanou podrobnější výhled */
  windows?: THREE.Mesh;
  hemi: THREE.HemisphereLight;
  /** muzeum: druhy exponátů ve vitrínách, střídají se v pořadí vitrín */
  exhibits?: readonly Piece[];
  /** divadlo: koncertní pódium místo kulis */
  concert?: boolean;
  /** den v roce 0–364, klášterní zahrada se řídí ročním obdobím */
  day?: number;
  /** další běžné díly, které podrobná místnost nahradí */
  replaced?: readonly THREE.Object3D[];
}
export interface DressedRoom {
  root: THREE.Object3D;
  lights: THREE.PointLight[];
  /** `day` 0–1 síla denního světla, `tint` barva oblohy v oknech */
  update(day: number, tint: THREE.Color): void;
  /** vrátí běžnou podobu */
  remove(): void;
}

/** jak dlouho smí vstup čekat za zatmavenou obrazovkou na stažení; pak se místnost zařídí až uvnitř */
const WAIT = 2500;

export class UltraRooms {
  private kit: RoomKit | null = null;
  private loading: Promise<RoomKit | null> | null = null;
  private fails = 0;
  private retryAt = 0;
  private scene: THREE.Scene | null = null;
  private info: RoomInfo | null = null;
  private room: DressedRoom | null = null;

  constructor(private renderer: () => THREE.WebGLRenderer | null, private compile: (scene: THREE.Scene) => Promise<unknown> = async () => {},
    private load: () => Promise<RoomKit> = async () => (await loadLate(() => import('./ultraRoom'))).createRoomKit(), private now: () => number = () => performance.now()) {
    // přepnutí Ultra uvnitř místnosti
    ultraMode.register({ name: 'místnosti', part: 'interiors', load: async () => null, apply: (_data, current) => this.sync(current), remove: () => this.undress() });
  }

  get dressed(): DressedRoom | null { return this.room; }
  /** místnost má podrobnou podobu (i když ještě není stažená) */
  get present(): boolean { return !!this.info; }

  /** modul je stažený i s daty místnosti `type` */
  private has(type: RoomInfo['type']): boolean { return !!this.kit && (this.kit.ready?.(type) ?? true); }

  private fetch(type: RoomInfo['type']): Promise<RoomKit | null> {
    if (this.has(type)) return Promise.resolve(this.kit);
    if (this.fails && this.now() < this.retryAt) return Promise.resolve(null);
    return this.loading ??= (this.kit ? Promise.resolve(this.kit) : this.load()).then(async (k) => { this.kit = k; await k.prepare?.(type); this.fails = 0; return k; }).catch((error) => {
      this.retryAt = this.now() + retryDelay(++this.fails);
      console.warn('Ultra: zařízení místností se nepodařilo načíst, zkusím to znovu.', error);
      return null;
    }).finally(() => { this.loading = null; });
  }

  /** před vstupem: v Ultra připraví podrobnou místnost, jinak nic nestahuje */
  async prepare(scene: THREE.Scene, info: RoomInfo | undefined, day = 0, tint?: THREE.Color): Promise<void> {
    this.leave();
    this.scene = info ? scene : null;
    this.info = info ?? null;
    if (!info || !ultraMode.has('interiors')) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.fetch(info.type), new Promise((r) => { timer = setTimeout(r, WAIT); })]);
    clearTimeout(timer);
    // ještě neviditelnou scénu předkompiluje sám vstup
    if (this.has(info.type) && this.scene === scene) { this.dress(); if (tint) this.room?.update(day, tint); }
    else void this.sync();
  }

  private dress(): void {
    if (!this.kit || !this.scene || !this.info || !this.has(this.info.type) || this.room || !ultraMode.has('interiors')) return;
    this.room = this.kit.dress(this.scene, this.info, this.renderer());
  }
  private undress(): void { this.room?.remove(); this.room = null; }

  private async sync(current = () => !ultraMode.suspended): Promise<void> {
    const scene = this.scene, info = this.info;
    if (!scene || !info || !current() || !ultraMode.has('interiors') || this.room) return;
    const kit = await this.fetch(info.type);
    if (!kit || !current() || this.scene !== scene || this.room || !ultraMode.has('interiors')) return;
    // stahovala se data jiné místnosti
    if (!this.has(info.type)) return this.sync(current);
    this.dress();
    await this.compile(scene).catch(() => {});
  }

  /** každý snímek uvnitř; po neúspěšném stažení zkouší další s prodlevou */
  update(day: number, tint: THREE.Color): void {
    if (this.room) { this.room.update(day, tint); return; }
    if (!this.info || !ultraMode.has('interiors') || this.loading) return;
    if (this.has(this.info.type) || (this.fails && this.now() >= this.retryAt)) void this.sync();
  }

  /** odchod: uvolní geometrii, mapu odlesků i světla */
  leave(): void { this.undress(); this.scene = null; this.info = null; }
}
