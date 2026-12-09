# 기술 조사 노트 (tech-notes) - 건강비서 PHR 웹앱

조사일: 2026-12-09 / 조사 방법: Context7 (resolve-library-id, query-docs)만 사용. 문서에 없는 내용은 "context7 미확인"으로 표기했다.

**공통 주의**
- Context7이 반환한 문서는 대부분 "latest/canary 브랜치" 기준이다. 정확한 npm 패키지 버전 번호는 대부분 문서에 노출되지 않았다. 확정이 필요하면 `npm view <pkg> version`으로 별도 확인해야 한다.
- 문서 예시 모델명(예: `claude-sonnet-5-5`, OpenAI `gpt-6.2-astra`)은 문서 예제에 적힌 값을 그대로 옮긴 것이다. 실제 사용 모델은 별도 확인이 필요하다.

---

## 1. Next.js (App Router)

| 항목 | 내용 |
|---|---|
| 확인 버전 | 정확한 최신 버전 번호는 context7 미확인. Supabase 문서에 "Next.js가 버전 16에서 middleware.ts를 proxy.ts로 이름 변경"이라고 명시되어 있고, Next.js 문서(`upgrading/version-16.mdx`)도 `middleware` 이름 export를 deprecated로 설명한다. 문서 기준 최신 메이저는 16 이상. |
| Context7 라이브러리 ID | `/vercel/next.js` (보조: `/websites/nextjs`) |
| 구현 방식 | **Route Handler**: `app/**/route.ts`에 `export async function GET(request: Request) {}`. **Server Actions**: 파일 상단 `'use server'`, `<Form action={serverAction}>`(`next/form`). **PWA 매니페스트**: `app/manifest.ts`에서 `export default function manifest(): MetadataRoute.Manifest { return { name, short_name, start_url:'/', display:'standalone', background_color, theme_color, icons:[192x192, 512x512 png] } }`. **웹 푸시**: 공식 PWA 가이드가 서비스워커(`push`, `notificationclick` 리스너, `showNotification`), 클라이언트 `registration.pushManager.subscribe({userVisibleOnly:true, applicationServerKey})`, 서버 액션에서 `web-push`(`setVapidDetails`/`sendNotification`) 사용, VAPID 키는 `web-push generate-vapid-keys`로 생성하는 흐름을 제시. **인증/프록시**: `proxy.ts`(Next 16 이전은 `middleware.ts`)에서 `export function proxy(request)`, `config.matcher`로 경로 지정. 프로젝트당 proxy 파일은 1개만 허용. |
| 제약·주의사항 | (a) 가이드의 구독 저장은 모듈 변수 예제일 뿐이며 문서가 "운영에서는 DB에 저장하라"고 명시. (b) 홈 화면 설치 조건은 문서상 "유효한 web app manifest + HTTPS". `beforeinstallprompt` 커스텀 버튼은 크로스 브라우저 비호환(Safari iOS 미동작). iOS에서는 공유 → "홈 화면에 추가" 안내 문구를 직접 띄우는 예제(`InstallPrompt`, `display-mode: standalone` 감지) 제공. (c) Server Action은 함수 안에서 직접 인증/인가를 검사한 뒤 변경해야 함. 토큰을 함수 인자로 받지 말고 쿠키/헤더에서 읽으라고 권고. |
| 출처 | https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/progressive-web-apps.mdx , https://github.com/vercel/next.js/blob/canary/docs/01-app/01-getting-started/15-route-handlers.mdx , https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/backend-for-frontend.mdx , https://github.com/vercel/next.js/blob/canary/docs/01-app/03-api-reference/01-directives/use-server.mdx , https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/upgrading/version-16.mdx |

## 2. TypeScript

| 항목 | 내용 |
|---|---|
| 확인 버전 | Context7 결과에서 확인되는 것은 `v5.9.3` 태그 README. 그보다 최신 존재 여부는 context7 미확인. |
| Context7 라이브러리 ID | `/microsoft/typescript` |
| 구현 방식 | `npm install -D typescript` |
| 제약·주의사항 | 최신 버전은 `npm view typescript version`으로 확인. |
| 출처 | https://github.com/microsoft/typescript/blob/v5.9.3/README.md |

