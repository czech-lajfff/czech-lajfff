// Node 18 načítá samostatné --import souběžně. Nejdřív nainstaluj místní
// náhradu pro případ chyby v testu a teprve potom odeber fetch.
import './overpass-retry.mjs';
import './no-fetch.mjs';
