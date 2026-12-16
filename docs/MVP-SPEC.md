# 건강내비 MVP 개발 명세

| 항목 | 내용 |
|------|------|
| 기준 PRD | [PRD v1.31](PRD.md). 로컬 가상 처방전 MVP 완료. 아래 증분의 온라인 기능은 후속 이력이다 |
| 용도 | 개발 증분과 검증 이력. 아래의 세부 PRD 절 번호와 인수 기준 ID는 상세판 `prd-v1.23`을 참조한다 |
| 범위 | MVP P0 = **0a 최소 MVP**(PRD 12장 0~5단계, S1~S3 가상 데이터 시연에 필요한 것만) → **0b 베타 준비**(실서류 베타 전 필수, 이전의 버퍼). 0a를 모두 끝낸 뒤 0b를 시작한다. 최소 MVP 조정(2026-12-11)으로 Stage 1에 옮긴 것: 돌봄 분담 보기, 카드 변경 표시·재발급, 방문 진료과 초점, QR, 재가리기, 직접 등록 복약(F-12), 체험 서류, Realtime(PRD 12장 "최소 MVP 조정" 표). **날짜 기한 없음**: 모든 증분이 완료 기준을 통과하면 MVP가 끝난다(PRD 12장, 2026-12-11). 일정 경보는 사용량 기록으로 판단한다(PRD 11.3 R-08). 이 문서는 Stage 0(MVP)의 SPEC이다. Stage 1~12는 착수 때 `docs/stages/STAGE-<n>-SPEC.md`를 같은 형식으로 만든다(PRD 12.1 ST-3). F-15 웹 푸시(복약·보호자 미복용)는 v1.12부터 MVP(S4-5). P1·P2(F-04b·c, F-06·F-08·F-09·F-10, F-14, F-16, F-17, 알림톡)와 Stage 6(미성년 관리 프로필)는 다루지 않는다 |
| 갱신 | PRD 버전이 오르면 같은 커밋에서 이 문서의 기준 PRD와 영향 받는 증분을 고친다 |

---

## 0. 세션 운영 규칙 (모든 세션 공통)

1. **세션 1개 = 증분 1개.** 세션을 시작하면 3절의 증분 하나만 고른다. 다른 증분의 일은 손대지 않는다.
2. **읽기 순서.** 이 문서의 0~2절 → 해당 증분 절 → 현재 PRD 범위 확인. 세부 ID는 상세판에서 필요한 부분만 찾는다.
3. **완료하면 끊는다.** 증분의 완료 기준을 통과하면 커밋하고, 4절 사용량 표를 채우고, 다음 증분을 새 세션에서 하자고 제안한다. 이때 아래 형식의 시작 프롬프트를 한 줄로 준다.
   ```
   docs/MVP-SPEC.md의 <증분 ID> 증분을 진행해줘. 0~2절과 <증분 ID> 절만 읽고 시작해.
   ```
4. **도중에 길어지면.** 완료 기준을 다 못 채웠는데 대화가 길어졌다면(대략 사용량이 증분 예상치를 넘으면) 진행 상황을 커밋(WIP)하고 `.omc/handoffs/<증분 ID>.md`에 남은 일을 적은 뒤 새 세션을 제안한다.
5. **범위 밖 발견.** 다른 증분에 속한 버그·누락은 고치지 말고 해당 증분 절의 "이월" 줄에 적는다.
6. **재추정.** S1-0을 마치면 실제 사용량을 보고 4절의 나머지 예상 규모를 다시 매긴다. 이후에도 실제가 예상의 1.5배를 넘는 증분이 2개 나오면 다시 매긴다.

### PRD 찾아 읽기

```bash
git grep -n "F-01-R13" prd-v1.23 -- docs/PRD.md          # 요구사항 한 줄
git grep -n "AC-F01-9 " prd-v1.23 -- docs/PRD.md         # 인수 기준 한 줄
```

자주 쓰는 위치: 기능 요구·AC는 `### F-xx`, 데이터 엔터티 8.1, 컬럼 8.2, 위험 등급 8.3, DB 함수 8.4, RLS 8.5, 필드→기록 매핑 8.6, 복약 병합 8.7, 함정 8.8, 트리거 8.9, 추출 검증 8.10, 마스킹 대상 8.11, 삭제 정책 8.12, 기술 구성 9장, 패키지 규칙 9.1, 스파이크 9.2, 화면 7.2, 면책 문구 6.3, 동의 항목 6.2, 추출 필드·스키마 버전 부록 A.

---

## 1. 기술 기준

| 영역 | 선택 | PRD 근거 |
|------|------|---------|
| 앱 | Next.js App Router 16 이상, TypeScript 5.9.3 이상, Tailwind v4(`@tailwindcss/postcss`) | 9장, 9.1 PV-4 |
| 서버 로직 | Route Handler·Server Action만. 별도 서버리스 플랫폼 없음 | 9장 |
| 인증 | `@supabase/ssr` `createServerClient`(쿠키 `getAll`/`setAll`), 세션 갱신은 `proxy.ts`. 인가는 `getClaims()`·`getUser()`, `getSession()`은 인가에 쓰지 않음 | 9장 |
| DB | Supabase Postgres + RLS. 마이그레이션(`supabase/migrations`)이 SQL 원본. 로컬 테스트는 PGlite + pgTAP(auth 스텁), Docker 없음 | 8.4, 9장 |
| 저장소 | Storage 비공개 `documents` 버킷 1개(기기에서 가린 이미지만, 격리 버킷 없음) | 9장, F-01-R2·R13 |
| 비동기 | `jobs` 테이블 + 워커 Route Handler(`/api/internal/jobs`), insert 트리거의 pg_net 즉시 호출 + pg_cron 1분 안전망 | 9장, S-01 |
| 이미지 | 브라우저에서 정규화(HEIC 변환·PDF 페이지 렌더링·EXIF 회전) → canvas에 가림 칠하기 → JPEG 재인코딩(EXIF 없음). 서버 sharp `extract`·`stats`로 가림 확인만 | F-01-R1·R2b·R2c·R3, M-02 |
| AI | 기본은 무료 로컬 모델 Ollama(현재 `qwen3.5:4b`, 비전, CPU)로 평가와 실제 모드 추출 모두(사용자 결정 2026-12-16, Q-07). Anthropic 경로는 선택·비기본, 비용 명시 승인 없이는 실행하지 않는다. 모델을 바꾸면 평가셋 재측정(NFR-17). 실제 모드 호스팅·워커 위치는 Q-48 | 9장, 5.3.4, 부록 A |
| PDF | `@react-pdf/renderer` `renderToBuffer` + 한글 폰트(S-06). QR(`qrcode`)은 Stage 1 | 9장, 12장 |
| 실시간 | 3초 폴링만. Realtime `postgres_changes`와 S-05는 Stage 1 | 9장, 12장 |
| 패키지·점검 | 정확한 버전 고정(범위 기호 금지), `package-lock.json` 커밋, 설치는 `npm ci`. 점검은 로컬 `npm run check`(lint → typecheck → test). 원격 CI·외부 오류 추적·메일 발송은 쓰지 않는다(필요해 보이면 사용자 확인) | 9장, 9.1 PV-1~4 |

라이브러리 API를 쓰기 전에는 Context7로 현재 문서를 확인한다.

**비용·공공데이터 원칙(사용자 지시 2026-12-15).** 유료 결제가 필요한 단계는 빼거나 무료 대체(공개 공공데이터, 로컬 도구, 오픈 모델, 가짜 응답)로 해결한다(PRD 1.2 P10). 공공데이터는 로그인·키 없는 파일 다운로드만 쓰고 출처·이용허락은 `eval/SOURCES.md`에 적는다.

| 공공데이터 | 쓰임 | 시점 |
|-----------|------|------|
| 심평원 약가마스터_의약품표준코드(식약처 허가 품목, data.go.kr 15067462) | 합성 처방전의 약 이름·성분·함량, 처방전 직접 입력·확인 화면의 약 이름 후보(300개 표본) | S2-4·B-0 적용 |
| 심평원 코드테이블 진료과목코드(data.go.kr 15067468) | D-09 진료과 기준표의 심평원 코드 대조 | 적용 완료(2026-12-15) |
| 심평원 전국 병의원 및 약국 현황(data.go.kr 15051059) | 기관 이름과 소재지 후보 | MVP 이후 |
| AI Hub 다양한 형태의 한글 문자 OCR(dataSetSn 91) | 한글·숫자 인식 비교 평가 | MVP 이후 |
| 질병분류 코드표(KCD)·심평원 상병마스터 | 처방전 질병분류기호 실존 확인·이름 붙이기 | MVP 이후 |
| 식약처 의약품 표준코드 | 약 이름 글자 대신 코드로 같은 약 판단(MG-1 코드 기반 병합) | P2 |
| AI Hub 한글 OCR 데이터 | 기기 안 주민등록번호 칸 자동 가림 시험 | MVP 이후. AI Hub는 회원 가입·신청이 필요할 수 있어 그때 사용자 확인 |

## 2. 공통 규칙 (모든 증분에 적용)