## 3. Tailwind CSS

| 항목 | 내용 |
|---|---|
| 확인 버전 | v4.x 계열(v4 CSS-first 문서 확인). 정확한 마이너는 context7 미확인. |
| Context7 라이브러리 ID | `/tailwindlabs/tailwindcss.com` |
| 구현 방식 | 설치: `npm i tailwindcss @tailwindcss/postcss`. `postcss.config` `plugins: ["@tailwindcss/postcss"]`. CSS 진입점 `@import "tailwindcss";`. 테마는 CSS `@theme { ... }`. |
| 제약·주의사항 | v4에서 PostCSS 플러그인이 `@tailwindcss/postcss`로 분리. `postcss-import`, `autoprefixer` 불필요. Next.js 전용 설치 페이지는 context7 미확인. |
| 출처 | https://github.com/tailwindlabs/tailwindcss.com/blob/main/src/blog/tailwindcss-v4/index.mdx , https://github.com/tailwindlabs/tailwindcss.com/blob/main/src/docs/upgrade-guide.mdx |

## 4. Supabase (Auth SSR / RLS / Storage)

| 항목 | 내용 |
|---|---|
| 확인 버전 | `@supabase/ssr`, `@supabase/supabase-js` 버전 번호 context7 미확인. |
| Context7 라이브러리 ID | `/supabase/ssr`, `/websites/supabase` |
| 구현 방식 (Auth) | 브라우저용 `createBrowserClient`, 서버용 `createServerClient`(Server Components/Server Actions/Route Handlers). 서버 클라이언트 `cookies: { getAll(), setAll(cookiesToSet) }` (`cookies()`는 `await`). 키 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Server Component는 쿠키를 쓸 수 없으므로 `proxy.ts`에서 토큰 갱신. |
| 구현 방식 (RLS) | `create policy "..." on t to authenticated using ( (select auth.uid()) = user_id );`. `auth.uid()`를 `(select auth.uid())`로 감싸면 initPlan으로 문장당 1회 평가·캐시. 다른 테이블 조회가 필요한 정책은 `security definer` 헬퍼 함수(`set search_path = ''`) 후 `using ( (select private.fn()) )`. |
| 구현 방식 (Storage) | `supabase.storage.from('bucket').createSignedUrl(path, 3600)` (`expiresIn` 초 단위, `data.signedUrl`). `storage.objects` RLS, 헬퍼 `storage.foldername(name)`은 경로 폴더 배열 반환. 사용자별 폴더 격리 식 `[1] = (select auth.uid())::text`는 helper 예시를 응용한 것(정확한 예시는 context7 미확인). |
| 제약·주의사항 | (a) 서버 측 신원 검증은 `getClaims()` 권장, 최신 사용자 레코드는 `getUser()`, `getSession()`의 user는 인가에 신뢰 금지. (b) proxy 예제는 `createServerClient`와 `auth.getUser()` 사이에 다른 코드 금지, `supabaseResponse` 그대로 반환. (c) `security definer`는 `search_path = ''` 및 스키마 한정 이름, 가능하면 `security invoker` 선호. (d) `createSignedUrl`은 `objects` select 권한 필요. (e) `setAll` 필수, 구형 `get/set/remove` deprecated. |
| 출처 | https://github.com/supabase/ssr/blob/main/_autodocs/api-reference/createServerClient.md , https://supabase.com/docs/guides/auth/server-side/creating-a-client , https://supabase.com/docs/guides/database/postgres/row-level-security , https://supabase.com/docs/guides/storage/serving/downloads , https://supabase.com/docs/guides/storage/schema/helper-functions , https://supabase.com/docs/reference/javascript/auth |

## 5. Service Worker / Web Push (web-push npm)

