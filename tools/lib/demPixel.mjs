/**
 * Posun vzorkování GeoTIFF DEM v pixelech: u PixelIsPoint (GTRasterTypeGeoKey 2, Copernicus GLO-30)
 * je počátek středem pixelu [0,0], jinak jeho rohem. Od geotiff 3 vrací klíče jen getGeoKeys().
 */
export function pixelOffset(image) {
  return image.getGeoKeys()?.GTRasterTypeGeoKey === 2 ? 0 : 0.5;
}
