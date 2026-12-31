// The four 심심월드 friend-room games on the shared server, played through the public API against a local copy.
import assert from 'node:assert/strict';
import { fakeDb } from './fake-supabase';
const { db, rpc } = await fakeDb();
let ok = 0, bad = 0;
const test = async (name: string, fn: () => Promise<void>) => { try { await fn(); ok++; console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n    ', (e as Error).message.split('\n').slice(0, 4).join(' ')); } };
const denied = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, re);
const seat = (s: { code: string; token: string }) => ({ p_code: s.code, p_token: s.token });
const pair = async (g: string, args = {}) => { const a = await rpc(`${g}_create`, args), b = await rpc(`${g}_join`, { p_code: a.code.toLowerCase() }); assert.equal(a.code, b.code); assert.notEqual(a.token, b.token); return [a, b]; };
const NOBODY = '00000000-0000-4000-8000-00000000dead';
const OPEN = ['fr_create', 'fr_join', 'fr_push', 'fr_start', 'fr_state', 'om_act', 'om_create', 'om_join', 'om_start', 'om_state', 'om_timeout', 'omok_bet', 'omok_create', 'omok_join', 'omok_select', 'omok_state', 'omok_timeout', 'sh_create', 'sh_join', 'sh_place', 'sh_play', 'sh_state', 'sh_timeout'];

await test('only the 23 screen functions are open; rule helpers and tables are closed', async () => {
  const f = (await db.query<{ n: string; anon: boolean; auth: boolean }>(`select proname::text n, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth from pg_proc where pronamespace='public'::regnamespace and proname ~ '^(omok|fr|sh|om|_room)_' order by 1`)).rows;
  assert.equal(f.length, 61);
  assert.deepEqual(f.filter((x) => x.anon).map((x) => x.n), OPEN);
  assert.deepEqual(f.filter((x) => x.auth).map((x) => x.n), OPEN);
  const g = (await db.query(`select 1 from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC')`)).rows;
  assert.equal(g.length, 0);
});
await test('strangers, wrong codes and full rooms are refused in every game', async () => {
  for (const g of ['omok', 'sh', 'fr', 'om']) {
    const a = await rpc(`${g}_create`, g === 'fr' ? { p_size: 2 } : {});
    await denied(rpc(`${g}_state`, { p_code: a.code, p_token: NOBODY }), /NOT_IN_ROOM/);
    await denied(rpc(`${g}_state`, { p_code: a.code, p_token: null }), /NOT_IN_ROOM/);
    await denied(rpc(`${g}_join`, { p_code: 'ZZZZZZZ' }), /ROOM_NOT_FOUND/);
    for (let i = 0; i < (g === 'om' ? 4 : 1); i++) await rpc(`${g}_join`, { p_code: a.code });
    await denied(rpc(`${g}_join`, { p_code: a.code }), /ROOM_FULL/);
  }
});
await test('칩 오목: a full match to a winner, bets stay hidden until both are in', async () => {
  const s = await pair('omok');
  let v = await rpc('omok_state', seat(s[0])), n = 0;
  while (v.phase !== 'over' && n++ < 80) {
    const sel = v.selector - 1;
    await denied(rpc('omok_select', { ...seat(s[1 - sel]), p_triple: [0, 1, 2] }), /NOT_YOUR_TURN/);
    // player 1 always outbids, and stones go down the board row by row
    const free: number[][] = [];
    for (let y = 0; y < 13; y++) for (let x = 0; x < 11; x++) { const t = [0, 1, 2].map((k) => y * 13 + x + k); if (t.every((c) => !v.board[c])) free.push(t); }
    v = await rpc('omok_select', { ...seat(s[sel]), p_triple: free[n % 3] ?? free[0] });
    await denied(rpc('omok_bet', { ...seat(s[0]), p_bets: [99, 1, 1] }), /INVALID_BETS/);
    await rpc('omok_bet', { ...seat(s[0]), p_bets: [4, 3, 3] });
    const o = await rpc('omok_state', seat(s[1]));
    assert.equal(o.oppBetDone, true);
    assert.equal(o.myBet, null);
    assert.ok(!JSON.stringify(o).includes('[4, 3, 3]') && !JSON.stringify(o).includes('[4,3,3]'), 'bet leaked');
    v = await rpc('omok_bet', { ...seat(s[1]), p_bets: [1, 1, 1] });
  }
  assert.equal(v.phase, 'over');
  assert.equal(v.winner, 1);
});
await test('명암 큐브: a full match, the other side only ever sees shades', async () => {
  const s = await pair('sh'), mine = [0, 1, 2, 3, 4, 5, 6], his = [0, 0, 1, 1, 2, 2, 3];
  await denied(rpc('sh_place', { ...seat(s[0]), p_vals: [9, 9, 9, 9, 9, 9, 9] }), /INVALID_ACTION/);
  await rpc('sh_place', { ...seat(s[0]), p_vals: mine });
  assert.equal('oppPlacedVals' in (await rpc('sh_state', seat(s[1]))), false);
  assert.equal((await rpc('sh_state', seat(s[1]))).oppPlaced, true);
  let v = await rpc('sh_place', { ...seat(s[1]), p_vals: his }), n = 0;
  while (v.phase !== 'over' && n++ < 60) {
    if (v.phase === 'place') { await rpc('sh_place', { ...seat(s[0]), p_vals: mine }); v = await rpc('sh_place', { ...seat(s[1]), p_vals: his }); continue; }
    const who = v.phase === 'lead' ? v.leader : 1 - v.leader, me = await rpc('sh_state', seat(s[who]));
    v = await rpc('sh_play', { ...seat(s[who]), p_bin: me.myUsed.indexOf(false) });
  }
  assert.equal(v.roomPhase, 'over');
  assert.equal(v.history.length >= 7, true);
});
await test('울타리: turn, version and size checks; an oversized board is refused', async () => {
  const s = await pair('fr', { p_size: 2 }), st = (o = {}) => ({ players: 2, phase: 'place', turn: 0, moves: 0, h: Array(42).fill(0), v: Array(42).fill(0), ...o });
  await denied(rpc('fr_start', { ...seat(s[1]), p_state: st() }), /NOT_HOST/);
  let v = await rpc('fr_start', { ...seat(s[0]), p_state: st() });
  await denied(rpc('fr_push', { ...seat(s[1]), p_version: v.version, p_state: st({ moves: 1 }) }), /NOT_YOUR_TURN/);
  await denied(rpc('fr_push', { ...seat(s[0]), p_version: 9, p_state: st() }), /STALE/);
  await denied(rpc('fr_push', { ...seat(s[0]), p_version: v.version, p_state: st({ moves: 5 }) }), /BAD_STATE/);
  await denied(rpc('fr_push', { ...seat(s[0]), p_version: v.version, p_state: st({ junk: 'x'.repeat(30000) }) }), /fr_state_size/);
  v = await rpc('fr_push', { ...seat(s[0]), p_version: v.version, p_state: st({ turn: 1, moves: 1, phase: 'move' }) });
  v = await rpc('fr_push', { ...seat(s[1]), p_version: v.version, p_state: st({ turn: 0, moves: 2, phase: 'over' }) });
  assert.equal(v.roomPhase, 'over');
});
await test('한 장 더?: two friends and three AI seats play to the end, hidden cards stay hidden', async () => {
  const s = await pair('om');
  let v = await rpc('om_start', seat(s[0])), n = 0;
  assert.deepEqual(v.kinds, ['human', 'human', 'ai', 'ai', 'ai']);
  for (; v.roomPhase !== 'over' && n < 900; n++) {
    for (const i of [0, 1]) {
      v = await rpc('om_state', seat(s[i]));
      v.seats.forEach((x: any, k: number) => { if (k !== i) assert.ok(x.cards.slice(0, 3).filter((c: any) => c !== null).length <= 1, 'card leaked'); });
      if (v.roomPhase === 'over') break;
      const me = v.seats[i];
      if (me.out) continue;
      if (v.phase === 'reveal') { if (me.shown < 0) await rpc('om_act', { ...seat(s[i]), p_type: 'reveal', p_value: 0 }); }
      else if (v.turn === i) await rpc('om_act', { ...seat(s[i]), p_type: v.phase === 'hit' ? 'stay' : v.cap > v.bet ? 'raise' : 'call', p_value: v.phase === 'hit' || v.cap <= v.bet ? 0 : v.cap });
    }
    v = await rpc('om_state', seat(s[0]));
  }
  assert.equal(v.roomPhase, 'over');
  assert.equal(v.seats.reduce((a: number, x: any) => a + x.chips, 0), 150, 'chips are conserved');
});
await test('a player who left is moved along when the time runs out', async () => {
  const [a] = await pair('omok'), [c] = await pair('sh'), e = await rpc('om_create');
  await rpc('om_start', seat(e));
  assert.equal((await rpc('omok_timeout', seat(a))).phase, 'select', 'not before the deadline');
  for (const t of ['omok_rooms', 'sh_rooms', 'om_rooms']) await db.exec(`update public.${t} set deadline = now() - interval '5 seconds' where deadline is not null`);
  assert.equal((await rpc('omok_timeout', seat(a))).phase, 'bet');
  assert.equal((await rpc('sh_timeout', seat(c))).phase, 'lead');
  assert.notEqual((await rpc('om_timeout', seat(e))).phase, 'reveal');
});
await test('old rooms are cleared and nobody can flood the server with rooms', async () => {
  await db.exec(`update public.fr_rooms set created_at = now() - interval '2 days'; update public.omok_rooms set updated_at = now() - interval '2 days'`);
  await rpc('fr_create', { p_size: 3 }); await rpc('omok_create');
  assert.deepEqual((await db.query(`select (select count(*) from public.fr_rooms)::int f, (select count(*) from public.omok_rooms)::int o`)).rows[0], { f: 1, o: 1 });
  const ip = '5.5.5.5';
  for (let i = 0; i < 60; i++) await rpc(['omok_create', 'sh_create', 'om_create'][i % 3], {}, null, { ip });
  await denied(rpc('omok_create', {}, null, { ip }), /TOO_MANY/);
  await rpc('omok_create', {}, null, { ip: '6.6.6.6' });
});
console.log(`${ok}/${ok + bad} passed`);
process.exit(bad ? 1 : 0);
