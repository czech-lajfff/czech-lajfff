import type { AvatarDims } from '../player/avatarPose';
import { wallAnkle, WALL_PELVIS, wallShoulder, type WallClimbTargets } from '../player/wallClimbPose';
import { limbReach, wallFaceOffset, type ClimbContact, type ClimbHold, type ClimbLimb } from './climbingLogic';

/** stěna ve světě: střed paty, výška a převis; plocha je kolmá k ose z a lezec stojí na straně +z */
export interface WallShape { readonly x: number; readonly z: number; readonly floorY: number; readonly height: number; readonly overhang: number; readonly vertical: number }
export type ClimbHolds = Record<ClimbLimb, ClimbHold>;
export interface ClimbFigure { root: ClimbContact; targets: WallClimbTargets; joints: Record<ClimbLimb, ClimbContact>; /** úchop rukou a kotníky: sem musí končetina dosáhnout */ ends: Record<ClimbLimb, ClimbContact>; /** místa na stupech pod bříškem chodidel */ steps: readonly [ClimbContact, ClimbContact] }

/** vršek chytu a jeho přední strana jako podíl velikosti (viz `holdScale`) */
const TOP = 0.62, FRONT = 0.42;
/** kyčle od plochy stěny a nad stupy (m při měřítku 1) */
const HIP_OUT = 0.43, HIP_CLOSE = 0.2, HIP_UP = 0.62, SPAN = 1.08;
/** nejmenší odstup chytu od osy těla (m při měřítku 1) */
const ARM_CLEAR = 0.2;
const ease = (t: number): number => t * t * (3 - 2 * t);

/** Chyt během přehmatu: obloukem od stěny, aby ruka ani bota neprošla chyty po cestě. */
export function movingHold(from: ClimbHold, to: ClimbHold, progress: number, limb: ClimbLimb): ClimbHold {
  const w = ease(Math.max(0, Math.min(1, progress))), out = Math.sin(Math.PI * w) * (limb.endsWith('Hand') ? 0.1 : 0.12), mix = (a: number, b: number) => a + (b - a) * w;
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z) + out, size: mix(from.size, to.size) };
}

