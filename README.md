# Czech LajFFF

**English** · [Česky](README.cs.md)

[![Code: MIT](https://img.shields.io/badge/code-MIT-blue.svg)](LICENSE)

A virtual simulation of the Czech Republic. Starting with Prague.
Walk, drive or take a tram through the real city, right in your browser.

**[Try the early alpha](https://app.czech-lajfff.rhiz3k.dev)** · [Website](https://czech-lajfff.rhiz3k.dev) · [Video](https://youtu.be/mFDPo3Wb6Q0)

![Prague Castle and Charles Bridge at dusk, with street lamps reflected in the Vltava. Ultra quality.](docs/screenshots/readme-hrad-karluv-most.jpg)

## Status

**Early alpha, a non-commercial hobby project by one person.** Things break, change and disappear without notice, and saved progress may stop working. The detailed area covers 129 km², about 26% of Prague’s area, with simplified surroundings beyond it. See [troubleshooting](web/dokumentace/en/postupy/reseni-potizi.md) and [what is accurate and what is simplified](web/dokumentace/en/data/presnost.md).

## What it does

- **Real map:** streets, buildings and terrain generated from open data.
- **Landmarks:** custom models of historic sites such as Charles Bridge and the Astronomical Clock.
- **Public transport:** trams, buses, trolleybuses, trains, ferries and the metro, based on Prague's published timetables. Modern tram services use one generic vehicle model.
- **Real time and weather:** Prague's current time, season, sun, moon and weather.
- **Getting around:** on foot, by bike, car, boat or small plane.
- **City life:** shops, museums, jobs, sports and events that follow the calendar.
- **Two languages:** Czech and English.

## Quick start

You need Git, Node.js 22.13+ (22.x), 24.x or 26+ with npm, and a browser with WebGL 2 (Chrome, Edge, Firefox or Safari). The map data is included.

```bash
git clone https://github.com/czech-lajfff/czech-lajfff.git
cd czech-lajfff
npm ci
npm run dev
```

Keep the terminal open and visit the **Local** URL printed by Vite, usually <http://localhost:5173>. If that port is in use, Vite may choose another. Press Ctrl+C in the terminal to stop the server.

Before submitting a change, run `npm run verify` from the project directory. It checks types, runs the unit tests once and builds the simulation in `dist/`. The full test suite can take several minutes. Type checking and the build need about 3 GB of free memory.

To run just the tests, use `npm test`. To check types and build without running the tests, use `npm run build`. After a successful build, run `npm run preview` and open the **Local** URL it prints.

## Documentation

- [User and developer guide](web/dokumentace/en/index.md)
- [Code structure](web/dokumentace/en/prispevatele/struktura-kodu.md)
- [Places and activities](docs/ATTRACTIONS.md) (in Czech)
- [Rebuilding the map data](docs/WORLD-PIPELINE.md) (in Czech; the raw source data is not included)

## Contributing

[Issues](https://github.com/czech-lajfff/czech-lajfff/issues) are welcome in Czech or English. Pull requests are accepted only after the change has been agreed in an issue; see [CONTRIBUTING.md](CONTRIBUTING.md) and the [AI policy](AI_POLICY.md). Development happens in a separate private repository and reaches this one about once a day; merged pull requests are copied into it the same day. One person looks after everything in their spare time, so replies may take a while or not come at all. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Roadmap

| Version | Goal |
| --- | --- |
| Alpha | graphics, physics, loading and interface |
| Beta | all of Prague, first version to try on the web |
| 1.0 | first full release |
| 2.0 and 3.0 | shared sessions, then a persistent shared world |
| 4.0 | all of the Czech Republic |
| 5.0 | virtual reality |

Plans may change.

## Licences and data

- **Code only:** [MIT](LICENSE). The MIT licence does **not** cover the data or third-party content; each source keeps its own licence.
- **Map:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The databases derived from it are in [public/data](public/data) under the same licence.
- **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted:** PID timetables © ROPID, terrain and gardens © ČÚZK, 3D buildings and building heights (data base © IPR Praha, “datový podklad © IPR Praha”), land cover © ESA WorldCover 2021 (contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium), weather by [Open-Meteo](https://open-meteo.com/).
- The `terrain.bin` file is also available in full under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ([© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright)).
- **Surrounding terrain:** Copernicus GLO-30 DEM © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
- **Everything else:** [data sources](public/data/LICENSE-DATA.md) and [third-party software](public/THIRD_PARTY_LICENSES.md).

This is an independent project. It is not an official project of the City of Prague, PID, DPP, IPR Praha, Škoda Group or any other vehicle manufacturer, and is not affiliated with them or any other institution.

**Rights holders:** if you hold rights to something in this project and object to its use, tell us and we will change or remove it. Open an [issue](https://github.com/czech-lajfff/czech-lajfff/issues) or, to keep it private, use *Security → Report a vulnerability*.

## Made with AI

Most of the code and models are created with AI tools under human direction and review. Where no copyright arises in a part, anyone may use it freely.

## Author

[Rhiz3K](https://rhiz3k.dev)