**보안·데이터**
- 모든 개인 데이터 테이블에 select/insert/update/delete RLS 정책. profile_access를 보는 정책은 헬퍼 함수로만(재귀 방지). 정책 안 `auth.uid()`와 헬퍼는 `(select ...)`로 감싼다.
- 함수·트리거는 `security definer` + `set search_path = ''`, 헬퍼는 `private` 스키마. 예외: TR-7만 security invoker(8.9).
- RLS 우회 키(service_role)는 워커 모듈 밖에서 import하지 않는다. 앱의 나머지는 사용자 세션 클라이언트만 쓰고, Server Action·Route Handler 안에서도 인가를 다시 검사한다.
- 건강정보 테이블(documents·extractions·medications·self_reports·symptoms)을 만드는 증분은 그 테이블에 TR-5 동의 검사를 연결한다(AC-F12-4).
- 날짜 판정은 DB에서 `private.today_kst()`, 앱에서 Asia/Seoul 명시. `current_date`·`now()::date` 금지. pg_cron 식은 UTC로 환산(KST 00:05 = `5 15 * * *`).
- 가리지 않은 원본은 기기를 떠나지 않는다. 서버·외부 서비스 어디로도 보내지 않는다(F-01-R2a·R2b). 주민등록번호 등 L4는 저장하지 않는다.
- 오류 로그·추적 도구에 요청 본문, 건강정보 값을 남기지 않는다. jobs·issue_reports에는 값을 저장하지 않는다.
- audit_logs는 추가만 가능. 감사 대상은 `audit_subjects` 가명으로 기록(8.12).
- 사용자에게 보이는 고정 문구(면책·보험)는 PRD 6.3 원문 그대로 쓴다.
- 앱 문구는 `lib/copy/ko.ts`에 모은다. PRD 6.4 EXP-1 금지 표현을 쓰지 않는다(검사는 S5-3).
- `NEXT_PUBLIC_` 변수는 Supabase URL·anon 키 2개뿐이다(PRD 6.5 ACC-4).

**코드·테스트**
- 디렉터리: `app/`(화면·Route Handler), `lib/`(도메인 로직, 순수 함수 우선), `lib/supabase/`(클라이언트 생성), `lib/worker/`(service_role 허용 구역), `supabase/migrations/`, `supabase/tests/`(pgTAP), `tests/`(단위·통합), `e2e/`(필요할 때).
- RLS·트리거는 PGlite에서 pgTAP 또는 통합 테스트로 **계정 3개 교차**(본인, 권한 있는 가족, 무관 계정) 검증(NFR-03).
- 각 AC는 테스트 이름에 AC ID를 넣는다(예: `it("AC-F01-9 위장 파일 차단", ...)`). 수동 확인만 가능한 AC는 `docs/verification/<증분 ID>.md`에 절차와 결과를 적는다.
- `test.skip`/`.only`, TODO 스텁은 완료로 치지 않는다.

**증분 공통 완료 조건(DoD)**
1. 증분 절의 완료 기준 전부 통과(테스트 출력 또는 검증 기록으로 증거).
2. `npm run check`(lint → typecheck → test, DB 테스트 포함) 통과. 반복 측정·E2E는 증분 완료 기준에 적힌 횟수만 한다.
3. 새 마이그레이션이 빈 PGlite DB에서 처음부터 적용됨(`npm run test:db`, Docker 없음. PRD 9장 "로컬 개발 환경" 행).
4. 커밋 1개 이상(메시지에 증분 ID), 4절 사용량 표 갱신.

---

## 3. 증분 목록

표기: **읽을 PRD** = grep할 ID·절, **산출물**, **완료 기준**, **규모** = 4절 기준 추정. 순서는 의존 관계를 따른다. 단계는 PRD 12장의 순서이며 기간이 아니다. 증분 사용량이 예상 규모의 2배를 넘으면 4절 사용량 기록에 표시한다(R-08 경보 근거).

### 1단계 — 기반

#### S1-0 저장소 골격과 로그인
- 읽을 PRD: 9장 본문·표, 9.1, NFR-04, 6.5 ACC-1·ACC-4
- 산출물: Next.js 앱(TS·Tailwind v4), 고정 버전 `package.json`·잠금 파일, `lib/supabase/{server,client}.ts`, `proxy.ts` 세션 갱신, 이메일+비밀번호 로그인·로그아웃(메일 인증·재설정 메일 없음, 비밀번호 10자 이상, 설정 화면의 비밀번호 변경), 보호 경로 1개, `supabase init`·로컬 실행 스크립트, `.env.example`, `npm run check` 스크립트(`NEXT_PUBLIC_` 변수 검사 포함), PWA manifest
- 완료 기준: 비로그인으로 보호 경로 접근 시 로그인으로 이동, 로그인 후 접근 가능. `package.json`에 `^`·`~` 0개. `npm run check` 통과
- 규모: M

#### S1-1 핵심 스키마·헬퍼·RLS·감사
- 읽을 PRD: 8.1, 8.2의 profiles·profile_access·consents·audit_logs·audit_subjects, 8.4 헬퍼 표, 8.5 해당 테이블, 8.9 TR-1, 8.12 감사 가명
- 산출물: 위 5개 테이블 마이그레이션, `private.today_kst`·`viewable_profile_ids`·`editable_profile_ids`·`is_manager`, RLS(`is_under_14`·`is_age14_grace_expired`는 Stage 6으로 이동, v1.12), TR-1, 감사 기록 함수, 가입 시 본인 프로필·관리자 권한 생성. profiles에는 사용자 delete 정책을 두지 않음(삭제는 `request_deletion`과 워커만)
- 완료 기준: 3계정 교차 테스트로 타인 프로필 접근 거부(NFR-03), TR-1 테스트(AC-F07-4 해당 부분), 헬퍼 단위 테스트
- 규모: M
- 이월: 가입 화면(S1-0)은 이름·생년월일을 받지 않아 가입 트리거가 본인 프로필을 만들지 못한다. `signUp`의 `options.data`(display_name, birth_date)로 넘기거나 온보딩에서 `create_own_profile`을 부르는 화면이 필요하다(B-4 또는 프로필이 필요한 첫 증분). `docs/verification/S1-0.md`의 `npm run db:start` 절차는 스크립트 삭제로 더는 쓸 수 없다

#### S1-2 동의와 서류 스키마
- 읽을 PRD: 6.2, F-11-R1, 8.2의 documents·document_pages·extractions·jobs, 8.5 해당 테이블, 8.9 TR-4·TR-5, AC-F01-7·8·10
- 산출물: consents.type enum 9종 정의, 동의 화면은 MVP 3종(terms·sensitive·overseas_transfer, 항목별, 버전·시각 저장), documents·document_pages·extractions·jobs 마이그레이션과 RLS(documents 사용자 delete 정책 없음, extractions의 raw_json·status·모델 정보와 document_pages.masked_at·hidden_at은 워커만 씀), TR-4·TR-5(TR-6은 Stage 6)
- 완료 기준: TR-5 테스트(동의 없는 documents·extractions insert 거부, 본인 계정 프로필), TR-4 테스트, AC-F01-7·8·10 통과
- 규모: M
- 이월: 동의 화면(`/consent`)은 본인 프로필이 있어야 저장된다. S1-1 이월(가입 때 이름·생년월일 미수집)이 풀리기 전에는 "본인 프로필이 아직 없어" 안내만 보인다. AC-F01-10의 모의 서버 수신 0건 검사는 워커·추출 작업이 생기는 S2-1에서 한다(S1-2는 DB 층: overseas_transfer 없으면 pending 추출 행 insert 거부). `document_pages.storage_path` 형식(`{profile_id}/{document_id}/{page}.jpg`)과 상위 서류 일치는 S1-3 Storage 정책·`enqueue_mask_check`에서 확인한다

#### UI-1 시연 모드 기반: 시드 데이터·저장소 인터페이스·가짜 추출·디자인 기초
- 배경: PRD v1.20 ACC-7, 12장 "화면 먼저 개발과 시연 모드". 0a는 화면을 보며 만든다. DB 없이 가짜 데이터로 시작하고 0b B-0에서 걷어낸다
- 읽을 PRD: 6.5 ACC-7, 12장 "화면 먼저 개발과 시연 모드" 표, 8.2의 profiles·profile_access·records·medications·medication_schedules·medication_doses·medication_logs·symptoms 열, 부록 A(처방전 추출 필드), D-11, NFR-21
- 산출물: ① 시드 파일 1개(`seed/demo.json` 등, 사람이 고치기 쉬운 형식): 현재 사용자(기본 김지은), 가족(김영수 정보주체, 김지은·김지훈 보기+편집), 이름·생년월일·관계·권한 프리셋, 확정 처방전 몇 건·복용약·복약 일정·체크 기록·증상 메모(약 이름은 공공 허가정보 기반 가상 처방) ② 시드 검증(zod)과 다시 넣기 명령 1개(`npm run seed` 등) ③ 저장소 인터페이스(`lib/data/`)와 메모리 구현: 화면은 이 인터페이스로만 읽고 쓴다. 권한 프리셋(보기/보기+편집)을 메모리 구현에서도 똑같이 검사 ④ 가짜 추출 모듈(서류 유형별 고정 결과, 부록 A 스키마, 검증 실패 필드 일부 포함) ⑤ shadcn/ui 초기화와 큰 글씨·고대비 테마(본문 18px 이상, 버튼 48px 이상, WCAG AA) ⑥ 시연 모드에서 로그인 화면 없이 홈으로 들어가는 경로(시드의 현재 사용자 사용). 시연 모드 코드는 모두 "[MVP 전용]" 표시
- 완료 기준: 시드 파일을 고치고 명령 1번 → 앱에 반영(검증 기록), 잘못된 시드는 이유와 함께 거부하는 테스트, 보기 전용 사용자의 쓰기 거부 테스트(메모리 구현), 가짜 추출 결과가 부록 A 스키마 검증 통과, 대비 검사 통과 기록, `npm run check` 통과
- 규모: M

