// Playtest log kept in localStorage so testers can export it after a session.
// Fields map directly onto the prototype's pass/fail criteria:
//   - runs started per session (≥ 6 of 8 testers start a 3rd run unprompted)
//   - session length (median ≥ 25 min)
//   - fault survey after each death (≥ 70% "my mistake")

export type Fault = 'mine' | 'plate' | 'skip';

export interface RunRecord {
  session: string;
  runIndex: number; // 1-based within the session
  seed: number;
  startedAt: number;
  endedAt: number;
  duration: number; // in-game seconds
  outcome: 'fell' | 'overwhelmed' | 'won' | 'quit';
  level: number;
  kills: number;
  overboard: number;
  overboardXpShare: number; // 0..1
  maxBurst: number;
  cards: string[];
  autoPicks?: number; // level-up cards chosen by the 5s timer
  fault?: Fault;
}

const KEY = 'fulcrum.playtest.v1';

interface Store {
  runs: RunRecord[];
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Store;
  } catch {
    /* corrupted or blocked storage: start fresh */
  }
  return { runs: [] };
}

function save(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable (private mode): keep in memory only */
  }
}

const store = load();
export const sessionId = `${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 7)}`;
const sessionStart = Date.now();
let runIndex = 0;

export function nextRunIndex(): number {
  return ++runIndex;
}

export function recordRun(r: RunRecord) {
  store.runs.push(r);
  save(store);
}

export function setFault(fault: Fault) {
  const last = store.runs[store.runs.length - 1];
  if (!last || last.session !== sessionId) return;
  last.fault = fault;
  save(store);
}

export function sessionSummary() {
  const mine = store.runs.filter((r) => r.session === sessionId);
  return { runs: mine.length, minutes: (Date.now() - sessionStart) / 60000 };
}

export function totalRuns(): number {
  return store.runs.length;
}

/** Copies the log to the clipboard (works inside sandboxed hosts); falls back to a file download. */
export async function exportJson(): Promise<'copied' | 'downloaded' | 'failed'> {
  const text = JSON.stringify({ exportedAt: new Date().toISOString(), ...store }, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `fulcrum-playtest-${sessionId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return 'downloaded';
    } catch {
      return 'failed';
    }
  }
}
