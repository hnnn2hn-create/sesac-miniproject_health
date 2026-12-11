// [MVP 전용 — 0b B-0에서 삭제] 메모리 저장소. 권한 규칙은 PRD 8.5 RLS와 같게 검사한다.
import { DataAccessError, type Repository } from "./repository";
import type { AccessibleProfile, DemoStore, MedicationLog, NewSymptom, Symptom } from "./types";

export type MemoryRepositoryOptions = {
  /** 현재 시각(테스트용). */
  now?: () => Date;
  /** 쓰기 뒤 상태를 저장할 때 부른다(시연 서버는 파일에 저장). */
  onChange?: (store: DemoStore) => void;
};

export function createMemoryRepository(store: DemoStore, options: MemoryRepositoryOptions = {}): Repository {
  const now = options.now ?? (() => new Date());
  const actor = store.current_user_id;
  const changed = () => options.onChange?.(store);

  const access = (profileId: string): AccessibleProfile | null => {
    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) return null;
    const isSelf = profile.account_user_id === actor;
    const grant = store.profile_access.find((a) => a.profile_id === profileId && a.user_id === actor);
    if (!isSelf && !grant?.can_view) return null;
    return {
      profile,
      is_self: isSelf,
      can_edit: isSelf || Boolean(grant?.can_edit),
      relation_label: isSelf ? null : (grant?.relation_label ?? null),
    };
  };

  const viewable = (profileId: string): AccessibleProfile => {
    const a = access(profileId);
    if (!a) throw new DataAccessError("not_found", "프로필을 찾을 수 없습니다.");
    return a;
  };

  const editable = (profileId: string): AccessibleProfile => {
    const a = viewable(profileId);
    if (!a.can_edit) throw new DataAccessError("forbidden", "보기 권한만 있어 바꿀 수 없습니다.");
    return a;
  };

  const userName = (id: string) => store.users.find((u) => u.id === id)?.display_name ?? "알 수 없음";

  return {
    async getCurrentUser() {
      const user = store.users.find((u) => u.id === actor);
      if (!user) throw new DataAccessError("not_found", "현재 사용자가 없습니다.");
      return user;
    },

    async listProfiles() {
      return store.profiles
        .map((p) => access(p.id))
        .filter((a): a is AccessibleProfile => a !== null)
        .sort((a, b) => Number(b.is_self) - Number(a.is_self));
    },

    async getProfile(profileId) {
      return viewable(profileId);
    },

    async listRecords(profileId) {
      viewable(profileId);
      return store.records
        .filter((r) => r.profile_id === profileId && r.user_confirmed)
        .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
    },

    async listMedications(profileId) {
      viewable(profileId);
      return store.medications.filter((m) => m.profile_id === profileId);
    },

    async listDosesOn(profileId, date) {
      viewable(profileId);
      const meds = new Map(store.medications.filter((m) => m.profile_id === profileId).map((m) => [m.id, m]));
      return store.medication_doses
        .filter((d) => meds.has(d.medication_id) && d.scheduled_at.startsWith(date))
        .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
        .map((dose) => {
          const log = store.medication_logs.find((l) => l.dose_id === dose.id && l.canceled_at === null);
          return {
            dose,
            medication: meds.get(dose.medication_id)!,
            log: log ? { ...log, checked_by_name: userName(log.checked_by) } : null,
          };
        });
    },

    async listSymptoms(profileId) {
      viewable(profileId);
      return store.symptoms
        .filter((s) => s.profile_id === profileId)
        .sort((a, b) => b.started_on.localeCompare(a.started_on));
    },

    async checkDose(doseId) {
      const dose = store.medication_doses.find((d) => d.id === doseId);
      const med = dose && store.medications.find((m) => m.id === dose.medication_id);
      if (!dose || !med || !access(med.profile_id)) throw new DataAccessError("not_found", "복약 일정을 찾을 수 없습니다.");
      editable(med.profile_id);
      const existing = store.medication_logs.find((l) => l.dose_id === doseId && l.canceled_at === null);
      if (existing) {
        throw new DataAccessError("already_checked", `이미 체크됨(${userName(existing.checked_by)})`);
      }
      const log: MedicationLog = {
        id: `log-${store.medication_logs.length + 1}-${now().getTime()}`,
        profile_id: med.profile_id,
        medication_id: med.id,
        dose_id: dose.id,
        taken_at: now().toISOString(),
        checked_by: actor,
        canceled_at: null,
      };
      store.medication_logs.push(log);
      changed();
      return log;
    },

    async cancelDoseLog(logId) {
      const log = store.medication_logs.find((l) => l.id === logId);
      if (!log || !access(log.profile_id)) throw new DataAccessError("not_found", "체크 기록을 찾을 수 없습니다.");
      editable(log.profile_id);
      if (log.canceled_at !== null) throw new DataAccessError("invalid", "이미 취소한 체크입니다.");
      log.canceled_at = now().toISOString();
      changed();
      return log;
    },

    async addSymptom(profileId, input: NewSymptom) {
      editable(profileId);
      if (!input.body_part.trim()) throw new DataAccessError("invalid", "부위를 입력해 주세요.");
      if (!Number.isInteger(input.severity) || input.severity < 0 || input.severity > 10) {
        throw new DataAccessError("invalid", "강도는 0~10입니다.");
      }
      const symptom: Symptom = { id: `sym-${store.symptoms.length + 1}-${now().getTime()}`, profile_id: profileId, ...input };
      store.symptoms.push(symptom);
      changed();
      return symptom;
    },
  };
}
