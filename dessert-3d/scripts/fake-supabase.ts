// A local stand-in for the live database: same SQL, same roles, no network. Used by tests and previews only.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
export const OWNER = '00000000-0000-4000-8000-000000000001', STAFF = '00000000-0000-4000-8000-000000000002', STRANGER = '00000000-0000-4000-8000-000000000003';
export async function fakeDb() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema public, auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz); create table auth.mfa_factors (user_id uuid, status text);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}') $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  for (const f of ['001_ops.sql', '002_rooms.sql']) await db.exec(readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8'));
  await db.query(`insert into auth.users values ($1,'owner@test',now()),($2,'staff@test',now()),($3,'who@test',now())`, [OWNER, STAFF, STRANGER]);
  await db.query(`insert into public.admins (user_id, role, name) values ($1,'owner','대표')`, [OWNER]);
  /** Call a function the way the public API does: as `anon`, or as a signed-in user. */
  const rpc = async (fn: string, args: Record<string, unknown> = {}, user: string | null = null, opt: { ip?: string; aal?: string } = {}) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)`, [user ? JSON.stringify({ sub: user, aal: opt.aal ?? 'aal1' }) : '', JSON.stringify({ 'cf-connecting-ip': opt.ip ?? '1.1.1.1' })]);
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
      const k = Object.keys(args);
      const r = await tx.query<{ r: any }>(`select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map((x) => (/^(omok|sh)_/.test(fn) && Array.isArray(args[x]) ? `{${args[x]}}` : args[x] !== null && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])));
      return r.rows[0]?.r;
    });
  return { db, rpc };
}
