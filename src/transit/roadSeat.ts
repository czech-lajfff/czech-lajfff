// Sklon autobusu a trolejbusu podle povrchu pod nápravami. Jen blízké vozy, stejná mez jako seatOnWheels u aut.
// Kloubový vůz má dva články: přední drží nápravy 6,2 a 0,4, zadní nápravu −6,2 a kloub.
// `splitBody` středí článek na střed jeho délky, proto se poloha i výška počítají tam.

export const ROAD_SEAT_REACH = 60;
export const ROAD_SEAT_FADE = 50;
export const ARTIC_JOINT = -2;
export const ARTIC_FRONT_MID = (-2 + 8.9) / 2;
export const ARTIC_REAR_MID = (-8.9 + -2) / 2;
export const BUS_AXLES = [3.3, -2.6] as const;
export const ARTIC_AXLES = [6.2, 0.4, -6.2] as const;

export interface RoadSection {
  x: number; y: number; z: number; h: number; pitch: number;
}

export interface RoadSeat {
  artic: boolean;
  /** kloubový vůz vcelku: sklon z krajních náprav 6,2 a −6,2 */
  rigid: boolean;
  sections: [RoadSection, RoadSection];
}

const jointAt = { x: 0, y: 0, z: 0 };

export const roadSeat = (artic: boolean, rigid = false): RoadSeat => ({
  artic: artic && !rigid,
  rigid,
  sections: [
    { x: 0, y: 0, z: 0, h: 0, pitch: 0 },
    { x: 0, y: 0, z: 0, h: 0, pitch: 0 },
  ],
});

/** články jen mimo jízdu uvnitř a mimo Ultra; tam zůstane celý vůz */
export function roadUsesSections(artic: boolean, ride: boolean, ultra: boolean): boolean {
  return artic && !ride && !ultra;
}

/** bod nápravy; heading = atan2(dx, dz), místní +z je dopředu */
export function axleAt(x: number, z: number, heading: number, axle: number, out: { x: number; z: number }): void {
  out.x = x + Math.sin(heading) * axle;
  out.z = z + Math.cos(heading) * axle;
}

/** výška tuhého článku v místě `axle`, když přední a zadní náprava sedí na `frontY` a `backY` */
export function axleHeight(frontY: number, backY: number, frontZ: number, backZ: number, axle: number): number {
  const t = (axle - backZ) / (frontZ - backZ || 1);
  return backY + (frontY - backY) * t;
}

function setSection(section: RoadSection, x: number, z: number, heading: number, frontY: number, backY: number, frontZ: number, backZ: number, centerZ: number): void {
  section.x = x + Math.sin(heading) * centerZ;
  section.z = z + Math.cos(heading) * centerZ;
  section.h = heading;
  section.pitch = -Math.atan2(frontY - backY, frontZ - backZ || 1);
  section.y = axleHeight(frontY, backY, frontZ, backZ, centerZ);
}

/**
 * Posadí vůz. `height` vrací povrch pod bodem. Výsledek zapisuje do `seat`, bez nové alokace.
 * Krátký autobus má jeden článek se středem ve středu vozu, kloubový dva ve středech délek.
 */
export function seatRoad(seat: RoadSeat, x: number, y: number, z: number, heading: number,
  height: (x: number, z: number, near: number) => number): RoadSeat {
  const front = seat.sections[0], back = seat.sections[1];
  const s = Math.sin(heading), c = Math.cos(heading), near = y + 2;
  if (!seat.artic) {
    const frontZ = seat.rigid ? ARTIC_AXLES[0] : BUS_AXLES[0], backZ = seat.rigid ? ARTIC_AXLES[2] : BUS_AXLES[1];
    const yFront = height(x + s * frontZ, z + c * frontZ, near);
    const yBack = height(x + s * backZ, z + c * backZ, near);
    setSection(front, x, z, heading, yFront, yBack, frontZ, backZ, 0);
    return seat;
  }
  const yFront = height(x + s * ARTIC_AXLES[0], z + c * ARTIC_AXLES[0], near);
  const yMid = height(x + s * ARTIC_AXLES[1], z + c * ARTIC_AXLES[1], near);
  const yRear = height(x + s * ARTIC_AXLES[2], z + c * ARTIC_AXLES[2], near);
  setSection(front, x, z, heading, yFront, yMid, ARTIC_AXLES[0], ARTIC_AXLES[1], ARTIC_FRONT_MID);
  const jointY = axleHeight(yFront, yMid, ARTIC_AXLES[0], ARTIC_AXLES[1], ARTIC_JOINT);
  setSection(back, x, z, heading, jointY, yRear, ARTIC_JOINT, ARTIC_AXLES[2], ARTIC_REAR_MID);
  // zadní článek naváže kloubem na přední i při jiném sklonu
  sectionPoint(front, ARTIC_JOINT - ARTIC_FRONT_MID, jointAt);
  const local = ARTIC_JOINT - ARTIC_REAR_MID, along = local * Math.cos(back.pitch);
  back.x = jointAt.x - s * along;
  back.z = jointAt.z - c * along;
  back.y = jointAt.y + Math.sin(back.pitch) * local;
  return seat;
}

/**
 * Cestující v zadním článku ohnutého autobusu: místo `x`, `y` nad vozovkou a `z` ze středu vozu přenese do `out`
 * a vrátí směr článku; null = vůz se neohýbá nebo je místo v předním článku.
 */
export function rearRider(seat: RoadSeat | undefined, x: number, y: number, z: number, out: { x: number; y: number; z: number }): number | null {
  if (!seat?.artic || seat.rigid || z >= ARTIC_JOINT) return null;
  const rear = seat.sections[1];
  sectionPoint(rear, z - ARTIC_REAR_MID, out);
  out.x += Math.cos(rear.h) * x;
  out.z -= Math.sin(rear.h) * x;
  out.y += y;
  return rear.h;
}

/** u meze 60 m sklon i výšku plynule vrátí na vodorovný střed, aby vůz neskočil */
export function fadeRoadSeat(seat: RoadSeat, fade: number, x: number, y: number, z: number, heading: number): void {
  if (fade >= 1) return;
  const s = Math.sin(heading), c = Math.cos(heading);
  for (let i = 0; i < (seat.artic ? 2 : 1); i++) {
    const section = seat.sections[i];
    const mid = !seat.artic ? 0 : i ? ARTIC_REAR_MID : ARTIC_FRONT_MID;
    section.pitch *= fade;
    section.y = y + (section.y - y) * fade;
    const flatX = x + s * mid, flatZ = z + c * mid;
    section.x = flatX + (section.x - flatX) * fade;
    section.z = flatZ + (section.z - flatZ) * fade;
  }
}

/** výška kola po posazení; `axle` je místní z nápravy */
export function wheelHeight(seat: RoadSeat, axle: number): number {
  const section = !seat.artic || axle >= ARTIC_JOINT ? seat.sections[0] : seat.sections[1];
  const mid = !seat.artic ? 0 : axle >= ARTIC_JOINT ? ARTIC_FRONT_MID : ARTIC_REAR_MID;
  return section.y - Math.sin(section.pitch) * (axle - mid);
}

/** světová poloha bodu článku; `localZ` je od středu článku */
export function sectionPoint(section: RoadSection, localZ: number, out: { x: number; y: number; z: number }): void {
  const along = localZ * Math.cos(section.pitch);
  out.x = section.x + Math.sin(section.h) * along;
  out.z = section.z + Math.cos(section.h) * along;
  out.y = section.y - Math.sin(section.pitch) * localZ;
}
