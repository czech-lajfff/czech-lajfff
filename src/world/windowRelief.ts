// Rozměry štukového nástavce v souřadnicích fasády. Svislá osa je přepočtená na standardní patro 3,3 m.
export const HEAD_BASE = 2.94;
export const HEAD_CROWN = 0.12, HEAD_SHADE = 0.09;

const profiles = {
  1: { halfWidth: 0.95, rise: 0, floors: 2 },
  2: { halfWidth: 1.02, rise: 0.22, floors: 1 },
  3: { halfWidth: 1.02, rise: 0.20, floors: 2 },
} as const;

/** Styl 1: rovný překlad, 2: trojúhelný fronton, 3: segmentový nástavec. */
export function windowHeadProfile(style: number): { halfWidth: number; rise: number; floors: number } | undefined {
  return style === 1 || style === 2 || style === 3 ? profiles[style] : undefined;
}

const gl = (x: number) => x.toFixed(2);
const flat = windowHeadProfile(1)!, triangle = windowHeadProfile(2)!, segment = windowHeadProfile(3)!;

// U šikmého pohledu se profil ztratí hladce přes velikost pixelu (broad). Nástavec je pořád jen barva,
// horní hrana chytá světlo a spodní pás a podříznutí napodobují stín pod vysazenou římsou.
export const windowReliefGLSL = /* glsl */ `
        float trimWidth = min(style < 1.5 ? ${gl(flat.halfWidth)} : ${gl(triangle.halfWidth)}, 0.45 * bay);
        float trimX = cx / trimWidth;
        float trimY = cy - ${gl(HEAD_BASE)};
        float ped = step(1.5, style) * step(style, 2.5);
        // Nízký segment je aproximovaný parabolou; má společnou vodorovnou patku s trojúhelným frontonem.
        float rise = style < 1.5 ? 0.0 : (ped > 0.5
          ? ${gl(triangle.rise)} * (1.0 - trimX)
          : ${gl(segment.rise)} * (1.0 - trimX * trimX));
        float crown = ${gl(HEAD_CROWN)} + rise;
        float span = step(trimX, 1.0) * step(fl, ped > 0.5 ? ${gl(triangle.floors)} : ${gl(flat.floors)});
        float head = span * step(0.0, trimY) * step(trimY, crown);
        float bevel = head * step(crown - 0.075, trimY);
        float lip = span * step(${gl(-HEAD_SHADE)}, trimY) * step(trimY, 0.04);
        stucco = max(stucco, 0.58 * head + 0.42 * bevel);
        joint = max(joint, lip);
`;
