// The live-ops server: anonymous player account, mailbox, coupons, weekly ranking, backup.
// The game is fully playable without it; everything here fails quietly.
import { SB_KEY, SB_URL } from './config';
import * as Meta from './meta';
import { save } from './meta';

export interface Reward { gems: number; items: string[]; tickets: number }
export interface Mail { id: number; title: string; body: string; reward: Reward; at: string; until: string; claimed: boolean }
export interface Notice { id: number; tag: string; title: string; body: string; link: string; at: string }
export interface RankRow { nick: string; score: number; wave: number; diff: number; level: number; me: boolean }
export interface Ranks { week: string; top: RankRow[]; mine: { score: number; wave: number; rank: number } | null }
interface Account { id: string; key: string; code: string; nick: string; rev: number }
interface Config { maintenance?: { on?: boolean; text?: string }; boost?: { mul?: number; name?: string; until?: string }; prize?: { g1: number; g3: number; g10: number; g50: number } }

const KEY = 'dessert3d.account.v1';
export let account: Account | null = null;
try {
  const a = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (a && typeof a.id === 'string' && typeof a.key === 'string') account = a;
} catch {
  /* private mode */
}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(account));
  } catch {
    /* private mode */
  }
};

export let online = false;
export let mails: Mail[] = [];
export let notices: Notice[] = [];
export let config: Config = {};
/** This device was signed out because the account moved to another one. */
export let moved = false;
/** Called whenever mails, notices or the account change. */
let changed = () => {};
export const onServer = (fn: () => void) => (changed = fn);

export class ServerError extends Error {}
async function rpc<T>(fn: string, args: object = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(9000),
    });
  } catch {
    online = false;
    throw new ServerError('offline');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    if (j?.message === 'bad_key') {
      moved = true;
      changed();
      throw new ServerError('bad_key');
    }
    online = false;
    throw new ServerError('offline');
  }
  online = true;
  if (j?.error) throw Object.assign(new ServerError(j.error), { data: j });
  return j as T;
}
const me = () => ({ p_id: account!.id, p_key: account!.key });

function takePublic(d: { config?: Config; notices?: Notice[] }) {
  config = d.config ?? {};
  notices = d.notices ?? [];
  const b = config.boost, live = !!b?.mul && b.mul > 1 && (!b.until || new Date(b.until).getTime() > Date.now());
  Meta.event.mul = live ? Math.min(5, b!.mul!) : 1;
  Meta.event.name = live ? String(b!.name || `보석 ${Meta.event.mul}배`) : '';
}
export async function refresh() {
  if (account && !moved) {
    const d = await rpc<{ config: Config; notices: Notice[]; mails: Mail[]; me: { code: string; nick: string; rev: number } }>('dd_hello', me());
    takePublic(d);
    mails = d.mails;
    Object.assign(account, d.me);
    keep();
  } else takePublic(await rpc('dd_public'));
  changed();
}
let joining: Promise<void> | null = null;
/** Make an anonymous account the first time it is needed: no name, mail or phone number. */
export function join() {
  if (account) return Promise.resolve();
  return (joining ??= rpc<{ id: string; key: string; code: string }>('dd_join')
    .then((j) => {
      account = { ...j, nick: '', rev: 0 };
      keep();
      pushSoon();
      return refresh();
    })
    .finally(() => (joining = null)));
}

export async function setNick(nick: string) {
  await join();
  const r = await rpc<{ nick: string }>('dd_nick', { ...me(), p_nick: nick });
  account!.nick = r.nick;
  keep();
  changed();
  if (save.pending?.date === Meta.today()) await ran('solo', save.pending.score, save.pending.wave, save.pending.diff);
}

/** Add a reward to the save. Items the player already has turn into half their price in gems. */
export function grant(r: Reward) {
  let gems = r.gems ?? 0;
  const items: string[] = [];
  for (const id of r.items ?? []) {
    const c = Meta.cosById(id);
    if (!c) continue;
    if (save.owned.includes(id)) gems += Math.round(c.price / 2);
    else {
      save.owned.push(id);
      items.push(c.name);
    }
  }
  save.gems += gems;
  return { gems, items };
}
/** Safe to repeat: the server always answers the same, and this device adds each mail once. */
export async function claim(m: Mail) {
  const r = await rpc<{ reward: Reward }>('dd_claim', { ...me(), p_mail: m.id });
  m.claimed = true;
  if (save.gotMail.includes(m.id)) return { gems: 0, items: [] as string[] };
  save.gotMail = [...save.gotMail, m.id].slice(-300);
  const got = grant(r.reward);
  Meta.store();
  changed();
  return got;
}
export async function coupon(code: string) {
  await join();
  const apply = (c: string, r: Reward) => {
    save.gotCoupon.push(c);
    const got = grant(r);
    Meta.store();
    changed();
    return got;
  };
  try {
    const r = await rpc<{ code: string; reward: Reward }>('dd_coupon', { ...me(), p_code: code });
    return apply(r.code, r.reward);
  } catch (e) {
    // used on the server but never received here: the answer was lost on the way
    const d = (e as { data?: { error: string; code: string; reward: Reward } }).data;
    if (d?.error === 'used' && d.reward && !save.gotCoupon.includes(d.code)) return apply(d.code, d.reward);
    throw e;
  }
}
export async function ran(mode: string, score: number, wave: number, diff: number) {
  if (mode === 'solo') {
    save.pending = !save.pending || save.pending.date !== Meta.today() || save.pending.score < score ? { score, wave, diff, date: Meta.today() } : save.pending;
    Meta.store();
  }
  await join();
  const r = await rpc<{ ranked: boolean }>('dd_ran', { ...me(), p_mode: mode, p_score: score, p_wave: wave, p_diff: diff });
  if (r.ranked) save.pending = null;
  Meta.store();
  return r.ranked;
}
export const ranks = (last: boolean) => rpc<Ranks>('dd_ranks', { ...(account ? me() : {}), p_last: last });

// ---- backup: a few seconds after the last change
let timer = 0;
export function pushSoon(ms = 6000) {
  clearTimeout(timer);
  timer = window.setTimeout(() => void push().catch(() => {}), ms);
}
export async function push() {
  if (!account || moved) return;
  clearTimeout(timer);
  const send = () => rpc<{ rev: number }>('dd_save', { ...me(), p_save: { ...save, level: Meta.level().lv }, p_rev: account!.rev });
  let r;
  try {
    r = await send();
  } catch (e) {
    const d = (e as { data?: { error: string; rev: number } }).data;
    if (d?.error !== 'old_rev') throw e;
    account.rev = d.rev; // another tab of this browser saved first; tabs share one save
    r = await send();
  }
  account.rev = r.rev;
  keep();
}
export async function makeTransfer() {
  await join();
  await push();
  return (await rpc<{ code: string }>('dd_transfer_make', me())).code;
}
export async function takeTransfer(code: string) {
  const r = await rpc<{ id: string; key: string; code: string; nick: string; save: Meta.Save | null; rev: number }>('dd_transfer_take', { p_code: code });
  account = { id: r.id, key: r.key, code: r.code, nick: r.nick, rev: r.rev };
  keep();
  if (r.save) Meta.replace(r.save);
  location.reload();
}
export function forgetHere() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}
export async function deleteAll() {
  if (account && !moved) await rpc('dd_delete', me());
  forgetHere();
  Meta.replace(null);
  location.reload();
}
