// Klouzání chodidel (tests/dev/people.mjs, F5 C1–C3): v opěrné fázi má chodidlo stát na zemi na místě.
// Vstup jsou vzorky ve světových souřadnicích ze snímků hry, výpočet je čistý (unit testy v tests/unit/gait.test.ts).

/**
 * @typedef {{ t: number, x: number, y: number, z: number }} Sample  t v sekundách, y = výška
 * @typedef {{ stanceSpeed: number, bodySpeed: number, slide: number, stanceFrac: number, samples: number }} Slide
 */

/**
 * Průměrná vodorovná rychlost chodidla v opěrné fázi vůči rychlosti těla.
 * Opěrná fáze = chodidlo nejvýš `tol` nad svou nejnižší polohou vůči tělu (výška chodidla − výška těla, takže
 * nerovný terén nevadí). slide 0 = chodidlo stojí, 1 = chodidlo jede s tělem (postava bez animace klouže),
 * > 1 = chodidlo jede rychleji než tělo (moonwalk / přešlap).
 * @param {Sample[]} foot vzorky chodidla
 * @param {Sample[]} body vzorky těla (kořen postavy) ve stejných časech
 * @param {{ tol?: number }} [opts]
 * @returns {Slide}
 */
export function footSlide(foot, body, { tol = 0.03 } = {}) {
  const n = Math.min(foot.length, body.length);
  const empty = { stanceSpeed: 0, bodySpeed: 0, slide: 0, stanceFrac: 0, samples: n };
  if (n < 3) return empty;
  let minH = Infinity;
  for (let i = 0; i < n; i++) minH = Math.min(minH, foot[i].y - body[i].y);
  const stance = (i) => foot[i].y - body[i].y <= minH + tol;
  let stanceDist = 0, stanceTime = 0, bodyDist = 0, time = 0;
  for (let i = 1; i < n; i++) {
    const dt = foot[i].t - foot[i - 1].t;
    if (!(dt > 0)) continue;
    time += dt;
    bodyDist += Math.hypot(body[i].x - body[i - 1].x, body[i].z - body[i - 1].z);
    if (stance(i) && stance(i - 1)) {
      stanceTime += dt;
      stanceDist += Math.hypot(foot[i].x - foot[i - 1].x, foot[i].z - foot[i - 1].z);
    }
  }
  if (!(time > 0)) return empty;
  const bodySpeed = bodyDist / time, stanceSpeed = stanceTime > 0 ? stanceDist / stanceTime : 0;
  return { stanceSpeed, bodySpeed, slide: bodySpeed > 1e-6 ? stanceSpeed / bodySpeed : 0, stanceFrac: stanceTime / time, samples: n };
}
