-- S1-2 TR-4 가림 확인이 끝나지 않은 서류의 추출 행 금지(PRD 8.9)
-- 계정: a 본인(sensitive·overseas_transfer 동의). 워커 insert는 소유자 역할(reset role)로 흉내 낸다.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1960-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'overseas_transfer', 'v1');
insert into public.documents (id, profile_id, uploaded_by) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a');
insert into public.document_pages (document_id, page_no, storage_path, masked_at) values
  ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', now()),
  ('20000000-0000-0000-0000-0000000000a1', 2, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg', null),
  ('20000000-0000-0000-0000-0000000000a2', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg', null);

select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%TR-4%', 'TR-4 identifier_masked = false 서류는 추출 행 insert 거부');

update public.documents set identifier_masked = true where id = '20000000-0000-0000-0000-0000000000a1';
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%TR-4%', 'TR-4 masked_at이 null인 페이지가 하나라도 있으면 identifier_masked = true여도 거부');

update public.document_pages set masked_at = now() where document_id = '20000000-0000-0000-0000-0000000000a1';
update public.documents set identifier_masked = false where id = '20000000-0000-0000-0000-0000000000a1';
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%TR-4%', 'TR-4 모든 페이지 masked_at이 있어도 identifier_masked = false면 거부');

update public.documents set identifier_masked = true where id = '20000000-0000-0000-0000-0000000000a1';
select lives_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  'TR-4 모든 페이지 가림 확인 통과 + identifier_masked = true면 추출 행 insert');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a2', 'manual', 'manual', 'manual', '1.2.0')$$,
  '%TR-4%', 'TR-4 사용자 세션의 수동 입력 행도 가림 확인 전 서류에는 거부');

reset role;
select is((select count(*)::int from public.extractions), 1, 'TR-4 거부된 insert는 행을 남기지 않음');

select * from finish();
rollback;
