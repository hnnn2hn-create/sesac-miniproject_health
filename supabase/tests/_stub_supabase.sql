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

-- Storage 스키마 일부(S1-3): 실제 Supabase의 storage.buckets·storage.objects에서 정책이 쓰는 열만.
-- 버킷 제한(allowed_mime_types·file_size_limit)은 실제로는 Storage API가 검사하므로 여기서는 값만 둔다.
-- 실제 Supabase처럼 objects는 RLS가 켜져 있고 사용자 역할에 테이블 권한이 있어 정책만이 접근을 가른다.
create schema storage;
grant usage on schema storage to anon, authenticated;

create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid default auth.uid(),
  metadata jsonb,
  created_at timestamptz not null default now(),
  unique (bucket_id, name)
);

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant select on table storage.buckets to anon, authenticated;
grant select, insert, update, delete on table storage.objects to anon, authenticated;
