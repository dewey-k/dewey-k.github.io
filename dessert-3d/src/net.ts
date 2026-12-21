// Friend battle over the artifact runtime's `room` capability.
//
// Each player runs their own Battle locally. Players only share *absolute* state
// through presence (cumulative ants sent, wave, pressure, phase), so dropped or
// coalesced updates never desync anything: the receiver takes the difference of
// the opponent's cumulative `sent` counter for the current game id.
//
// Presence (not events) is used on purpose: anyone who can open the page may set
// presence, while event topics need Editor rights.

export type Phase = 'lobby' | 'play' | 'over';

export interface PeerState {
  v: 1;
  code: string; // room code, also used to filter peers when named rooms are unavailable
  nick: string;
  host: boolean;
  gid: string; // current game id (the host picks it when starting)
  seed: number;
  st: Phase;
  wave: number;
  pr: number;
  kills: number;
  sent: number; // cumulative ants sent during game `gid`
  cleared: boolean;
}

interface RawPeer {
  peer: string;
  isMe: boolean;
  sameTab: boolean;
  kind: string;
  presence: Readonly<Record<string, unknown>>;
}
interface RoomLike {
  presence(p: Record<string, unknown>): Promise<void>;
  peers(): readonly RawPeer[];
  onPeers(fn: (c: { peers: readonly RawPeer[] }) => void, onErr?: (e: { code: string }) => void): () => void;
  connected(): boolean;
  leave?: () => Promise<void>;
}
interface RoomNs extends RoomLike {
  join(name: string): Promise<RoomLike>;
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const num = (x: unknown, max: number) => {
  const n = Number(x);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0;
};
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').slice(0, max) : '');

/** Read another page's presence defensively: it is untrusted input. */
function parse(p: Readonly<Record<string, unknown>>): PeerState | null {
  if (!p || p.v !== 1) return null;
  const st = p.st === 'play' || p.st === 'over' ? p.st : 'lobby';
  return {
    v: 1,
    code: cleanCode(str(p.code, 8)),
    nick: str(p.nick, 10) || '친구',
    host: p.host === true,
    gid: str(p.gid, 16),
    seed: num(p.seed, 1e9),
    st,
    wave: num(p.wave, 99),
    pr: num(p.pr, 999),
    kills: num(p.kills, 1e7),
    sent: num(p.sent, 1e6),
    cleared: p.cleared === true,
  };
}

export type NetStatus = 'connecting' | 'unavailable' | 'ready';
export type NetKind = 'claude' | 'supabase';

// Public (browser) credentials of the game's own Supabase project. Only Realtime
// presence is used: no tables, no auth, nothing stored.
const SB_URL = 'https://wiseszamoeumcbfujzfe.supabase.co';
const SB_KEY = 'sb_publishable_s41yM441QYFETWtZ9W0iOg_sF6_wj3b';

/** Supabase Realtime presence wrapped in the same shape as the artifact room. */
async function supabaseNs(): Promise<RoomNs> {
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const me = Math.random().toString(36).slice(2, 12);
  const none: RoomLike = { presence: async () => {}, peers: () => [], onPeers: () => () => {}, connected: () => false };
  return {
    ...none,
    join: (name: string) =>
      new Promise<RoomLike>((resolve, reject) => {
        const ch = sb.channel(name, { config: { presence: { key: me } } });
        let mine: Record<string, unknown> = {};
        let list: RawPeer[] = [];
        let live = false;
        const hs = new Set<(c: { peers: readonly RawPeer[] }) => void>();
        const sync = () => {
          const st = ch.presenceState() as Record<string, Record<string, unknown>[]>;
          list = Object.entries(st).map(([k, arr]) => ({ peer: k, isMe: k === me, sameTab: k === me, kind: 'viewer', presence: arr[arr.length - 1] ?? {} }));
          hs.forEach((h) => h({ peers: list }));
        };
        const room: RoomLike = {
          presence: async (patch) => {
            mine = { ...mine };
            for (const [k, v] of Object.entries(patch)) v === null ? delete mine[k] : (mine[k] = v);
            await ch.track(mine);
          },
          peers: () => list,
          onPeers: (h) => {
            hs.add(h);
            return () => hs.delete(h);
          },
          connected: () => live,
          leave: async () => {
            live = false;
            await ch.untrack().catch(() => {});
            await sb.removeChannel(ch);
          },
        };
        ch.on('presence', { event: 'sync' }, sync).subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            live = true;
            resolve(room);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            live = false;
            reject(new Error(status));
          }
        });
      }),
  };
}