#### UI-2 전 화면 뼈대(가짜 데이터)
- 읽을 PRD: 7.1 화면 트리, 7.2 화면 표의 SCR-02·03·04·05·06·07·08·09·10·11·12·13·17·19·21, 7.3 와이어프레임, 6.3 면책 문구 위치
- 산출물: 위 화면을 UI-1 저장소에서 읽는 모바일 화면으로 깔기(프로필 전환 김지은↔김영수, 하단 탭, 빈 상태·오류 상태 자리). 버튼은 동작이 정해진 것만 연결하고 나머지는 "준비 중" 표시. 실제 업로드·추출·공유 링크·알림 동작은 각 증분(S1-3 이후)이 채운다
- 완료 기준: 홈에서 모든 화면으로 이동 가능, 시드의 현재 사용자를 김지훈으로 바꾸면 화면이 그 사람 기준으로 바뀜(검증 기록), 화면별 렌더링 테스트 1개 이상, `npm run check` 통과
- 규모: M
- 이후 증분과의 관계: S1-3~S5-3은 UI-2 화면에 실제 동작을 채운다. 실제 DB(Supabase) 연결 시점은 S1-3 착수 때 정한다(ST-9 확인)

#### S1-3 기기에서 가리기와 업로드
- 읽을 PRD: F-01-R1·R2a·R3·R4·R13, E1, 9.2 S-03, AC-F01-9·14·21, 7.2의 업로드 화면 행
- 산출물: 촬영·선택 화면, 브라우저 정규화 이미지(HEIC 변환, PDF 페이지 렌더링, EXIF 회전), 가림 화면(SCR-04: 서식 템플릿 미리 선택, 주민등록번호 영역 해제 불가·위치 조정, 직접 가리기, "번호 없음" 확인), canvas 칠하기와 JPEG 재인코딩(EXIF 없음), `documents` 버킷 1개와 정책(insert는 `uploaded` 문서만, select는 `masked_at` 있을 때만), 업로드 순서(documents insert → 칠한 이미지 업로드·`document_pages` 영역 좌표 → `enqueue_mask_check`), 버킷 `allowed_mime_types`·`file_size_limit` 설정, 사용자 세션의 select 정책 없음. 페이지 이미지는 Route Handler `/api/pages/[id]/url`이 `can_view_page`를 확인한 뒤 서명 URL 전용 모듈(`lib/server/signed-url.ts`, 30초 고정)로 발급(PRD 8.5 Storage 정책, NFR-04 허용 경로 2개)
- 완료 기준: AC-F01-14·18·19·21(유형과 상관없이 가림 0개면 "번호 없음" 확인 포함), S-03 결과를 `docs/verification/S1-3.md`에 기록(실패 시 PDF는 P1로 미루는 기본값 적용)
- 규모: L
- 이월: HEIC 실제 파일 확인(이 PC에 HEIC 인코더가 없어 S-03 HEIC 샘플 보류, `docs/verification/S1-3.md`). 실제 Supabase에서 버킷 제한·Storage 정책·30초 서명 URL 확인과 클라이언트 SDK 업로드 구현(`UploadTarget` Supabase 판)은 클라우드 연결 증분에서. 템플릿 좌표 실물 보정은 S2-4. SCR-04 동의 미충족 안내는 시연 저장소에 동의 데이터가 없어 클라우드 연결 때

#### S1-4 작업 큐·워커·가림 확인
- 읽을 PRD: 9장 "예약 작업"·"작업 큐" 행, 9.2 S-01·S-02, 8.2 jobs, AC-F01-12, NFR-11
- 산출물: `/api/internal/jobs`(공유 비밀 검증), Vault의 `worker_url`·`worker_secret`(환경별, 마이그레이션 밖) 설정 스크립트, jobs insert 트리거 → pg_net 호출, 가림 확인 전 워커 파일 검사(F-01-R1 ②), pg_cron 1분 안전망, `for update skip locked` + `locked_until` 선점, 페이지 단위 가림 확인 작업(`mask_check`: sharp `extract`·`stats`로 선언 영역·템플릿 주민등록번호 영역 픽셀 확인, EXIF 거부, 통과 시 `masked_at`, 거부 시 객체 삭제·`failed`), `purge_stale_upload` 일일 작업
- 완료 기준: S-01 통과 기준(즉시 호출 2초 이하, 비밀 없는 호출 거부, 동시 호출 처리 1회), S-02 측정 기록, AC-F01-9(위장 파일 대표 5종, 버킷 제한 + 워커 검사), AC-F01-11 중 가림 확인 작업 생성 부분, AC-F01-12(칠하지 않은 이미지 직접 업로드 거부) 통과. 픽셀 확인 기준값(밝기 평균·표준편차)을 `docs/verification/S1-4.md`에 기록
- 규모: L
- 이월: S-01 실제 호출(즉시 호출 2초 이하, 1분 주기 10회 연속, 두 연결 `claim_jobs` 동시 호출 처리 1회)과 워커 Supabase 저장소(`lib/worker/supabase-backend.ts`) 실제 실행, Vault 값 설정(`supabase/vault/setup-worker-secrets.sql`), 호스팅에서의 S-02 재측정은 클라우드 연결 증분에서(사용자 결정 2026-12-14: 내 컴퓨터에서 먼저). 픽셀 기준값 실물 서식 재확인은 S2-4. 워커 연속 실패 경보(NFR-19)는 운영 증분

#### S1-5 웹 푸시 스파이크(S-07, 4단계에서 당김)
- 읽을 PRD: 9.2 S-07, Q-01, 9장 웹 푸시 행
- 산출물: 버리는 시험 코드로 VAPID 키 생성, 서비스 워커 `push` 수신, Android Chrome·데스크톱 Chrome·iOS 홈 화면 PWA 구독·수신·410 확인. 본 구현은 S4-5
- 완료 기준: 3개 환경 각 5회 수신 여부와 지연을 `docs/verification/S1-5.md`에 기록. iOS 실패 시 Q-01 기본값(앱 내 상태만) 적용을 기록
- 규모: S
- 참고: PRD 9.2 S-04(서버 OCR 검출률)는 MVP에서 수행하지 않는다(v1.8). 템플릿 미리 선택은 S1-3, 서버 확인은 S1-4
- 이월: 시험 코드(`lib/spike/`, `app/dev/push/`, `app/api/dev/push/`, `components/spike/`, `public/push-spike-sw.js`, `tests/push-spike.test.ts`, 환경 변수 `PUSH_SPIKE_SECRET`)는 S4-5에서 지운다. VAPID 키 2개는 S4-5가 그대로 이어 쓸 수 있다. S-07 결과(3개 환경 5/5 통과)는 PRD v1.21 9.2 S-07·Q-01에 반영함. S4-5에서 백그라운드(화면 끈 상태) 수신과 실기기 구독 해지 뒤 410을 다시 확인하고, 알림 권한이 차단됐을 때 허용 방법 안내를 둔다

### 2단계 — S1 처방전 정리

#### S2-1 서류 단위 추출 작업
- 읽을 PRD: F-01-R4~R13 중 추출 관련 행, 5.3.4 M-01 모델 계약, 8.4 `precheck_extraction`, 8.10 V-01~V-07·M-04, 부록 A(스키마 1.3.0), AC-F01-1~4·13·15·16·20·22, F-01-R2c ②(날짜·성별 자리 확인)
- 산출물: 모든 페이지 가림 확인 후 서류 단위 추출 작업 등록, `precheck_extraction`, LLM 구조화 출력(zod 스키마), 저장 전 주민등록번호 형식 검사(F-01-R2c ②, 검출 시 저장 안 함·페이지 숨김·경보), extraction_fields 저장, 검증 V-01~V-07, 1회 재시도(같은 extractions 행), 상태 갱신
- 완료 기준: AC-F01-1~4·13·15·16·20·22 통과(LLM은 테스트에서 고정 응답으로 대체 + 실제 호출 1회 수동 확인), 서류 1건 원가 측정 기록(NFR-18)
- 규모: L

#### S2-2 행 단위 확인과 수동 입력
- 읽을 PRD: F-01의 확인 화면 요구, F-01-R7, 8.6, 8.7, 5.3.3(DEP-1~6, M-07), 8.2 records, 7.2·7.3의 확인 화면, AC-F01-10·11, AC-F03-5
- 산출물: 필드 행 단위 확인·수정 화면, 원본(마스킹본) 페이지 이동, 수동 입력(`provider = manual`, `job_id` null), records 매핑(8.6, `other`는 보관만), 진료과 기준표 코드 상수(D-09)와 진료과 결정(M-07, "추정" 표시), 복약 중복 병합
- 완료 기준: AC-F01-10·11·AC-F03-5 통과, 8.6·8.7·DEP-3 규칙 단위 테스트
- 규모: M
- 이월: 서류 유형 바꾸기(F-01-R4, AC-F01-21)는 칸 구성이 바뀌어 담당 증분에서. 진단서 수술명 → surgery 기록은 부록 A 1.3.0에 수술명 필드가 없어 스키마 갱신 때. 진료과 기준표·별칭은 Q-26 검토 뒤 확정. save_manual_extraction의 DB 안 M-04 재계산은 실제 Supabase 연결 증분(지금은 앱 서버가 계산)

#### S2-3 진료과별 타임라인
- 읽을 PRD: F-03 절 전체, 5.3.3 DEP-5, AC-F03-1~4
- 산출물: 타임라인 화면, 진료과 2단계 필터와 미분류 필터, 미분류 기록 진료과 지정, 원본 이동, 미확인 배지
- 완료 기준: AC-F03-1~4 통과
- 규모: S

