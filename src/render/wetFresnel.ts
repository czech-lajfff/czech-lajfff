/**
 * Podíl odrazu od mokré země podle sklonu pohledu (GLSL; 0 = shora, 1 = podél země). Oproti čisté vodě (0,02 a pátá
 * mocnina) zrcadlí silněji už při běžném pohledu chodce. Stejný výraz používá materiál (Weather) i zrcadlení (UltraPipeline),
 * které z podílu obou pozná kaluž od vlhkého povrchu.
 */
export const WET_FRESNEL = (grazing: string): string => `(0.07 + 0.93 * pow(${grazing}, 2.8))`;
