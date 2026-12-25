import * as THREE from 'three';
import type { Avatar } from '../player/Avatar';
import type { AvatarDims } from '../player/avatarPose';
import { BONE } from '../player/avatarPose';
import { BodyGear, BodySurface, dropGear, HEAD, loopPoints } from '../player/bodyStraps';

const WEB = '#22272b', PACK = '#2b3136', PANEL = '#126493', TRIM = '#f49b2b', STEEL = '#b9c0c4', RED = '#b5282a', GLASS = '#5b7f8f';
const TAU = Math.PI * 2;

type Mesh = ReturnType<BodyGear['build']>;
/** solo = postroj s obalem, student = postroj pasažéra, bag = vak se sbaleným padákem na zádech, straps = jen jeho popruhy, než se vak k zádům dotáhne */
export type SkydiveKit = 'solo' | 'student' | 'bag' | 'straps';
/** řez vaku na zádech v klidové poloze těla: výška, půlšířka, kde leží na zádech a jak daleko od nich sahá */
export interface SackRow { y: number; half: number; back: number; deep: number }
/** poloha těla ve světě: vak sleduje hrudník; `at` = hrudník v klidové poloze */
export interface WornSack { rows: SackRow[]; body: THREE.Matrix4; at: THREE.Vector3 }
const soft = (x: number) => Math.sign(x) * Math.abs(x) ** 0.45;
/** bod vaku na zádech v klidové poloze: výška `v` 0–1 odspodu, úhel kolem osy (0 = vlevo, π/2 = k zádům) */
export function sackPoint(rows: readonly SackRow[], v: number, a: number): [number, number, number] {
  // hranice barev je u volného vaku i na zádech ve 40 % výšky
  const f = v <= 0.4 ? -0.06 + v * 1.15 : v, i = Math.max(0, Math.min(rows.length - 2, SACK_ROWS.findIndex(([y]) => y > f) - 1)), w = Math.min(1, (f - SACK_ROWS[i][0]) / (SACK_ROWS[i + 1][0] - SACK_ROWS[i][0]));
  const p = rows[i], q = rows[i + 1], at = (k: keyof SackRow) => p[k] + (q[k] - p[k]) * w, s = Math.sin(a);
  return [soft(Math.cos(a)) * at('half'), at('y'), at('back') + Math.min(0, soft(s)) * at('deep')];
}

