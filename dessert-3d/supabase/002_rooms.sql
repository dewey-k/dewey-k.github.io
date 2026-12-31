-- 심심월드 두뇌 게임 4종의 친구 방. 001_ops.sql 다음에 한 번 실행합니다.
-- 예전에는 simsimworld라는 별도 서버에 있던 것을 운영 서버 하나로 합쳤습니다. 규칙은 그대로이고, 빈 열쇠 거르기(fr_me, sh_me)와 맨 아래 "잠금"만 새로 썼습니다.
--   omok_ 칩 오목 · fr_ 울타리 땅따먹기 · sh_ 명암 큐브 · om_ 한 장 더?
-- 방에는 방 코드, 자리 토큰(무작위), 판 상태만 있습니다. 이름이나 기기 정보는 받지 않습니다. 하루 지난 방은 새 방을 만들 때 지워집니다.

-- ============================================================ 칩 오목
-- 규칙: docs/05-두뇌게임-기획.md 의 v2. 판정은 모두 이 함수들이 서버에서 합니다.
-- 보안: rooms 표는 RLS를 켜고 정책을 두지 않아 공개 키로 직접 읽기·쓰기가 불가능합니다.
--       모든 접근은 아래 함수로만 하고, 함수는 자기 토큰에 해당하는 정보만 돌려줍니다.
--       상대의 배팅·남은 포인트는 어떤 함수로도 돌려주지 않습니다.

create table public.omok_rooms (
  code text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  host_token uuid not null,
  guest_token uuid,
  phase text not null default 'waiting',   -- waiting | select | bet | over
  board int[] not null default array_fill(0, array[169]),
  round int not null default 1,
  selector int not null default 1,
  carry1 int not null default 0,
  carry2 int not null default 0,
  triple int[],
  bets1 int[],
  bets2 int[],
  winner int,                               -- null 진행 중, 0 무승부, 1/2 승자
  win_lines jsonb not null default '[]'::jsonb,
  last_stones int[] not null default '{}',
  last_owners int[] not null default '{}',
  deadline timestamptz
);
alter table public.omok_rooms enable row level security;
-- 정책 없음 = anon/authenticated 직접 접근 불가. 아래 security definer 함수만 사용.

-- ---------- 규칙 도우미 ----------
create or replace function public.omok_is_valid_triple(b int[], t int[]) returns boolean
language plpgsql immutable as $$
declare
  s int[]; n int := 13; x int[]; y int[]; d int[][] := array[[1,0],[0,1],[1,1],[-1,1]]; k int;
begin
  if t is null or array_length(t,1) <> 3 then return false; end if;
  s := array(select unnest(t) order by 1);
  if s[1] = s[2] or s[2] = s[3] then return false; end if;
  for k in 1..3 loop
    if s[k] < 0 or s[k] > 168 or b[s[k]+1] <> 0 then return false; end if;
  end loop;
  x := array[s[1] % n, s[2] % n, s[3] % n];
  y := array[s[1] / n, s[2] / n, s[3] / n];
  for k in 1..4 loop
    if x[2] = x[1] + d[k][1] and x[3] = x[2] + d[k][1] and y[2] = y[1] + d[k][2] and y[3] = y[2] + d[k][2] then
      return true;
    end if;
  end loop;
  return false;
end $$;

-- 정확히 5목인 줄들 (칸 번호 배열의 배열, jsonb)
create or replace function public.omok_exact_fives(b int[], p int) returns jsonb
language plpgsql immutable as $$
declare
  n int := 13; out jsonb := '[]'::jsonb; d int[][] := array[[1,0],[0,1],[1,1],[1,-1]];
  xx int; yy int; k int; cx int; cy int; px int; py int; run int[];
begin
  for yy in 0..n-1 loop
    for xx in 0..n-1 loop
      continue when b[yy*n+xx+1] <> p;
      for k in 1..4 loop
        px := xx - d[k][1]; py := yy - d[k][2];
        continue when px between 0 and n-1 and py between 0 and n-1 and b[py*n+px+1] = p;
        run := '{}'; cx := xx; cy := yy;
        while cx between 0 and n-1 and cy between 0 and n-1 and b[cy*n+cx+1] = p loop
          run := run || (cy*n+cx); cx := cx + d[k][1]; cy := cy + d[k][2];
        end loop;
        if array_length(run,1) = 5 then out := out || jsonb_build_array(to_jsonb(run)); end if;
      end loop;
    end loop;
  end loop;
  return out;
end $$;

create or replace function public.omok_valid_bets(bets int[], avail int) returns boolean
language sql immutable as $$
  select bets is not null and array_length(bets,1) = 3
     and bets[1] >= 1 and bets[2] >= 1 and bets[3] >= 1
     and bets[1] + bets[2] + bets[3] <= avail
$$;

-- 이어진 빈 세 점이 하나라도 남았는지 / 무작위 하나
create or replace function public.omok_random_triple(b int[]) returns int[]
language plpgsql volatile as $$
declare n int := 13; d int[][] := array[[1,0],[0,1],[1,1],[-1,1]]; xx int; yy int; k int; ex int; ey int; t int[]; pick int[]; cnt int := 0;
begin
  for yy in 0..n-1 loop for xx in 0..n-1 loop for k in 1..4 loop
    ex := xx + d[k][1]*2; ey := yy + d[k][2]*2;
    continue when ex < 0 or ex >= n or ey >= n;
    t := array[yy*n+xx, (yy+d[k][2])*n+xx+d[k][1], ey*n+ex];
    continue when b[t[1]+1] <> 0 or b[t[2]+1] <> 0 or b[t[3]+1] <> 0;
    cnt := cnt + 1;
    if random() * cnt < 1 then pick := t; end if;  -- 균등 무작위(저수지 샘플링)
  end loop; end loop; end loop;
  return pick; -- 없으면 null
end $$;

-- 라운드 판정 (두 배팅이 모두 들어왔을 때)
create or replace function public.omok_resolve(r public.omok_rooms) returns public.omok_rooms
language plpgsql volatile as $$
declare k int; owner int; nonsel int; owners int[] := '{}'; f1 jsonb; f2 jsonb; t int[];
begin
  nonsel := case when r.selector = 1 then 2 else 1 end;
  t := array(select unnest(r.triple) order by 1);
  for k in 1..3 loop
    owner := case when r.bets1[k] > r.bets2[k] then 1 when r.bets2[k] > r.bets1[k] then 2 else nonsel end;
    r.board[t[k]+1] := owner;
    owners := owners || owner;
  end loop;
  r.carry1 := ((10 + r.carry1) - (r.bets1[1]+r.bets1[2]+r.bets1[3])) / 2;
  r.carry2 := ((10 + r.carry2) - (r.bets2[1]+r.bets2[2]+r.bets2[3])) / 2;
  f1 := public.omok_exact_fives(r.board, 1);
  f2 := public.omok_exact_fives(r.board, 2);
  if jsonb_array_length(f1) > 0 or jsonb_array_length(f2) > 0 then
    if jsonb_array_length(f1) > jsonb_array_length(f2) then r.winner := 1; r.win_lines := f1;
    elsif jsonb_array_length(f2) > jsonb_array_length(f1) then r.winner := 2; r.win_lines := f2;
    else r.winner := nonsel; r.win_lines := f1 || f2; end if;  -- 같으면 고르지 않은 사람 승리
  end if;
  r.last_stones := t; r.last_owners := owners;
  r.triple := null; r.bets1 := null; r.bets2 := null;
  r.round := r.round + 1; r.selector := nonsel;
  if r.winner is null and public.omok_random_triple(r.board) is null then r.winner := 0; end if;
  if r.winner is not null then r.phase := 'over'; r.deadline := null;
  else r.phase := 'select'; r.deadline := now() + interval '90 seconds'; end if;
  r.updated_at := now();
  return r;
