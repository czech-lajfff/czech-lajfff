import { afterEach } from 'vitest';
import { nextTurn } from './nextTurn';

// Načítá se před každým testovacím souborem (`setupFiles` ve vite.config.ts), jednotlivé soubory to už řešit nemusí.
afterEach(nextTurn);
