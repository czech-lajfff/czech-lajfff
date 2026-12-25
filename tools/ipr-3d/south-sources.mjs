// Budovy jižně od listů 56-1 a 57-1. Datový podklad © IPR Praha, CC BY 4.0.
// Obálky z hlaviček PolygonZ v EPSG:5514, zaokrouhlené ven na celé metry.
function archive(id, file, bytes, sha256) {
  return {
    id, file, revision: '2020-07-17', date: '2023-11-20', bytes, sha256,
    url: `https://www.arcgis.com/sharing/rest/content/items/${id}/data`,
  };
}

export const southSheets = [
  ['55-2', {
    ml: 'Prah52', extent: [-740026, -1046035, -737483, -1043937],
    source: archive('f1d97ffc48314c7eb41bd1f65adfc16e', 'BD3_Prah_5-2_shp.zip', 72790765,
      '6027223d8b021c8fcd7f8c3fda9f6ecddd89509c0a18ff66d579e823660ef191'),
  }],
  ['56-2', {
    ml: 'Prah62', extent: [-742536, -1046049, -739962, -1043963],
    source: archive('06d5d09af2d040249bba6b38c4813c3c', 'BD3_Prah_6-2_shp.zip', 138340828,
      '39263bb2471c940f33f6d5bab6f710ccf3b7e1fe6af7908bedc029753cc73732'),
  }],
  ['57-2', {
    ml: 'Prah72', extent: [-745023, -1046019, -742479, -1043921],
    source: archive('3e50ef0f460e4ee7a0e86b62af303875', 'BD3_Prah_7-2_shp.zip', 89428411,
      '34ea64d1dc194ed692a59bfc7f3bc46f63d84b35d0d75c9edee25393a141c292'),
  }],
  ['56-3', {
    ml: 'Prah63', extent: [-742525, -1048013, -739984, -1045945],
    source: archive('fc1a3d0a9bdd4bcc8ce19c05936f7714', 'BD3_Prah_6-3_shp.zip', 71985816,
      '644362c1754284a3878198543a4db4ae10c5da323455cb7339455966d67fb116'),
  }],
  ['57-3', {
    ml: 'Prah73', extent: [-745014, -1048012, -742472, -1045971],
    source: archive('0ba3a3b307d146438c672f588ea36a25', 'BD3_Prah_7-3_shp.zip', 58474911,
      'fbce7da3b56926c645be50f5051389c8d46b87b527131c1fc95c20563247d279'),
  }],
];
