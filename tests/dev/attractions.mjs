// Test atrakcí v prohlížeči: Zoo (vstupenka, zvířata, fotopas, krmení, lanovka, kontrola vstupu), Křižíkova fontána
// večer (pronájem show), Zlatá ulička, NTM a Strahov, kresba na Lennonově zdi (save), Silvestr, závod lodí,
// Matějská pouť, kluziště a Signal Festival. Datum a čas se nastavují přes window.game.time.
// Použití: GAME_URL=http://localhost:5176/ node tests/dev/attractions.mjs [výstupní složka]
// Samostatně lze spustit attractions-places.mjs nebo attractions-events.mjs.
// Ve společném běhu sdílejí stránku i seznam chyb, stejně jako před rozdělením.
import { finish } from '../lib/attractions.mjs';
await import('./attractions-places.mjs');
await import('./attractions-events.mjs');
await finish();
