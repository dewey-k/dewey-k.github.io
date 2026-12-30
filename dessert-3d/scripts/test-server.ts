// Security and behaviour of the live-ops database, run against a local copy.
import assert from 'node:assert/strict';
import { fakeDb, OWNER, STAFF, STRANGER } from './fake-supabase';
const { db, rpc } = await fakeDb();
let ok = 0, bad = 0;
const test = async (name: string, fn: () => Promise<void>) => { try { await fn(); ok++; console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n    ', (e as Error).message.split('\n').slice(0, 4).join(' ')); } };
const denied = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, re);
const join = async (nick: string, ip = '9.9.9.' + Math.floor(Math.random() * 250)) => { const j = await rpc('dd_join', {}, null, { ip }); const a = { p_id: j.id, p_key: j.key }; if (nick) await rpc('dd_nick', { ...a, p_nick: nick }, null, { ip }); return { ...j, a }; };

await test('tables cannot be read or written with the public key, signed in or not', async () => {
  const t = (await db.query<{ tablename: string; rowsecurity: boolean }>(`select tablename, rowsecurity from pg_tables where schemaname='public'`)).rows;
  assert.ok(t.length >= 15);
  for (const { tablename, rowsecurity } of t) {
    assert.ok(rowsecurity, tablename);
    for (const role of ['anon', 'authenticated']) await denied(db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(`select * from public.${tablename}`); }), /permission denied/);
  }
});
await test('internal helpers are closed, admin functions refuse everyone else', async () => {
  const f = (await db.query<{ n: string; a: string }>(`select proname n, pg_get_function_identity_arguments(oid) a from pg_proc where pronamespace='public'::regnamespace`)).rows;
  for (const { n, a } of f) {
    const sig = `public.${n}(${a.replace(/p_\w+ |^a |, a |[pra] (?=public|jsonb|text)/g, (m) => (m.startsWith(',') ? ', ' : ''))})`;
    const can = (await db.query<{ anon: boolean; auth: boolean }>(`select has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth from pg_proc p where proname=$1 and pronamespace='public'::regnamespace`, [n])).rows[0];
    if (n.startsWith('_')) assert.deepEqual(can, { anon: false, auth: false }, sig);
    else if (n.startsWith('adm_')) assert.deepEqual(can, { anon: false, auth: true }, sig);
  }
  for (const fn of ['adm_me', 'adm_dashboard', 'adm_players', 'adm_mails', 'adm_coupons', 'adm_notices', 'adm_config', 'adm_logs', 'adm_team']) {
    await denied(rpc(fn), /permission denied/);
    await denied(rpc(fn, {}, STRANGER), /not_admin/);
  }
  await denied(rpc('adm_mail_send', { p_code: null, p_title: 'x', p_body: '', p_reward: { gems: 1 }, p_days: 1 }, STRANGER), /not_admin/);
});
await test('player: wrong key sees nothing; nick rules', async () => {
  const p = await join('딸기왕');
  await denied(rpc('dd_hello', { p_id: p.id, p_key: 'x' }), /bad_key/);
  await denied(rpc('dd_load', { p_id: p.id, p_key: null }), /bad_key/);
  assert.equal((await rpc('dd_hello', p.a)).me.nick, '딸기왕');
  for (const n of ['a', '<b>hi', '운영자', '열한글자넘는별명입니다', 'a b']) assert.ok((await rpc('dd_nick', { ...p.a, p_nick: n })).error, n);
});
await test('save: revision guards against an old screen, size and type are checked', async () => {
  const p = await join('저장이');
  assert.equal((await rpc('dd_save', { ...p.a, p_save: { gems: 50, level: 3 }, p_rev: 0 })).rev, 1);
  assert.equal((await rpc('dd_save', { ...p.a, p_save: { gems: 1 }, p_rev: 0 })).error, 'old_rev');
  assert.equal((await rpc('dd_save', { ...p.a, p_save: { x: 'y'.repeat(50000) }, p_rev: 1 })).error, 'bad_save');
  assert.equal((await rpc('dd_save', { ...p.a, p_save: { gems: 'NaN', level: 'zz' }, p_rev: 1 })).rev, 2);
});
await test('gift: one player, everyone, claimed once, stopped, and logged', async () => {
  const p = await join('선물이'), q = await join('옆사람');
  await rpc('adm_mail_send', { p_code: p.code, p_title: '사과 보상', p_body: '', p_reward: { gems: 500, items: ['ribbon'] }, p_days: 7 }, OWNER);
  const all = await rpc('adm_mail_send', { p_code: null, p_title: '모두에게', p_body: '', p_reward: { gems: 10 }, p_days: 7 }, OWNER);
  const mp = (await rpc('dd_hello', p.a)).mails, mq = (await rpc('dd_hello', q.a)).mails;
  assert.deepEqual([mp.length, mq.length], [2, 1]);
  const own = mp.find((m: any) => m.title === '사과 보상');
  assert.equal((await rpc('dd_claim', { ...p.a, p_mail: own.id })).reward.gems, 500);
  await rpc('dd_claim', { ...p.a, p_mail: own.id });
  assert.equal((await rpc('dd_claim', { ...q.a, p_mail: own.id })).error, 'gone', 'cannot take a gift meant for someone else');
  assert.equal((await rpc('adm_mails', {}, OWNER)).find((m: any) => m.id === own.id).claims, 1);
  await rpc('adm_mail_stop', { p_mail: all.id }, OWNER);
  assert.equal((await rpc('dd_hello', q.a)).mails.length, 0);
  await denied(rpc('adm_mail_send', { p_code: '', p_title: 'x', p_body: '', p_reward: { gems: 1 }, p_days: 1 }, OWNER), /not_found/);
  for (const r of [{ gems: -5 }, { gems: 1e9 }, { items: ['<script>'] }, [], { gems: 'a' }]) await denied(rpc('adm_mail_send', { p_code: null, p_title: 'x', p_body: '', p_reward: r, p_days: 1 }, OWNER), /bad_reward/);
  assert.ok((await rpc('adm_logs', {}, OWNER)).some((l: any) => l.action === 'mail_send' && l.detail.all));
});
await test('coupon: once each, limited, expired, off, guessing is slowed', async () => {
  const [p, q, r] = [await join('하나둘'), await join('둘셋'), await join('셋넷')];
  await rpc('adm_coupon_add', { p_app: 'dessert', p_code: 'sweet2027', p_reward: { gems: 300 }, p_max: 2, p_days: 5, p_note: '' }, OWNER);
  const use = (x: any, c = ' SWEET2027 ', ip = '5.5.5.5') => rpc('dd_coupon', { ...x.a, p_code: c }, null, { ip });
  assert.equal((await use(p)).reward.gems, 300);
  assert.equal((await use(p)).error, 'used');
  assert.equal((await use(q)).reward.gems, 300);
  assert.equal((await use(r)).error, 'sold_out');
  await rpc('adm_coupon_set', { p_code: 'SWEET2027', p_active: false }, OWNER);
  assert.equal((await use(r)).error, 'not_found');
  let last: any; for (let i = 0; i < 20; i++) last = await use(r, 'GUESS' + i, '6.6.6.6');
  assert.equal(last.error, 'too_many');
  await denied(rpc('adm_coupon_add', { p_app: 'dessert', p_code: 'SWEET2027', p_reward: { gems: 1 }, p_max: 1, p_days: 1, p_note: '' }, OWNER), /exists/);
  const s = await rpc('adm_coupon_add', { p_app: 'simsim', p_code: '', p_reward: { tickets: 3 }, p_max: 1, p_days: 1, p_note: '' }, OWNER);
  assert.equal((await rpc('ss_coupon', { p_code: s.code })).reward.tickets, 3);
  assert.equal((await rpc('ss_coupon', { p_code: s.code })).error, 'sold_out');
});
await test('ranking: best score only, impossible scores and banned players are out', async () => {
  const [p, q, z] = [await join('일등이'), await join('이등이'), await join('')];
  const run = (x: any, s: number, w = 30, m = 'solo') => rpc('dd_ran', { ...x.a, p_mode: m, p_score: s, p_wave: w, p_diff: 0 }, null, { ip: '7.7.7.7' });
  await run(p, 9000); await run(p, 4000); await run(q, 8000); await run(q, 2_000_000_00); await run(q, 50000, 1);
  assert.equal((await run(z, 9500)).ranked, false, 'no name, no rank');
  assert.equal((await run(q, 99999, 30, 'vs')).ranked, false);
  let r = await rpc('dd_ranks', q.a);
  assert.deepEqual(r.top.map((t: any) => [t.nick, t.score]), [['일등이', 9000], ['이등이', 8000]]);
  assert.equal(r.mine.rank, 2);
  assert.ok(!JSON.stringify(r).includes(p.id) && !JSON.stringify(r).includes(p.code), 'no ids leak into the public ranking');
  await rpc('adm_player_set', { p_player: p.id, p_banned: true, p_reset_nick: false, p_note: 'test' }, OWNER);
  r = await rpc('dd_ranks', q.a);
  assert.deepEqual([r.top.length, r.mine.rank], [1, 1]);
});
await test('weekly prize goes out once', async () => {
  const p = await join('지난주');
  await db.query(`insert into public.scores values (public._week() - 7, $1, 7000, 20, 0)`, [p.id]);
  assert.equal((await rpc('adm_pay_week', { p_g1: 1000, p_g3: 500, p_g10: 200, p_g50: 50 }, OWNER)).sent, 1);
  await denied(rpc('adm_pay_week', { p_g1: 1000, p_g3: 500, p_g10: 200, p_g50: 50 }, OWNER), /already_paid/);
  assert.equal((await rpc('dd_hello', p.a)).mails.find((m: any) => m.title.includes('1위')).reward.gems, 1000);
});
await test('moving to a new phone: code works once, the old phone is signed out', async () => {
  const p = await join('이사중');
  await rpc('dd_save', { ...p.a, p_save: { gems: 777, level: 2 }, p_rev: 0 });
  const { code } = await rpc('dd_transfer_make', p.a);
  const n = await rpc('dd_transfer_take', { p_code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}` });
  assert.equal(n.save.gems, 777);
  await denied(rpc('dd_hello', p.a), /bad_key/);
  assert.equal((await rpc('dd_hello', { p_id: n.id, p_key: n.key })).me.nick, '이사중');
  assert.equal((await rpc('dd_transfer_take', { p_code: code })).error, 'not_found');
  await rpc('dd_delete', { p_id: n.id, p_key: n.key });
  assert.equal((await db.query(`select 1 from public.players where id=$1`, [n.id])).rows.length, 0);
});
await test('staff: gift cap, no settings, no team; second factor is enforced', async () => {
  await rpc('adm_team_add', { p_email: 'staff@test', p_name: '직원', p_role: 'operator' }, OWNER);
  const p = await join('손님');
  const gift = (g: number) => rpc('adm_mail_send', { p_code: p.code, p_title: 'x', p_body: '', p_reward: { gems: g }, p_days: 1 }, STAFF);
  await gift(5000);
  await denied(gift(5001), /over_limit/);
  await denied(rpc('adm_config_set', { p_app: 'dessert', p_key: 'boost', p_value: { mul: 2 } }, STAFF), /owner_only/);
  await denied(rpc('adm_team_add', { p_email: 'who@test', p_name: 'x', p_role: 'owner' }, STAFF), /owner_only/);
  await denied(rpc('adm_team_remove', { p_user: OWNER }, OWNER), /not_self/);
  await db.query(`insert into auth.mfa_factors values ($1,'verified')`, [STAFF]);
  await denied(rpc('adm_me', {}, STAFF), /mfa_required/);
  assert.equal((await rpc('adm_me', {}, STAFF, { aal: 'aal2' })).role, 'operator');
  await rpc('adm_team_remove', { p_user: STAFF }, OWNER);
  await denied(rpc('adm_me', {}, STAFF, { aal: 'aal2' }), /not_admin/);
});
await test('notices and settings reach the public; bad links are refused', async () => {
  const n = await rpc('adm_notice_save', { p_id: null, p_app: 'dessert', p_tag: '이벤트', p_title: '주말 보석 2배', p_body: '토·일', p_link: '', p_days: 3 }, OWNER);
  await rpc('adm_config_set', { p_app: 'dessert', p_key: 'boost', p_value: { mul: 2 } }, OWNER);
  let d = await rpc('dd_public');
  assert.deepEqual([d.notices[0].title, d.config.boost.mul], ['주말 보석 2배', 2]);
  await rpc('adm_notice_off', { p_id: n.id }, OWNER);
  assert.equal((await rpc('dd_public')).notices.length, 0);
  await denied(rpc('adm_notice_save', { p_id: null, p_app: 'dessert', p_tag: 'x', p_title: 'x', p_body: '', p_link: 'javascript:alert(1)', p_days: 3 }, OWNER), /bad_input/);
  await denied(rpc('adm_config_set', { p_app: 'dessert', p_key: 'secret', p_value: 1 }, OWNER), /bad_input/);
});
await test('simsim: counts only, junk is dropped, flood is slowed', async () => {
  for (let i = 0; i < 30; i++) await rpc('ss_hit', { p_kind: 'start', p_id: 'ai-coworker' }, null, { ip: '8.8.4.' + (i % 5) });
  for (let i = 0; i < 4; i++) await rpc('ss_hit', { p_kind: 'done', p_id: 'ai-coworker', p_result: i ? 'captain' : 'poet' });
  await rpc('ss_hit', { p_kind: 'done', p_id: "x'; drop table players;--", p_result: '' });
  assert.deepEqual(await rpc('ss_share', { p_id: 'ai-coworker' }), { captain: 3, poet: 1 });
  assert.deepEqual(await rpc('ss_share', { p_id: '%' }), {});
  assert.deepEqual((await rpc('ss_live')).hot, ['ai-coworker']);
  for (let i = 0; i < 100; i++) await rpc('ss_hit', { p_kind: 'play', p_id: 'reaction' }, null, { ip: '3.3.3.3' });
  const d = await rpc('adm_dashboard', {}, OWNER);
  assert.ok(d.tests.find((t: any) => t.id === 'reaction').start <= 60);
  assert.equal(d.days.length, 14);
  assert.ok(d.players >= 10 && d.days[13].new >= 10);
});
await test('no raw addresses are stored', async () => {
  const r = JSON.stringify((await db.query(`select bucket from public.rate_limits`)).rows);
  assert.ok(!/\d+\.\d+\.\d+\.\d+/.test(r));
});
console.log(`${ok}/${ok + bad} passed`);
process.exit(bad ? 1 : 0);