#### S2-4 평가셋 실행기
- 읽을 PRD: AC-F01-5, NFR-02, 10.3 정확도 지표 행, 5.3.1 D-11(공공 약 이름 원천 포함)·D-11b·D-12·D-12b
- 산출물: 합성 처방전 생성 스크립트(약 이름·성분·함량은 식약처 의약품 제품 허가정보 파일에서 무작위 추출, 파일 다운로드만·API 키 없음, 출처·날짜·이용허락 조건은 `eval/SOURCES.md`), 평가셋(train/test 분할 고정) 실행 스크립트, 필드 정확도·마스킹 누락 집계 리포트(합성과 실촬영 분할을 따로, 실촬영은 촬영 조건 태그별)
- 완료 기준: 1차 실행 결과를 `docs/verification/S2-4.md`에 기록(게이트 판정은 S3-3)
- 규모: S
- 이월: 실제 모델 정확도 측정(AC-F01-5)과 S2-1 실제 호출·원가(NFR-18)는 비용 때문에 사용자 결정(2026-12-15)으로 제외. 1차 실행은 무료 가짜 추출기(파이프라인 점검)로만 했다. 약 목록은 식약처 허가정보 파일 데이터가 포털에 없어 공공데이터포털의 심평원 약가마스터_의약품표준코드(공공누리 제1유형, 로그인·키 없음) 표본 300개로 생성(eval/SOURCES.md). 마스킹 표본 300개(D-12)는 S3-3

### 3단계 — S2 진료 전 요약

#### S3-0 한글 PDF 스파이크(S-06)
- 읽을 PRD: 9.2 S-06, Q-03, F-04-R4
- 산출물: react-pdf 한글 폰트 등록 샘플
- 완료 기준: 한글 글리프 실렌더링 확인. 실패 시 인쇄용 HTML 기본값으로 정하고 기록
- 규모: S
- 이월: Vercel 함수에 폰트 파일 포함 설정·Route Handler PDF 응답, 띄어쓰기 없는 긴 한글 줄바꿈(`registerHyphenationCallback`) → S3-2. PRD 9.2 S-06 결과·Q-03 상태 → PRD v1.21 반영함

#### S3-1 요약 카드 집계와 증상 메모
- 읽을 PRD: F-04 절(R1~R13, R15. R12 뒷부분·R16은 Stage 1), F-02 절, 6.3 A블록 문구, AC-F04-1·3~5·7~9·13·17, AC-F02-1~3, AC-F12-4 중 증상 메모·자가 보고
- 산출물: 결정적 집계(5블록 카드, 블록별 표시 상한), 카드 기준 시각, 미확인 기록 제외, 자가 보고·증상 메모 화면과 카드 포함 토글. 방문 진료과 초점·변경 표시·재발급은 만들지 않는다(Stage 1)
- 완료 기준: 결정성 해시 테스트, 위 AC 통과
- 규모: M
- 이월: AC-F04-3·4·5·13(공유 링크 차단·PIN 잠금·응답 헤더·오답 기록)은 S3-2 산출물(`share_links`·`resolve_share_link`·`/s/[token]`)이 있어야 해서 S3-2로. AC-F04-8 서버 거부, AC-F04-9 PDF·PUB-01, AC-F04-17 PDF 페이지 수도 S3-2(이번에는 카드 화면·집계 부분만). AC-F04-7 실제 측정은 클라우드 연결 증분. 증상 메모·자가 보고 내용 고치기·지우기 화면, 시작일 미래 날짜 DB 검사는 MVP 이후

#### S3-2 공유 링크·PDF
- 읽을 PRD: F-04-R6·R7·R7b·R9(경고 문구)·R10·R14, 8.4 `create_share_link`·`resolve_share_link`·`revoke_share_link`·`unlock_share_link`, 8.9 TR-3, AC-F04-2·12·14·15·18(앞부분)·19(앞부분)·20
- 산출물: 링크 생성(`focus_department`는 null만)·폐기(생성자·정보주체 본인·관리자)·잠금 해제(생성자만), `/s/[token]`(GET은 "카드 보기" 버튼만, POST에서 조회. PIN, 상태값 표시, 열람은 모두 `share_link`로 기록. 생성자 구분 R7a는 0b B-5), TR-3, PDF 출력, bearer 경고 문구. QR은 만들지 않는다(Stage 1)
- 완료 기준: 만료·폐기 링크 차단, PIN 오답 잠금, AC-F04-2·12·14·15·18(앞부분)·19(앞부분)·20 통과
- 규모: M
- 이월: TR-6(14세 유예)은 Stage 6에서 `create_share_link`에도 연결. TR-2(권한 철회 시 링크 폐기)는 S4-4. 실제 Supabase 함수·RLS·pg_cron 파기, Vercel 배포의 폰트 포함·PDF·`/s/` 응답 헤더(운영 빌드 Cache-Control 병합) 확인 → 클라우드 연결 증분. 공개 화면 PDF 받기·max_views 고르는 칸은 만들지 않음(필요하면 Stage 1)

#### S3-3 정확도 게이트
- 읽을 PRD: AC-F01-5, NFR-02, M-03, 12장 3주 완료 기준
- 산출물: 평가셋 60장(test 40장 이상)·마스킹 표본 300개, 실촬영 20장·식별자 영역 100개(D-11b·D-12b) 실행 결과
- 완료 기준: 게이트 판정 기록(합성 점추정 95%·실촬영 90%, 합성 300개·실촬영 100개 누락 0건). 미달 시 M-03 착수 여부(서버 OCR 도입이 먼저, 5.2)·직접 가리기 필수 확정을 보고
- 규모: S
- 이월(S2-4): 실제 모델 실행은 비용 때문에 사용자 결정으로 제외되어 있다. 사용자가 다시 정하기 전에는 정확도 게이트를 실제 모델 정확도로 판정할 수 없다(가림 누락 측정은 무료로 가능)
- 이월: 실촬영 20장(D-11b)·식별자 영역 100개(D-12b)는 사용자 인쇄·촬영 뒤 `npm run eval`·`npm run eval:mask`·`npm run gate`로 판정. 실제 모델 정확도는 사용자 결정 뒤. 직접 가리기(영역 위치 확인) 필수화는 2026-12-16 반영(아래 참고 줄, PRD v1.21). 무료 로컬 모델(Ollama)이 기본 벤더로 결정됨(PRD v1.21 Q-07). 정확도 측정은 로컬 모델로 하고 가짜 추출기는 게이트 PASS가 되지 않는다
- 참고(사용자 결정 2026-12-16): D-12b(실촬영 식별자 영역 100개) 누락 0건이 나오기 전까지 직접 가리기 확인은 필수다. 가림 화면은 쪽마다 "가린 곳이 주민번호·이름 등을 모두 덮었는지 확인했어요"를 받아야 보내기가 켜지고, `enqueue_mask_check`·시연 저장소는 `document_pages.mask_confirmed_at`이 없는 쪽을 거부한다(`20261226120000_mask_confirm.sql`). D-12b 통과 뒤 끄는 법(앱 `MASK_CONFIRM_REQUIRED`, DB `private.mask_confirm_required()`)은 `docs/verification/S3-3.md` "사용자 결정 반영(2026-12-16)". PRD 반영(F-01-R2a·R2c ③·SCR-04·NFR-02·D-12b·8.2)은 v1.21에서 함

### 4단계 — S3 가족 복약 더블체크

#### S4-1 용법 파서와 예정 시각 생성
- 읽을 PRD: F-05-R1~R4(R1a 기본 시각 포함), 8.2 medications·medication_schedules·medication_doses, AC-F05-1~8·14
- 산출물: 용법 파서(PRN 용법은 일정 없이 수동 기록만), 일정 미리보기·확인, `course_start` = 처방일과 dose 생성 시작 분리, medication_doses 생성, `extend_doses`·status 정리 예약 작업. medication_doses에는 사용자 쓰기 정책을 두지 않음(함수·예약 작업만)
- 완료 기준: AC-F05-1~8·14 통과(KST 경계 테스트 포함)
- 규모: L
- 이월: medication_logs 표·RLS·열 권한은 AC-F05-3·4·7·14 때문에 S4-1에서 만듦. 재확인 답하기(예·아니오), 복용 그만두기, 범용 TR-7 트리거, 3초 폴링(AC-F05-7 "다른 계정 5초 안"), 시연 저장소 취소 규칙(본인·30분) → S4-2. 카드 A블록 "복용 중" 판정은 `lib/meds/doses.ts` `isTakingNow`를 쓴다 → S3-1. 병합으로 용법이 바뀐 약의 일정 자동 재계산은 없음(사용자가 시각 다시 저장). 실제 `cron.timezone` 확인·cron 실행 → 클라우드 연결 증분(S-01)

#### S4-2 복약 체크·취소·동기화
- 읽을 PRD: F-05 체크 관련 행, 8.9 TR-7, NFR-12, AC-F05-9~13, AC-F04-6·10
- 산출물: 체크·취소(update), TR-7, 3초 폴링, 30일 주기 재확인·종료 재확인. Realtime·S-05는 만들지 않는다(Stage 1)
- 완료 기준: 2계정 같은 상태 5초 안 반영(폴링 5회), 놓침 표시(F-05-R6 기준), 보기 전용 사용자 체크 불가, 위 AC 통과
- 규모: M
- 이월: Supabase 저장소 구현·실제 DB 2계정 폴링과 medications 사용자 update 열 좁히기(is_prn·status 등 RPC 우회) → 클라우드 연결 증분. 오프라인 체크 비활성·"연결 후 체크"(E5) → S5-3. 병합으로 PRN 여부가 바뀐 약의 시각 규칙 자동 정리 없음. 시연 "지금 사용하는 사람" 바꾸기는 /meds에만

