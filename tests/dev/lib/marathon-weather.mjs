// Samostatná funkce pro page.evaluate. Při změně data se běžné weather.force
// zruší. Scénář v režimu god přežije i pozdější přepočet kalendáře.
export function marathonWeather({ weather, absHour } = window.game.city) {
  weather.jumpCalendar(absHour, null);
  weather.wet = 0;
  weather.snowCover = 0;
  weather.setScenario('clear', absHour);
}
