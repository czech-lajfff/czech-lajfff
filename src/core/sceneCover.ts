/**
 * Kdy rozhraní celou 3D scénu zakrývá, takže se nemusí kreslit. Platí jen pro velkou mapu: jako jediná
 * obrazovka má neprůhledné pozadí přes celé okno (ui/map.css). Telefon má kolem sebe na všech velikostech
 * okraje a nabídky i dialogy jsou poloprůhledné, pod nimi se kreslí dál.
 */
export function sceneCovered(state: { bigMap: boolean; photoPending: boolean; director: boolean }): boolean {
  // fotka z dronu se bere z plátna hned po vykreslení a režie společné procházky si snímky hlídá sama
  return state.bigMap && !state.photoPending && !state.director;
}
