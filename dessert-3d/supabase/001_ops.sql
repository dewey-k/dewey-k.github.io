-- 운영 서버: 말랑 디저트 수비대(dd_*) + 심심월드(ss_*) + 관리자(adm_*)
--
-- 보안 원칙
--  1) 모든 표는 RLS를 켜고 정책을 두지 않는다 → 공개 키로는 표를 직접 읽거나 쓸 수 없다.
--  2) 아래 함수로만 접근한다. 플레이어 함수는 자기 비밀키가 맞을 때 자기 정보만 다룬다.
--  3) adm_* 함수는 로그인했고 admins 표에 있는 사람만 쓴다. 2단계 인증을 등록한 관리자는 인증까지 마쳐야 한다.
--  4) 관리자의 모든 변경은 admin_log에 남고, 화면에서 지울 수 없다.
--  5) 이메일·전화번호·실명은 받지 않는다. 접속 주소는 하루마다 바뀌는 값과 섞어 해시로만 쓰고 1시간 뒤 지운다(도배 방지).

-- ============================================================ 표
create table public.players (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  key_hash bytea not null,
  nick text not null default '',
  save jsonb,
  save_rev int not null default 0,
  level int not null default 1,
  gems int not null default 0,
  runs int not null default 0,
  banned boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index players_seen on public.players (seen_at desc);
create index players_nick on public.players (lower(nick));

create table public.player_days (day date not null, player_id uuid not null references public.players on delete cascade, primary key (day, player_id));
create index player_days_player on public.player_days (player_id);

create table public.transfers (code text primary key, player_id uuid not null unique references public.players on delete cascade, expires_at timestamptz not null);

create table public.mails (
  id bigint generated always as identity primary key,
  player_id uuid references public.players on delete cascade, -- null = 모두에게
  title text not null, body text not null default '', reward jsonb not null default '{}',
  created_at timestamptz not null default now(), expires_at timestamptz not null,
  created_by uuid
);
create index mails_player on public.mails (player_id, expires_at);
create table public.mail_claims (
  mail_id bigint not null references public.mails on delete cascade,
  player_id uuid not null references public.players on delete cascade,
  at timestamptz not null default now(), primary key (mail_id, player_id)
);
create index mail_claims_player on public.mail_claims (player_id);

create table public.coupons (
  code text primary key, app text not null check (app in ('dessert','simsim')),
  reward jsonb not null, max_uses int not null check (max_uses > 0), used int not null default 0,
  active boolean not null default true, note text not null default '',
  created_at timestamptz not null default now(), expires_at timestamptz not null, created_by uuid
);
create table public.coupon_uses (
  code text not null references public.coupons on delete cascade,
  player_id uuid not null references public.players on delete cascade,
  at timestamptz not null default now(), primary key (code, player_id)
);
create index coupon_uses_player on public.coupon_uses (player_id);

create table public.notices (
  id bigint generated always as identity primary key,
  app text not null check (app in ('dessert','simsim')),
  tag text not null default '공지', title text not null, body text not null default '', link text not null default '',
  active boolean not null default true,
  starts_at timestamptz not null default now(), ends_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- 접속 주소를 그대로 두지 않고, 이 서버만 아는 임의 값과 섞어 되돌릴 수 없게 만든다
create table public.salt (v text not null);
insert into public.salt values (gen_random_uuid()::text || gen_random_uuid()::text);
-- 여기 값은 누구나 읽을 수 있다(점검 안내, 이벤트, 광고 켜기). 비밀 값을 넣지 않는다.
create table public.settings (app text not null check (app in ('dessert','simsim')), key text not null, value jsonb not null, updated_at timestamptz not null default now(), primary key (app, key));

create table public.scores (
  week date not null, player_id uuid not null references public.players on delete cascade,
  score int not null, wave int not null, diff int not null, at timestamptz not null default now(), primary key (week, player_id)
);
create index scores_rank on public.scores (week, score desc, at);
create index scores_player on public.scores (player_id);
create table public.paid_weeks (week date primary key, at timestamptz not null default now(), by_admin uuid, sent int not null);

create table public.counters (day date not null, app text not null, key text not null, n bigint not null default 0, primary key (day, app, key));
create table public.rate_limits (bucket text not null, slot timestamptz not null, n int not null default 0, primary key (bucket, slot));

create table public.admins (user_id uuid primary key references auth.users on delete cascade, role text not null check (role in ('owner','operator')), name text not null default '', created_at timestamptz not null default now());
create table public.admin_log (id bigint generated always as identity primary key, admin_id uuid, admin_name text not null, action text not null, detail jsonb not null default '{}', at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['players','player_days','transfers','mails','mail_claims','coupons','coupon_uses','notices','settings','scores','paid_weeks','counters','rate_limits','salt','admins','admin_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ============================================================ 안에서만 쓰는 도우미 (_로 시작, 외부 실행 금지)
create function public._kst() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Seoul')::date $$;
create function public._week() returns date language sql stable set search_path = '' as $$ select date_trunc('week', now() at time zone 'Asia/Seoul')::date $$;
create function public._fail(p text) returns void language plpgsql set search_path = '' as $$ begin raise exception '%', p using errcode = 'P0001'; end $$;

/* 헷갈리는 글자(0 O 1 I L)를 뺀 무작위 코드 */
create function public._code(p_len int) returns text language plpgsql volatile set search_path = '' as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := ''; o text := ''; i int := 0; v int;
begin
  while length(o) < p_len loop
    if i >= length(b) then b := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())); i := 0; end if;
    v := get_byte(b, i); i := i + 1;
    if v < 248 then o := o || substr(a, v % 31 + 1, 1); end if;
  end loop;
  return o;
end $$;

/* 한 접속 주소가 정해진 시간에 할 수 있는 횟수. 넘으면 false */
create function public._allow(p_what text, p_max int, p_secs int) returns boolean language plpgsql volatile set search_path = '' as $$
declare h json; ip text; b text; s timestamptz; c int;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then h := null; end;
  ip := coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), '-');
  b := p_what || ':' || encode(sha256(convert_to(ip || current_date::text || (select v from public.salt), 'UTF8')), 'hex');
  s := to_timestamp(floor(extract(epoch from now()) / p_secs) * p_secs);
  insert into public.rate_limits values (b, s, 1) on conflict (bucket, slot) do update set n = public.rate_limits.n + 1 returning n into c;
  if c = 1 then delete from public.rate_limits where slot < now() - interval '1 hour'; end if;
  return c <= p_max;
