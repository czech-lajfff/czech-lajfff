import { runBudgetedSteps } from '../../core/workBudget';

// Společný rytmus přípravy postav: výpočty desítek lidí najednou se střídají po malých kouscích a mezi nimi se vždy
// dostane ke slovu snímek. Kdo počítá, zavolá mezi kousky `await turn()`.

/** práce všech dohromady v jednom kuse a pauza do dalšího (ms); po skoku kamery a pod zatmívačkou smí kus být delší */
const SLICE_MS = 2, SLICE_HURRY_MS = 6, PAUSE_MS = 6;
const queue: { order: number; go: () => void }[] = [];
let running = false, hurry = false, orders = 0;
let suspended = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** pořadí nové postavy: kdo začal dřív, dokončí se dřív (dav začíná od nejbližších) */
export const nextOrder = (): number => ++orders;

export function hurryUp(on: boolean): void { hurry = on; }

export function suspendUltraPeople(on: boolean): void {
  suspended = on;
  if (on) {
    clearTimeout(timer);
    timer = undefined;
  } else schedule(0);
}

function schedule(delay: number): void {
  if (running || suspended || timer !== undefined || !queue.length) return;
  timer = setTimeout(() => {
    timer = undefined;
    void pump();
  }, delay);
}

async function pump(): Promise<void> {
  running = true;
  const until = performance.now() + (hurry ? SLICE_HURRY_MS : SLICE_MS);
  do {
    let first = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].order < queue[first].order) first = i;
    queue.splice(first, 1)[0].go();
    // probuzený výpočet doběhne k dalšímu `turn()` dřív, než se změří čas
    for (let i = 0; i < 4; i++) await null;
  } while (!suspended && queue.length && performance.now() < until);
  running = false;
  schedule(PAUSE_MS);
}

/** počká, až na výpočet přijde řada; společná data (tělo) mají přednost před vším */
export function turn(order = 0): Promise<void> {
  return new Promise((go) => {
    queue.push({ order, go });
    schedule(0);
  });
}

/** všechny kroky hned (konstruktor, když si nikdo nic nepřipravil, a testy) */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** projde kroky výpočtu po kouscích nejvýš asi 1 ms; `done` = výsledek mezitím vznikl jinde */
export async function paced<T>(steps: Generator<void, T>, order = 0, done: () => boolean = () => false): Promise<T | undefined> {
  let missing = false;
  for (;;) {
    await turn(order);
    if (done()) return undefined;
    let result: IteratorResult<void, T> | undefined;
    runBudgetedSteps(() => {
      const step = steps.next();
      // Holé yield má vrátit objekt s done=false. Po výpadku zkusíme další
      // krok v novém řezu. Dokončený generátor už ztracenou hodnotu nevrátí.
      if (missing && (!step || (step.done && step.value === undefined))) {
        throw new Error('Ultra: nelze ověřit dokončení přípravy postavy');
      }
      missing = !step;
      if (!step) return true;
      if (step.done) result = step;
      return !!step.done;
    }, performance.now(), 1);
    if (result?.done) return result.value;
  }
}