/** Postroj s padákovým obalem (bez obalu pro pasažéra tandemu) a brýle na těle postavy; `open` = hlavní padák je venku z obalu. */
export function skydiveGear(root: THREE.Object3D, d: AvatarDims, kit: SkydiveKit, open: boolean): Mesh {
  const gear = new BodyGear(new BodySurface(root)), h = d.height / 1.75, chest = d.chestY + 0.05 * h, hip = d.hipY + 0.05 * h, sx = 0.085 * h;
  if (kit === 'bag' || kit === 'straps') { const rows = sack(gear, d, h, kit === 'bag'), mesh = gear.build(); mesh.userData.sack = rows; return mesh; }
  for (const s of [-1, 1]) {
    // hlavní popruh: od obalu přes rameno a hrudník ke kyčelnímu kruhu
    const web = gear.strap([
      { from: [s * sx, chest, 0], out: [0, 0, -1] },
      { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 0.6, -0.8] },
      { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 1, 0] },
      { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 0.5, 0.86] },
      { from: [s * sx, chest, 0], out: [0, 0, 1] },
      { from: [s * sx * 1.05, d.beltY, 0], out: [s * 0.25, 0, 1] },
      { from: [s * sx * 1.1, hip, 0], out: [s * 0.55, 0, 1] },
    ], 0.046 * h, WEB, { thick: 0.007 });
    const ring = web.at(-1), side = gear.body.hit([s * sx, hip, 0], [s * 0.482, 0, 0.876], new Set([0, 1, 2]));
    if (ring) gear.solid(new THREE.TorusGeometry(0.024 * h, 0.0045 * h, 6, 14), STEEL, [ring[0] + s * 0.006, ring[1], ring[2] + 0.012], side);
    // bederní popruh od obalu ke kruhu
    gear.strap(loopPoints(0, () => hip, s * 0.62, s * 2.75, 7), 0.04 * h, WEB);
    // stehenní popruh s měkkou podložkou: vepředu výš k tříslu, vzadu pod hýždí
    const thigh = new Set([s > 0 ? 8 : 11]), leg = loopPoints(s * d.hipX, (a) => d.hipY - (0.125 - 0.02 * Math.sin(a) * s) * h);
    gear.strap(leg, 0.062 * h, PACK, { parts: thigh, closed: true, thick: 0.006, taut: 2 });
    gear.strap(leg, 0.034 * h, WEB, { parts: thigh, closed: true, thick: 0.011, taut: 2 });
    gear.strap([{ from: [s * sx * 1.1, hip, 0], out: [s * 0.55, 0, 1] }, { from: [s * d.hipX, d.hipY - 0.03 * h, 0], out: [s * 0.8, 0, 0.6] }, { from: [s * d.hipX, d.hipY - 0.12 * h, 0], out: [s * 0.9, 0, 0.44] }], 0.04 * h, WEB, { parts: new Set([0, 1, s > 0 ? 8 : 11]) });
    if (ring && kit === 'solo') { // vlevo stříbrné madlo zálohy, vpravo červený odhoz
      const at = web[Math.round(web.length * 0.78)], hold = gear.body.hit([s * sx, d.beltY, 0], [0, 0, 1], new Set([0, 1, 2]));
      gear.solid(new THREE.BoxGeometry(0.036 * h, 0.075 * h, 0.022), s > 0 ? STEEL : RED, [at[0], at[1], at[2] + 0.016], hold);
    }
  }
  const front = gear.strap([-1, 0, 1].map((x) => ({ from: [x * sx, chest, 0], out: [0, 0, 1] })), 0.036 * h, WEB, { thick: 0.01 });
  const buckle = front[Math.floor(front.length / 2)];
  if (buckle) gear.solid(new THREE.BoxGeometry(0.036 * h, 0.044 * h, 0.012), STEEL, [buckle[0], buckle[1], buckle[2] + 0.012], gear.body.hit([0, chest, 0], [0, 0, 1], new Set([1, 2])));

  if (kit === 'solo') pack(gear, d, h, open);

  // brýle: sklo přes oči, guma kolem hlavy
  const eye = gear.body.top(HEAD) - 0.115 * h;
  gear.strap(loopPoints(0, () => eye, 0.95, TAU - 0.95, 14), 0.022 * h, WEB, { parts: HEAD, thick: 0.004, taut: 3 });
  gear.strap(loopPoints(0, () => eye, -1.02, 1.02, 8), 0.05 * h, WEB, { parts: HEAD, thick: 0.008, taut: 20 });
  gear.strap(loopPoints(0, () => eye, -0.92, 0.92, 8), 0.036 * h, GLASS, { parts: HEAD, thick: 0.012, taut: 20 });
  return gear.build();
}

/** [podíl výšky zad, půlšířka, hloubka] */
type Row = [number, number, number];
/** měkké těleso posazené na záda podle řezů odspodu nahoru */
function wrapper(gear: BodyGear, d: AvatarDims, h: number) {
  const y0 = d.hipY + 0.05 * h, y1 = d.shoulderY - 0.015 * h, torso = new Set([0, 1, 2]);
  const back = (y: number) => {
    const hits = [-0.06, 0, 0.06].map((x) => gear.body.hit([x * h, y, 0], [0, 0, -1], torso)).filter((v) => v !== null);
    const best = hits.sort((a, b) => b.t - a.t)[0];
    return best ?? { t: 0.11 * h, index: [2, 0, 0, 0], weight: [1, 0, 0, 0] };
  };
  const wrap = (rows: Row[], color: string, out = 0, a0 = 0, a1 = 1): void => {
    const at = (v: number) => { const q = v * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(q)), w = q - i, a = rows[i], b = rows[i + 1]; return a.map((x, k) => x + (b[k] - x) * w); };
    const y = (v: number) => y0 + (y1 - y0) * at(v)[0];
    const depth = new Map<number, ReturnType<typeof back>>(), hold = (v: number) => { let b = depth.get(v); if (!b) depth.set(v, b = back(y(v))); return b; };
    gear.sheet(18, (rows.length - 1) * 3, color, (u, v) => {
      const [, w, deep] = at(v), a = Math.PI * (a0 + (a1 - a0) * u);
      return [soft(Math.cos(a)) * (w * h + out), y(v), -hold(v).t + 0.012 - soft(Math.sin(a)) * (deep * h + 0.012 + out)];
    }, hold);
  };
  return { wrap, back };
}