| 항목 | 내용 |
|---|---|
| 확인 버전 | web-push 버전 번호 context7 미확인. |
| Context7 라이브러리 ID | `/web-push-libs/web-push` (+ `/vercel/next.js` PWA 가이드) |
| 구현 방식 | `webpush.generateVAPIDKeys()` 또는 CLI. `webpush.setVapidDetails('mailto:...', publicKey, privateKey)`. `webpush.sendNotification({endpoint, keys:{p256dh, auth}}, payload, { TTL, urgency, topic })` (실패 시 reject, `statusCode` 포함). 클라이언트 `serviceWorker.register`, `pushManager.subscribe`. SW `push` → `showNotification`, `notificationclick` → `clients.openWindow`. |
| 제약·주의사항 | (a) payload 전송에는 `keys.p256dh/auth` 필수. (b) VAPID subject는 `https:` 또는 `mailto:`, `localhost` subject는 Apple Push가 `403 BadJwtToken`으로 거부 가능(문서 명시). (c) `topic` 최대 32자, `TTL` 기본 4주. (d) **iOS/iPadOS 웹 푸시 조건(iOS 16.4+, 홈 화면 추가, 사용자 제스처 권한 요청)은 context7 미확인.** (e) 410 Gone 만료 구독 정리 방식 context7 미확인. |
| 출처 | https://github.com/web-push-libs/web-push/blob/master/README.md , https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/progressive-web-apps.mdx |

## 6. PDF 생성 (@react-pdf/renderer)

| 항목 | 내용 |
|---|---|
| 확인 버전 | 문서 경로 v4. 패치 버전 context7 미확인. pdf-lib/Puppeteer 미조회. |
| Context7 라이브러리 ID | `/diegomura/react-pdf` |
| 구현 방식 | 서버 `renderToBuffer(<Doc />)`, `renderToStream(<Doc />)`. `Document/Page/View/Text`. `Font.register({ family, src })`, `Font.registerHyphenationCallback((w) => [w])`. |
| 제약·주의사항 | (a) React 19는 v4.1.0부터 지원. (b) Next.js App Router 14.1.1 이전 서버 크래시 버그, 14.1.1+ 해결. (c) 한글 폰트 "필수" 명시 문장은 context7 미확인. 한글 글리프 포함 폰트를 `Font.register`로 등록하고 실렌더링 검증. |
| 출처 | https://react-pdf.org/docs/v4/compatibility , https://react-pdf.org/docs/v4/node , https://react-pdf.org/docs/v4/fonts |

## 7. .ics 생성 (ics npm)

| 항목 | 내용 |
|---|---|
| 확인 버전 | context7 미확인. |
| Context7 라이브러리 ID | `/adamgibbons/ics` |
| 구현 방식 | `const { error, value } = createEvents([{ title, start:[2026,12,15,9,0], duration:{minutes:30}, alarms:[{ action:'display', description, trigger:{ minutes:10, before:true } }] }])`. 헤더 속성(`productId`, `method`, `calName`) 2번째 인자. |
| 제약·주의사항 | (a) 예외 대신 `{ error, value }` 반환, 하나라도 실패 시 전체 `value:null`. (b) `before:true`여야 사전 알림. (c) 타임존/`recurrenceRule` 상세 context7 미확인. (d) 예제는 CJS `require`. |
| 출처 | https://github.com/adamgibbons/ics/blob/master/README.md |

## 8. LLM SDK 구조화 JSON 출력

