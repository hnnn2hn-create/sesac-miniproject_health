-- 워커 주소·공유 비밀을 Supabase Vault에 넣는다(PRD 9장 "작업 큐", ACC-4). 마이그레이션이 아니다: 환경마다 한 번 실행.
-- 값은 이 파일에 적지 않는다. psql 변수로 넘긴다(비밀은 저장소·기록에 남기지 않음).
--
--   psql "$DATABASE_URL" \
--     -v worker_url='https://<배포 주소>/api/internal/jobs' \
--     -v worker_secret="$WORKER_SECRET" \
--     -f supabase/vault/setup-worker-secrets.sql
--
-- 로컬 Supabase(Docker) 기본 주소: http://host.docker.internal:3000/api/internal/jobs
-- worker_secret은 앱 서버 환경 변수 WORKER_SECRET과 같은 값이어야 한다(32자 이상 임의 문자열).
-- 다시 실행하면 값만 바꾼다(vault.update_secret).

select set_config('worker_setup.url', :'worker_url', false);
select set_config('worker_setup.secret', :'worker_secret', false);

do $$
declare
  v_url text := current_setting('worker_setup.url');
  v_secret text := current_setting('worker_setup.secret');
  v_id uuid;
begin
  if v_url !~ '^https?://[^ ]+/api/internal/jobs$' then
    raise exception 'worker_url은 http(s)://…/api/internal/jobs 형식이어야 합니다';
  end if;
  if length(v_secret) < 32 then
    raise exception 'worker_secret은 32자 이상이어야 합니다';
  end if;

  select id into v_id from vault.secrets where name = 'worker_url';
  if v_id is null then
    perform vault.create_secret(v_url, 'worker_url', '워커 호출 주소(S1-4)');
  else
    perform vault.update_secret(v_id, v_url);
  end if;

  select id into v_id from vault.secrets where name = 'worker_secret';
  if v_id is null then
    perform vault.create_secret(v_secret, 'worker_secret', '워커 공유 비밀(S1-4)');
  else
    perform vault.update_secret(v_id, v_secret);
  end if;
end;
$$;

select set_config('worker_setup.url', '', false);
select set_config('worker_setup.secret', '', false);
