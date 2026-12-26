import { it } from 'vitest';
import { checkPreviousIprPublication, checkPublishedCatalogs, checkPublishedTiles, checkRebuild } from '../offline/ipr-rebuild.mjs';

it('vydané katalogy mají aktuální otisk pipeline a správné vstupy, objekty a mosty', checkPublishedCatalogs);
it('dlaždice IPR mají ověřené vazby, kóty proti finálnímu terénu a dodržují rozpočet', checkPublishedTiles);
it('vydané dlaždice a pole manifestů kromě otisku převodníku zůstávají shodné', checkPreviousIprPublication);
it('čistá přestavba odmítne staré vazby po změně střechy, terénu i základních dat a obnoví shodu', checkRebuild, 60000);
