# UI-1 검증 기록 — 시연 모드 기반

- 일자: 2026-12-11 (KST)
- 기준: MVP-SPEC UI-1, PRD v1.20 ACC-7·12장 "화면 먼저 개발과 시연 모드"
- 환경: Windows 11, Node 26.14.0, Next.js 16.5.1(Turbopack dev)

## 시연 모드 켜는 법

```bash
npm run seed                       # seed/demo.json 검사 → .data/demo-store.json 생성
# .env.local에 MVP_DEMO_MODE=1 을 넣거나, 실행할 때 환경 변수로 준다
MVP_DEMO_MODE=1 npm run dev        # http://localhost:3000 → 로그인 없이 /home
```

시연 데이터를 바꾸려면 `seed/demo.json`을 고치고 `npm run seed`를 다시 실행한 뒤 새로고침한다(서버 재시작 불필요). 앱에서 바꾼 체크·메모는 seed를 다시 실행하면 seed 내용으로 돌아간다.

## 완료 기준별 결과

| 완료 기준 | 결과 | 증거 |
|----------|------|------|
| 시드 파일을 고치고 명령 1번 → 앱에 반영 | 통과 | 아래 "앱 반영 확인" |
| 잘못된 시드는 이유와 함께 거부 | 통과 | `tests/demo-seed.test.ts`(9개), 아래 실행 출력 |
| 보기 전용 사용자의 쓰기 거부(메모리 구현) | 통과 | `tests/memory-repository.test.ts` "보기 전용 사용자는 체크·증상 메모를 쓸 수 없다(forbidden)" |
| 가짜 추출 결과가 부록 A 스키마 검증 통과 | 통과 | `tests/fake-extraction.test.ts`(5개 유형 모두 1.3.0 스키마 통과, 검증 실패용 필드가 V-01~V-05에 실제로 걸림) |
| 대비 검사 통과 | 통과 | `tests/theme-contrast.test.ts`: 글자/배경 15쌍 4.5:1 이상, 테두리·입력·초점 3:1 이상, 루트 18px, 버튼 모든 크기 48px 이상 |
| `npm run check` 통과 | 통과 | check:env → lint → typecheck → test, 8개 파일 220개 테스트 통과 |

## 앱 반영 확인 (2026-12-11, `MVP_DEMO_MODE=1 next dev -p 3123`)

1. `/login` 요청 → 307 `/home`(로그인 화면 없음).
2. `/home` → "김지은님", 프로필 버튼 "김지은(나)", "김영수(딸)". 김영수 프로필에서 "보기+편집", 오늘 08:00 암로디핀 "체크함(김지훈, 08:00)", 메트포르민 등 "아직 체크 전", 확정 기록 "내과 처방"·"정형외과 처방", 증상 메모 2건.
3. 서버를 켠 채 `seed/demo.json`에서 `current_user`를 `jihun`으로, 김영수 이름을 "김영수수정"으로 바꾸고 `npm run seed` → `/home` 새로 요청 시 "김지훈님", "김지훈(나)", "김영수수정(아들)". 서버 재시작 없이 반영.
4. preset을 `admin`으로 바꾸고 `npm run seed` → 종료 코드 1, 출력:
   ```
   seed 실패: seed/demo.json에 고칠 곳이 2개 있습니다.
     - family[0].preset: preset은 view(보기) 또는 view_edit(보기+편집)
     - family[1].preset: preset은 view(보기) 또는 view_edit(보기+편집)
   ```
5. seed 파일을 원래대로 되돌리고 다시 `npm run seed`.

## 참고·이월

- 시드의 약 이름은 흔히 쓰는 성분명 기반 가상 처방이다. D-11의 공공 허가정보 파일 추출(`eval/SOURCES.md`)은 평가셋 증분(S2-4)에서 하며, 그때 시드 약 이름도 그 목록에서 다시 고를 수 있다.
- shadcn/ui CLI(4.24.1)가 `cn` 패키지(shadcn-ui/cn 저장소의 clsx+tailwind-merge 대체)와 Geist 글꼴(next/font/google)을 넣었다. Geist는 한글을 지원하지 않고 빌드 때 외부 글꼴을 내려받으므로 지우고 기기 한글 글꼴만 쓴다.
- 확인 중 이미 돌던 dev 서버(포트 3000, 시연 모드 꺼짐)는 사용자 허락을 받고 종료했다. 확인 뒤 다시 띄우지 않았다.