/** Poloha těla a cíle končetin podle čtyř chytů. Tělo visí pod rukama a nad nohama, v převisu se zaklání se stěnou. */
export function climbFigure(holds: ClimbHolds, wall: WallShape, d: AvatarDims, scale: number, moving: { limb: ClimbLimb; progress: number } | null = null): ClimbFigure {
  const face = (y: number) => wall.z + wallFaceOffset(y - wall.floorY, wall.height, wall.overhang, wall.vertical);
  const { leftHand: lh, rightHand: rh, leftFoot: lf, rightFoot: rf } = holds;
  // bříško boty stojí na stupu, špička se opře o stěnu a neprojde jí
  const stand = (h: ClimbHold): ClimbContact => ({ x: h.x, y: h.y + h.size * TOP, z: Math.max(h.z, face(h.y) + (d.toeZ - d.ballZ) * scale * 0.75) });
  const grab = (h: ClimbHold): ClimbContact => ({ x: h.x, y: h.y + h.size * TOP * 0.8, z: h.z + h.size * FRONT });
  const ends: Record<ClimbLimb, ClimbContact> = { leftHand: grab(lh), rightHand: grab(rh), leftFoot: stand(lf), rightFoot: stand(rf) };
  const feet = (ends.leftFoot.y + ends.rightFoot.y) / 2, hands = (ends.leftHand.y + ends.rightHand.y) / 2;
  const slopeAt = (y: number) => Math.atan2(face(y + 0.3) - face(y - 0.3), 0.6);
  // trup zůstává mezi rukama, aby žádná nesahala přes obličej
  const middle = (lh.x + rh.x) / 2, room = Math.max(0, (rh.x - lh.x) / 2 - ARM_CLEAR * scale), x = middle + Math.max(-room, Math.min(room, (lf.x + rf.x) * 0.3 + (lh.x + rh.x) * 0.2 - middle));
  let hipY = feet + (HIP_UP + 0.35 * ((hands - feet) / scale - SPAN)) * scale;
  let out = HIP_OUT;
  const place = (): ClimbFigure => {
    const slope = slopeAt(hipY + 0.25 * scale), [sy, sz] = wallShoulder(d, slope);
    const root: ClimbContact = { x, y: hipY - (d.hipY + WALL_PELVIS[0] * d.height) * scale, z: face(hipY) + (out + WALL_PELVIS[1] * d.height) * scale };
    // postava hledí k −z: její levý bok (+x) je ve světě na −x
    const local = (p: ClimbContact): [number, number, number] => [(root.x - p.x) / scale, (p.y - root.y) / scale, (root.z - p.z) / scale];
    const world = (lx: number, y: number, z: number): ClimbContact => ({ x: root.x - lx * scale, y: root.y + y * scale, z: root.z - z * scale });
    const open = (limb: ClimbLimb): number => (moving?.limb === limb ? 0.72 - 0.5 * Math.sin(Math.PI * moving.progress) : 0.72);
    const feet = [local(ends.leftFoot), local(ends.rightFoot)] as const, ankles = feet.map((p, side) => world(...wallAnkle(d, side, p)));
    const knee = (side: 0 | 1): number => { const y = (hipY + ankles[side]!.y) / 2; return (root.z - Math.max(face(y - 0.1 * scale), face(y + 0.25 * scale))) / scale; };
    return {
      root, ends: { ...ends, leftFoot: ankles[0]!, rightFoot: ankles[1]! }, steps: [ends.leftFoot, ends.rightFoot],
      targets: { hands: [local(ends.leftHand), local(ends.rightHand)], feet, curl: [open('leftHand'), open('rightHand')], slope, knees: [knee(0), knee(1)] },
      joints: {
        leftHand: world(d.shoulderX, sy, sz), rightHand: world(-d.shoulderX, sy, sz),
        leftFoot: world(d.hipX, d.hipY + WALL_PELVIS[0] * d.height, WALL_PELVIS[1] * d.height), rightFoot: world(-d.hipX, d.hipY + WALL_PELVIS[0] * d.height, WALL_PELVIS[1] * d.height),
      },
    };
  };
  // kyčle se posunou tak, aby na chyty dosáhly natažené paže a na stupy natažené nohy
  for (let pass = 0; pass < 8; pass++) {
    const f = place();
    let low = -Infinity, high = Infinity;
    (['leftHand', 'rightHand'] as const).forEach((limb) => {
      const a = f.joints[limb], b = ends[limb], r = limbReach(d, scale, limb) * 0.98;
      low = Math.max(low, hipY + b.y - a.y - Math.sqrt(Math.max(0, r * r - (a.x - b.x) ** 2 - (a.z - b.z) ** 2)));
    });
    (['leftFoot', 'rightFoot'] as const).forEach((limb, side) => {
      const a = f.joints[limb], k = wallAnkle(d, side, f.targets.feet[side]!), r = (d.hipY - d.ankleY) * scale * 0.985;
      const kx = f.root.x - k[0] * scale, ky = f.root.y + k[1] * scale, kz = f.root.z - k[2] * scale;
      high = Math.min(high, hipY + ky - a.y + Math.sqrt(Math.max(0, r * r - (a.x - kx) ** 2 - (a.z - kz) ** 2)));
    });
    // na dlouhý krok se lezec přitáhne boky ke stěně
    const next = Math.min(high, Math.max(low, hipY)), near = low > high && out > HIP_CLOSE;
    if (near) out = Math.max(HIP_CLOSE, out - Math.max(0.03, (low - high) / scale));
    if (!near && Math.abs(next - hipY) < 1e-4) break;
    hipY = next;
  }
  return place();
}