end $$;

create function public._count(p_app text, p_key text) returns void language sql volatile set search_path = '' as $$
  insert into public.counters values (public._kst(), p_app, p_key, 1) on conflict (day, app, key) do update set n = public.counters.n + 1 $$;

create function public._player(p_id uuid, p_key text) returns public.players language plpgsql stable set search_path = '' as $$
declare r public.players;
begin
  select * into r from public.players where id = p_id and key_hash = sha256(convert_to(coalesce(p_key, ''), 'UTF8'));
  if not found then perform public._fail('bad_key'); end if;
  return r;
end $$;

/* 보상 묶음 검사: {"gems":0~100000, "items":["ribbon"], "tickets":0~50} */
create function public._reward(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare g int; t int; it jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'bad_reward'; end if;
  begin g := coalesce((p->>'gems')::int, 0); t := coalesce((p->>'tickets')::int, 0); exception when others then raise exception 'bad_reward'; end;
  it := coalesce(p->'items', '[]');
  if g < 0 or g > 100000 or t < 0 or t > 50 or jsonb_typeof(it) <> 'array' or jsonb_array_length(it) > 10
     or exists (select 1 from jsonb_array_elements(it) x where jsonb_typeof(x) <> 'string' or x #>> '{}' !~ '^[a-z0-9]{2,20}$') then raise exception 'bad_reward'; end if;
  return jsonb_build_object('gems', g, 'items', it, 'tickets', t);
end $$;

create function public._config(p_app text) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}') from public.settings where app = p_app $$;
create function public._notice_list(p_app text) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'tag', tag, 'title', title, 'body', body, 'link', link, 'at', starts_at) order by starts_at desc), '[]')
  from (select * from public.notices where app = p_app and active and now() between starts_at and ends_at order by starts_at desc limit 10) n $$;

