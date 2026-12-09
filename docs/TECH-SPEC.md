# 건강내비 기술 명세

| 항목 | 내용 |
|------|------|
| 문서 | `docs/TECH-SPEC.md` |
| 버전 | v1.5 (2026-12-09, Asia/Seoul). `docs/PRD.md` v1.5와 같이 갱신한다. v1.5 변경: `private.is_manager` 추가(1.1), 추가 함수 시그니처 표(1.2), 패키지 고정 규칙은 PRD 9.1로 일원화 |
| 역할 | PRD에서 분리한 구현 상세(SQL, JSON 스키마, 패키지 버전, 기술 검증 노트). 요구사항과 수용 기준은 PRD가 원본이고, 이 문서는 그 구현 형태다. 둘이 다르면 PRD를 따르고 이 문서를 고친다 |

---

## 1. RLS 헬퍼·날짜 함수 (PRD 8.4)

### 1.1 헬퍼 SQL

v1.4 변경: 날짜는 `private.today_kst()`로만 계산한다(PRD 8.8 날짜 기준). viewable·editable 목록에서 삭제 요청 프로필을 뺀다(PRD F-11-R4). 14세 유예 종료 판정 함수를 추가한다(TR-6).

```sql
create schema if not exists private;

create or replace function private.today_kst()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;

create or replace function private.viewable_profile_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p
  where p.account_user_id = (select auth.uid())
    and p.deletion_requested_at is null
  union
  select pa.profile_id from public.profile_access pa
  join public.profiles p on p.id = pa.profile_id
  where pa.user_id = (select auth.uid())
    and pa.can_view
    and pa.revoked_at is null
    and p.deletion_requested_at is null
$$;

create or replace function private.editable_profile_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p
  where p.account_user_id = (select auth.uid())
    and p.deletion_requested_at is null
  union
  select pa.profile_id from public.profile_access pa
  join public.profiles p on p.id = pa.profile_id
  where pa.user_id = (select auth.uid())
    and pa.can_edit
    and pa.revoked_at is null
    and p.deletion_requested_at is null
$$;

create or replace function private.is_under_14(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p.birth_date > (private.today_kst() - interval '14 years')::date
  from public.profiles p
  where p.id = p_profile_id
$$;

-- 관리 프로필(account_user_id is null)이 만 14세 도래 후 유예 기간(Q-30 기본값 30일)을 넘겼는가
create or replace function private.is_age14_grace_expired(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p.account_user_id is null
     and (p.birth_date + interval '14 years' + interval '30 days')::date <= private.today_kst()
  from public.profiles p
  where p.id = p_profile_id
$$;

-- 현재 사용자가 그 프로필의 유효한 관리자인가(PRD 8.4, 동의 insert·숨김 페이지 select·재가리기·생년월일 정정)
create or replace function private.is_manager(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profile_access pa
    where pa.profile_id = p_profile_id
      and pa.user_id = (select auth.uid())
      and pa.is_manager
      and pa.revoked_at is null
  )
$$;
```

정책 작성 예(나머지 테이블은 PRD 8.5 표를 같은 형태로 옮긴다):

```sql
create policy "records_select" on public.records
for select to authenticated
using (profile_id in (select private.viewable_profile_ids()));

create policy "records_update" on public.records
for update to authenticated
using (profile_id in (select private.editable_profile_ids()))
with check (profile_id in (select private.editable_profile_ids()));
```

### 1.2 v1.5 추가 함수: 시그니처와 필수 검사

본문은 해당 기능을 만드는 주차(PRD 12장)에 작성하고, 작성하면 이 표 아래에 SQL을 붙인다. 모든 함수는 `security definer`, `set search_path = ''`이며 사용자가 부르는 함수는 public 래퍼로 노출한다.

