-- 테스트 전용 Supabase 스텁(PRD 9장 "로컬 개발 환경"). 마이그레이션보다 먼저 빈 PGlite DB에 적용한다.
-- 실제 Supabase가 제공하는 것만 흉내 낸다: anon·authenticated 역할, auth.users, auth.uid().
-- 마이그레이션에는 넣지 않는다.

create role anon nologin;
create role authenticated nologin;

create schema auth;
grant usage on schema auth to anon, authenticated;

create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Supabase처럼 요청의 JWT sub 설정값에서 현재 사용자를 읽는다
create function auth.uid()
returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;