export class FriendNet {
  status: NetStatus = 'connecting';
  kind: NetKind = 'claude';
  private ns: RoomNs | null = null;
  private room: RoomLike | null = null;
  private filterByCode = false;
  private unsub: (() => void) | null = null;
  private pushT = 0;
  private dirty = false;
  me: PeerState = { v: 1, code: '', nick: '', host: false, gid: '', seed: 0, st: 'lobby', wave: 0, pr: 0, kills: 0, sent: 0, cleared: false };
  opp: PeerState | null = null;
  /** called whenever the opponent (or their absence) changes */
  onChange: () => void = () => {};

  constructor() {
    const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (!c?.use) {
      // standalone site (e.g. GitHub Pages): use Supabase Realtime
      this.kind = 'supabase';
      supabaseNs()
        .then((ns) => {
          this.ns = ns;
          this.status = 'ready';
          this.onChange();
        })
        .catch(() => {
          this.status = 'unavailable';
          this.onChange();
        });
      return;
    }
    c.use('room')
      .then((ns) => {
        this.ns = (ns as RoomNs) ?? null;
        this.status = ns ? 'ready' : 'unavailable';
        this.onChange();
      })
      .catch(() => {
        this.status = 'unavailable';
        this.onChange();
      });
  }

  get inRoom() {
    return !!this.room;
  }

  async enter(code: string, host: boolean, nick: string) {
    if (!this.ns) throw new Error('unavailable');
    await this.exit();
    this.me = { ...this.me, code, host, nick, gid: '', st: 'lobby', wave: 0, pr: 0, kills: 0, sent: 0, cleared: false };
    try {
      this.room = await this.ns.join(`dessert-${code.toLowerCase()}`);
      this.filterByCode = false;
    } catch (err) {
      if (this.kind === 'supabase') throw err;
      // named rooms not offered here: share the page-wide room and filter by code
      this.room = this.ns;
      this.filterByCode = true;
    }
    this.unsub = this.room.onPeers(({ peers }) => this.read(peers), () => {
      this.opp = null;
      this.onChange();
    });
    await this.push(true);
    this.read(this.room.peers());
  }

  async exit() {
    this.unsub?.();
    this.unsub = null;
    const r = this.room;
    this.room = null;
    this.opp = null;
    if (!r) return;
    if (r.leave) await r.leave().catch(() => {});
    else await r.presence({ v: null, code: null, nick: null, host: null, gid: null, seed: null, st: null, wave: null, pr: null, kills: null, sent: null, cleared: null }).catch(() => {});
  }

  private read(peers: readonly RawPeer[]) {
    let best: PeerState | null = null;
    for (const p of peers) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const s = parse(p.presence);
      if (!s || (this.filterByCode && s.code !== this.me.code)) continue;
      // prefer the host when we are a guest (and vice versa)
      if (!best || s.host !== this.me.host) best = s;
    }
    this.opp = best;
    this.onChange();
  }

  /** Update my state; sent coalesced (absolute values) */
  set(patch: Partial<PeerState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof PeerState)[]) {
      if (this.me[k] !== patch[k]) {
        (this.me as unknown as Record<string, unknown>)[k] = patch[k];
        changed = true;
      }
    }
    if (changed) this.dirty = true;
  }
  /** call every frame; pushes at most ~5 times a second */
  tick(dt: number) {
    this.pushT -= dt;
    if (this.dirty && this.pushT <= 0) void this.push();
  }
  async push(now = false) {
    if (!this.room) return;
    if (!now && this.pushT > 0) return;
    this.pushT = 0.2;
    this.dirty = false;
    await this.room.presence({ ...this.me }).catch(() => {
      this.dirty = true;
    });
  }
}