| 항목 | 내용 |
|---|---|
| 확인 버전 | SDK 버전 context7 미확인. 문서 예제 모델 ID `claude-sonnet-5-5`(Anthropic), `gpt-6.2-astra`(OpenAI). |
| Context7 라이브러리 ID | `/anthropics/anthropic-sdk-typescript`, `/websites/developers_openai` |
| 구현 방식 (Anthropic) | `client.messages.parse({ model, max_tokens, messages, output_config: { format: zodOutputFormat(Schema) } })` → `message.parsed_output`. `zodOutputFormat`은 `@anthropic-ai/sdk/helpers/zod`(Zod `zod/v4`). 원시 스키마 `jsonSchemaOutputFormat(schema)`. 대안: `tools` + `tool_choice:{type:'tool', name}` 강제. 비전: `Base64ImageSource`(jpeg/png/gif/webp), `Base64PDFSource`(application/pdf). |
| 구현 방식 (OpenAI) | `openai.responses.parse({ model, input, text:{ format: zodTextFormat(Schema,'name') } })` → `output_parsed`. 원시: `text.format { type:'json_schema', name, schema, strict:true }`, 전 필드 `required` + `additionalProperties:false`. |
| 제약·주의사항 | (a) Anthropic 이미지 입력 한도 context7 미확인. (b) OpenAI 이미지: PNG/JPEG/WEBP/비애니메이션 GIF, 요청당 512 MB, 최대 1,500장, 이미지당 패치 30,000개. (c) strict 모드 nullable은 `.nullable()`. (d) 의료 이미지 전송 개인정보 이슈는 벤더 정책 별도 확인. |
| 출처 | https://github.com/anthropics/anthropic-sdk-typescript/blob/main/helpers.md , https://github.com/anthropics/anthropic-sdk-typescript/blob/main/src/resources/messages/messages.ts , https://developers.openai.com/api/docs/guides/structured-outputs , https://developers.openai.com/api/docs/guides/images-vision |

## 9. QR 코드 (qrcode npm)

| 항목 | 내용 |
|---|---|
| 확인 버전 | context7 미확인. |
| Context7 라이브러리 ID | `/soldair/node-qrcode` |
| 구현 방식 | `QRCode.toDataURL(text, { errorCorrectionLevel, margin })` → PNG data URL. SVG는 `QRCode.toString(text, { type:'svg' })`. |
| 제약·주의사항 | 오류 정정 L~7%, M~15%(기본), Q~25%, H~30%. 높을수록 용량 감소. |
| 출처 | https://github.com/soldair/node-qrcode/blob/master/README.md |

---

## 요약 표

| 라이브러리 | context7 확인 여부 | 비고 |
|---|---|---|
| Next.js | 부분 | Route Handler/Server Action/manifest.ts/PWA 웹푸시/proxy.ts 확인. 버전 번호 미확인(v16 middleware→proxy). |
| TypeScript | 부분 | v5.9.3만 확인. |
| Tailwind CSS | 부분 | v4 CSS-first 확인. Next 전용 가이드 미확인. |
| Supabase | 확인 | ssr 쿠키 클라이언트, RLS `(select auth.uid())`, security definer, `createSignedUrl`, `storage.foldername`. |
| Web Push (web-push) | 부분 | VAPID, sendNotification 확인. iOS 조건·410 처리 미확인. |
| @react-pdf/renderer | 부분 | renderToBuffer, Font.register 확인. 한글 필수 명시 미확인. |
| ics | 확인 | createEvent(s), alarms. 타임존/RRULE 미확인. |
| Anthropic TS SDK | 부분 | messages.parse + zodOutputFormat, tool use, 이미지/PDF 타입. 입력 한도 미확인. |
| OpenAI Structured Outputs | 확인 | responses.parse + zodTextFormat, 이미지 한도. |
| qrcode | 확인 | toDataURL/toString. |

**context7 미확인 목록**: iOS/iPadOS 웹 푸시 조건, Anthropic 이미지/PDF 입력 한도, 한글 PDF 폰트 요구사항 실측, 각 패키지 npm 버전, ics 타임존/반복 규칙, web-push 410 처리.

---

## 외부 서비스·공공데이터 (웹 조사)

조사일: 2026-12-09. 공식 출처(data.go.kr, ncloud-docs, fsc.go.kr, mfds.go.kr, myhealthway.go.kr, 협회)만 사용. 본문에서 확인하지 못한 항목은 "공식 문서 확인 필요". 일부는 WebFetch 요약이므로 확정 전 원문 대조 권장.

