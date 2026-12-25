// Jen offline, čp. 393 na Malé Straně. Zdroje a meze: docs/IPR-PETRIN-PET-OS.md.
// Východní hrana 27580898 v přesnosti dekodéru hry (© přispěvatelé OSM, ODbL 1.0).
const north = [Math.fround(-1626.8), 404];
const south = [Math.fround(-1626.6), Math.fround(425.7)];
const dx = south[0] - north[0], dz = south[1] - north[1];
export const lengthM = Math.hypot(dx, dz);
export const wallPoint = s => [north[0] + dx * (s / lengthM), north[1] + dz * (s / lengthM)];

// Výška po osazení v pokusu #709, ne zaměření římsy (datový podklad © IPR Praha, CC BY 4.0).
const eaveBpv = 275.215;
// Očekávaná skladba pro kontrolu; jednotlivá krajní pole je teprve třeba potvrdit.
const roles = ['window', 'window', 'entrance', 'window', 'window'];

// Známé je pořadí od severu, nikoli pravidelnost nebo souměrnost.
export function unmeasuredProfile() {
  return {
    survey: null, northU: null, southU: null, metresPerUnit: null, errorM: null,
    axes: roles.map((role, i) => ({
      number: i + 1, role: role === 'entrance' ? role : null, u: null, width: null, height: null, bottomBpv: null,
      controlXZ: null, pavingBpv: null,
    })),
  };
}

const finite = Number.isFinite;
const positive = n => finite(n) && n > 0;
const tuple = (a, n) => Array.isArray(a) && a.length === n && Array.from(a).every(finite);
const text = s => typeof s === 'string' && s.trim().length > 0;

// Formální úplnost dokladu; pravost, oprávnění a nezávislost bodů ověřuje člověk.
function documented(s) {
  return s?.ruian === 21664935 && s.face === 'east' && s.reuseApproved === true &&
    [s.source, s.method, s.licence, s.attribution].every(text) &&
    text(s.sha256) && /^[a-f0-9]{64}$/.test(s.sha256) &&
    text(s.date) && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && finite(Date.parse(s.date)) &&
    new Date(s.date).toISOString().slice(0, 10) === s.date;
}

// Kolmý metrický pohled od východu: u roste doprava (k severu), s naopak k jihu.
// controlXZ je nezávislé zaměření středu otvoru v rovině líce, ne výsledek wallPoint.
export function checkProfile(profile, terrainBpv) {
  const { survey, northU, southU, metresPerUnit: scale, errorM, axes } = profile ?? {};
  const reasons = [];
  if (!documented(survey)) reasons.push('Chybí doklad zaměření východní stěny a oprávnění k užití.');
  if (!finite(northU) || !finite(southU)) reasons.push('Chybí polohy nároží v zaměření.');
  else if (northU <= southU) reasons.push('Chybné pořadí nároží nebo zrcadlení.');
  if (!positive(scale)) reasons.push('Chybí kladné měřítko.');
  if (!positive(errorM) || errorM > 0.05) reasons.push('Nedoložená nebo příliš velká mez chyby.');
  if (!Array.isArray(axes) || axes.length !== roles.length) reasons.push('Nutno doložit právě pět os.');
  if (typeof terrainBpv !== 'function') reasons.push('Chybí profil terénu hry.');
  if (reasons.length) return { ready: false, reasons };

  // Desetina metru je kontrolní mez návaznosti na decimetrový obrys, ne přesnost OSM.
  if (Math.abs((northU - southU) * scale - lengthM) + errorM > 0.1) {
    reasons.push('Měřítko neodpovídá délce průčelí.');
  }
  let previousEnd = 0;
  for (const [i, role] of roles.entries()) {
    const a = axes[i];
    const fail = why => reasons.push(`Osa ${i + 1}: ${why}`);
    if (a?.number !== i + 1 || a.role !== role) {
      fail('Nesouhlasí pořadí nebo druh otvoru.');
      continue;
    }
    if (!finite(a.u) || !positive(a.width) || !positive(a.height) || !finite(a.bottomBpv) ||
        !tuple(a.controlXZ, 2) || !tuple(a.pavingBpv, 3)) {
      fail('Chybí rozměr, poloha, kontrolní bod nebo kóta.');
      continue;
    }
    const s = (northU - a.u) * scale, half = a.width * scale / 2;
    const start = s - half, end = s + half, height = a.height * scale;
    if (!(start - errorM > previousEnd && end + errorM < lengthM && half > errorM && height > 2 * errorM)) {
      fail('Nejisté pořadí, překryv nebo přesah nároží.');
      continue;
    }
    previousEnd = end + errorM;
    const [x, z] = wallPoint(s);
    if (Math.hypot(x - a.controlXZ[0], z - a.controlXZ[1]) + errorM > 0.1) {
      fail('Střed nesedí na nezávislý bod.');
    }
    if (a.bottomBpv + height + errorM >= eaveBpv) fail('Nadpraží nemá rezervu pod okapem.');

    // Vodorovný práh/parapet proti dlažbě i hře u obou ostění a uprostřed.
    // Nezaměnit DMR za zaměření terasy ani nepromítnout výšku jednoho rohu na celou stěnu.
    for (const [j, station] of [start, s, end].entries()) {
      const ground = terrainBpv(...wallPoint(station));
      const levels = [a.pavingBpv[j], ground];
      if (!finite(ground)) {
        fail('Neznámá výška terénu.');
        break;
      }
      if (role === 'entrance' && levels.some(y => Math.abs(a.bottomBpv - y) + errorM > 0.05)) {
        fail('Práh nenavazuje na svah, nutné zaměřit a vyřešit výškový rozdíl.');
        break;
      }
      if (role === 'window' && a.bottomBpv - errorM <= Math.max(...levels)) {
        fail('Parapet zasahuje do terénu.');
        break;
      }
    }
  }
  return { ready: !reasons.length, reasons };
}
