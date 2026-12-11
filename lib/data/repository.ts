// 저장소 인터페이스. 화면은 이 인터페이스로만 데이터를 읽고 쓴다(PRD 12장 "화면 먼저 개발과 시연 모드").
// 0a는 메모리 구현(lib/data/memory.ts), 이후 같은 인터페이스의 Supabase 구현으로 바꾼다.
import type {
  AccessibleProfile,
  DoseWithLog,
  HealthRecord,
  Medication,
  MedicationLog,
  NewSymptom,
  Symptom,
  UserAccount,
} from "./types";

export type DataErrorCode = "forbidden" | "not_found" | "already_checked" | "invalid";

export class DataAccessError extends Error {
  constructor(
    readonly code: DataErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DataAccessError";
  }
}

/** 모든 메서드는 "현재 사용자" 권한으로 동작한다(RLS와 같은 규칙: 볼 수 없으면 not_found, 볼 수만 있으면 쓰기는 forbidden). */
export interface Repository {
  getCurrentUser(): Promise<UserAccount>;
  /** 본인 프로필이 먼저, 그다음 가족 프로필. */
  listProfiles(): Promise<AccessibleProfile[]>;
  getProfile(profileId: string): Promise<AccessibleProfile>;
  /** 확정 기록만, 최근 날짜 먼저. */
  listRecords(profileId: string): Promise<HealthRecord[]>;
  listMedications(profileId: string): Promise<Medication[]>;
  /** KST 날짜(YYYY-MM-DD)의 예정 복약과 체크 상태, 시각 순. */
  listDosesOn(profileId: string, date: string): Promise<DoseWithLog[]>;
  listSymptoms(profileId: string): Promise<Symptom[]>;
  /** can_edit 필요. 이미 체크된 예정 시각이면 already_checked(F-05 더블체크). */
  checkDose(doseId: string): Promise<MedicationLog>;
  /** can_edit 필요. canceled_at만 설정한다(F-05-R3a). */
  cancelDoseLog(logId: string): Promise<MedicationLog>;
  /** can_edit 필요. */
  addSymptom(profileId: string, input: NewSymptom): Promise<Symptom>;
}