-- ============================================================ 디저트 수비대: 플레이어
create function public.dd_join() returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text := public._code(32); r public.players;
begin
  if not public._allow('join', 20, 3600) then return jsonb_build_object('error', 'too_many'); end if;
  insert into public.players (code, key_hash) values (public._code(8), sha256(convert_to(k, 'UTF8'))) returning * into r;
  perform public._count('dessert', 'new');
  return jsonb_build_object('id', r.id, 'key', k, 'code', r.code);
end $$;

create function public.dd_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('config', public._config('dessert'), 'notices', public._notice_list('dessert'), 'now', now()) $$;

create function public.dd_hello(p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key);
begin
  update public.players set seen_at = now() where id = r.id;
  insert into public.player_days values (public._kst(), r.id) on conflict do nothing;
  return public.dd_public() || jsonb_build_object(
    'me', jsonb_build_object('code', r.code, 'nick', r.nick, 'rev', r.save_rev),
    'mails', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'reward', m.reward, 'at', m.created_at, 'until', m.expires_at,
        'claimed', exists (select 1 from public.mail_claims c where c.mail_id = m.id and c.player_id = r.id)) order by m.id desc), '[]')
      from (select * from public.mails where (player_id = r.id or player_id is null) and expires_at > now() order by id desc limit 50) m));
end $$;

/* 같은 우편을 다시 받아도 결과는 같다: 응답이 끊겨도 보상을 잃지 않고, 기기는 우편 번호로 한 번만 더한다 */
create function public.dd_claim(p_id uuid, p_key text, p_mail bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); m public.mails;
begin
  select * into m from public.mails where id = p_mail and (player_id = r.id or player_id is null) and expires_at > now();
  if not found then return jsonb_build_object('error', 'gone'); end if;
  insert into public.mail_claims values (m.id, r.id) on conflict do nothing;
  return jsonb_build_object('reward', m.reward);
end $$;

create function public.dd_coupon(p_id uuid, p_key text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); c public.coupons;
begin
  if not public._allow('coupon', 15, 600) then return jsonb_build_object('error', 'too_many'); end if;
  select * into c from public.coupons where code = upper(trim(p_code)) and app = 'dessert' for update;
  if not found or not c.active then return jsonb_build_object('error', 'not_found'); end if;
  if exists (select 1 from public.coupon_uses where code = c.code and player_id = r.id) then return jsonb_build_object('error', 'used', 'code', c.code, 'reward', c.reward); end if;
  if c.expires_at < now() then return jsonb_build_object('error', 'expired'); end if;
  if c.used >= c.max_uses then return jsonb_build_object('error', 'sold_out'); end if;
  insert into public.coupon_uses values (c.code, r.id);
  update public.coupons set used = used + 1 where code = c.code;
  return jsonb_build_object('code', c.code, 'reward', c.reward);
end $$;

create function public.dd_nick(p_id uuid, p_key text, p_nick text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); n text := trim(coalesce(p_nick, ''));
begin
  if not public._allow('nick', 20, 3600) then return jsonb_build_object('error', 'too_many'); end if;
  if n !~ '^[가-힣a-zA-Z0-9]{2,10}$' then return jsonb_build_object('error', 'bad_nick'); end if;
  if lower(n) ~ '(운영자|관리자|admin|시발|씨발|병신|개새|섹스|보지|자지|fuck|sex)' then return jsonb_build_object('error', 'blocked_nick'); end if;
  update public.players set nick = n where id = r.id;
  return jsonb_build_object('nick', n);
end $$;

/* 진행 상황 백업. 오래된 화면이 새 기록을 덮어쓰지 못하게 번호를 비교한다 */
create function public.dd_save(p_id uuid, p_key text, p_save jsonb, p_rev int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); lv int; g int;
begin
  if jsonb_typeof(p_save) is distinct from 'object' or length(p_save::text) > 40000 then return jsonb_build_object('error', 'bad_save'); end if;
  if p_rev <> r.save_rev then return jsonb_build_object('error', 'old_rev', 'rev', r.save_rev); end if;
  begin
    lv := least(greatest((p_save->>'level')::numeric, 1), 999)::int; g := least(greatest((p_save->>'gems')::numeric, 0), 2000000000)::int;
  exception when others then lv := 1; g := 0; end;
  update public.players set save = p_save, save_rev = save_rev + 1, level = coalesce(lv, 1), gems = coalesce(g, 0), seen_at = now() where id = r.id;
  return jsonb_build_object('rev', r.save_rev + 1);