#### S4-3 (결번) 직접 등록 복약 → Stage 1
- 최소 MVP 조정(2026-12-11)으로 F-12를 Stage 1로 옮겼다. 증분 ID는 다시 쓰지 않는다

#### S4-4 가족 초대·권한
- 읽을 PRD: F-07 절의 R1·R2·R4·R5·R9(Stage 6·0b·Stage 1 표시 행 제외), 8.2 invitations(`kind = access`만)·consent_requests, 8.5 invitations, 8.9 TR-2, SCR-17·18, AC-F07-1·3·4·5·7·15
- 산출물: 성인 가족 초대(프리셋 2개), TR-2, 정보주체 동의 요청과 초대 수락 화면의 본인 동의(F-07-R9). invitations 테이블은 PRD 8.2 컬럼 그대로 만들되(kind enum 포함) 0a에서는 `access`만 쓴다. 보호자 관리 요청·온보딩 선택(F-07-R11·R12)은 0b B-2, 돌봄 분담 보기(F-07-R10)는 Stage 1, 관리 프로필·연결용 초대·14세 안내(TR-6, F-07-R3·R6·R8)는 Stage 6
- 완료 기준: 위 AC 통과
- 규모: S
- 이월: AC-F07-15는 0a에 관리 요청이 없어 SCR-18 형식 동의 칸을 정보주체의 가족·권한 화면(초대할 때)과 consent_requests 처리에 쓴다(검증 기록 참고). 홈 "동의 요청" 배지·업로드 거부 때 자동 요청(F-01-R10)과 Supabase 저장소·실제 DB 확인 → 클라우드 연결 증분. 초대 거절 버튼 → 0b B-2

#### S4-5 웹 푸시 알림(F-15)
- 읽을 PRD: F-15 절, 5.3.5 M-09, 8.2·8.5 push_subscriptions·notification_prefs·notification_deliveries, 9장 웹 푸시 행, 9.2 S-07(S1-5 결과), NFR-20, 6.4 EXP-4, AC-F15-1~8
- 산출물: VAPID 키 설정(Vault·서버 환경 변수), 서비스 워커 `push` 처리, 구독 등록·해지, 알림 설정 화면(SCR-21)과 홈 화면 설치 안내, `notify` 작업(매분, M-09: 복약·미복용·조용한 시간·중복 방지 키), 410 구독 삭제, 권한 철회 시 설정 비활성 트리거, 알림 템플릿(`lib/copy/ko.ts`)과 `npm run check`의 약 이름·명령형 검사
- 완료 기준: AC-F15-1~8 통과(시각은 가짜 시계로 테스트, 조용한 시간은 보호자 미복용 알림에만), 검증 기록은 `docs/verification/S4-5.md`, 실제 기기 1대 이상에서 미복용 알림 수신 확인
- 규모: M
- 이월: 실기기 미복용 알림·백그라운드 수신·실기기 410 확인은 사용자가 검증 기록의 절차로 나중에 한다(사용자 결정 2026-12-16). 화면용 Supabase 저장소(설정·구독), 실제 pg_cron·pg_net 발송 확인, 같은 endpoint를 다른 사용자가 재구독할 때의 definer 함수 → 클라우드 연결 증분. 온보딩 설치 안내 → B-4. 문구 파일 전체 EXP-1 검사 → S5-3. 삭제 요청 프로필 설정 정리·발송 기록 90일 정리 → S5-2·B-1. PRD 9.2 S-07·Q-01 결과와 9장 웹 푸시 행 "Vault" 표현 정리 → PRD v1.21 반영함

### 5단계 — 안정화·시연

#### S5-1 신고와 즉시 숨김
- 읽을 PRD: F-13 절(R2의 재가리기 부분 제외), 8.4 `report_issue`, AC-F13-1(0a 범위)·2
- 산출물: 원본 뷰어 신고 버튼, `hidden_at` 즉시 비공개(숨긴 페이지는 is_manager 포함 누구에게도 서명 URL 미발급). 재가리기는 만들지 않는다(Stage 1)
- 완료 기준: AC-F13-1(0a 범위)·2 통과
- 규모: S

#### S5-2 동의 철회·삭제 요청(P0)
- 읽을 PRD: F-11 절, 8.4 `request_deletion`, 8.12, AC-F11-1·3·5·6·8(AC-F11-9는 Stage 6)
- 산출물: 동의 상태·철회 화면, 삭제 요청 접수와 즉시 노출 중단, 계정 삭제 시 권한 회수·`ban_user` 작업, 스냅샷 파기 작업
- 완료 기준: 위 AC 통과
- 규모: M
- 이월: 물리 삭제(보존 30일 뒤 행·Storage 객체·`audit_subjects` 매핑 삭제, AC-F11-4·7)와 내보내기(AC-F11-2), `notification_deliveries` 90일 정리 → 0b B-1. 실제 Supabase에서 `ban_user` 뒤 로그인 거부 확인(Auth Admin API, 클라우드 프로젝트 필요) → 클라우드 연결 증분. 화면용 Supabase 저장소(동의·삭제 화면의 실제 모드) → 클라우드 연결 증분(지금 실제 모드는 `/consent` 철회와 `/settings` 계정 삭제 요청만). 관리 프로필의 is_manager 철회·삭제 화면 → Stage 6

#### S5-3 예외 흐름·접근성·시연
- 읽을 PRD: 4장 S1~S3·S5(E1~E5), 6.3, 6.4(EXP-1~3, AC-EXP-1), NFR 접근성 행, NFR-16(백업), NFR-23(리전)
- 산출물: E1~E5 재현 테스트, 면책 표시 점검, 금지 표현 검사 테스트(EXP-2), 접근성 점검, 시연 데이터·스크립트, 매일 `supabase db dump` 암호화 백업 스크립트와 복구 리허설(로컬에 덤프 복원), Supabase `ap-northeast-2`·Vercel `icn1` 설정 확인
- 완료 기준: S1~S3 시연 스크립트 끝까지 통과, E1~E5 테스트 통과
- 규모: M

#### S5-4 (결번) 첫 화면과 첫 서류 안내 → 0b B-4
- 최소 MVP 조정(2026-12-11)으로 0b로 옮겼다. **S5-3까지 통과하면 0a 최소 MVP 완료**

### 0b 베타 준비 — 실서류 베타 전 필수 (0a 완료 뒤 시작)

**첫 사용 배포 범위(v1.26).** 가상 처방전 한 장을 로컬에서 가리고 직접 입력한 뒤 저장·재조회하고 요약 PDF로 내보낸다. 운영 Supabase 연결과 B-2~B-5는 후속으로 둔다. 실제 서류 베타 전 B-1 데이터 관리와 접근 통제 검증은 유지한다.

