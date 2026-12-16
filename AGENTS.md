<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 건강내비 작업 인계 (Claude → Codex, 2026-12-16)

- 작업 규칙은 `CLAUDE.md`를 그대로 따른다(증분 단위, PRD 통째 읽기 금지, `npm run check` 통과 후 커밋, 사용량 표 갱신).
- 사용자: 비전공자. 답은 한국어·쉬운 말. 꼭 필요한 확인 외에는 추천안대로 진행. 유료 결제·외부 계정이 필요한 일은 하지 않고 무료 대체(공공데이터·로컬 도구·Ollama)를 쓴다. 로그인 화면은 만들지 않는다(0b B-3 카카오 로그인 전까지).
- 진행 상태: 0a(S1~S5-3) 완료, PRD v1.21(`prd-v1.21`). 지금은 0b B-0(시연 모드 제거) 진행 중 — 시작 전 `git status`로 미커밋 변경을 먼저 확인한다.
- 사용자 확인 대기 목록: `.omc/handoffs/morning-questions.md`(실촬영 사진, 실기기 알림 수신, PRD Q-48 실제 모드 추출 위치 등).
- 커밋 메시지는 증분 ID로 시작한다(예: `feat(B-0): ...`).