end $$;
create function public.dd_load(p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key);
begin return jsonb_build_object('save', r.save, 'rev', r.save_rev); end $$;

/* 한 판이 끝날 때마다. 혼자 하기 점수만 주간 랭킹에 올린다. 불가능한 점수는 버린다 */
create function public.dd_ran(p_id uuid, p_key text, p_mode text, p_score int, p_wave int, p_diff int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); w date := public._week(); ok boolean;
begin
  if p_mode not in ('solo','vs','pvp') or not public._allow('run', 120, 3600) then return jsonb_build_object('error', 'too_many'); end if;
  update public.players set runs = runs + 1, seen_at = now() where id = r.id;
  perform public._count('dessert', 'run:' || p_mode);
  ok := p_mode = 'solo' and not r.banned and r.nick <> '' and p_diff between 0 and 2 and p_wave between 1 and 400 and p_score between 1 and (p_wave * 700 + 2500) * 4;
  if ok then
    insert into public.scores values (w, r.id, p_score, p_wave, p_diff)
    on conflict (week, player_id) do update set score = excluded.score, wave = excluded.wave, diff = excluded.diff, at = now() where public.scores.score < excluded.score;
  end if;
  return jsonb_build_object('ranked', ok);
end $$;

create function public.dd_ranks(p_id uuid default null, p_key text default null, p_last boolean default false) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w date := public._week() - case when p_last then 7 else 0 end; me uuid; s public.scores;
begin
  if p_id is not null then select id into me from public.players where id = p_id and key_hash = sha256(convert_to(coalesce(p_key, ''), 'UTF8')); end if;
  select * into s from public.scores where week = w and player_id = me;
  return jsonb_build_object('week', w,
    'top', (select coalesce(jsonb_agg(jsonb_build_object('nick', nick, 'score', score, 'wave', wave, 'diff', diff, 'level', level, 'me', pid = me) order by score desc, at), '[]')
      from (select p.nick, p.level, p.id as pid, x.score, x.wave, x.diff, x.at from public.scores x join public.players p on p.id = x.player_id
            where x.week = w and not p.banned and p.nick <> '' order by x.score desc, x.at limit 50) t),
    'mine', case when s.score is null then null else jsonb_build_object('score', s.score, 'wave', s.wave, 'rank',
      (select count(*) + 1 from public.scores x join public.players p on p.id = x.player_id where x.week = w and not p.banned and p.nick <> '' and (x.score, s.at) > (s.score, x.at))) end);
end $$;

