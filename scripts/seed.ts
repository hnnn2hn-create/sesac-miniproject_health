// [MVP 전용 — 0b B-0에서 삭제] `npm run seed`: seed/demo.json을 검사하고 시연 저장소(.data/demo-store.json)를 다시 만든다.
// 이전에 앱에서 바꾼 체크·메모·올린 서류(.data/storage)는 모두 seed 내용으로 되돌아간다.
import { readFileSync, rmSync } from "node:fs";
import { kstDate } from "@/lib/date/kst";
import { STORAGE_DIR } from "@/lib/demo/object-store";
import { buildStore } from "@/lib/demo/seed";
import { SEED_FILE, STORE_FILE, writeStoreFile } from "@/lib/demo/store-file";

let raw: unknown;
try {
  raw = JSON.parse(readFileSync(SEED_FILE, "utf8"));
} catch (e) {
  console.error(`seed 실패: ${SEED_FILE}을 JSON으로 읽지 못했습니다.\n  ${(e as Error).message}`);
  process.exit(1);
}

const today = kstDate(new Date());
const result = buildStore(raw, today);
if (!result.ok) {
  console.error(`seed 실패: seed/demo.json에 고칠 곳이 ${result.errors.length}개 있습니다.`);
  for (const e of result.errors) console.error(`  - ${e}`);
  process.exit(1);
}

writeStoreFile(result.store, STORE_FILE);
rmSync(STORAGE_DIR, { recursive: true, force: true });
const s = result.store;
const me = s.users.find((u) => u.id === s.current_user_id)?.display_name;
console.log(
  `seed 완료(기준일 ${today} KST): 현재 사용자 ${me}, 사람 ${s.users.length}명, 가족 권한 ${s.profile_access.length - s.profiles.length}개, ` +
    `서류 ${s.documents.length}건, 약 ${s.medications.length}개, 체크 ${s.medication_logs.length}건, 증상 ${s.symptoms.length}건, 자가 보고 ${s.self_reports.length}건`,
);