| 함수 | 실행 권한 | 필수 검사 | 반환 | PRD |
|------|----------|----------|------|-----|
| `resolve_share_link(token_hash text, pin text)` | anon, authenticated | 해시 일치, 만료·폐기·잠금, 프로필 삭제 요청, PIN. 오답은 `pin_fail_count` 증가 후 상태값 반환(예외 금지). 열람 주체는 `auth.uid()`로 판정 | `(status text, card_snapshot jsonb)` | F-04-R7·R7a |
| `create_share_link(profile_id uuid, ttl_hours int, pin text)` | authenticated | editable, `ttl_hours in (1, 6, 24)`, TR-6, PIN 6자리 숫자. 스냅샷은 함수 안에서 `as_of = now()`로 집계 | `(link_id uuid, token text)` 토큰 원문은 이때만 반환 | F-04-R14 |
| `revoke_share_link(link_id uuid)` / `unlock_share_link(link_id uuid)` | authenticated | `created_by = auth.uid()`. revoke는 `revoked_at`만, unlock은 `locked_at = null`, `pin_fail_count = 0`만 | void | F-04-R14 |
| `report_issue(document_id uuid, page_no int, kind text)` | authenticated | viewable. masking_miss면 같은 트랜잭션에서 `hidden_at = now()` | void | F-13-R1·R2 |
| `link_profile_account(invite_token text)` | authenticated | 연결 초대 토큰 유효, 대상이 관리 프로필. `account_user_id = auth.uid()` 설정 후 subject_confirmation 동의 요청 | void | F-07-R6 |
| `correct_birth_date(profile_id uuid, birth_date date)` | authenticated | 관리 프로필이고 `private.is_manager`. audit_logs 기록 | void | 8.5 profiles |
| `request_deletion(scope text, profile_id uuid)` | authenticated | 본인 계정 또는 is_manager. `deletion_requested_at` 설정, 계정 삭제면 그 사용자의 profile_access 전부 revoke, `ban_user` 작업 등록 | void | F-11-R3·R4 |
| TR-7 트리거 함수 | 트리거 | 테이블별 허용 컬럼 비교(`old`와 `new`). definer 함수·워커는 `set_config('app.trusted', 'on', true)`로 표시하고 트리거가 이를 확인 [확인 필요: 세션 변수 위조 가능성 검토, 대안은 함수 소유 역할 확인] | trigger | 8.9 TR-7 |

---

## 2. 추출 JSON 스키마 (PRD 부록 A)