/* 기기 바꾸기: 24시간 동안 한 번만 쓰는 코드. 받으면 예전 기기의 비밀키는 바로 무효 */
create function public.dd_transfer_make(p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key); c text := public._code(12);
begin
  insert into public.transfers values (c, r.id, now() + interval '24 hours')
  on conflict (player_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return jsonb_build_object('code', c);
end $$;
create function public.dd_transfer_take(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x public.transfers; k text := public._code(32); r public.players;
begin
  if not public._allow('take', 10, 600) then return jsonb_build_object('error', 'too_many'); end if;
  delete from public.transfers where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and expires_at > now() returning * into x;
  if x.code is null then return jsonb_build_object('error', 'not_found'); end if;
  update public.players set key_hash = sha256(convert_to(k, 'UTF8')) where id = x.player_id returning * into r;
  return jsonb_build_object('id', r.id, 'key', k, 'code', r.code, 'nick', r.nick, 'save', r.save, 'rev', r.save_rev);
end $$;
create function public.dd_delete(p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.players := public._player(p_id, p_key);
begin delete from public.players where id = r.id; return jsonb_build_object('ok', true); end $$;

-- ============================================================ 심심월드: 누구인지 모르는 숫자만 센다
create function public.ss_hit(p_kind text, p_id text, p_result text default '') returns void language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if p_kind not in ('start','done','share','play') or p_id !~ '^[a-z0-9-]{2,40}$' or coalesce(p_result, '') !~ '^[a-z0-9_-]{0,40}$' or not public._allow('hit', 60, 60) then return; end if;
  k := p_kind || ':' || p_id || case when p_kind = 'done' and p_result <> '' then ':' || p_result else '' end;
  -- 가짜 이름으로 표를 불리지 못하게 하루에 새로 생기는 항목 수를 막는다
  if not exists (select 1 from public.counters where day = public._kst() and app = 'simsim' and key = k)
     and (select count(*) from public.counters where day = public._kst() and app = 'simsim') >= 3000 then return; end if;
  perform public._count('simsim', k);
end $$;
create function public.ss_live() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('config', public._config('simsim'), 'notices', public._notice_list('simsim'),
    'hot', (select coalesce(jsonb_agg(id order by n desc), '[]') from (select split_part(key, ':', 2) id, sum(n) n from public.counters
      where app = 'simsim' and day > public._kst() - 7 and split_part(key, ':', 1) in ('start','play') group by 1 having sum(n) >= 20 order by 2 desc limit 5) h)) $$;
create function public.ss_share(p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(r, n), '{}') from (select split_part(key, ':', 3) r, sum(n) n from public.counters
    where app = 'simsim' and key like 'done:' || replace(replace(replace(p_id, '\', ''), '%', ''), '_', '') || ':%' group by 1) t $$;
create function public.ss_coupon(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.coupons;
begin
  if not public._allow('coupon', 15, 600) then return jsonb_build_object('error', 'too_many'); end if;
  select * into c from public.coupons where code = upper(trim(p_code)) and app = 'simsim' for update;
  if not found or not c.active then return jsonb_build_object('error', 'not_found'); end if;
  if c.expires_at < now() then return jsonb_build_object('error', 'expired'); end if;
  if c.used >= c.max_uses then return jsonb_build_object('error', 'sold_out'); end if;
  update public.coupons set used = used + 1 where code = c.code;
  return jsonb_build_object('code', c.code, 'reward', c.reward);
end $$;

-- ============================================================ 관리자
create function public._admin(p_role text default 'operator') returns public.admins language plpgsql stable security definer set search_path = '' as $$
declare a public.admins;
begin
  select * into a from public.admins where user_id = auth.uid();
  if a.user_id is null then perform public._fail('not_admin'); end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = a.user_id and f.status = 'verified') and coalesce(auth.jwt()->>'aal', '') <> 'aal2' then perform public._fail('mfa_required'); end if;
  if p_role = 'owner' and a.role <> 'owner' then perform public._fail('owner_only'); end if;
  return a;
end $$;
create function public._log(a public.admins, p_action text, p_detail jsonb) returns void language sql volatile set search_path = '' as $$
  insert into public.admin_log (admin_id, admin_name, action, detail) values (a.user_id, a.name, p_action, p_detail) $$;
/* 직원(operator)은 한 번에 5,000보석까지 */
create function public._cap(a public.admins, r jsonb) returns void language plpgsql set search_path = '' as $$
begin if a.role <> 'owner' and (r->>'gems')::int > 5000 then perform public._fail('over_limit'); end if; end $$;

create function public.adm_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); begin return jsonb_build_object('name', a.name, 'role', a.role); end $$;

create function public.adm_dashboard() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); d0 date := public._kst();
begin
  return jsonb_build_object('today', d0,
    'days', (select jsonb_agg(jsonb_build_object('day', d::date,
        'dau', (select count(*) from public.player_days p where p.day = d::date),
        'new', coalesce((select n from public.counters c where c.day = d::date and app = 'dessert' and key = 'new'), 0),
        'runs', coalesce((select sum(n) from public.counters c where c.day = d::date and app = 'dessert' and key like 'run:%'), 0),
        'start', coalesce((select sum(n) from public.counters c where c.day = d::date and app = 'simsim' and split_part(key, ':', 1) in ('start','play')), 0),
        'done', coalesce((select sum(n) from public.counters c where c.day = d::date and app = 'simsim' and key like 'done:%'), 0),
        'share', coalesce((select sum(n) from public.counters c where c.day = d::date and app = 'simsim' and key like 'share:%'), 0)) order by d)
      from generate_series(d0 - 13, d0, interval '1 day') d),
    'players', (select count(*) from public.players),
    'week', (select count(distinct player_id) from public.player_days where day > d0 - 7),
    'modes', (select coalesce(jsonb_object_agg(k, n), '{}') from (select split_part(key, ':', 2) k, sum(n) n from public.counters where app = 'dessert' and key like 'run:%' and day > d0 - 7 group by 1) m),
    'tests', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'start', s, 'done', dn, 'share', sh) order by s desc), '[]') from (
      select split_part(key, ':', 2) id, sum(n) filter (where split_part(key, ':', 1) in ('start','play')) s, sum(n) filter (where key like 'done:%') dn, sum(n) filter (where key like 'share:%') sh
      from public.counters where app = 'simsim' and day > d0 - 7 group by 1 order by 2 desc nulls last limit 20) t));
end $$;

create function public.adm_players(p_q text default '') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); q text := trim(coalesce(p_q, ''));
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'nick', nick, 'level', level, 'gems', gems, 'runs', runs, 'banned', banned, 'seen', seen_at, 'created', created_at) order by seen_at desc), '[]')
    from (select * from public.players where q = '' or code = upper(replace(q, '-', '')) or position(lower(q) in lower(nick)) > 0 order by seen_at desc limit 50) p);