### W1. 식약처 의약품 정보 API (공공데이터포털)
공통: 제공기관 식품의약품안전처, 인증 serviceKey(URL 인코딩), 응답 JSON/XML(`type`, 기본 xml), 이용허락 "제한 없음". 일일 트래픽 제한은 공식 문서 확인 필요.

| API | 제공 데이터 | 엔드포인트 | 출처 URL |
|---|---|---|---|
| 의약품개요정보(e약은요) | 일반의약품 효능, 사용법, 주의사항, 상호작용, 부작용, 보관법. 파라미터 ServiceKey, type, pageNo, numOfRows, entpName, itemName, itemSeq 등. 수정일 2025-09-19 | `https://apis.data.go.kr/1471000/DrbEasyDrugInfoService` | https://www.data.go.kr/data/15075057/openapi.do |
| 의약품 낱알식별 정보 | 품목명, 업체명, 모양, 색 등. 식별문자 필드 제공 여부는 공식 문서 확인 필요. 수정일 2025-11-10 | `https://apis.data.go.kr/1471000/MdcinGrnIdntfcInfoService03` | https://www.data.go.kr/data/15057639/openapi.do |
| DUR 품목정보 | 9개 오퍼레이션: 병용금기, 노인주의, DUR품목정보, 특정연령대금기, 용량주의, 투여기간주의, 효능군중복, 서방정분할주의, 임부금기. 개별 오퍼레이션 경로는 활용가이드 확인 필요 | `https://apis.data.go.kr/1471000/DURPrdlstInfoService03` | https://www.data.go.kr/data/15059486/openapi.do |
| 의약품 제품 허가정보 | 품목, 주성분, 제조원, 포장단위, 저장방법, 성상, 허가일자·번호. 수정일 2026-09-18 | `https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService08` | https://www.data.go.kr/data/15095677/openapi.do |

### W2. 마이헬스웨이 / 나의건강기록

| 항목 | 내용 | 출처 URL |
|---|---|---|
| 운영 | 보건복지부 운영, 한국보건의료정보원 참여. 문의 1666-7598 | https://www.myhealthway.go.kr/portal/ |
| 개념 | "건강정보 고속도로" = 의료기관과 서비스 간 건강데이터를 국가표준(FHIR)으로 중계하는 허브 | 위와 동일 |
| 개인 서비스 | "나의건강기록" 앱으로 흩어진 건강기록 조회 | 위와 동일 |
| 민간 연동 구조 | "건강정보 테스트베드"에서 사전 검증 후 표준 API로 배포. 활용 앱 예시: 나만의닥터, 디스탯, 마이웰플러스, 케어챗 | 위와 동일 |
| 조회 항목 상세, 민간 개발자 참여 자격·절차·비용, iOS 지원 | 공식 문서 확인 필요 | - |

### W3. NAVER CLOVA OCR

| 항목 | 내용 | 출처 URL |
|---|---|---|
| 구성 | General, Template, Document OCR. Document OCR: 명함, 사업자등록증, 신용카드, 영수증, 여권, 외국인등록증, 운전면허증, 주민등록증 | https://api.ncloud-docs.com/docs/ai-application-service-ocr |
| 언어 | 한국어, 영어, 일본어 지원 | https://guide.ncloud-docs.com/docs/clovaocr-spec |
| API | REST. 도메인을 API Gateway에 연동해 Invoke URL 호출. `X-OCR-SECRET` 헤더. `application/json` 또는 `multipart/form-data` | https://api.ncloud-docs.com/docs/ai-application-service-ocr |
| 과금 단위 | General 인식 1회당 1회. Template 영역 최대 50개당 1회. 표 인식 시 추가 비용. General·Free 외 플랜은 기본 유지 비용 | https://guide.ncloud-docs.com/docs/clovaocr-spec , https://guide.ncloud-docs.com/docs/clovaocr-faq |
| 데이터 처리 | 이미지 클라우드 미저장·메모리 처리, 엔진 개선 미사용, 결과 텍스트 로그 제외, 접근 이력만 보관, HTTPS | https://guide.ncloud-docs.com/docs/clovaocr-faq |
| 단가·무료 제공량, 의료문서(진료비 영수증·처방전·약봉투) 특화 모델 | 공식 문서 확인 필요 | - |