const SACK_ROWS: Row[] = [[-0.06, 0.09, 0.05], [-0.02, 0.15, 0.17], [0.15, 0.175, 0.23], [0.4, 0.18, 0.24], [0.66, 0.17, 0.215], [0.84, 0.125, 0.15], [0.93, 0.05, 0.075], [1, 0.075, 0.06]];
/** Vak na zádech: vycpaný látkou, nahoře stažený šňůrou, přes ramena dva popruhy. */
function sack(gear: BodyGear, d: AvatarDims, h: number, full: boolean): SackRow[] {
  const { wrap, back } = wrapper(gear, d, h), sx = 0.1 * h, chest = d.chestY + 0.02 * h, low = d.beltY - 0.02 * h;
  if (full) {
    wrap(SACK_ROWS.slice(0, 4), PACK); wrap(SACK_ROWS.slice(3), PANEL);
    wrap([[0.915, 0.056, 0.082], [0.945, 0.056, 0.082]], TRIM, 0.004);
  }
  for (const s of [-1, 1]) gear.strap([
    { from: [s * sx, chest, 0], out: [0, 0, -1] },
    { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 0.6, -0.8] },
    { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 1, 0] },
    { from: [s * sx, d.shoulderY - 0.09 * h, 0], out: [0, 0.5, 0.86] },
    { from: [s * sx, chest, 0], out: [s * 0.15, 0, 1] },
    { from: [s * sx, low, 0], out: [s * 0.95, 0, 0.3] },
    { from: [s * sx, low, 0], out: [s * 0.6, 0, -0.8] },
  ], 0.04 * h, WEB, { thick: 0.008 });
  const y0 = d.hipY + 0.05 * h, y1 = d.shoulderY - 0.015 * h;
  return SACK_ROWS.map(([f, w, deep]) => { const y = y0 + (y1 - y0) * f; return { y, half: w * h, back: 0.012 - back(y).t, deep: deep * h + 0.012 }; });
}

/** Obal na zádech: nahoře záložní, dole hlavní padák; po otevření je spodní část prázdná. */
function pack(gear: BodyGear, d: AvatarDims, h: number, open: boolean): void {
  const y0 = d.hipY + 0.05 * h, { wrap, back } = wrapper(gear, d, h);
  // [podíl výšky, půlšířka, hloubka]; mezi obaly je přehyb
  const main: Row[] = open ? [[0, 0.1, 0.02], [0.04, 0.12, 0.035], [0.3, 0.125, 0.045], [0.52, 0.128, 0.06], [0.56, 0.12, 0.05]]
    : [[0, 0.1, 0.02], [0.03, 0.12, 0.09], [0.12, 0.13, 0.135], [0.3, 0.135, 0.15], [0.46, 0.133, 0.14], [0.54, 0.126, 0.11], [0.56, 0.12, 0.09]];
  const reserve: Row[] = [[0.55, 0.12, 0.08], [0.58, 0.13, 0.115], [0.7, 0.138, 0.125], [0.85, 0.135, 0.11], [0.95, 0.12, 0.075], [1, 0.1, 0.02]];
  wrap(main, PACK); wrap(reserve, PACK);
  // barevné chlopně uprostřed zad a lem
  if (!open) wrap(main.slice(1, -1), PANEL, 0.003, 0.3, 0.7);
  wrap(reserve.slice(1, -1), PANEL, 0.003, 0.3, 0.7);
  for (const e of [0.27, 0.7]) { wrap(reserve.slice(1, -1), TRIM, 0.004, e, e + 0.03); if (!open) wrap(main.slice(1, -1), TRIM, 0.004, e, e + 0.03); }
  // madlo výtažného padáčku vespod obalu vpravo
  if (!open) { const y = y0 + 0.02 * h, b = back(y); gear.solid(new THREE.SphereGeometry(0.02 * h, 8, 6), TRIM, [-0.095 * h, y, -b.t - 0.06 * h], b); }
}

