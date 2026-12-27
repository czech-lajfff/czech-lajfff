// Místo prvního startu; sdílí ho simulace i prohlížečové testy.
/** Před orlojem: vlevo orloj, vpravo Týnský chrám a trh; blíž ke středu náměstí by v prosinci záběr zakryl vánoční strom. */
export const SPAWN = { lat: 50.08684, lon: 14.42069, heading: 2.7, pitch: -0.12 };

/** Telefon na výšku má úzký záběr a při `SPAWN.heading` je z orloje vidět jen okraj, proto kamera začíná natočená víc k němu. */
const narrow = (width, height) => height > width * 1.5;
export const startHeading = (width, height) => (narrow(width, height) ? 2.9 : SPAWN.heading);
/** Na výšku stojí kamera o kus výš, aby ciferníky nezakrývala hlava postavy. */
export const startPitch = (width, height) => (narrow(width, height) ? -0.02 : SPAWN.pitch);