end $$;
create function public.adm_player(p_player uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); r public.players;
begin
  select * into r from public.players where id = p_player;
  if not found then perform public._fail('not_found'); end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'nick', r.nick, 'level', r.level, 'gems', r.gems, 'runs', r.runs, 'banned', r.banned, 'note', r.note, 'seen', r.seen_at, 'created', r.created_at,
    'owned', coalesce(r.save->'owned', '[]'), 'vsWins', r.save->'vsWins', 'vsLosses', r.save->'vsLosses', 'bests', r.save->'bests',
    'mails', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'reward', m.reward, 'at', m.created_at, 'claimed', c.at) order by m.id desc), '[]')
      from (select * from public.mails where player_id = r.id order by id desc limit 20) m left join public.mail_claims c on c.mail_id = m.id and c.player_id = r.id),
    'scores', (select coalesce(jsonb_agg(jsonb_build_object('week', week, 'score', score, 'wave', wave) order by week desc), '[]') from (select * from public.scores where player_id = r.id order by week desc limit 8) s));
end $$;
create function public.adm_player_set(p_player uuid, p_banned boolean, p_reset_nick boolean, p_note text) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin(); c text;
begin
  update public.players set banned = p_banned, nick = case when p_reset_nick then '' else nick end, note = left(coalesce(p_note, ''), 300) where id = p_player returning code into c;
  if c is null then perform public._fail('not_found'); end if;
  perform public._log(a, 'player_set', jsonb_build_object('code', c, 'banned', p_banned, 'reset_nick', p_reset_nick));
end $$;

create function public.adm_mail_send(p_code text, p_title text, p_body text, p_reward jsonb, p_days int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin(); w jsonb := public._reward(p_reward); t uuid; m bigint; q text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  perform public._cap(a, w);
  if length(trim(coalesce(p_title, ''))) not between 1 and 40 or length(coalesce(p_body, '')) > 300 or coalesce(p_days, 0) not between 1 and 90 then perform public._fail('bad_input'); end if;
  if p_code is not null then -- 비워 보내면 실수로 모두에게 가지 않도록 '모두에게'는 null 일 때만
    select id into t from public.players where code = q;
    if t is null then perform public._fail('not_found'); end if;
  end if;
  insert into public.mails (player_id, title, body, reward, expires_at, created_by) values (t, trim(p_title), coalesce(p_body, ''), w, now() + make_interval(days => p_days), a.user_id) returning id into m;
  perform public._log(a, 'mail_send', jsonb_build_object('mail', m, 'to', coalesce(q, ''), 'all', t is null, 'title', trim(p_title), 'reward', w));
  return jsonb_build_object('id', m, 'to', case when t is null then (select count(*) from public.players) else 1 end);
end $$;
create function public.adm_mails() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'to', p.code, 'nick', p.nick, 'title', m.title, 'body', m.body, 'reward', m.reward, 'at', m.created_at, 'until', m.expires_at,
      'claims', (select count(*) from public.mail_claims c where c.mail_id = m.id)) order by m.id desc), '[]')
    from (select * from public.mails order by id desc limit 60) m left join public.players p on p.id = m.player_id);
