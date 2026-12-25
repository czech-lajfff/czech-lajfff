// Postavy v interiérech (C2c #66): vlastní `PeopleRenderer` pro scény interiérů (jiná světla než venku, tedy jiné
// klíče programů; C1b), sdílené zdrojové geometrie archetypů. Při vstupu se mesh přesune do scény interiéru, postavy
// vzniknou podle obsazení (`castPeople`) a programy scény se předkompilují ještě během zatmívání; při odchodu se
// postavy uvolní a mesh ze scény odebere (geometrie, materiály a textury vykreslovače mají `userData.shared`,
// `Interiors.exit` je neuvolní). Venkovní `game.people` (chodci) se interiéru vůbec netýká.
import type * as THREE from 'three';
import { PeopleRenderer } from '../people/PeopleRenderer';
import { PeopleGroup } from '../people/PlacePeople';
import type { DressWeather } from '../people/generator';
import { BODIES } from '../people/archetypes';
import { STATE } from '../people/rig';
import { warmupPrograms } from '../core/shaderWarmup';
import { castPeople, type InteriorCast } from './interiorPeople';

/** jméno meshe (měřicí skripty počítají draw cally objektů `people*`) */
export const INTERIOR_PEOPLE = 'people-interior';

export class InteriorCrowd {
  readonly people: PeopleRenderer;
  readonly group: PeopleGroup;
  /** snímky, po které mesh bez instancí zůstane v hlavní scéně (nahrání geometrie na GPU při načítání hry) */
  private uploadFrames = 0;
  private outdoor: THREE.Scene | null;

  /**
   * `renderer` = předkompilace programů scény interiéru (bez něj, např. v unit testech, se nepředkompiluje),
   * `outdoor` = hlavní scéna: mesh v ní zůstane do prvního vykreslení, aby se ~2,4 MB geometrie archetypů nahrálo
   * při načítání, ne při prvním vstupu do interiéru. `dress` = oblečení (uvnitř pokojová teplota),
   * `fewerGeometries` = bez WEBGL_multi_draw.
   */
  constructor(private renderer: THREE.WebGLRenderer | null, outdoor: THREE.Scene | null, dress: () => DressWeather, fewerGeometries = false) {
    this.people = new PeopleRenderer({ capacity: 64, name: INTERIOR_PEOPLE, fewerGeometries });
    // interiéry nemají světla se stínem
    this.people.mesh.castShadow = false;
    this.group = new PeopleGroup(this.people, dress);
    this.outdoor = outdoor;
    if (outdoor) { outdoor.add(this.people.mesh); this.uploadFrames = 3; }
  }

  /** počet postav v interiéru */
  get count(): number { return this.group.size; }

  /** postavy pro scénu interiéru (předchozí se uvolní); vrací, kdo kde sedí nebo stojí a kdo z nich je dítě */
  populate(scene: THREE.Scene, cast: InteriorCast, hours: number, seed: number): { x: number; z: number; child: boolean }[] {
    this.clear();
    const guests: { x: number; z: number; child: boolean }[] = [];
    const note = (c: { x: number; z: number }, p: { look: { body: number } }) => { guests.push({ x: c.x, z: c.z, child: BODIES[p.look.body].kind === 'child' }); };
    scene.add(this.people.mesh);
    const r = (s: number) => ((s >>> 0) % 1000) / 1000;
    for (const c of castPeople(cast, hours, seed)) {
      if (c.role === 'seat') note(c, this.group.spawn({ seed: c.seed, x: c.x, z: c.z, y: 0, heading: c.heading, seat: c.top ?? 0.46 }));
      else if (c.route?.length) {
        const p = this.group.spawn({ seed: c.seed, x: c.x, z: c.z, y: 0, state: STATE.WALK, uniform: c.role === 'staff' ? cast.uniform : undefined });
        this.group.setRoute(p, c.route, 0.95 + r(c.seed) * 0.35, 3 + r(c.seed >>> 4) * 5);
      } else {
        const state = c.role === 'stand' && r(c.seed >>> 8) < 0.4 ? STATE.WAIT : STATE.STAND;
        note(c, this.group.spawn({ seed: c.seed, x: c.x, z: c.z, y: 0, heading: c.heading, state, uniform: c.role === 'staff' ? cast.uniform : undefined }));
      }
    }
    return guests;
  }

  /**
   * Předkompilace programů scény interiéru (světla interiéru) se všemi materiály včetně postav a hráče (`guests` se do
   * scény přidají jen na dobu vytvoření programů). Po slinkování se nové programy ještě „poprvé použijí“ (kontrola
   * chyb a čtení uniformů, synchronní dotazy na GPU proces, na referenčním stroji ~10–20 ms na program), každý
   * v samostatné úloze během zatmívání: jinak by se to celé stalo v prvním snímku uvnitř (měřeno 70–100 ms při
   * prvním vstupu do kostela).
   */
  async warmup(scene: THREE.Scene, camera: THREE.Camera, guests: THREE.Object3D[] = []): Promise<void> {
    const r = this.renderer;
    if (!r) return;
    const before = new Set(r.info.programs ?? []);
    const parents = guests.map((o) => o.parent);
    let done: Promise<unknown>;
    try {
      for (const o of guests) scene.add(o);
      done = warmupPrograms(r, scene, camera);
    } finally {
      guests.forEach((o, i) => { const p = parents[i]; if (p) p.add(o); else o.removeFromParent(); });
    }
    await done;
    for (const p of r.info.programs ?? []) {
      if (before.has(p)) continue;
      await new Promise((res) => setTimeout(res, 0));
      p.getUniforms(); p.getAttributes();
    }
  }

  /** odchod z interiéru: postavy uvolnit, mesh ze scény (geometrie zůstává na GPU pro další vstup) */
  clear(): void {
    this.group.clear();
    this.people.mesh.removeFromParent();
    this.uploadFrames = 0;
  }

  /** jednou za snímek: uvnitř pohyb a LOD postav; venku jen úklid meshe po nahrání geometrie */
  update(dt: number, camera: THREE.Camera, inside: boolean): void {
    if (!inside) {
      if (this.uploadFrames > 0 && --this.uploadFrames === 0 && this.people.mesh.parent === this.outdoor) this.people.mesh.removeFromParent();
      return;
    }
    this.group.update(dt);
    this.people.update(dt, camera);
  }
}