end $$;

create or replace function public.omok_save(r public.omok_rooms) returns void
language sql as $$
  update public.omok_rooms set
    updated_at = now(), guest_token = r.guest_token, phase = r.phase, board = r.board, round = r.round,
    selector = r.selector, carry1 = r.carry1, carry2 = r.carry2, triple = r.triple, bets1 = r.bets1,
    bets2 = r.bets2, winner = r.winner, win_lines = r.win_lines, last_stones = r.last_stones,
    last_owners = r.last_owners, deadline = r.deadline
  where code = r.code
$$;

-- 내 쪽에서 볼 수 있는 상태만 (상대 배팅·포인트 제외)
create or replace function public.omok_view(r public.omok_rooms, me int) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'code', r.code, 'me', me, 'phase', r.phase, 'board', to_jsonb(r.board), 'round', r.round,
    'selector', r.selector, 'triple', to_jsonb(r.triple), 'winner', r.winner, 'winLines', r.win_lines,
    'lastStones', to_jsonb(r.last_stones), 'lastOwners', to_jsonb(r.last_owners),
    'deadline', r.deadline, 'now', now(),
    'myPoints', 10 + case when me = 1 then r.carry1 else r.carry2 end,
    'myBet', to_jsonb(case when me = 1 then r.bets1 else r.bets2 end),
    'oppBetDone', case when me = 1 then r.bets2 is not null else r.bets1 is not null end,
    'oppJoined', r.guest_token is not null
  )
$$;

create or replace function public.omok_me(r public.omok_rooms, tok uuid) returns int
language sql immutable as $$
  select case when tok = r.host_token then 1 when tok = r.guest_token then 2 else 0 end
$$;

-- ---------- 공개 함수 (공개 키로 호출) ----------
create or replace function public.omok_create() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c text; tok uuid := gen_random_uuid(); chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  -- 오래된 방 정리 (하루 지난 방)
  delete from omok_rooms where updated_at < now() - interval '1 day';
  loop
    c := '';
    for i in 1..6 loop c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from omok_rooms where code = c);
  end loop;
  insert into omok_rooms(code, host_token) values (c, tok);
  return jsonb_build_object('code', c, 'token', tok, 'me', 1);
end $$;