/** střed skořepiny přilby v soustavě hlavy */
export const HELMET_MID = [0, 0.2, 0.004] as const;
/** přilba připnutá zvenku na vaku na zádech, temenem dozadu */
function helmetOnBack(rows: readonly SackRow[]): { at: THREE.Vector3; turn: THREE.Quaternion } {
  const [x, y, z] = sackPoint(rows, 0.5, -Math.PI / 2);
  return { at: new THREE.Vector3(x, y, z - 0.02), turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.35) };
}

/** Výstroj hráče: staví se při prvním seskoku, při otevření padáku a po výměně postavy (načtení Ultra). */
export class SkydiveOutfit {
  private mesh: Mesh | null = null;
  private key = '';
  /** přilba sundaná z hlavy: v rukou, na vaku, nakonec na zádech */
  private helmet: THREE.Mesh | null = null;

  wear(avatar: Avatar, kit: SkydiveKit, open: boolean, helmet = kit === 'solo' || kit === 'student'): void {
    const figure = avatar.root.getObjectByName('avatar-ultra') ?? avatar.mesh, key = `${figure.uuid}:${kit}:${open}`;
    avatar.setHelmet(helmet);
    if (key === this.key) return;
    this.drop();
    this.mesh = skydiveGear(avatar.root, avatar.dims, kit, open);
    this.key = key;
    figure.add(this.mesh);
    if (kit === 'bag' && this.helmet) this.carry(avatar, { at: [0, 0, 0], tilt: 0, side: 0 }, 1); // přilba zůstane připnutá na vaku
  }

  /** tvar a poloha vaku na zádech, když má skokan jeho popruhy */
  worn(avatar: Avatar): WornSack | null {
    const rows = this.mesh?.userData.sack as SackRow[] | undefined;
    if (!this.mesh || !rows) return null;
    const { bones, boneInverses } = this.mesh.skeleton, chest = bones[BONE.CHEST];
    chest.updateWorldMatrix(true, false);
    return { rows, body: chest.matrixWorld.clone().multiply(boneInverses[BONE.CHEST]), at: new THREE.Vector3(0, avatar.dims.chestY, 0) };
  }

  /** Přilba mimo hlavu v soustavě postavy, `snug` 0–1 = jak pevně už drží na zádech; null = zpátky na hlavě, nebo nikde. */
  carry(avatar: Avatar, place: { at: readonly [number, number, number]; tilt: number; side: number } | null, snug = 0): void {
    if (!place) { this.helmet?.removeFromParent(); this.helmet = null; return; }
    avatar.setHelmet(false);
    const shell = avatar.root.getObjectByName('kayak-helmet') as THREE.Mesh | undefined;
    if (!this.helmet) {
      if (!shell) return;
      this.helmet = new THREE.Mesh(shell.geometry, shell.material);
      this.helmet.name = 'carried-helmet';
      this.helmet.castShadow = this.helmet.receiveShadow = true;
    }
    const h = this.helmet, turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(place.side), 0, -Math.sin(place.side)), place.tilt), at = new THREE.Vector3(...place.at);
    const worn = snug > 0 ? this.worn(avatar) : null;
    avatar.root.add(h);
    if (worn) {
      const on = helmetOnBack(worn.rows), body = avatar.root.matrixWorld.clone().invert().multiply(worn.body), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      body.decompose(p, q, s);
      at.lerp(on.at.applyMatrix4(body), snug); turn.slerp(q.multiply(on.turn), snug);
    }
    h.scale.setScalar(avatar.scale);
    h.quaternion.copy(turn);
    h.position.copy(at).sub(new THREE.Vector3(...HELMET_MID).multiplyScalar(avatar.scale).applyQuaternion(turn));
    if (worn && snug >= 1) { const chest = this.mesh!.skeleton.bones[BONE.CHEST]; h.updateWorldMatrix(true, false); chest.attach(h); }
  }

  private drop(): void { if (this.mesh) dropGear(this.mesh); this.mesh = null; this.key = ''; }

  /** `helmet` = postroj dolů, přilba na hlavě zůstává (v letadle, po odepnutí na zemi) */
  remove(avatar: Avatar, helmet = false): void { this.carry(avatar, null); avatar.setHelmet(helmet); this.drop(); }
}
