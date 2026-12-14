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

-- S1-4: 워커 역할과 pg_net·pg_cron·Vault 흉내. 실제 Supabase에서는 확장이 제공한다.
-- 테스트가 호출 여부·일정·비밀 조회를 확인할 수 있도록 호출을 표에 남기기만 한다(실제 HTTP 없음).
create role service_role nologin bypassrls;

create schema net;
create table net._test_calls (
  id bigserial primary key,
  url text not null,
  body jsonb,
  headers jsonb,
  timeout_milliseconds int
);
create function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds int default 2000
)
returns bigint
language sql
as $$
  insert into net._test_calls (url, body, headers, timeout_milliseconds)
  values (url, body, headers, timeout_milliseconds)
  returning id
$$;

create schema cron;
create table cron.job (
  jobid bigserial primary key,
  jobname text unique,
  schedule text not null,
  command text not null
);
create function cron.schedule(job_name text, schedule text, command text)
returns bigint
language sql
as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid
$$;

create schema vault;
create table vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text unique,
  secret text not null
);
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '')
returns uuid
language sql
as $$
  insert into vault.secrets (name, secret) values (new_name, new_secret) returning id
$$;
-- 실제 Supabase처럼 service_role은 public 스키마 테이블에 권한이 있다(RLS는 bypassrls로 우회).
grant usage on schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