### W4. 실손24

| 항목 | 내용 | 출처 URL |
|---|---|---|
| 정의 | 보험개발원이 전송대행기관으로 운영하는 실손보험 청구 전산시스템. 앱·웹(silson24.or.kr) | https://www.fsc.go.kr/no010101/85456 |
| 전송 서류 | 계산서·영수증, 진료비 세부산정내역서, 처방전 | https://www.fsc.go.kr/no010101/81720 |
| 법적 근거 | 보험업법 개정(법률 제19780호, 2023-10-24 공포) 제102조의6, 제102조의7. 비용은 보험회사 부담 | https://www.fsc.go.kr/no010101/81720 |
| 1단계 | 2024-10-25 병원급·보건소(약 7,822곳) | https://www.fsc.go.kr/no010101/85456 |
| 2단계 | 2025-10-25 의원·약국(약 96,719곳) | 위와 동일 |
| 연계 현황 | 2025-10-21 기준 10,920곳(10.4%). 2026-12 현재 연계율은 공식 문서 확인 필요 | 위와 동일 |
| 제3자 앱 공개 API | 공식 문서 확인 필요(문의 1811-3000) | - |

### W5. 보험 공시실

| 항목 | 내용 | 출처 URL |
|---|---|---|
| 생명보험협회 공시실 | 상품비교공시(보장성, 저축성, 변액, 퇴직연금, 연금저축, 실손의료보험) | https://pub.insure.or.kr |
| 생보·손보협회 약관 조회 경로, 협회 공시 오픈API | 공식 문서 확인 필요 | - |

### W6. 법적 근거 (보조)

| 항목 | 내용 | 출처 URL |
|---|---|---|
| 개인정보 보호법 | 법률 제21445호(2026-03-10 일부개정, 2026-09-11 시행)로 표시. 제23조 조문 본문은 조회 실패 → 공식 문서 확인 필요 | https://www.law.go.kr/법령/개인정보보호법 |
| 의료기기 vs 웰니스 | 식약처 지침서 "의료기기와 개인용 건강관리(웰니스) 제품 판단기준" 지침서-0091-03, 2026-02-12 개정. 세부 기준은 공식 문서 확인 필요 | https://www.mfds.go.kr/brd/m_1059/view.do?seq=15229 |
| 보험업법 모집 해당 여부 | 공식 문서 확인 필요 | - |

### 웹 조사 요약

| 항목 | 확인 상태 | PRD 반영 방향 |
|---|---|---|
| e약은요 API | 확인 | 약 설명 조회. 서버에서 serviceKey 보관, type=json |
| 낱알식별 API | 부분 | 약 식별 보조 후보 |
| DUR 품목정보 API | 확인 | 병용금기 등 "정보 표시"(진단 아님) |
| 허가정보 API | 확인 | 품목 코드·성분 매핑 보조 |
| 마이헬스웨이 | 부분 | MVP는 촬영 입력 중심, 연동은 후속. 1666-7598 문의 |
| CLOVA OCR | 부분 | 사용자 검수 UI 필수, 단가 미확인 |
| 실손24 | 부분 | 외부 이동 안내형, 자체 전송 가정 금지 |
| 보험 공시실 | 부분 | 링크 안내, 약관 자동 파싱 보류 |
| 개인정보보호법 제23조 | 공식 문서 확인 필요 | 민감정보 전제 별도 동의 UI, 법무 검토 |
| 웰니스 판단기준 | 부분 | 기록·알림·정리 범위로 제한 |
| 보험업법 모집 | 공식 문서 확인 필요 | 추천·권유 기능 배제 |