#### B-0 MVP 전용 시연 모드 제거 (0b 첫 작업, 필수)
- 배경: 0a 시연 동안 로그인 화면을 건너뛰도록 시연 계정 자동 로그인과 시드 기반 시연 모드를 넣었다(사용자 결정 2026-12-11, PRD ACC-7). 실서류·실사용자가 들어오는 베타 전에는 반드시 없앤다
- 산출물: 시드 파일의 현재 사용자 진입 경로·메모리 저장소 구현·가짜 추출 모듈 삭제(저장소 인터페이스는 Supabase 구현만 남김. UI-1 파일: `seed/`, `scripts/seed.ts`, `lib/demo/`, `lib/data/memory.ts`, `lib/extraction/fake.ts`, `tests/demo-seed.test.ts`·`memory-repository.test.ts`, `lib/supabase/proxy.ts`·`app/home/page.tsx`의 "[MVP 전용]" 분기, `.gitignore`의 `.data/`, `MVP_DEMO_MODE`. UI-2 파일: `lib/demo/session.ts`, `app/demo-actions.ts`, `components/demo/`, `app/settings/page.tsx`의 "[MVP 전용]" 분기, 시연 전용 화면 페이지(`app/documents/new/`·`timeline/`·`card/`·`meds/`·`symptoms/`·`self-reports/`·`family/`·`notifications/` — 실제 구현으로 바꾸거나 삭제), `tests/screens.test.tsx`, `.env.local`의 `MVP_DEMO_MODE=1`. S1-3 파일: `lib/demo/{api,object-store,samples}.ts`, `lib/upload/demo-target.ts`, `app/api/demo/`, `app/dev/s03/`, `components/demo/s03-harness.tsx`, `scripts/{make-samples,verify-s03}.ts`와 `package.json`의 `samples`, `app/api/pages/[id]/url/route.ts`의 "[MVP 전용]" 분기, `lib/data/memory.ts`의 업로드 메서드. S1-4 파일: `lib/worker/demo-backend.ts`, `lib/demo/worker.ts`, `scripts/{purge-stale,verify-s04}.ts`와 `package.json`의 `worker:purge`·`verify:s04`, `lib/data/index.ts`의 `getDemoStoreAccess`, `app/api/internal/jobs/route.ts`의 시연 분기, `app/api/demo/uploads/[documentId]/route.ts`), `lib/auth/mvp-demo-login.ts` 삭제, `lib/supabase/proxy.ts`의 "[MVP 전용]" 블록 삭제, `tests/proxy.test.ts`의 "[MVP 전용]" describe 삭제, `.env.example`과 배포 환경의 `MVP_DEMO_*` 변수 삭제, 시연 계정 삭제
- 1차 적용: 비로그인 우회·시연 계정 자동 로그인과 시연 전용 API·개발 주소를 제거했다. 워커와 공개 링크 조회는 Supabase 경로만 사용한다. 시연 화면 소스는 기존 화면 변경을 보존하기 위해 비활성 상태로 유지했다. 실제 저장소 연결 및 남은 시연 코드 정리 뒤 완료를 판정한다.
- 2차 적용: 로그인한 홈은 Supabase 사용자 세션과 RLS로 프로필·오늘 복약·확인 대기 서류를 읽는다. 기존 계정의 본인 프로필 등록과 권한 있는 프로필 선택을 연결했다. 나머지 화면은 전환 전까지 홈에서 비활성이다. 실제 클라우드 연결 확인은 남아 있다.
- 가입 없는 실제 경로(사용자 결정): /start의 버튼으로 Supabase 익명 세션을 만들고, 기존 사용자별 RLS와 프로필·동의 흐름을 유지한다. 쿠키를 잃으면 같은 기록을 복구할 수 없음을 안내한다. 로컬 Auth 설정을 반영했다. 연결된 실제 프로젝트에서 익명 세션을 활성화하고 브라우저 2개로 데이터 격리와 세션 유지를 검증한다.
- 3차 적용: 익명 세션의 본인 동의에서 가린 JPEG만 비공개 Storage로 보내고, 추출 결과 확인·수동 입력·확정 RPC까지 연결했다. 로컬 워커를 연결한 환경에서 실제 파일 1장 검증은 남아 있다.
- 4차 적용: 실제 타임라인과 기록 상세를 연결했다. 확정 뒤 타임라인에서 진료과·기관·기간별 기록과 복약 출처를 다시 확인하고, 가림을 확인한 원본은 기존 서명 URL로 연다.
- 5차 적용: 홈에서 실제 진료 전 카드로 이동한다. 카드와 PDF는 사용자 권한으로 같은 DB 집계 함수를 사용한다. 공유 발급·폐기·PIN 잠금 해제를 기존 RPC에 연결했고, 원본·토큰 해시는 공유 목록에 표시하지 않는다. 실제 Supabase에서 발급·PDF 수신 확인은 남아 있다.
- 처음 사용하는 사람은 시작 화면과 홈에서 /guide를 열어 가상 인물의 다섯 가지 사용 단계와 건강 이력 예시를 볼 수 있다. 기존 /presentation 주소는 /guide로 연결하며 가상 데이터는 사용자 저장소에 쓰지 않는다.
- 6차 적용: 확정 처방의 실제 복약 목록·일정·체크·취소·재확인을 사용자 세션과 기존 DB 함수에 연결했다. 배포 환경에서 가족 두 계정으로 동시 체크와 푸시 수신을 확인하는 일은 남아 있다.
- 7차 적용: 증상 메모와 알레르기·과거력·수술력 입력 및 카드 포함 선택을 실제 사용자 저장소에 연결했다. 동의·편집 권한을 유지한다. 사용자 요청에 따라 이번 변경의 도구 검증을 생략했다.
- 8차 적용: 성인 가족 초대 발급·익명 세션으로 수락·편집 권한 변경 및 철회·본인 동의 요청을 실제 저장소에 연결했다. 인증 서버가 연결된 환경에서 계정 2개 교차 확인은 추후 진행한다.
- 9차 적용: 기존 알림 화면을 실제 복약·가족 미복용 설정과 기기 구독에 연결했다. 무료 브라우저 웹 푸시를 사용하며 실제 수신에는 DB 마이그레이션, VAPID 키, 예약 워커 설정이 필요하다.
- 10차 적용: 설정에서 실제 동의 이력·철회·다시 동의, 내 기록 삭제 요청과 진행 상태, 계정 삭제 접수 안내로 이동한다. 설정과 개인정보 화면의 시연 분기를 제거했다. 실제 데이터의 완전 삭제는 B-1 범위다.
- 11차 적용: 저장소 환경 변수가 없는 배포에서도 첫 화면과 사용 안내를 연다. 보호 화면과 공유 주소는 토큰과 쿼리를 전달하지 않고 시작 화면으로 이동한다. 시작 화면은 저장 준비 상태를 안내한다. 로컬 전체 점검(테스트 1,317개)과 운영 빌드가 통과했다. 실제 기록 저장은 운영 DB와 가림 검사 워커 연결 후 확인한다.
- 12차 적용: 처방전 확인에서 기존 심평원 약가마스터 300개 표본으로 약 이름 후보와 제품 함량을 표시한다. 사용자 선택은 약 이름 수정으로 반영하며, 약별 확인과 최종 저장을 거친다. 후보 검색은 브라우저에서 실행하며 외부 API를 호출하지 않는다.
- 13차 적용: 처방전 직접 입력에도 같은 약 이름 후보를 연결했다. 선택한 값은 해당 약 이름 칸만 채우고 기존 확인 절차를 거친다. 가린 원문은 권한을 검사하는 기존 뷰어에서 연다.
- 14차 적용: `npm run dev:local`은 `http://127.0.0.1:3210/local`에서 처방전 1페이지의 가림·직접 입력·확정을 제공한다. 기존 서버와 별도 포트를 쓰며 로그인과 클라우드 연결이 필요 없다. 확인한 JPEG와 기록은 이 PC의 `.data/local-prescriptions/`에 저장한다. 가족에게는 확정한 기록의 요약 PDF를 내려받아 전달한다.
- 로컬 확인: 가상 처방전 `syn-060` 한 장으로 미확인·미가림 거부, 가린 이미지 저장, 직접 입력·확정, 타임라인 재조회와 원본 이미지가 들어 있지 않은 1쪽 PDF 생성을 확인했다.
- 15차 마무리: 로컬 출시 범위를 가림·직접 입력·확정·조회·가족용 PDF로 고정했다. 확정 목록에 복용량·횟수·일수·용법을 표시하고, 입력 수정으로 돌아올 때 초안을 유지한다. 로컬 실행의 가족·알림·공유 주소는 로컬 기록으로 돌린다. AI 자동 추출·클라우드·알림은 후속이다.
- 마무리 확인(2026-12-17): 전체 점검과 테스트 1,320개 통과. 실행 중 로컬 목록의 확정 처방·복용량·PDF 버튼을 확인했다. 가족·알림 주소는 로컬 목록으로 이동한다. 실제 서류의 가림 정확도와 장기 보관·개인 인증은 후속이다.
- 16차 적용: 로컬 입력 화면에 AI 읽기 버튼을 추가했다. 기존 루프백 전용 Ollama 추출기와 필드 검증을 재사용하며 모델 기본값은 설치된 `qwen3.5:4b`다. 동시 추출은 1개로 제한한다. 추론 중 변경·확정한 기록은 덮어쓰지 않는다. 실패 시 직접 입력하며 결과는 확인 대기로 저장한다.
- 실제 로컬 AI 확인(2026-12-17): `syn-002` 가상 처방전 한 장을 가림 검사 후 Ollama로 추출(558초)했다. 약 이름·1회량·횟수·일수·용법은 원문과 일치했고, 누락된 처방일만 원문의 2026-07-22로 보완했다. 기존 확인 API로 확정·저장하고 로컬 목록 재조회를 확인했다. 이미지·결과 기록은 `.data/`에만 보관한다.
- 17차 적용: 로컬 기록 목록에 병원·약 이름 검색과 처방일 시작·끝 필터를 추가했다. 빈 결과와 잘못된 날짜를 안내하며 전체 보기로 되돌린다.
- 18차 적용: 확정한 기록의 가족용 요약 PDF를 새 탭에서 미리 볼 수 있다. 기존 PDF 생성·가림 이미지 제외·확정 여부 검사를 그대로 사용한다.
- 19차 적용: 확인 대기 기록은 위에 표시하고 확정한 기록은 최근 처방일 순으로 정렬한다. 같은 처방일이면 최근 등록한 기록이 먼저다.
- 현재 마무리 범위: 로컬에서 가상 처방전의 가림·직접 입력·실제 AI 추출·수정 확인·저장·검색·재조회·가족용 PDF를 제공한다. 개인 인증·암호화 백업·삭제 관리와 실촬영 정확도는 실제 건강정보 베타 전 후속으로 진행한다. AI 추론은 기존 558초 확인 결과를 사용하며 반복 실행하지 않는다.
- 최종 점검(2026-12-17): 환경 검사·린트·타입 검사·테스트 1,322개와 운영 빌드 통과. 실제 저장한 두 기록의 최근 처방일 정렬을 확인했다. 생성 이미지·개인 기록·PDF는 Git 추적에서 제외한다.
- 완료 기준: 저장소에서 `MVP_DEMO`·"MVP 전용" 검색 0건, 세션 없는 /home 접근 시 가입 없이 시작하는 /start 이동 테스트 통과
- B-0 선행 반영(2026-12-16): TR-5·추출 시작·사전 검사에서 로컬 Ollama의 국외 이전 동의 예외를 적용했다. 민감정보 동의와 페이지 가림은 계속 확인한다. 실제 워커는 무료 Ollama 루프백 설정만 읽으며, 설정이 없으면 직접 입력으로 안내한다. 실제 연결·배포 검증(Q-48)은 클라우드 연결 시 진행한다. 시연 모드 전체 제거는 진행 중이다.
- 규모: S

#### B-1 내보내기와 물리 삭제
- 읽을 PRD: F-11 나머지, 8.12, NFR-19, AC-F11-2·4·7
- 산출물: PDF 내보내기, KST 03:00 물리 삭제 작업
- 완료 기준: AC-F11-2(PDF)·4·7 통과
- 규모: M

