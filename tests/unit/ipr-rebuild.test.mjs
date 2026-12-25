import { it } from 'vitest';
import { checkPublished, checkRebuild } from '../offline/ipr-rebuild.mjs';

it('vydaná data mají aktuální otisk pipeline, kóty proti finálnímu terénu a ověřené vazby IPR', checkPublished);
it('čistá přestavba odmítne staré vazby po změně střechy, terénu i základních dat a obnoví shodu', checkRebuild, 60000);
