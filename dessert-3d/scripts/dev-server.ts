// A local copy of the live-ops server for trying the game and the admin screen without touching real data.
//   npx tsx scripts/dev-server.ts   →   open the game with ?api=http://localhost:5400
// Admin sign-in here: owner@test / staff@test, password "test1234".
import { createServer } from 'node:http';
import { fakeDb, OWNER, STAFF, STRANGER } from './fake-supabase';
const { db, rpc } = await fakeDb();
await db.query(`insert into public.admins (user_id, role, name) values ($1,'operator','직원')`, [STAFF]);
const USERS: Record<string, string> = { 'owner@test': OWNER, 'staff@test': STAFF, 'who@test': STRANGER };
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const userOf = (id: string) => ({ id, aud: 'authenticated', role: 'authenticated', email: Object.keys(USERS).find((k) => USERS[k] === id), app_metadata: {}, user_metadata: {}, factors: [], created_at: new Date().toISOString() });
const session = (id: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: `${b64({ alg: 'none' })}.${b64({ sub: id, aal: 'aal1', exp, role: 'authenticated' })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: userOf(id) };
};
// a believable two weeks of numbers so the dashboard can be judged
const NAMES = ['딸기왕', '말랑이', '쿠키요정', '민트초코', '레몬톡', '마카롱', '푸딩러버', '달콤이', '젤리곰', '초코송이', '허니버터', '붕어빵'];
for (let i = 0; i < 140; i++) {
  const j = await rpc('dd_join', {}, null, { ip: `10.0.${i}.1` }), a = { p_id: j.id, p_key: j.key };
  await rpc('dd_nick', { ...a, p_nick: NAMES[i % 12] + (i < 12 ? '' : i) }, null, { ip: `10.0.${i}.1` });
  await rpc('dd_save', { ...a, p_save: { level: 1 + (i * 7) % 23, gems: (i * 137) % 4000, owned: i % 3 ? ['ribbon'] : [], vsWins: i % 9 }, p_rev: 0 });
  if (i < 70) await rpc('dd_ran', { ...a, p_mode: 'solo', p_score: 3000 + ((i * 7919) % 21000), p_wave: 30, p_diff: i % 3 }, null, { ip: `10.0.${i}.1` });
  for (let d = 0; d < 14; d++) if ((i * 31 + d * 17) % 14 < 3 + d / 2) await db.query('insert into public.player_days values (public._kst() - $1::int, $2) on conflict do nothing', [13 - d, j.id]);
}
await db.exec(`insert into public.scores select week - 7, player_id, score, wave, diff from public.scores;
  insert into public.counters select public._kst() - d, 'dessert', k, 20 + (d * 37 + length(k) * 13) % 60 + (13 - d) * 6 from generate_series(0, 13) d, unnest(array['run:solo','run:vs','run:pvp','new']) k on conflict (day, app, key) do update set n = excluded.n;
  insert into public.counters select public._kst() - d, 'simsim', k, 10 + (d * 53 + length(k) * 29) % 140 + (13 - d) * 8 from generate_series(0, 13) d, unnest(array['start:ai-coworker','done:ai-coworker:wizard','done:ai-coworker:early','done:ai-coworker:friend','share:ai-coworker','start:customer-hero','done:customer-hero:hug','play:reaction','start:balance-love','share:customer-hero']) k;`);
await rpc('adm_config_set', { p_app: 'dessert', p_key: 'boost', p_value: { mul: 2, name: '연말 보석 2배 이벤트' } }, OWNER);
await rpc('adm_config_set', { p_app: 'dessert', p_key: 'prize', p_value: { g1: 1000, g3: 500, g10: 200, g50: 50 } }, OWNER);
await rpc('adm_notice_save', { p_id: null, p_app: 'dessert', p_tag: '이벤트', p_title: '연말 보석 2배 이벤트', p_body: '1월 5일까지 게임에서 얻는 보석이 2배예요.\n친구 대결에서도 받을 수 있어요.', p_link: '', p_days: 7 }, OWNER);
await rpc('adm_notice_save', { p_id: null, p_app: 'dessert', p_tag: '업데이트', p_title: '랭킹과 우편함이 생겼어요', p_body: '매주 새로 시작하는 랭킹에 도전해 보세요.', p_link: '', p_days: 30 }, OWNER);
await rpc('adm_mail_send', { p_code: null, p_title: '새 단장 기념 선물', p_body: '새로워진 디저트 수비대에 오신 걸 환영해요!', p_reward: { gems: 300, items: ['ribbon'] }, p_days: 14 }, OWNER);
await rpc('adm_mail_send', { p_code: null, p_title: '점검 보상', p_body: '', p_reward: { gems: 100 }, p_days: 3 }, OWNER);
await rpc('adm_coupon_add', { p_app: 'dessert', p_code: 'WELCOME', p_reward: { gems: 200 }, p_max: 500, p_days: 30, p_note: '첫 방문' }, OWNER);
await rpc('adm_coupon_add', { p_app: 'simsim', p_code: 'SIMSIM', p_reward: { tickets: 3 }, p_max: 500, p_days: 30, p_note: '' }, OWNER);
await db.exec(`insert into public.counters values (public._kst(), 'simsim', 'done:ai-coworker:polite', 90) on conflict do nothing`);
await rpc('adm_notice_save', { p_id: null, p_app: 'simsim', p_tag: '이벤트', p_title: '쿠폰 SIMSIM을 넣으면 캡슐 뽑기권 3장', p_body: '오늘의 캡슐 화면 아래 "쿠폰이 있나요?"를 눌러 주세요.', p_link: '/today/', p_days: 7 }, OWNER);
await rpc('adm_config_set', { p_app: 'simsim', p_key: 'featured', p_value: ['fence'] }, OWNER);

createServer(async (q, s) => {
  const out = (code: number, body: unknown) => s.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }).end(body === undefined ? '' : JSON.stringify(body));
  if (q.method === 'OPTIONS') return out(204, undefined);
  let raw = '';
  for await (const c of q) raw += c;
  const u = new URL(q.url!, 'http://x'), body = raw ? JSON.parse(raw) : {}, tok = q.headers.authorization?.split(' ')[1]?.split('.')[1];
  const uid = tok ? (JSON.parse(Buffer.from(tok, 'base64url').toString()).sub as string) : null;
  if (u.pathname === '/auth/v1/token') return USERS[body.email] && body.password === 'test1234' ? out(200, session(USERS[body.email])) : out(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  if (u.pathname === '/auth/v1/user' && uid) return out(200, userOf(uid));
  if (u.pathname === '/auth/v1/logout') return out(204, undefined);
  const fn = u.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
  if (!fn) return out(404, { message: 'not found' });
  try {
    out(200, (await rpc(fn, body, uid, { ip: '127.0.0.1' })) ?? null);
  } catch (e) {
    out(400, { message: (e as Error).message });
  }
}).listen(5400, () => console.log('local server ready on 5400'));