필드 표와 스키마 버전 정책(A.1)은 PRD 부록 A에 있다. 코드에서는 이 스키마와 같은 zod 스키마를 원본으로 두고, 이 절은 그 사람이 읽는 사본이다(SV-5에 따라 같은 커밋에서 고친다).

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "health-assistant/extraction/1.1.0",
  "type": "object",
  "required": ["schema_version", "document_type", "issued_at", "institution", "fields", "user_confirmed"],
  "properties": {
    "schema_version": { "const": "1.1.0" },
    "document_type": { "enum": ["medical_receipt", "itemized_bill", "prescription", "pharmacy_receipt", "diagnosis_certificate", "other"] },
    "document_type_confidence": { "type": "number", "minimum": 0, "maximum": 1 },
    "issued_at": { "$ref": "#/$defs/dateField" },
    "institution": { "$ref": "#/$defs/textField" },
    "fields": { "type": "object" },
    "user_confirmed": { "type": "boolean" }
  },
  "allOf": [
    { "if": { "properties": { "document_type": { "const": "medical_receipt" } } }, "then": { "properties": { "fields": { "$ref": "#/$defs/medicalReceipt" } } } },
    { "if": { "properties": { "document_type": { "const": "itemized_bill" } } }, "then": { "properties": { "fields": { "$ref": "#/$defs/itemizedBill" } } } },
    { "if": { "properties": { "document_type": { "const": "prescription" } } }, "then": { "properties": { "fields": { "$ref": "#/$defs/prescription" } } } },
    { "if": { "properties": { "document_type": { "const": "pharmacy_receipt" } } }, "then": { "properties": { "fields": { "$ref": "#/$defs/pharmacyReceipt" } } } },
    { "if": { "properties": { "document_type": { "const": "diagnosis_certificate" } } }, "then": { "properties": { "fields": { "$ref": "#/$defs/diagnosisCertificate" } } } }
  ],
  "$defs": {
    "source": {
      "type": "object",
      "required": ["page", "bbox"],
      "properties": {
        "page": { "type": "integer", "minimum": 1 },
        "bbox": {
          "type": ["array", "null"],
          "items": { "type": "number", "minimum": 0, "maximum": 1 },
          "minItems": 4,
          "maxItems": 4
        }
      }
    },
    "meta": {
      "type": "object",
      "required": ["confidence", "source"],
      "properties": {
        "confidence": { "type": "number", "minimum": 0, "maximum": 1 },
        "source": { "$ref": "#/$defs/source" },
        "absent_reason": { "enum": ["not_on_document", "unreadable", "masked", null] }
      }
    },
    "textField": { "allOf": [ { "$ref": "#/$defs/meta" }, { "type": "object", "required": ["value"], "properties": { "value": { "type": ["string", "null"] } } } ] },
    "dateField": { "allOf": [ { "$ref": "#/$defs/meta" }, { "type": "object", "required": ["value"], "properties": { "value": { "type": ["string", "null"], "format": "date" } } } ] },
    "numberField": { "allOf": [ { "$ref": "#/$defs/meta" }, { "type": "object", "required": ["value"], "properties": { "value": { "type": ["number", "null"] } } } ] },
    "drugItem": {
      "type": "object",
      "required": ["drug_name", "dose_per_time", "dose_unit", "times_per_day", "total_days", "instructions"],
      "properties": {
        "drug_name": { "$ref": "#/$defs/textField" },
        "dose_per_time": { "$ref": "#/$defs/numberField" },
        "dose_unit": { "$ref": "#/$defs/textField" },
        "times_per_day": { "$ref": "#/$defs/numberField" },
        "total_days": { "$ref": "#/$defs/numberField" },
        "instructions": { "$ref": "#/$defs/textField" }
      }
    },
    "medicalReceipt": {
      "type": "object",
      "required": ["visit_start"],
      "properties": {
        "visit_start": { "$ref": "#/$defs/dateField" },
        "visit_end": { "$ref": "#/$defs/dateField" },
        "department": { "$ref": "#/$defs/textField" },
        "patient_category": { "$ref": "#/$defs/textField" },
        "covered_patient_share": { "$ref": "#/$defs/numberField" },
        "non_covered": { "$ref": "#/$defs/numberField" },
        "total_paid": { "$ref": "#/$defs/numberField" }
      }
    },
    "itemizedBill": {
      "type": "object",
      "required": ["lines"],
      "properties": {
        "lines": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["item_name", "amount"],
            "properties": {
              "item_name": { "$ref": "#/$defs/textField" },
              "code": { "$ref": "#/$defs/textField" },
              "unit_price": { "$ref": "#/$defs/numberField" },
              "count": { "$ref": "#/$defs/numberField" },
              "days": { "$ref": "#/$defs/numberField" },
              "amount": { "$ref": "#/$defs/numberField" },
              "performed_on": { "$ref": "#/$defs/dateField" }
            }
          }
        }
      }
    },
    "prescription": {
      "type": "object",
      "required": ["prescribed_on", "items"],
      "properties": {
        "prescribed_on": { "$ref": "#/$defs/dateField" },
        "diagnosis_code": { "$ref": "#/$defs/textField" },
        "items": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/drugItem" } }
      }
    },
    "pharmacyReceipt": {
      "type": "object",
      "required": ["dispensed_on", "items"],
      "properties": {
        "dispensed_on": { "$ref": "#/$defs/dateField" },
        "items": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/drugItem" } }
      }
    },
    "diagnosisCertificate": {
      "type": "object",
      "required": ["diagnosis_name", "diagnosed_on"],
      "properties": {
        "diagnosis_name": { "$ref": "#/$defs/textField" },
        "diagnosed_on": { "$ref": "#/$defs/dateField" },
        "diagnosis_code": { "$ref": "#/$defs/textField" },
        "onset_on": { "$ref": "#/$defs/dateField" },
        "opinion": { "$ref": "#/$defs/textField" }
      }
    }
  }
}
```

처방전 추출 예시(가상값):

```json
{
  "schema_version": "1.1.0",
  "document_type": "prescription",
  "document_type_confidence": 0.97,
  "issued_at": { "value": "2026-11-02", "confidence": 0.95, "source": { "page": 1, "bbox": [0.62, 0.08, 0.88, 0.11] } },
  "institution": { "value": "가상내과의원", "confidence": 0.93, "source": { "page": 1, "bbox": null } },
  "fields": {
    "prescribed_on": { "value": "2026-11-02", "confidence": 0.95, "source": { "page": 1, "bbox": null } },
    "diagnosis_code": { "value": null, "confidence": 0.0, "source": { "page": 1, "bbox": null }, "absent_reason": "not_on_document" },
    "items": [
      {
        "drug_name": { "value": "가상정 10mg", "confidence": 0.91, "source": { "page": 1, "bbox": [0.10, 0.42, 0.45, 0.45] } },
        "dose_per_time": { "value": 0.5, "confidence": 0.94, "source": { "page": 1, "bbox": null } },
        "dose_unit": { "value": "정", "confidence": 0.94, "source": { "page": 1, "bbox": null } },
        "times_per_day": { "value": 3, "confidence": 0.95, "source": { "page": 1, "bbox": null } },
        "total_days": { "value": 5, "confidence": 0.95, "source": { "page": 1, "bbox": null } },
        "instructions": { "value": "식후 30분", "confidence": 0.88, "source": { "page": 1, "bbox": null } }
      }
    ]
  },
  "user_confirmed": false
}
```

---

## 3. 패키지 버전 고정 (PRD 9.1)

고정 규칙은 PRD 9.1(PV-1~PV-3)을 따른다. 0주차에 아래 표의 "고정 버전" 칸을 채운다.

| 패키지 | 문서 기준(tech-notes) | 고정 버전 | 제약 | 확인일 |
|--------|---------------------|----------|------|--------|
| next | 16 이상(proxy.ts 규약) | [확인 필요] | `proxy.ts` 규약이 있는 메이저 | [확인 필요] |
| react / react-dom | [확인 필요] | [확인 필요] | @react-pdf/renderer와 호환되는 버전 | [확인 필요] |
| typescript | v5.9.3 태그 문서 | [확인 필요] | 5.9.3 이상 | [확인 필요] |
| tailwindcss / @tailwindcss/postcss | v4 계열 | [확인 필요] | v4에서 PostCSS 플러그인이 `@tailwindcss/postcss`로 분리 | [확인 필요] |
| @supabase/ssr | [확인 필요] | [확인 필요] | `setAll` 쿠키 API 사용(구형 get/set/remove 미사용) | [확인 필요] |
| @supabase/supabase-js | [확인 필요] | [확인 필요] | Realtime `postgres_changes` 지원 | [확인 필요] |
| @react-pdf/renderer | v4 문서 | [확인 필요] | React 19를 쓰면 4.1.0 이상 | [확인 필요] |
| @anthropic-ai/sdk 또는 openai | [확인 필요] | [확인 필요] | `messages.parse`+`zodOutputFormat` 또는 `responses.parse`+`zodTextFormat` 제공 버전 | [확인 필요] |
| zod | v4(`zod/v4`) | [확인 필요] | 구조화 출력 헬퍼와 같은 메이저 | [확인 필요] |
| qrcode | [확인 필요] | [확인 필요] | `toDataURL` 제공 | [확인 필요] |
| ics(P1) | [확인 필요] | [확인 필요] | `createEvents`, alarms `before: true` | [확인 필요] |
| web-push(P1) | [확인 필요] | [확인 필요] | VAPID subject `https:` 또는 `mailto:` | [확인 필요] |
| sharp | [확인 필요] | [확인 필요] | 마스킹 합성(`composite`). 공식 사전 빌드 바이너리는 JPEG·PNG·WebP·AVIF·TIFF·GIF·SVG 입력만 지원하고 HEIC·PDF 입력은 없다(context7 `/lovell/sharp`, 2026-12-09 조회) | [확인 필요] |
| PDF 래스터화 도구 | [확인 필요] | [확인 필요] | 서버에서 PDF 페이지를 이미지로 변환. 후보는 1주차 스파이크에서 정함(PRD 9.2 S-03) | [확인 필요] |

---

## 4. 기술 검증 노트 (구 PRD 부록 B)

### 4.1 context7 조회 항목(tech-notes §1~§9)

| 항목 | tech-notes 절 | context7 ID | 조회일 | 확인 사실 | 판정 | PRD 반영 위치 |
|------|--------------|-------------|--------|----------|------|--------------|
| Route Handler, Server Action, proxy.ts, Server Action 내 인가, PWA manifest | §1 | `/vercel/next.js`(보조 `/websites/nextjs`) | 2026-12-09 | App Router 파일 규약, Server Action 안 인가 검사 권고, 16에서 middleware → proxy 이름 변경 | 확인(정확한 버전은 9.1) | 9장, 8.8 |
| 언어 버전 표기 | §2 | `/microsoft/typescript` | 2026-12-09 | v5.9.3 태그 README 확인 | 부분(설치 버전은 9.1·Q-04) | 9장 |
| 스타일 버전 표기 | §3 | `/tailwindlabs/tailwindcss.com` | 2026-12-09 | v4 CSS-first, PostCSS 플러그인 `@tailwindcss/postcss` 분리 | 부분(마이너 버전은 9.1) | 9장 |
| 세션 처리, RLS 헬퍼, Storage 정책, 서명 URL | §4 | `/supabase/ssr`, `/websites/supabase` | 2026-12-09 | `createServerClient`와 `setAll`, 인가에 `getClaims()`/`getUser()`, security definer + `search_path = ''`, `(select auth.uid())`, `createSignedUrl` 초 단위 만료 | 확인(서명 URL 폐기는 Q-09) | 8장, 9장, NFR-04 |
| Realtime Postgres Changes | v1.2 추가 조회(tech-notes 미수록) | `/websites/supabase` | 2026-12-09 | `supabase_realtime` publication에 테이블을 추가해야 구독 가능, RLS가 걸린 테이블 변경은 읽기 권한 있는 클라이언트에만 전달 | 부분(DELETE 이벤트·연결 한도는 Q-29) | NFR-12, 9장 |
| 웹 푸시 | §5 | `/web-push-libs/web-push` | 2026-12-09 | 구독 키 구조(endpoint, p256dh, auth), VAPID subject 형식 | 부분(iOS Q-01, 410 Q-06) | 9장, 8.2 |
| PDF | §6 | `/diegomura/react-pdf` | 2026-12-09 | `renderToBuffer`, `Font.register`, React 19는 v4.1.0부터 지원 | 부분(한글 Q-03) | F-04, 9장 |
| 캘린더 | §7 | `/adamgibbons/ics` | 2026-12-09 | `createEvents`, alarms `before: true`, 실패 시 `{ error, value }` | 부분(시간대·반복 Q-05) | F-06, 9장 |
| 구조화 출력 | §8 | `/anthropics/anthropic-sdk-typescript`, `/websites/developers_openai` | 2026-12-09 | `messages.parse` + `zodOutputFormat`, `responses.parse` + `zodTextFormat` | 부분(한도 Q-02, 모델 Q-07, 벤더 정책 Q-18) | F-01, 9장 |
| QR | §9 | `/soldair/node-qrcode` | 2026-12-09 | `QRCode.toDataURL` | 확인 | F-04, 9장 |
| Supabase 예약 작업·Storage 수명 규칙 | v1.4 추가 조회 | `/websites/supabase` | 2026-12-09 | pg_cron으로 분 단위 예약 작업, pg_net으로 HTTP 호출 가능. Storage lifecycle policy는 버전 관리된 객체의 이전 버전만 지우며 public alpha | 확인(현재 객체 TTL 삭제는 Storage 기능으로 불가 → 예약 작업으로 구현) | PRD 9장, F-01-R2 |
| sharp 입력 형식 | v1.4 추가 조회 | `/lovell/sharp` | 2026-12-09 | 사전 빌드 바이너리 입력 형식에 HEIC·PDF 없음, `composite`로 사각형 덮기 가능 | 확인 | PRD 9장, F-01-R1 |

### 4.2 공식 웹 문서 확인 항목(tech-notes W1~W6)

| 항목 | tech-notes 절 | 확인 방식 | 조회일 | 확인 사실 | 판정 | PRD 반영 위치 |
|------|--------------|----------|--------|----------|------|--------------|
| 식약처 의약품 API(e약은요·허가정보·DUR) | W1 | 공식 웹 문서 확인 | 2026-12-09 | API 존재, 이용허락 제한 없음 | 부분(트래픽 Q-21, DUR 적법성 Q-17) | F-10, 9장 |
| 마이헬스웨이·나의건강기록 | W2 | 공식 웹 문서 확인 | 2026-12-09 | 공공 건강정보 조회 서비스 존재 | 부분(민간 참여 Q-11) | 2장 |
| CLOVA OCR | W3 | 공식 웹 문서 확인 | 2026-12-09 | 이미지 미저장·엔진 개선 미사용 문서화 | 부분(의료 서류 적합성·단가 Q-10) | F-01, Q-23 |
| 실손24 | W4 | 공식 웹 문서 확인 | 2026-12-09 | 청구 서류 종류(계산서·영수증, 세부산정내역서, 처방전) | 부분(공개 API Q-12) | F-09 |
| 보험 공시실 | W5 | 공식 웹 문서 확인 | 2026-12-09 | 약관 공시 존재 | 부분(자동 조회 Q-13) | F-08 |
| 개인정보보호법·의료기기 지침·보험업법 | W6 | 공식 웹 문서 확인 | 2026-12-09 | 관련 법령·지침 존재 | 부분(조문 해석 Q-14·Q-15·Q-16) | 6장, 11장 |

| 운영 주석 | 내용 |
|----------|------|
| 출처 URL | 9장 URL은 각 기술의 공식 문서 경로다. tech-notes 원문에 적힌 URL과 다르면 tech-notes를 우선하고 이 표를 고친다 |
| 절 번호 | v1.2에서 tech-notes 원문 절 번호(§2 TypeScript, §3 Tailwind, §4 Supabase)에 맞춰 4.1과 PRD 9장을 정정했다 |
| 조회일 | context7은 대부분 최신(canary·main) 브랜치 문서를 돌려준다. 3절에서 버전을 고정한 뒤 해당 버전 문서와 다르면 다시 조회하고 조회일을 고친다 |