end $$;
create function public.adm_mail_stop(p_mail bigint) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin
  update public.mails set expires_at = now() where id = p_mail and expires_at > now();
  perform public._log(a, 'mail_stop', jsonb_build_object('mail', p_mail));
end $$;

create function public.adm_coupon_add(p_app text, p_code text, p_reward jsonb, p_max int, p_days int, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin(); w jsonb := public._reward(p_reward); c text := upper(trim(coalesce(p_code, '')));
begin
  perform public._cap(a, w);
  if c = '' then c := public._code(10); end if;
  if c !~ '^[A-Z0-9가-힣]{4,20}$' or coalesce(p_max, 0) not between 1 and 1000000 or coalesce(p_days, 0) not between 1 and 365 or p_app not in ('dessert','simsim') then perform public._fail('bad_input'); end if;
  if exists (select 1 from public.coupons where code = c) then perform public._fail('exists'); end if;
  insert into public.coupons (code, app, reward, max_uses, expires_at, note, created_by) values (c, p_app, w, p_max, now() + make_interval(days => p_days), left(coalesce(p_note, ''), 100), a.user_id);
  perform public._log(a, 'coupon_add', jsonb_build_object('app', p_app, 'code', c, 'reward', w, 'max', p_max));
  return jsonb_build_object('code', c);
end $$;
create function public.adm_coupons() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin return (select coalesce(jsonb_agg(to_jsonb(c) - 'created_by' order by c.created_at desc), '[]') from (select * from public.coupons order by created_at desc limit 100) c); end $$;
create function public.adm_coupon_set(p_code text, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin
  update public.coupons set active = p_active where code = p_code;
  perform public._log(a, 'coupon_set', jsonb_build_object('code', p_code, 'active', p_active));
end $$;

create function public.adm_notice_save(p_id bigint, p_app text, p_tag text, p_title text, p_body text, p_link text, p_days int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin(); n bigint := p_id;
begin
  if length(trim(coalesce(p_title, ''))) not between 1 and 50 or length(coalesce(p_body, '')) > 1000 or length(coalesce(p_tag, '')) not between 1 and 8 or coalesce(p_days, 0) not between 1 and 365
     or coalesce(p_link, '') !~ '^(|https://[^\s"<>]{3,200}|/[^\s"<>]{0,200})$' or p_app not in ('dessert','simsim') then perform public._fail('bad_input'); end if;
  if n is null then
    insert into public.notices (app, tag, title, body, link, ends_at) values (p_app, p_tag, trim(p_title), coalesce(p_body, ''), coalesce(p_link, ''), now() + make_interval(days => p_days)) returning id into n;
  else
    update public.notices set tag = p_tag, title = trim(p_title), body = coalesce(p_body, ''), link = coalesce(p_link, ''), ends_at = now() + make_interval(days => p_days), active = true where id = n;
  end if;
  perform public._log(a, 'notice_save', jsonb_build_object('id', n, 'app', p_app, 'title', trim(p_title)));
  return jsonb_build_object('id', n);
end $$;
create function public.adm_notices() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin return (select coalesce(jsonb_agg(to_jsonb(n) order by n.id desc), '[]') from (select * from public.notices order by id desc limit 60) n); end $$;
create function public.adm_notice_off(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin update public.notices set active = false where id = p_id; perform public._log(a, 'notice_off', jsonb_build_object('id', p_id)); end $$;

create function public.adm_config() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); begin return jsonb_build_object('dessert', public._config('dessert'), 'simsim', public._config('simsim')); end $$;
create function public.adm_config_set(p_app text, p_key text, p_value jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin('owner');
begin
  if (p_app, p_key) not in (('dessert','maintenance'),('dessert','boost'),('dessert','prize'),('simsim','ads'),('simsim','featured')) or length(p_value::text) > 2000 then perform public._fail('bad_input'); end if;
  insert into public.settings values (p_app, p_key, p_value) on conflict (app, key) do update set value = excluded.value, updated_at = now();
  perform public._log(a, 'config_set', jsonb_build_object('app', p_app, 'key', p_key, 'value', p_value));
end $$;

create function public.adm_ranks(p_last boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin(); w date := public._week() - case when p_last then 7 else 0 end;
begin
  return jsonb_build_object('week', w, 'paid', (select jsonb_build_object('at', at, 'sent', sent) from public.paid_weeks where week = w),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'nick', nick, 'score', score, 'wave', wave, 'diff', diff, 'banned', banned, 'runs', runs) order by score desc, at), '[]')
      from (select p.id, p.code, p.nick, p.banned, p.runs, s.score, s.wave, s.diff, s.at from public.scores s join public.players p on p.id = s.player_id where s.week = w order by s.score desc, s.at limit 100) t));
end $$;
create function public.adm_score_delete(p_player uuid, p_week date) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin(); s int;
begin
  delete from public.scores where player_id = p_player and week = p_week returning score into s;
  perform public._log(a, 'score_delete', jsonb_build_object('code', (select code from public.players where id = p_player), 'week', p_week, 'score', s));
end $$;
/* 지난주 순위 보상: 한 주에 한 번만 보낼 수 있다 */
create function public.adm_pay_week(p_g1 int, p_g3 int, p_g10 int, p_g50 int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin('owner'); w date := public._week() - 7; n int;
begin
  if least(p_g1, p_g3, p_g10, p_g50) < 0 or greatest(p_g1, p_g3, p_g10, p_g50) > 20000 then perform public._fail('bad_input'); end if;
  insert into public.paid_weeks values (w, now(), a.user_id, 0) on conflict do nothing;
  if not found then perform public._fail('already_paid'); end if;
  insert into public.mails (player_id, title, body, reward, expires_at, created_by)
  select pid, '주간 랭킹 ' || rk || '위 보상', to_char(w, 'MM월 DD일') || ' 주 랭킹에서 ' || rk || '위를 했어요. 축하해요!', jsonb_build_object('gems', g, 'items', '[]'::jsonb, 'tickets', 0), now() + interval '30 days', a.user_id
  from (select pid, rk, case when rk = 1 then p_g1 when rk <= 3 then p_g3 when rk <= 10 then p_g10 else p_g50 end g
        from (select p.id pid, row_number() over (order by s.score desc, s.at) rk from public.scores s join public.players p on p.id = s.player_id where s.week = w and not p.banned and p.nick <> '') r where rk <= 50) z where g > 0;
  get diagnostics n = row_count;
  update public.paid_weeks set sent = n where week = w;
  perform public._log(a, 'pay_week', jsonb_build_object('week', w, 'sent', n, 'gems', jsonb_build_array(p_g1, p_g3, p_g10, p_g50)));
  return jsonb_build_object('week', w, 'sent', n);
end $$;

create function public.adm_logs() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin();
begin return (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'who', admin_name, 'action', action, 'detail', detail) order by id desc), '[]') from (select * from public.admin_log order by id desc limit 100) l); end $$;
create function public.adm_team() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.admins := public._admin('owner');
begin return (select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'role', role, 'me', user_id = a.user_id) order by created_at), '[]') from public.admins); end $$;
/* 미리 만들어 둔 로그인 계정만 관리자로 올릴 수 있다 */
create function public.adm_team_add(p_email text, p_name text, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin('owner'); u uuid;
begin
  select id into u from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if u is null then perform public._fail('not_found'); end if;
  if u = a.user_id or p_role not in ('owner','operator') or length(trim(coalesce(p_name, ''))) not between 1 and 20 then perform public._fail('bad_input'); end if;
  insert into public.admins (user_id, role, name) values (u, p_role, trim(p_name)) on conflict (user_id) do update set role = excluded.role, name = excluded.name;
  perform public._log(a, 'team_add', jsonb_build_object('name', trim(p_name), 'role', p_role));
end $$;
create function public.adm_team_remove(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admins := public._admin('owner'); n text;
begin
  if p_user = a.user_id then perform public._fail('not_self'); end if;
  delete from public.admins where user_id = p_user returning name into n;
  perform public._log(a, 'team_remove', jsonb_build_object('name', n));
end $$;

-- ============================================================ 실행 권한: 기본은 모두 막고 필요한 것만 연다
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname nm from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname ~ '^(dd|ss|adm)_' or p.proname in ('_kst','_week','_fail','_code','_allow','_count','_player','_reward','_config','_notice_list','_admin','_log','_cap')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nm ~ '^(dd|ss)_' then execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.nm ~ '^adm_' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
