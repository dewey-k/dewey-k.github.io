// Persistent progress (recipe book upgrades) and playtest telemetry, both in localStorage.

const SAVE_KEY = 'dessert.save.v1';
const LOG_KEY = 'dessert.playtest.v1';

export interface Save {
  stars: number;
  atkLv: number;
  sugarLv: number;
  runs: number;
}

export const UPGRADES = {
  atk: { name: '비밀 레시피', desc: '모든 요정 공격력', per: 0.12, max: 10 },
  sugar: { name: '설탕 저장고', desc: '시작 설탕', per: 25, max: 6 },
};

export const upgradeCost = (lv: number) => 40 + lv * 30;

export function loadSave(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '');
    if (s && typeof s.stars === 'number') return s;
  } catch {
    /* fresh save */
  }
  return { stars: 0, atkLv: 0, sugarLv: 0, runs: 0 };
}

export function writeSave(s: Save) {
  localStorage.setItem(SAVE_KEY, JSON.stringify(s));
}

export function starsFor(wave: number, bosses: number, won: boolean) {
  return wave * 6 + bosses * 25 + (won ? 120 : 0);
}

export interface RunLog {
  session: string;
  runIndex: number;
  at: string;
  seed: number;
  juice: boolean;
  outcome: 'win' | 'lose' | 'quit';
  wave: number;
  seconds: number;
  summons: number;
  merges: number;
  toppingMerges: number;
  toppingsOffered: number;
  legendaries: number;
  bestGrade: number;
  bosses: number;
  atkLv: number;
  replayedVoluntarily?: boolean;
  favourite?: string;
  word?: string;
}

const session = Math.random().toString(36).slice(2, 8);

export function logRun(r: Omit<RunLog, 'session' | 'at'>) {
  const all = readLog();
  all.push({ ...r, session, at: new Date().toISOString() });
  localStorage.setItem(LOG_KEY, JSON.stringify(all));
}

export function patchLastRun(p: Partial<RunLog>) {
  const all = readLog();
  if (!all.length) return;
  Object.assign(all[all.length - 1], p);
  localStorage.setItem(LOG_KEY, JSON.stringify(all));
}

export function readLog(): RunLog[] {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export async function copyLog(): Promise<boolean> {
  const text = JSON.stringify(readLog(), null, 1);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