#### B-2 보호자 관리 요청과 온보딩 선택
- 읽을 PRD: F-07-R11·R12, 8.2 invitations(`kind = request`, check 제약), 8.4 `accept_care_request`·`reject_care_request`, 8.5 invitations, SCR-01·18, AC-F07-11~14
- 산출물: 관리 요청 생성(호칭·프리셋만), 요청 링크 화면에서 이메일 가입 후 같은 요청으로 돌아오기, 승인(프리셋 낮추기만)·거절, `accept_care_request`·`reject_care_request`, 온보딩 본인·보호자 선택(저장 없음)
- 완료 기준: AC-F07-11~14 통과(3계정 교차 포함)
- 규모: M

#### B-3 카카오 로그인(가입 없는 첫 사용 범위에서 제외, B-2 다음)
- 읽을 PRD: ACC-6, 9장 인증 행, F-07-R11, Q-01, NFR-23
- 산출물: Supabase Kakao 제공자 설정(이메일 없는 사용자 허용, account_email 미요청), 로그인·가입 화면의 카카오 버튼, 관리 요청 링크에서 카카오로 가입 후 같은 요청으로 돌아오기, 카카오톡 인앱 브라우저 처리(기존 사용자 `prompt=none` 자동 로그인, 승인 후 "Safari로 열어 홈 화면에 추가" 단계, `openExternal`·`intent://` 시도와 실패 시 그림 안내)
- 시작 전: Kakao Developers 앱 등록은 외부 계정 로그인이므로 사용자 확인을 받는다(ST-9)
- 완료 기준: 이메일 없는 카카오 계정으로 관리 요청 승인까지 수동 확인 기록(AC-F07-11 흐름), iOS·Android 실기기 각 1대에서 인앱 브라우저 → 외부 브라우저 → 홈 화면 설치 → 웹 푸시 수신 확인 기록, 이메일 로그인 회귀 없음, 카카오 키가 `NEXT_PUBLIC_`에 없음(ACC-4)
- 규모: S

#### B-4 첫 화면과 첫 서류 안내
- 읽을 PRD: GO-6, F-01-R15, 7.2 SCR-02, 6.2 동의 시점, AC-F01-17
- 산출물: 홈의 "서류 찍기" 주 동작(하단 고정)과 빈 상태, 첫 서류 단계 표시(찍기·가리기·확인), 그 자리 동의, 정리 중 대기 화면, 확정 후 다음 행동 3개
- 완료 기준: AC-F01-17 시연 기록 1회(`docs/verification/B-4.md`, 가입부터 확정까지 걸린 시간, 직접 가리기 경로 5분 이하)
- 규모: S

#### B-5 생성자 열람 구분
- 읽을 PRD: F-04-R7a, 10.1 WDP, AC-F04-11
- 산출물: `resolve_share_link` 안에서 `auth.uid()`로 생성자·접근 권한자 열람을 `actor_kind = user`로 기록
- 완료 기준: AC-F04-11 통과
- 규모: S

---

## 4. 사용량 기록

규모 기준(추정, S1-0 뒤 재조정): **S** 짧은 세션(예상 토큰 ~1M 이하), **M** 보통(~1~3M), **L** 큼(~3~5M, 넘으면 0절 4번대로 나눈다). 토큰은 세션 끝의 `/cost`(또는 `/usage`) 값을 적는다. 캐시 읽기를 포함한 합계와 비용을 함께 적는다.