create or replace function public.omok_join(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r omok_rooms; tok uuid := gen_random_uuid();
begin
  select * into r from omok_rooms where code = upper(p_code) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.guest_token is not null then raise exception 'ROOM_FULL'; end if;
  r.guest_token := tok; r.phase := 'select';
  r.selector := case when random() < 0.5 then 1 else 2 end;
  r.deadline := now() + interval '90 seconds';
  perform omok_save(r);
  return jsonb_build_object('code', r.code, 'token', tok, 'me', 2);
end $$;

create or replace function public.omok_state(p_code text, p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r omok_rooms; me int;
begin
  select * into r from omok_rooms where code = upper(p_code);
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  me := omok_me(r, p_token);
  if me = 0 then raise exception 'NOT_IN_ROOM'; end if;
  return omok_view(r, me);
end $$;

create or replace function public.omok_select(p_code text, p_token uuid, p_triple int[]) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r omok_rooms; me int;
begin
  select * into r from omok_rooms where code = upper(p_code) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  me := omok_me(r, p_token);
  if me = 0 then raise exception 'NOT_IN_ROOM'; end if;
  if r.phase <> 'select' or r.selector <> me then raise exception 'NOT_YOUR_TURN'; end if;
  if not omok_is_valid_triple(r.board, p_triple) then raise exception 'INVALID_TRIPLE'; end if;
  r.triple := array(select unnest(p_triple) order by 1);
  r.phase := 'bet'; r.deadline := now() + interval '90 seconds';
  perform omok_save(r);
  return omok_view(r, me);
end $$;

create or replace function public.omok_bet(p_code text, p_token uuid, p_bets int[]) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r omok_rooms; me int;
begin
  select * into r from omok_rooms where code = upper(p_code) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  me := omok_me(r, p_token);
  if me = 0 then raise exception 'NOT_IN_ROOM'; end if;
  if r.phase <> 'bet' then raise exception 'NOT_BETTING'; end if;
  if not omok_valid_bets(p_bets, 10 + case when me = 1 then r.carry1 else r.carry2 end) then raise exception 'INVALID_BETS'; end if;
  if me = 1 then
    if r.bets1 is not null then raise exception 'ALREADY_BET'; end if;
    r.bets1 := p_bets;
  else
    if r.bets2 is not null then raise exception 'ALREADY_BET'; end if;
    r.bets2 := p_bets;
  end if;
  if r.bets1 is not null and r.bets2 is not null then r := omok_resolve(r); end if;
  perform omok_save(r);
  return omok_view(r, me);
end $$;

-- 시간 초과 처리: 마감이 지났을 때만 동작 (어느 쪽이 불러도 같은 결과)
create or replace function public.omok_timeout(p_code text, p_token uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r omok_rooms; me int;
begin
  select * into r from omok_rooms where code = upper(p_code) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  me := omok_me(r, p_token);
  if me = 0 then raise exception 'NOT_IN_ROOM'; end if;
  if r.deadline is not null and now() >= r.deadline - interval '1 second' then
    if r.phase = 'select' then
      r.triple := omok_random_triple(r.board);
      r.phase := 'bet'; r.deadline := now() + interval '90 seconds';
    elsif r.phase = 'bet' then
      r.bets1 := coalesce(r.bets1, array[1,1,1]);
      r.bets2 := coalesce(r.bets2, array[1,1,1]);
      r := omok_resolve(r);
    end if;
    perform omok_save(r);
  end if;
  return omok_view(r, me);
end $$;

-- ============================================================ 울타리 땅따먹기
-- 모든 정보가 공개된 게임이라, 서버는 판 상태를 보관·중계하고 "누구 차례인지·시간이 지났는지·순서(버전)"만 확인함.
-- 수 계산은 각 화면이 같은 규칙 엔진(src/games/fence/engine.ts)으로 함.
-- 표는 직접 읽거나 쓸 수 없고(RLS, 정책 없음), fr_* 함수로만 다룸.

create table fr_rooms (
  code text primary key,
  size int not null check (size in (2, 3)),
  phase text not null default 'lobby',          -- lobby | play | over
  kinds text[] not null,                         -- 자리별 human | ai | empty
  tokens uuid[] not null,
  state jsonb,
  version int not null default 0,
  deadline timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table fr_rooms enable row level security;

create or replace function fr_me(p_code text, p_token uuid) returns int language plpgsql stable as $$
declare r fr_rooms; k int;
begin
  select * into r from fr_rooms where code = p_code;
  if r.code is null then raise exception 'ROOM_NOT_FOUND'; end if;
  k := array_position(r.tokens, p_token);
  if p_token is null or k is null then raise exception 'NOT_IN_ROOM'; end if;  -- 빈 열쇠가 빈자리와 맞아떨어지지 않게
  return k - 1;
end $$;

create or replace function fr_view(p_code text, p_me int) returns jsonb language sql stable as $$
  select jsonb_build_object('code', code, 'roomPhase', phase, 'size', size, 'kinds', to_jsonb(kinds), 'me', p_me, 'host', p_me = 0,
    'state', state, 'version', version, 'deadline', deadline, 'now', now())
  from fr_rooms where code = p_code
$$;

create or replace function fr_create(p_size int) returns jsonb language plpgsql security definer set search_path = public as $$
declare c text; tok uuid := gen_random_uuid(); alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; ks text[]; ts uuid[];
begin
  if p_size not in (2, 3) then raise exception 'BAD_SIZE'; end if;
  delete from fr_rooms where created_at < now() - interval '1 day';
  loop
    c := '';
    for i in 1 .. 4 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from fr_rooms where code = c);
  end loop;
  ks := array['human'] || array_fill('empty'::text, array[p_size - 1]);
  ts := array[tok] || array_fill(null::uuid, array[p_size - 1]);
  insert into fr_rooms (code, size, kinds, tokens) values (c, p_size, ks, ts);
  return jsonb_build_object('code', c, 'token', tok, 'seat', 0);
end $$;

create or replace function fr_join(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare r fr_rooms; k int; tok uuid := gen_random_uuid();
begin
  select * into r from fr_rooms where code = upper(p_code) for update;
  if r.code is null then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.phase <> 'lobby' then raise exception 'ROOM_STARTED'; end if;
  k := array_position(r.kinds, 'empty');
  if k is null then raise exception 'ROOM_FULL'; end if;
  r.kinds[k] := 'human';
  r.tokens[k] := tok;
  update fr_rooms set kinds = r.kinds, tokens = r.tokens, updated_at = now() where code = r.code;
  return jsonb_build_object('code', r.code, 'token', tok, 'seat', k - 1);
end $$;

-- 방장이 시작: 첫 판 상태(규칙 엔진이 만든 것)를 받아 저장. 3인 방의 빈자리는 AI
create or replace function fr_start(p_code text, p_token uuid, p_state jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int; r fr_rooms; humans int;
begin
  me := fr_me(p_code, p_token);
  select * into r from fr_rooms where code = p_code for update;
  if me <> 0 then raise exception 'NOT_HOST'; end if;
  if r.phase = 'lobby' then
    select count(*) into humans from unnest(r.kinds) k where k = 'human';
    if r.size = 2 and humans < 2 then raise exception 'NEED_FRIEND'; end if;
    if (p_state->>'players')::int <> r.size or p_state->>'phase' <> 'place' then raise exception 'BAD_STATE'; end if;
    update fr_rooms set kinds = array_replace(kinds, 'empty', 'ai'), phase = 'play', state = p_state, version = 1,
      deadline = now() + interval '90 seconds', updated_at = now()
    where code = p_code;
  end if;
  return fr_view(p_code, me);
end $$;

create or replace function fr_state(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return fr_view(p_code, fr_me(p_code, p_token));
end $$;

-- 한 수 올리기: 내 차례이거나, AI 자리 차례이거나, 차례인 사람의 시간이 지났을 때만. 버전이 맞아야 함(먼저 올린 하나만 반영)
create or replace function fr_push(p_code text, p_token uuid, p_version int, p_state jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int; r fr_rooms; turn int; moves_now int; moves_new int;
begin
  me := fr_me(p_code, p_token);
  select * into r from fr_rooms where code = p_code for update;
  if r.phase <> 'play' then raise exception 'NOT_PLAYING'; end if;
  if p_version <> r.version then raise exception 'STALE'; end if;
  turn := (r.state->>'turn')::int;
  if not (turn = me or r.kinds[turn + 1] = 'ai' or now() >= r.deadline - interval '1 second') then raise exception 'NOT_YOUR_TURN'; end if;
  -- 아주 기본적인 확인: 판 크기·인원 유지, 수 번호는 그대로(말 놓기) 또는 1 증가
  moves_now := (r.state->>'moves')::int;
  moves_new := (p_state->>'moves')::int;
  if (p_state->>'players')::int <> r.size or moves_new not in (moves_now, moves_now + 1)
     or jsonb_array_length(p_state->'h') <> jsonb_array_length(r.state->'h') or jsonb_array_length(p_state->'v') <> jsonb_array_length(r.state->'v') then
    raise exception 'BAD_STATE';
  end if;
  update fr_rooms set state = p_state, version = version + 1, updated_at = now(),
    phase = case when p_state->>'phase' = 'over' then 'over' else 'play' end,
    deadline = case when p_state->>'phase' = 'over' then null else now() + interval '90 seconds' end
  where code = p_code;
  return fr_view(p_code, me);
end $$;

-- ============================================================ 명암 큐브
-- 규칙은 src/games/shade/engine.ts와 같음. 큐브 배치는 서버만 알고, 상대에게는 통의 "색"과 공개된 값만 돌려줌.
-- 표는 직접 읽거나 쓸 수 없고(RLS, 정책 없음), sh_* 함수로만 다룸.

create table sh_rooms (
  code text primary key,
  tokens uuid[] not null,                        -- 자리 0(방장), 1(친구)
  phase text not null default 'lobby',           -- lobby | play | over
  gphase text not null default 'place',          -- place | lead | follow | over
  game int not null default 0,
  placed0 int[],
  placed1 int[],
  used0 boolean[] not null default array_fill(false, array[7]),
  used1 boolean[] not null default array_fill(false, array[7]),
  leader int not null default 0,
  lead int not null default -1,
  score int[] not null default array[0, 0],
  round int not null default 1,
  history jsonb not null default '[]',
  deadline timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table sh_rooms enable row level security;

create or replace function sh_shade(p_bin int) returns int language sql immutable as $$
  select (array[0, 1, 2, 3, 2, 1, 0])[p_bin + 1]
$$;

create or replace function sh_valid(a int[]) returns boolean language sql immutable as $$
  select a is not null and cardinality(a) = 7
    and (select bool_and(v between 0 and 9) from unnest(a) v)
    and (select bool_and(a[i] >= a[i - 1]) from generate_series(2, 7) i)
    and (select max(c) from (select count(*) c from unnest(a) v group by v) x) <= 2
    and (select sum(v) from unnest(a) v) <= 30
$$;

create or replace function sh_random_place() returns int[] language plpgsql as $$
declare a int[];
begin
  loop
    select array_agg(v order by v) into a from (
      select v from (select generate_series(0, 9) v union all select generate_series(0, 9)) p order by random() limit 7
    ) x;
    exit when sh_valid(a);
  end loop;
  return a;
end $$;

create or replace function sh_me(p_code text, p_token uuid) returns int language plpgsql stable as $$
declare r sh_rooms; k int;
begin
  select * into r from sh_rooms where code = p_code;
  if r.code is null then raise exception 'ROOM_NOT_FOUND'; end if;
  k := array_position(r.tokens, p_token);
  if p_token is null or k is null then raise exception 'NOT_IN_ROOM'; end if;  -- 빈 열쇠가 빈자리와 맞아떨어지지 않게
  return k - 1;
end $$;

-- 내가 볼 수 있는 정보만 (engine.ts의 View와 같은 모양)
create or replace function sh_view(p_code text, p_me int) returns jsonb language plpgsql stable as $$
declare r sh_rooms; opp int := 1 - p_me; my_placed int[]; my_used boolean[]; opp_used boolean[]; opp_placed int[]; shades int[] := array[0, 0, 0, 0]; hist jsonb;
begin
  select * into r from sh_rooms where code = p_code;
  my_placed := case when p_me = 0 then r.placed0 else r.placed1 end;
  my_used := case when p_me = 0 then r.used0 else r.used1 end;
  opp_used := case when opp = 0 then r.used0 else r.used1 end;
  opp_placed := case when opp = 0 then r.placed0 else r.placed1 end;
  for i in 1 .. 7 loop
    if not opp_used[i] then shades[sh_shade(i - 1) + 1] := shades[sh_shade(i - 1) + 1] + 1; end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object(
      'game', h->'game', 'leader', h->'leader',
      'myBin', h->'bins'->p_me, 'myVal', h->'vals'->p_me,
      'oppShade', sh_shade((h->'bins'->>opp)::int), 'oppVal', h->'vals'->opp, 'winner', h->'winner') order by ord), '[]'::jsonb)
  into hist from jsonb_array_elements(r.history) with ordinality t(h, ord);
  return jsonb_build_object(
    'code', r.code, 'roomPhase', r.phase, 'friendIn', r.tokens[2] is not null, 'deadline', r.deadline, 'now', now(),
    'me', p_me, 'phase', r.gphase, 'game', r.game, 'round', r.round, 'leader', r.leader, 'score', to_jsonb(r.score),
    'myPlaced', to_jsonb(my_placed), 'myUsed', to_jsonb(my_used), 'oppPlaced', opp_placed is not null,
    'oppShadesLeft', to_jsonb(shades),
    'leadShade', case when r.gphase = 'follow' and r.leader = opp then sh_shade(r.lead) else -1 end,
    'myLead', case when r.gphase = 'follow' and r.leader = p_me then r.lead else -1 end,
    'history', hist
  );
end $$;

create or replace function sh_apply_place(p_code text, p_seat int, p_vals int[]) returns void language plpgsql as $$
declare r sh_rooms;
begin
  select * into r from sh_rooms where code = p_code;
  if r.gphase <> 'place' or not sh_valid(p_vals) then raise exception 'INVALID_ACTION'; end if;
  if (p_seat = 0 and r.placed0 is not null) or (p_seat = 1 and r.placed1 is not null) then raise exception 'INVALID_ACTION'; end if;
  if p_seat = 0 then update sh_rooms set placed0 = p_vals where code = p_code;
  else update sh_rooms set placed1 = p_vals where code = p_code; end if;
  if (select placed0 is not null and placed1 is not null from sh_rooms where code = p_code) then
    update sh_rooms set gphase = 'lead', deadline = now() + interval '30 seconds' where code = p_code;
  end if;
end $$;

create or replace function sh_apply_play(p_code text, p_seat int, p_bin int) returns void language plpgsql as $$
declare r sh_rooms; actor int; b0 int; b1 int; v0 int; v1 int; w int; ldr int;
begin
  select * into r from sh_rooms where code = p_code;
  actor := case when r.gphase = 'lead' then r.leader when r.gphase = 'follow' then 1 - r.leader else -1 end;
  if actor <> p_seat or p_bin not between 0 and 6 then raise exception 'INVALID_ACTION'; end if;
  if (p_seat = 0 and r.used0[p_bin + 1]) or (p_seat = 1 and r.used1[p_bin + 1]) then raise exception 'INVALID_ACTION'; end if;
  if p_seat = 0 then r.used0[p_bin + 1] := true; else r.used1[p_bin + 1] := true; end if;
  if r.gphase = 'lead' then
    update sh_rooms set used0 = r.used0, used1 = r.used1, lead = p_bin, gphase = 'follow', deadline = now() + interval '30 seconds' where code = p_code;
    return;
  end if;
  ldr := r.leader;  -- 이번 라운드의 선
  if ldr = 0 then b0 := r.lead; b1 := p_bin; else b0 := p_bin; b1 := r.lead; end if;
  v0 := r.placed0[b0 + 1];
  v1 := r.placed1[b1 + 1];
  w := case when v0 > v1 then 0 when v1 > v0 then 1 else -1 end;
  if w >= 0 then r.score[w + 1] := r.score[w + 1] + 1; r.leader := w; end if;
  r.history := r.history || jsonb_build_object('game', r.game, 'leader', ldr, 'bins', jsonb_build_array(b0, b1), 'vals', jsonb_build_array(v0, v1), 'winner', w);
  r.round := r.round + 1;
  r.lead := -1;
  if r.round > 7 then
    if r.score[1] = r.score[2] and r.game + 1 < 3 then
      -- 동점: 다시 배치해서 재대결 (선은 그대로). 3판 연속 동점이면 무승부로 끝
      update sh_rooms set game = game + 1, placed0 = null, placed1 = null, used0 = array_fill(false, array[7]), used1 = array_fill(false, array[7]),
        score = array[0, 0], round = 1, lead = -1, leader = r.leader, history = r.history, gphase = 'place', deadline = now() + interval '303 seconds'
      where code = p_code;
    else
      update sh_rooms set used0 = r.used0, used1 = r.used1, score = r.score, round = r.round, lead = -1, leader = r.leader, history = r.history,
        gphase = 'over', phase = 'over', deadline = null
      where code = p_code;
    end if;
  else
    update sh_rooms set used0 = r.used0, used1 = r.used1, score = r.score, round = r.round, lead = -1, leader = r.leader, history = r.history,
      gphase = 'lead', deadline = now() + interval '33 seconds'   -- 결과를 3초 보여 줌
    where code = p_code;
  end if;
end $$;

-- ---------- 공개 함수 ----------
create or replace function sh_create() returns jsonb language plpgsql security definer set search_path = public as $$
declare c text; tok uuid := gen_random_uuid(); alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  delete from sh_rooms where created_at < now() - interval '1 day';
  loop
    c := '';
    for i in 1 .. 4 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from sh_rooms where code = c);
  end loop;
  insert into sh_rooms (code, tokens) values (c, array[tok, null]::uuid[]);
  return jsonb_build_object('code', c, 'token', tok, 'seat', 0);
end $$;

create or replace function sh_join(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare r sh_rooms; tok uuid := gen_random_uuid();
begin
  select * into r from sh_rooms where code = upper(p_code) for update;
  if r.code is null then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.tokens[2] is not null then raise exception 'ROOM_FULL'; end if;
  update sh_rooms set tokens = array[r.tokens[1], tok]::uuid[], phase = 'play', gphase = 'place', leader = floor(random() * 2)::int,
    deadline = now() + interval '300 seconds', updated_at = now()
  where code = r.code;
  return jsonb_build_object('code', r.code, 'token', tok, 'seat', 1);
end $$;

create or replace function sh_state(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return sh_view(p_code, sh_me(p_code, p_token));
end $$;

create or replace function sh_place(p_code text, p_token uuid, p_vals int[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int;
begin
  me := sh_me(p_code, p_token);
  perform 1 from sh_rooms where code = p_code for update;
  perform sh_apply_place(p_code, me, p_vals);
  update sh_rooms set updated_at = now() where code = p_code;
  return sh_view(p_code, me);
end $$;

create or replace function sh_play(p_code text, p_token uuid, p_bin int) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int;
begin
  me := sh_me(p_code, p_token);
  perform 1 from sh_rooms where code = p_code for update;
  perform sh_apply_play(p_code, me, p_bin);
  update sh_rooms set updated_at = now() where code = p_code;
  return sh_view(p_code, me);
end $$;

-- 시간이 지났으면 늦은 사람 대신 둠 (배치: 무작위 배치, 통 내기: 남은 통 중 무작위)
create or replace function sh_timeout(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int; r sh_rooms; actor int; free int[];
begin
  me := sh_me(p_code, p_token);
  select * into r from sh_rooms where code = p_code for update;
  if r.phase = 'play' and r.deadline is not null and now() >= r.deadline - interval '1 second' then
    if r.gphase = 'place' then
      if r.placed0 is null then perform sh_apply_place(p_code, 0, array[0, 0, 1, 1, 2, 2, 3]); end if;
      select * into r from sh_rooms where code = p_code;
      if r.placed1 is null then perform sh_apply_place(p_code, 1, array[0, 0, 1, 1, 2, 2, 3]); end if;
    elsif r.gphase in ('lead', 'follow') then
      actor := case when r.gphase = 'lead' then r.leader else 1 - r.leader end;
      select array_agg(i - 1) into free from generate_series(1, 7) i
        where not (case when actor = 0 then r.used0[i] else r.used1[i] end);
      perform sh_apply_play(p_code, actor, free[1]);  -- 시간 초과: 가장 왼쪽 통
    end if;
  end if;
  return sh_view(p_code, me);
end $$;

-- ============================================================ 한 장 더?
-- 규칙은 src/games/one-more/engine.ts와 같음. AI 판단은 src/games/one-more/ai.ts와 같은 규칙.
-- 표(table)는 직접 읽거나 쓸 수 없고(RLS, 정책 없음), 아래 om_* 함수로만 다룸.
-- 숨긴 카드는 서버만 알고, 각자에게는 볼 수 있는 카드만 돌려줌.

create table om_rooms (
  code text primary key,
  phase text not null default 'lobby',          -- lobby | play | over
  round int not null default 0,
  lim int not null default 0,                    -- 한계 숫자
  first int not null default 0,                  -- 선 플레이어
  turn int not null default -1,
  gphase text not null default 'reveal',         -- reveal | bet1 | hit | bet2 | over
  deck int[] not null default '{}',
  pot int not null default 0,
  bet int not null default 0,
  last jsonb,
  acts jsonb not null default '[]',
  deadline timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table om_seats (
  code text not null references om_rooms(code) on delete cascade,
  seat int not null,
  kind text not null default 'empty',            -- human | ai | empty
  token uuid,
  chips int not null default 30,
  put int not null default 0,
  hand int[] not null default '{}',              -- 1~3: 처음 받은 카드, 4~: 한 장 더(공개)
  shown int not null default -1,                 -- 공개한 카드 번호(0부터)
  folded boolean not null default false,
  out boolean not null default false,
  out_round int not null default 0,
  raised boolean not null default false,
  acted boolean not null default false,
  stayed boolean not null default false,
  primary key (code, seat)
);

alter table om_rooms enable row level security;
alter table om_seats enable row level security;

-- ---------- 기본 계산 ----------
create or replace function om_new_deck() returns int[] language sql immutable as $$
  select array[7,6,6,5,5,5,4,4,4,4,3,3,3,3,3,2,2,2,2,2,2,1,1,1,1,1,1,1,-1,-1,-1,-1,-1,-1,-1]
$$;

create or replace function om_base(p_round int) returns int language sql immutable as $$
  select 1 + (p_round - 1) / 3
$$;

create or replace function om_sum(p int[]) returns int language sql immutable as $$
  select coalesce(sum(c), 0)::int from unnest(p) c
$$;

create or replace function om_public(p_hand int[], p_shown int) returns int[] language sql immutable as $$
  select (case when p_shown >= 0 and cardinality(p_hand) > p_shown then array[p_hand[p_shown + 1]] else '{}'::int[] end)
         || coalesce(p_hand[4:], '{}'::int[])
$$;

create or replace function om_cap(p_code text) returns int language sql stable as $$
  select coalesce(min(chips + put), 0) from om_seats where code = p_code and not out and not folded
$$;

-- 선 플레이어부터 도는 순서(탈락자 제외)
create or replace function om_order(p_code text) returns int[] language sql stable as $$
  select coalesce(array_agg(s.seat order by (s.seat - r.first + 5) % 5), '{}')
  from om_seats s join om_rooms r on r.code = s.code
  where s.code = p_code and not s.out
$$;

create or replace function om_next_bettor(p_code text) returns int language plpgsql stable as $$
declare
  r om_rooms; ord int[]; n int; st int; i int; x om_seats;
begin
  select * into r from om_rooms where code = p_code;
  ord := om_order(p_code);
  n := cardinality(ord);
  st := case when r.turn >= 0 then coalesce(array_position(ord, r.turn), 0) else 0 end;
  for k in 0 .. n - 1 loop
    i := ord[((st + k) % n) + 1];
    select * into x from om_seats where code = p_code and seat = i;
    if not x.folded and not x.out and (not x.acted or x.put < r.bet) then
      return i;
    end if;
  end loop;
  return -1;
end $$;

-- HIT 단계: 지금 차례 다음 사람부터 돌아가며, 아직 멈추지 않은 사람 (차례마다 1장씩 결정, 2026-11-29)
create or replace function om_next_hitter(p_code text) returns int language plpgsql stable as $$
declare r om_rooms; ord int[]; n int; st int; x om_seats;
begin
  select * into r from om_rooms where code = p_code;
  ord := om_order(p_code);
  n := cardinality(ord);
  st := case when r.gphase = 'hit' and r.turn >= 0 then coalesce(array_position(ord, r.turn), 0) else 0 end;
  for k in 0 .. n - 1 loop
    select * into x from om_seats where code = p_code and seat = ord[((st + k) % n) + 1];
    if not x.folded and not x.stayed then return x.seat; end if;
  end loop;
  return -1;
end $$;

-- ---------- 라운드 진행 ----------
create or replace function om_start_round(p_code text, p_first boolean) returns void language plpgsql as $$
declare
  r om_rooms; ante int; d int[]; x om_seats; nxt int;
begin
  update om_rooms set round = round + 1 where code = p_code returning * into r;
  update om_rooms set lim = 5 + floor(random() * 8)::int where code = p_code;  -- 매 라운드 새 한계
  if not p_first then
    nxt := r.first;
    for k in 1 .. 5 loop
      if exists (select 1 from om_seats where code = p_code and seat = (r.first + k) % 5 and not out) then
        nxt := (r.first + k) % 5; exit;
      end if;
    end loop;
    update om_rooms set first = nxt where code = p_code;
  end if;
  select least(om_base(r.round), min(chips)) into ante from om_seats where code = p_code and not out;
  select array_agg(c order by random()) into d from unnest(om_new_deck()) c;
  for x in select * from om_seats where code = p_code and not out order by seat loop
    update om_seats set hand = d[1:3], put = ante, chips = chips - ante, shown = -1,
      folded = false, raised = false, acted = false, stayed = false
    where code = p_code and seat = x.seat;
    d := d[4:];
  end loop;
  update om_seats set put = 0, hand = '{}', shown = -1, folded = true where code = p_code and out;
  update om_rooms set deck = d, bet = ante, acts = '[]', gphase = 'reveal', turn = -1, updated_at = now(),
    pot = ante * (select count(*) from om_seats where code = p_code and not out),
    deadline = now() + make_interval(secs => case when p_first then 10 else 15 end)  -- 결과를 5초 보여 줌
  where code = p_code;
end $$;

create or replace function om_begin_betting(p_code text, p_phase text) returns void language plpgsql as $$
begin
  update om_rooms set gphase = p_phase, turn = -1 where code = p_code;
  update om_seats set acted = false, raised = false where code = p_code and not out and not folded;
  update om_rooms set turn = om_next_bettor(p_code) where code = p_code;
end $$;

create or replace function om_settle(p_code text, p_by_fold boolean) returns void language plpgsql as $$
declare
  r om_rooms; w int[]; ord int[]; share int; rest int; elim int[]; lastj jsonb;
begin
  select * into r from om_rooms where code = p_code;
  if p_by_fold then
    select array_agg(seat) into w from om_seats where code = p_code and not out and not folded;
  else
    select array_agg(seat order by seat) into w from (
      select seat, rank() over (order by (t > r.lim), case when t <= r.lim then r.lim - t else 0 end, case when t <= r.lim then -len else 0 end) rk
      from (select seat, om_sum(hand) t, cardinality(hand) len from om_seats where code = p_code and not out and not folded) a
    ) b where rk = 1;
  end if;
  ord := om_order(p_code);
  share := r.pot / cardinality(w);
  rest := r.pot - share * cardinality(w);
  for k in 1 .. cardinality(ord) loop
    if ord[k] = any (w) then
      update om_seats set chips = chips + share + case when rest > 0 then 1 else 0 end where code = p_code and seat = ord[k];
      rest := rest - 1;
    end if;
  end loop;
  select
    jsonb_build_object(
      'round', r.round, 'limit', r.lim, 'winners', to_jsonb(w), 'pot', r.pot, 'byFold', p_by_fold,
      'sums', jsonb_agg(case when not p_by_fold and not folded and cardinality(hand) > 0 then to_jsonb(om_sum(hand)) else 'null'::jsonb end order by seat),
      'hands', jsonb_agg(case when not p_by_fold and not folded and cardinality(hand) > 0 then to_jsonb(hand) else 'null'::jsonb end order by seat)
    ) into lastj
  from om_seats where code = p_code;
  select coalesce(array_agg(seat order by seat), '{}') into elim from om_seats where code = p_code and not out and chips = 0;
  update om_seats set out = true, out_round = r.round where code = p_code and seat = any (elim);
  update om_seats set put = 0 where code = p_code;
  update om_rooms set last = lastj || jsonb_build_object('eliminated', to_jsonb(elim)), pot = 0, turn = -1 where code = p_code;
  if (select count(*) from om_seats where code = p_code and not out) <= 1 then
    update om_rooms set gphase = 'over', phase = 'over', deadline = null where code = p_code;
  else
    perform om_start_round(p_code, false);
  end if;
end $$;

create or replace function om_after_bet(p_code text) returns void language plpgsql as $$
declare r om_rooms; n int;
begin
  if (select count(*) from om_seats where code = p_code and not out and not folded) = 1 then
    perform om_settle(p_code, true); return;
  end if;
  n := om_next_bettor(p_code);
  if n >= 0 then update om_rooms set turn = n where code = p_code; return; end if;
  select * into r from om_rooms where code = p_code;
  if r.gphase = 'bet1' then
    update om_rooms set gphase = 'hit', turn = om_next_hitter(p_code) where code = p_code;
    if (select turn from om_rooms where code = p_code) < 0 then perform om_begin_betting(p_code, 'bet2'); end if;
  else
    perform om_settle(p_code, false);
  end if;
end $$;

-- 행동 하나 적용 (규칙에 맞지 않으면 INVALID_ACTION)
create or replace function om_apply(p_code text, p_seat int, p_type text, p_value int) returns void language plpgsql as $$
declare r om_rooms; x om_seats; pay int; c int; n int;
begin
  select * into r from om_rooms where code = p_code;
  select * into x from om_seats where code = p_code and seat = p_seat;
  if r.phase <> 'play' or r.gphase = 'over' or x.out or x.kind = 'empty' then raise exception 'INVALID_ACTION'; end if;
  if p_type = 'reveal' then
    if r.gphase <> 'reveal' or x.shown >= 0 or p_value not between 0 and 2 then raise exception 'INVALID_ACTION'; end if;
    update om_seats set shown = p_value where code = p_code and seat = p_seat;
    if not exists (select 1 from om_seats where code = p_code and not out and not folded and shown < 0) then
      perform om_begin_betting(p_code, 'bet1');
    end if;
    return;
  end if;
  if r.turn <> p_seat then raise exception 'NOT_YOUR_TURN'; end if;
  if r.gphase in ('bet1', 'bet2') then
    if p_type = 'call' then
      pay := r.bet - x.put;
      update om_rooms set pot = pot + pay,
        acts = acts || case when pay > 0 then jsonb_build_object('seat', p_seat, 't', 'call', 'n', pay) else jsonb_build_object('seat', p_seat, 't', 'check') end
      where code = p_code;
      update om_seats set chips = chips - pay, put = put + pay, acted = true where code = p_code and seat = p_seat;
    elsif p_type = 'raise' then
      if p_value <= r.bet or p_value > om_cap(p_code) then raise exception 'INVALID_ACTION'; end if;
      pay := p_value - x.put;
      update om_rooms set pot = pot + pay, bet = p_value, acts = acts || jsonb_build_object('seat', p_seat, 't', 'raise', 'n', p_value) where code = p_code;
      update om_seats set chips = chips - pay, put = p_value, raised = true, acted = true where code = p_code and seat = p_seat;
    elsif p_type = 'fold' then
      update om_rooms set acts = acts || jsonb_build_object('seat', p_seat, 't', 'fold') where code = p_code;
      update om_seats set folded = true, acted = true where code = p_code and seat = p_seat;
    else
      raise exception 'INVALID_ACTION';
    end if;
    perform om_after_bet(p_code);
  elsif r.gphase = 'hit' then
    if p_type = 'hit' then
      if cardinality(r.deck) = 0 then raise exception 'INVALID_ACTION'; end if;
      c := r.deck[1];
      update om_rooms set deck = deck[2:], acts = acts || jsonb_build_object('seat', p_seat, 't', 'hit') where code = p_code;
      update om_seats set hand = hand || c, stayed = (cardinality(r.deck) = 1) where code = p_code and seat = p_seat;
    elsif p_type = 'stay' then
      update om_rooms set acts = acts || jsonb_build_object('seat', p_seat, 't', 'stay') where code = p_code;
      update om_seats set stayed = true where code = p_code and seat = p_seat;
    else
      raise exception 'INVALID_ACTION';
    end if;
    n := om_next_hitter(p_code);
    if n >= 0 then update om_rooms set turn = n where code = p_code;
    else perform om_begin_betting(p_code, 'bet2');
    end if;
  else
    raise exception 'INVALID_ACTION';
  end if;
end $$;

-- ---------- AI (자기 카드와 공개된 카드만 봄) ----------
create or replace function om_unseen(p_code text, p_me int) returns int[] language plpgsql stable as $$
declare pool int[] := om_new_deck(); seen int[]; c int; k int;
begin
  select hand into seen from om_seats where code = p_code and seat = p_me;
  seen := seen || coalesce((select array_agg(u) from om_seats s, unnest(om_public(s.hand, s.shown)) u where s.code = p_code and s.seat <> p_me), '{}');
  foreach c in array seen loop
    k := array_position(pool, c);
    if k is not null then pool := pool[1:k - 1] || pool[k + 1:]; end if;
  end loop;
  return pool;
end $$;

create or replace function om_ai_wants_hit(p_code text, p_me int) returns boolean language plpgsql stable as $$
declare lim int; t int; gap int; pool int[]; neg int; after numeric;
begin
  select r.lim, om_sum(s.hand) into lim, t from om_rooms r join om_seats s on s.code = r.code where r.code = p_code and s.seat = p_me;
  gap := lim - t;
  pool := om_unseen(p_code, p_me);
  if cardinality(pool) = 0 then return false; end if;
  if gap < 0 then
    select count(*) into neg from unnest(pool) c where c < 0;
    return neg > 0 and neg::numeric / cardinality(pool) > 0.25;
  end if;
  if gap = 0 then return false; end if;
  select avg(case when lim - (t + c) >= 0 then lim - (t + c) else 8 - (lim - (t + c)) end) into after from unnest(pool) c;
  return after < gap - 0.3;
end $$;

create or replace function om_ai_strength(p_code text, p_me int) returns numeric language plpgsql stable as $$
declare r om_rooms; me om_seats; y om_seats; gap int; pool int[]; av numeric; beaten int := 0; rivals int := 0; hidden int; guess numeric; base numeric;
begin
  select * into r from om_rooms where code = p_code;
  select * into me from om_seats where code = p_code and seat = p_me;
  gap := r.lim - om_sum(me.hand);
  if r.gphase = 'bet1' then
    if gap < 0 then return case when gap >= -1 then 0.3 else 0.1 end; end if;
    if gap <= 2 then return 0.75 - gap * 0.05; end if;
    if gap <= 6 then return 0.55; end if;
    return 0.45;
  end if;
  if gap < 0 then return 0.03; end if;
  pool := om_unseen(p_code, p_me);
  select coalesce(avg(c), 0) into av from unnest(pool) c;
  for y in select * from om_seats where code = p_code and seat <> p_me and not folded and not out loop
    rivals := rivals + 1;
    hidden := cardinality(y.hand) - cardinality(om_public(y.hand, y.shown));
    guess := om_sum(om_public(y.hand, y.shown)) + hidden * av;
    if r.lim - guess >= 0 and r.lim - guess < gap then beaten := beaten + 1; end if;
  end loop;
  base := case when gap = 0 then 0.95 when gap = 1 then 0.82 when gap = 2 then 0.68 when gap <= 4 then 0.5 else 0.32 end;
  return greatest(0.05, base - case when rivals > 0 then beaten::numeric / rivals * 0.3 else 0 end);
end $$;

create or replace function om_ai_choose(p_code text, p_me int, out t text, out v int) language plpgsql as $$
declare r om_rooms; x om_seats; st numeric; owe int; top int; step int; k int;
begin
  select * into r from om_rooms where code = p_code;
  select * into x from om_seats where code = p_code and seat = p_me;
  v := 0;
  if r.gphase = 'reveal' then
    t := 'reveal';
    if random() < 0.3 then v := floor(random() * 3)::int; return; end if;
    k := 1;
    for i in 2 .. 3 loop if x.hand[i] < x.hand[k] then k := i; end if; end loop;
    v := k - 1; return;
  end if;
  if r.gphase = 'hit' then
    t := case when cardinality(r.deck) > 0 and om_ai_wants_hit(p_code, p_me) then 'hit' else 'stay' end;
    return;
  end if;
  st := least(1, greatest(0, om_ai_strength(p_code, p_me) + (random() - 0.5) * 0.15));
  owe := r.bet - x.put;
  top := om_cap(p_code);
  if not x.raised and top > r.bet and st > 0.66 and random() < 0.55 + (st - 0.66) then
    step := greatest(om_base(r.round), round(r.pot * (st - 0.4) / 2)::int);
    t := 'raise'; v := least(top, r.bet + step); return;
  end if;
  if owe = 0 then t := 'call'; return; end if;
  if st >= owe::numeric / (r.pot + owe) + 0.08 or owe <= om_base(r.round) / 2.0 then t := 'call'; else t := 'fold'; end if;
end $$;

-- AI 자리 차례를 사람 차례가 올 때까지 진행. 행동이 있었으므로 다음 사람에게 30초를 새로 줌
create or replace function om_run_ai(p_code text) returns void language plpgsql as $$
declare r om_rooms; a record; x om_seats; guard int := 0;
begin
  loop
    guard := guard + 1;
    exit when guard > 3000;
    select * into r from om_rooms where code = p_code;
    exit when r.phase <> 'play' or r.gphase = 'over';
    if r.gphase = 'reveal' then
      for x in select * from om_seats where code = p_code and kind = 'ai' and not out and shown < 0 loop
        select * into a from om_ai_choose(p_code, x.seat);
        perform om_apply(p_code, x.seat, a.t, a.v);
      end loop;
      exit when exists (select 1 from om_seats where code = p_code and not out and shown < 0);
      continue;
    end if;
    select * into x from om_seats where code = p_code and seat = r.turn;
    exit when x.kind <> 'ai';
    select * into a from om_ai_choose(p_code, x.seat);
    perform om_apply(p_code, x.seat, a.t, a.v);
  end loop;
  update om_rooms set updated_at = now(),
    deadline = case when gphase in ('bet1', 'hit', 'bet2') then now() + interval '30 seconds' else deadline end
  where code = p_code;
end $$;

-- ---------- 화면에 보낼 정보 ----------
create or replace function om_view(p_code text, p_me int) returns jsonb language plpgsql stable as $$
declare r om_rooms; seats jsonb; kinds jsonb;
begin
  select * into r from om_rooms where code = p_code;
  select
    jsonb_agg(jsonb_build_object(
      'chips', s.chips, 'put', s.put, 'shown', s.shown, 'folded', s.folded, 'out', s.out, 'outRound', s.out_round,
      'raised', s.raised, 'stayed', s.stayed,
      'cards', coalesce((select jsonb_agg(case when s.seat = p_me or k > 3 or k - 1 = s.shown then to_jsonb(h) else 'null'::jsonb end order by k)
                         from unnest(s.hand) with ordinality u(h, k)), '[]'::jsonb)
    ) order by s.seat),
    jsonb_agg(to_jsonb(s.kind) order by s.seat)
  into seats, kinds
  from om_seats s where s.code = p_code;
  return jsonb_build_object(
    'code', r.code, 'roomPhase', r.phase, 'host', p_me = 0, 'kinds', kinds, 'me', p_me,
    'round', r.round, 'limit', r.lim, 'first', r.first, 'turn', r.turn, 'phase', r.gphase,
    'pot', r.pot, 'bet', r.bet, 'cap', case when r.phase = 'play' and r.gphase <> 'over' then om_cap(p_code) else 0 end,
    'base', om_base(greatest(r.round, 1)), 'deckCount', cardinality(r.deck),
    'seats', seats, 'last', r.last, 'acts', r.acts, 'deadline', r.deadline, 'now', now()
  );
end $$;

create or replace function om_me(p_code text, p_token uuid) returns int language plpgsql stable as $$
declare s int;
begin
  if not exists (select 1 from om_rooms where code = p_code) then raise exception 'ROOM_NOT_FOUND'; end if;
  select seat into s from om_seats where code = p_code and token = p_token;
  if s is null then raise exception 'NOT_IN_ROOM'; end if;
  return s;
end $$;

-- ---------- 공개 함수 (화면에서 부름) ----------
create or replace function om_create() returns jsonb language plpgsql security definer set search_path = public as $$
declare c text; tok uuid := gen_random_uuid(); alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  delete from om_rooms where created_at < now() - interval '1 day';
  loop
    c := '';
    for i in 1 .. 4 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from om_rooms where code = c);
  end loop;
  insert into om_rooms (code) values (c);
  insert into om_seats (code, seat, kind, token) select c, g, case when g = 0 then 'human' else 'empty' end, case when g = 0 then tok end from generate_series(0, 4) g;
  return jsonb_build_object('code', c, 'token', tok, 'seat', 0);
end $$;

create or replace function om_join(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare r om_rooms; s int; tok uuid := gen_random_uuid();
begin
  select * into r from om_rooms where code = upper(p_code) for update;
  if r.code is null then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.phase <> 'lobby' then raise exception 'ROOM_STARTED'; end if;
  select min(seat) into s from om_seats where code = r.code and kind = 'empty';
  if s is null then raise exception 'ROOM_FULL'; end if;
  update om_seats set kind = 'human', token = tok where code = r.code and seat = s;
  update om_rooms set updated_at = now() where code = r.code;
  return jsonb_build_object('code', r.code, 'token', tok, 'seat', s);
end $$;

create or replace function om_start(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int; r om_rooms;
begin
  me := om_me(p_code, p_token);
  select * into r from om_rooms where code = p_code for update;
  if me <> 0 then raise exception 'NOT_HOST'; end if;
  if r.phase = 'lobby' then
    update om_seats set kind = 'ai' where code = p_code and kind = 'empty';
    update om_rooms set phase = 'play', first = floor(random() * 5)::int where code = p_code;
    perform om_start_round(p_code, true);
    perform om_run_ai(p_code);
  end if;
  return om_view(p_code, me);
end $$;

create or replace function om_state(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int;
begin
  me := om_me(p_code, p_token);
  return om_view(p_code, me);
end $$;

create or replace function om_act(p_code text, p_token uuid, p_type text, p_value int) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int;
begin
  me := om_me(p_code, p_token);
  perform 1 from om_rooms where code = p_code for update;
  perform om_apply(p_code, me, p_type, p_value);
  perform om_run_ai(p_code);
  return om_view(p_code, me);
end $$;

-- 시간이 지났으면 늦은 사람 대신 AI 규칙으로 둠 (방에 있는 누구나 부를 수 있음)
create or replace function om_timeout(p_code text, p_token uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me int; r om_rooms; x om_seats; a record;
begin
  me := om_me(p_code, p_token);
  select * into r from om_rooms where code = p_code for update;
  if r.phase = 'play' and r.gphase <> 'over' and r.deadline is not null and now() >= r.deadline - interval '1 second' then
    if r.gphase = 'reveal' then
      for x in select * from om_seats where code = p_code and not out and shown < 0 loop
        select * into a from om_ai_choose(p_code, x.seat);
        perform om_apply(p_code, x.seat, a.t, a.v);
      end loop;
    elsif r.turn >= 0 then
      -- 시간 초과: 베팅은 체크(낼 칩이 있으면 포기), HIT 단계는 멈춤
      select * into x from om_seats where code = p_code and seat = r.turn;
      perform om_apply(p_code, r.turn,
        case when r.gphase = 'hit' then 'stay' when r.bet - x.put = 0 then 'call' else 'fold' end, 0);
    end if;
    perform om_run_ai(p_code);
  end if;
  return om_view(p_code, me);
end $$;

-- ============================================================ 잠금
-- 운영 기록과 같은 서버를 쓰므로, 한 사람이 방을 마구 만들거나 큰 데이터를 넣어 자리를 채우지 못하게 막습니다.
create function public._room_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public._allow('room', 60, 3600) then perform public._fail('TOO_MANY'); end if;
  return new;
end $$;
create trigger room_guard before insert on public.omok_rooms for each row execute function public._room_guard();
create trigger room_guard before insert on public.fr_rooms for each row execute function public._room_guard();
create trigger room_guard before insert on public.sh_rooms for each row execute function public._room_guard();
create trigger room_guard before insert on public.om_rooms for each row execute function public._room_guard();
alter table public.fr_rooms add constraint fr_state_size check (state is null or octet_length(state::text) <= 20000);

do $$ declare t text; f record; begin
  foreach t in array array['omok_rooms','fr_rooms','sh_rooms','om_rooms','om_seats'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  -- 화면에서 부르는 함수만 열고, 나머지 규칙 함수는 모두 닫습니다
  for f in select p.oid::regprocedure sig, p.proname::text nm from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname ~ '^(omok|fr|sh|om)_' or p.proname = '_room_guard') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nm in ('omok_create','omok_join','omok_state','omok_select','omok_bet','omok_timeout',
                'fr_create','fr_join','fr_start','fr_state','fr_push',
                'sh_create','sh_join','sh_state','sh_place','sh_play','sh_timeout',
                'om_create','om_join','om_start','om_state','om_act','om_timeout') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    end if;
  end loop;
end $$;