| 증분 | 예상 | 실제 토큰 | 실제 비용 | 세션 수 | 메모 |
|------|------|----------|----------|--------|------|
| S1-0 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | Ralph 1회. Docker 없음: 실제 로그인은 docs/verification/S1-0.md 수동 절차로 남김. CLI 3.5는 config.jsonc 생성(PRD ACC-1은 config.toml) |
| S1-1 | M | | | | PGlite+pgTAP, Docker 없음 |
| S1-2 | M | | | | PGlite+pgTAP. consent_type enum 9종은 S1-1에 이미 있어 그대로 씀. 워커 전용 열은 열 권한으로 막음(TR-7 전까지) |
| UI-1 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. 재작업 없음. 시연 모드 스위치 `MVP_DEMO_MODE=1`, `npm run seed`(tsx). shadcn CLI가 넣은 Geist 글꼴 제거. 검증 기록 docs/verification/UI-1.md |
| UI-2 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. 실제 동작은 체크·취소·증상 메모·프로필 전환(쿠키), 서류 흐름은 가짜 결과로 확인 화면까지(저장 안 함). 시드에 자가 보고 추가. 확인 중 프로필 표시 "김영수(딸)"→"김영수(가족)" 수정. 검증 기록 docs/verification/UI-2.md |
| S1-3 | L | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. 저장은 내 컴퓨터 폴더(시연), 버킷·정책·함수는 마이그레이션+PGlite. S-03 PDF·회전 통과, HEIC 샘플 보류(인코더 없음). 헤드리스 Chrome(개발자 도구 프로토콜)으로 화면·AC-F01-18 확인. 새 패키지 heic-to·pdfjs-dist·sharp(dev). 검증 기록 docs/verification/S1-3.md |
| S1-4 | L | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. 워커는 내 컴퓨터(시연: 보내기 응답 뒤 바로 실행), pg_net·pg_cron·Vault는 마이그레이션+PGlite 흉내로 확인하고 실제 S-01은 클라우드 연결 증분으로 이월. 픽셀 기준 평균 ≤ 24·표준편차 ≤ 12. sharp stats()가 extract를 반영하지 않아 픽셀 직접 계산. sharp를 dependencies로 옮김. 검증 기록 docs/verification/S1-4.md |
| S1-5 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. 데스크톱 Chrome·Android Chrome·iOS 홈 화면 PWA 각 5/5, 1분 이내(앱 켠 채 수신, 사용자 결정으로 통과. 백그라운드·실기기 410은 S4-5). Vercel 배포 + 숨은 화면 /dev/push(시험 비밀번호), 10초 뒤부터 10초 간격 5회(Vercel 60초 제한 안), 지연은 서비스 워커가 Cache에 기록. 새 패키지 web-push 4.0.0·@types/web-push(dev). 검증 기록 docs/verification/S1-5.md |
| S2-1 | L | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(실제 호출 1회·원가 측정은 사용자 키 준비 뒤 `npm run verify:s21`로 기록). 벤더 Anthropic·모델 claude-sonnet-5-5(최종 확정은 S2-4 평가). 새 패키지 @anthropic-ai/sdk 1.21.0. 키 없으면 시연은 가짜 추출, 실제는 작업 실패 후 수동 입력. 서버 쪽 대체 모델(fallbacks) 안 켬(NFR-17). 코드 검토 1회 반영. 검증 기록 docs/verification/S2-1.md |
| S2-2 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료. records·medications 표·RLS·TR-5(medications)와 confirm_document(계획 적용·소속 재검사·감사). 매핑(8.6)·M-07·병합(8.7)은 순수 함수로 서버가 재계산. 진료과 기준표는 검토 전 초안(Q-26). 원본 보기는 오버레이+pinch-zoom(라이브러리 없음). 새 패키지 없음. 유형 바꾸기(AC-F01-21)·진단서 수술명은 이월. 검증 기록 docs/verification/S2-2.md |
| S2-3 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). /timeline 진료과 2단계·미분류·기관·기간 필터(GET 매개변수, 순수 함수), 미확인 배지(미확인 기록·확인 대기 서류), 미분류 진료과 지정 set_record_department(감사), 원본은 S2-2 오버레이 공통 부품+30초 URL 경로. AC-F03-4 로컬 PGlite·RLS·렌더링 p95 84~124ms(실측은 클라우드 증분). 새 패키지 없음. 시연 데이터 보려면 npm run seed. 검증 기록 docs/verification/S2-3.md |
| S2-4 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(가짜 추출기로 1차 실행). 사용자 결정(2026-12-15)으로 비용 발생 단계 모두 제외: 실제 모델 평가·S2-1 실제 호출 안 함, `--provider anthropic`은 `--confirm-paid` 없이는 거부. `npm run eval:gen`(시드 20261215, 60장 test 40·train 20)·`npm run eval`. 식약처 원본은 직접 주소 미확인 → 손수 만든 예시 30줄. 새 패키지 없음. 검증 기록 docs/verification/S2-4.md |
| S3-0 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). S-06 통과: react-pdf `renderToBuffer` + Pretendard 1.3.9 정적 TTF(OFL 1.1, 보통·굵게, `assets/fonts/pretendard`)로 한글 음절 11,172자 글리프·PDF 임베드·글자 추출·pdf.js 래스터화 확인, 인쇄용 HTML 대안 안 씀. `npm run spike:pdf`(`.data/pdf-spike`). 새 패키지 @react-pdf/renderer 4.9.2. Vercel 폰트 포함·줄바꿈은 S3-2로 이월. 검증 기록 docs/verification/S3-0.md |
| S3-1 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). self_reports·symptoms 표·RLS·TR-5, 카드 집계는 DB `private.card_blocks`(S3-2 스냅샷용)와 앱 `lib/card/aggregate.ts` 두 곳 + 대조 테스트(as_of 5시점 해시 일치). 카드 스키마 1.0.0, 블록 a·확인 필요 약·b~e, 상한 B·C·D 10·E 5. 증상 메모 부위 목록+자유 입력·1,000자·토글, 자가 보고 입력·토글. AC-F04-3·4·5·13은 공유 링크가 필요해 S3-2로. AC-F04-7 시연 30회 중앙값 4ms. 새 패키지 없음. 시연 데이터 보려면 npm run seed. 검증 기록 docs/verification/S3-1.md |
| S3-2 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). share_links·RLS(select만, 비밀 열 권한 없음)·TR-3·create/resolve/revoke/unlock_share_link·purge_snapshot(pg_cron `15 15 * * *`, 만료·폐기 6일 뒤). 토큰은 SHA-256 해시만 저장, PIN은 소금+해시, 5회 잠금. `/s/[token]` GET은 버튼만·POST(서버 동작)에서 조회, proxy가 헤더 3종. 상태값에 `not_found` 추가, 스냅샷에 머리글용 이름·나이. PDF `/card/pdf`(AC-F04-17 1쪽), 한글 줄바꿈 콜백·Vercel 폰트 추적, S3-0 스파이크 파일 정리, 카드 A블록은 `isTakingNow`. 새 패키지 없음. 검증 기록 docs/verification/S3-2.md |
| S3-3 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행, 비용 없음). `npm run eval:mask` 합성 마스킹 표본 300개(60장 × EXIF 방향·배율·칸 안 위치 변형 5개, 정답 bbox는 픽셀 차이) 누락 0·워커 거부 0. `npm run gate` 기준별 PASS/FAIL/NOT_MEASURED, 가짜 추출기 정확도는 NOT_MEASURED. 판정: 합성 마스킹 PASS, 정확도 2개·실촬영 마스킹 NOT_MEASURED → 종합 NOT_MEASURED. 권고: M-03 미착수, D-12b 누락 0 확인 전까지 직접 가리기(영역 위치 확인) 필수. 실촬영 빈 구조 `eval/photo/masking/`. 새 패키지 없음. 검증 기록 docs/verification/S3-3.md |
| S4-1 | L | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행, 사용량 한도로 한 번 끊긴 뒤 이어서). M-06 용법 파서·dose 계획은 순수 함수(`lib/meds`), DB는 `set_medication_schedule`(PRN 여부는 서버가 파서로 재계산)·`extend_doses`·status unknown 정리(pg_cron `5 15 * * *` 2개, jobs 행 없음). 시각 바꾸기도 같은 함수(체크 없는 미래 dose만 다시 만듦). AC-F05-3·4·7·14 때문에 medication_logs 표·RLS·열 권한을 당겨 만듦(TR-7 트리거·폴링은 S4-2). 시드에 미리보기 전 약 2개(1일 3회·통증 시). 새 패키지 없음. 검증 기록 docs/verification/S4-1.md |
| S4-2 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). 3초 폴링(router.refresh, 화면 보일 때만), 놓침은 조회 때 계산, 체크는 예정 2시간 전부터·active 약만, 취소는 본인 30분·canceled_at = now()(TR-7). 범용 TR-7 트리거 1개(invoker) 5개 표. answer_medication_recheck·stop_medication(미래 dose 정리, 감사). S4-1 검토 6건 반영(schedules 직접 쓰기 회수, 취소만 된 미래 dose 삭제, PRN은 확정 때 저장·불일치 거부, extend_doses 약별 예외+ops_alerts). 시연 두 계정은 /meds "지금 사용하는 사람"(쿠키, 로그인 아님), 실제 브라우저 2개 5회 최대 1.99초. 새 패키지 없음. 시연 데이터 보려면 npm run seed. 검증 기록 docs/verification/S4-2.md |
| S4-3 | — | | | | 결번: 최소 MVP 조정으로 F-12 Stage 1(2026-12-11) |
| S4-4 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행, 한 번 끊긴 뒤 이어서). v1.12: 관리 프로필 Stage 6, L→M. 최소 MVP 조정: 관리 요청 0b B-2·돌봄 분담 Stage 1, M→S. invitations(kind enum, 0a는 access만, 토큰 해시·72시간·1회)·consent_requests·RLS, create/get/accept_invitation·resolve_consent_request, TR-2 트리거(링크 폐기·감사), S3-2 이월(편집 잃은 생성자 링크 조회·해제 차단), S4-2 검토(편집 잃은 사람의 체크 취소 차단). `/family` 초대·프리셋·거두기·동의, `/invite/[token]` 수락(시연 사용자 바꾸기, 시드에 박수진 추가). card-parity 준비 시간 제한 120초. 새 패키지 없음. 검증 기록 docs/verification/S4-4.md |
| S4-5 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행, 실기기 미복용 알림 수신은 사용자 결정으로 뒤로 미룸: 절차는 검증 기록). push_subscriptions·notification_prefs·notification_deliveries·RLS, 권한 철회 트리거(profile_access update·delete → enabled false), job_kind notify + pg_cron 매분 `enqueue_notify`, 워커 함수 3개(service_role). M-09 시각 판정은 앱 순수 함수(`lib/notify/rules.ts`), 발송은 워커 notify 작업(선점 뒤 발송, 실패 1회 재시도, 410·404 구독 삭제). VAPID는 서버 환경 변수만(Vault 불필요). SCR-21 실제 동작·설치·차단 안내, `public/sw.js`, 시연 전용 판정 버튼. S1-5 스파이크 파일 삭제. 템플릿 검사(AC-F15-3)·`lib/copy/banned-phrases.ts`. 헤드리스 Chrome으로 구독·FCM 발송 확인. 새 패키지 없음. 검증 기록 docs/verification/S4-5.md |
| S5-1 | S | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행, 한 번 끊긴 뒤 이어서). issue_reports(값 열 없음)·RLS(select만)·`report_issue`(viewable이면 보기 전용도, masking_miss면 같은 트랜잭션 hidden_at, 감사·ops_alerts 1건). 숨긴 페이지는 기존 can_view_page가 본인·is_manager 포함 누구에게도 안 줌. 신고 버튼은 SCR-07 원본 창 안(준비 중 버튼 제거), SCR-04 버튼은 이월. card-parity 준비 시간 한도 120초. 새 패키지 없음. 검증 기록 docs/verification/S5-1.md |
| S5-2 | M | (/cost 값 기입) | (/cost 값 기입) | 1 | 완료(추천안으로 진행). 동의 철회는 기존 정책 + `consent_withdrawn` 트리거(감사, sensitive면 링크 폐기·초대 삭제), `can_view_page`에 sensitive 조건. `request_deletion`(profile·account, 멱등)·`my_deletion_requests`(30일 뒤 예정일), 계정 삭제는 권한 revoke·링크 폐기·구독 삭제·`ban_user` 작업. `jobs.user_id` 추가(ban_user 전용). 워커가 Auth Admin API로 차단. `purge_snapshot`이 삭제 요청 프로필도 파기. 시연 `/settings/consents`·`/settings/deletion`, 실제 `/consent` 철회·`/settings` 계정 삭제. 시드에 시연 사용자 동의 3종. 시연 TR-5는 철회 기록이 있을 때만 막음. 새 패키지 없음. 검증 기록 docs/verification/S5-2.md |
| S5-3 | M | 확인 불가 | 확인 불가 | 2 | 로컬 검증 완료. S1~S3·E1~E5, 접근성 수동 10항목, 암호화 복구, 1,299개 테스트 통과. 클라우드 리전·운영 백업 미확인. docs/verification/S5-3.md |
| S5-4 | — | | | | 결번: 0b B-4로 이동(2026-12-11) |
| B-1 | M | | | | 0b |
| B-2 | M | | | | 0b: 보호자 관리 요청(S4-4에서 분리, 2026-12-11). 이전 B-2 체험 서류는 Stage 1 |
| B-3 | S | | | | 0b: 베타 전 필수(v1.17) |
| B-4 | S | | | | 0b: 이전 S5-4 |
| B-5 | S | | | | 0b: 생성자 열람 구분(S3-2에서 분리) |

### 재추정 기록

| 시점 | 근거(실측) | 조정 내용 |
|------|-----------|----------|
| 2026-12-11 최소 MVP 조정 | PRD P4 재적용(PM 결정) | 0a 최소 MVP 21개 증분(S1-0~S5-3, S4-3·S5-4 결번), 0b 베타 준비 5개(B-1~B-5). S4-4 M→S, S3-1·S3-2·S3-3·S5-1은 범위 축소(규모 표기 유지) |
| 2026-12-11 화면 먼저(v1.20) | PM 결정: 화면을 보며 개발, DB 없이 가짜 데이터로 시작 | UI-1·UI-2(각 M)를 S1-2와 S1-3 사이에 추가. B-0 범위에 시연 모드 전체 제거를 더함 |
| 2026-12-11 Docker 대안 | Docker Desktop 설치 2회 실패(Windows 기능 DISM 0xc1900401) | Docker를 쓰지 않는다. S1-1·S1-2 DB 테스트는 PGlite + pgTAP(auth 스텁)로 한다. S1-1 산출물에 `npm run test:db`(빈 PGlite에 마이그레이션 적용 → pgTAP 실행)를 더한다. Storage·pg_net·pg_cron·Vault·실제 Auth는 S1-3·S1-4에서 Supabase 프로젝트로 확인(생성 전 사용자 확인). `db:start`·`db:reset` 스크립트는 S1-1에서 정리 |
| S1-0 완료 후 | 세션 1개로 완료 기준 통과, 재작업 없음(토큰 실측은 /cost 기입 대기) | 규모 유지. 단 S1-1부터 `supabase db reset`·pgTAP에 Docker가 필요한데 현재 PC에 없다 → S1-1 착수 전 Docker Desktop 설치 필요(설치 여부는 사용자 확인) |
