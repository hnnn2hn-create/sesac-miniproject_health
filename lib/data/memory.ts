// [MVP 전용 — 0b B-0에서 삭제] 메모리 저장소. 권한 규칙은 PRD 8.5 RLS와 같게 검사한다.
import { randomUUID } from "node:crypto";
import { buildCard, kstIso } from "@/lib/card/aggregate";
import { ageOn, kstDate } from "@/lib/date/kst";
import { canCancelLog, isCheckOpen, isPastCourse, planDoses } from "@/lib/meds/doses";
import { normalizeScheduleTimes } from "@/lib/meds/regimen";
import { isAllowedPushEndpoint, MAX_PUSH_SUBSCRIPTIONS } from "@/lib/notify/endpoint";
import { DEFAULT_ENABLED, DEFAULT_QUIET, isTimeOfDay, NOTIFICATION_KINDS, type NotificationKind } from "@/lib/notify/rules";
import { isAssignableDepartment } from "@/lib/records/timeline";
import { CONSENT_VERSIONS, MVP_CONSENT_TYPES } from "@/lib/consent";
import {
  decideShareAccess,
  hashPin,
  hashShareToken,
  isShareTtl,
  isSnapshotPurgeDue,
  isTokenShaped,
  isValidPin,
  newShareToken,
} from "@/lib/share/link";
import { documentObjectPath, MASK_CONFIRM_REQUIRED, MAX_FILE_BYTES, MAX_PAGES, sniffKind } from "@/lib/upload/limits";
import { DataAccessError, type ObjectStore, type Repository } from "./repository";
import type {
  AccessibleProfile,
  ConsentRequest,
  DeletionRequest,
  DemoConsent,
  Invitation,
  InvitationStatus,
  InvitationSummary,
  SubjectConsent,
  SubjectConsentType,
  DemoExtraction,
  DemoStore,
  DocumentPage,
  HealthDocument,
  MedicationLog,
  NewDocumentPage,
  NewSelfReport,
  NewSymptom,
  Profile,
  ProfileMember,
  SelfReport,
  ShareLink,
  ShareLinkSummary,
  Symptom,
} from "./types";

const SELF_REPORT_CATEGORIES = new Set(["allergy", "past_history", "surgery_history", "other"]);
/** 초대 만료 72시간(F-07-R1). */
const INVITATION_TTL_MS = 72 * 3_600_000;
/** 삭제 요청 뒤 물리 삭제까지 보존 기간(F-11-R4, Q-24 기본값 30일). 물리 삭제는 0b B-1. */
const DELETION_RETENTION_DAYS = 30;

export { documentObjectPath };

/** 메모리에만 두는 객체 저장소(테스트·배포 서버용). */
export function createMemoryObjectStore(): ObjectStore & { objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    async put(path, bytes) {
      objects.set(path, bytes);
    },
    async has(path) {
      return objects.has(path);
    },
    async get(path) {
      return objects.get(path) ?? null;
    },
    async remove(path) {
      objects.delete(path);
    },
  };
}

/**
 * [시연] TR-5·precheck_extraction 근사(S5-2): 정보주체 본인이 그 동의를 준 적이 있고 지금 유효한 행이 없으면(철회) true.
 * 시드 프로필은 동의 기록 없이 만들어 왔으므로(UI-1~S4-5) 기록이 없는 프로필은 막지 않는다. 실제 검사는 DB TR-5가 한다.
 */
export function isConsentWithdrawn(store: DemoStore, profileId: string, type: SubjectConsentType): boolean {
  const subject = store.profiles.find((p) => p.id === profileId)?.account_user_id;
  if (!subject) return false;
  const rows = (store.consents ?? []).filter((c) => c.profile_id === profileId && c.type === type && c.granted_by_user_id === subject);
  return rows.length > 0 && rows.every((c) => c.withdrawn_at !== null);
}

export type MemoryRepositoryOptions = {
  /** 현재 시각(테스트용). */
  now?: () => Date;
  /** 쓰기 뒤 상태를 저장할 때 부른다(시연 서버는 파일에 저장). */
  onChange?: (store: DemoStore) => void;
  /** documents 버킷(기본: 메모리). 시연 서버는 .data/storage 폴더를 쓴다. */
  objects?: ObjectStore;
  /** 현재 사용자(시연에서 두 가족 계정을 나란히 볼 때). 없거나 모르는 사용자면 store.current_user_id. */
  actorUserId?: string;
};

export function createMemoryRepository(store: DemoStore, options: MemoryRepositoryOptions = {}): Repository {
  const now = options.now ?? (() => new Date());
  const actor =
    options.actorUserId && store.users.some((u) => u.id === options.actorUserId) ? options.actorUserId : store.current_user_id;
  const changed = () => options.onChange?.(store);
  const objects = options.objects ?? createMemoryObjectStore();
  const pages = (): DocumentPage[] => (store.document_pages ??= []);

  /** 올린 사람 본인의 uploaded 서류(Storage insert 정책·enqueue_mask_check 공통 조건). */
  const ownUploadingDocument = (documentId: string): HealthDocument => {
    const doc = store.documents.find((d) => d.id === documentId);
    if (!doc || !access(doc.profile_id)) throw new DataAccessError("not_found", "서류를 찾을 수 없습니다.");
    editable(doc.profile_id);
    if (doc.uploaded_by !== actor) throw new DataAccessError("forbidden", "서류를 올린 사람만 이어서 올릴 수 있습니다.");
    if (doc.status !== "uploaded") throw new DataAccessError("invalid", "이미 보낸 서류입니다.");
    return doc;
  };

  /** 철회되지 않은 권한 행(헬퍼 viewable/editable_profile_ids·is_manager와 같은 기준). */
  const activeGrant = (profileId: string, userId: string) =>
    store.profile_access.find((a) => a.profile_id === profileId && a.user_id === userId && !a.revoked_at);

  const isManager = (profileId: string, userId: string = actor) => Boolean(activeGrant(profileId, userId)?.is_manager);

  const access = (profileId: string): AccessibleProfile | null => {
    const profile = store.profiles.find((p) => p.id === profileId);
    // 삭제 요청 프로필은 헬퍼(viewable·editable)가 뺀다(F-11-R4)
    if (!profile || profile.deletion_requested_at) return null;
    const isSelf = profile.account_user_id === actor;
    const grant = activeGrant(profileId, actor);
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

  const cardFor = (profileId: string, asOf: Date) =>
    buildCard(
      {
        records: store.records.filter((r) => r.profile_id === profileId),
        medications: store.medications.filter((m) => m.profile_id === profileId),
        selfReports: (store.self_reports ?? []).filter((r) => r.profile_id === profileId),
        symptoms: store.symptoms.filter((s) => s.profile_id === profileId),
      },
      asOf,
    );

  const audit = (by: string, profileId: string, action: string, target: string | null) =>
    (store.audit_logs ??= []).push({ actor_user_id: by, profile_id: profileId, action, target, created_at: now().toISOString() });

  const shareLinks = (): ShareLink[] => (store.share_links ??= []);

  /** 지금 편집할 수 있는 프로필인지(editable_profile_ids). */
  const canEditNow = (profileId: string) => Boolean(access(profileId)?.can_edit);

  /**
   * share_links select 정책·revoke_share_link 권한(8.5): 생성자, 정보주체 본인, 그 프로필의 is_manager.
   * 생성자는 지금도 편집 권한이 있을 때만(S4-4, S3-2 이월).
   */
  const canSeeShareLink = (link: ShareLink): boolean =>
    (link.created_by === actor && canEditNow(link.profile_id)) ||
    store.profiles.some((p) => p.id === link.profile_id && p.account_user_id === actor) ||
    isManager(link.profile_id);

  /** TR-2(8.9): 그 사용자가 그 프로필로 만든 유효 링크를 모두 폐기하고 링크마다 감사 1건(AC-F07-3). */
  const revokeLinksOf = (profileId: string, userId: string) => {
    const subject = store.profiles.find((p) => p.id === profileId)?.account_user_id;
    if (subject === userId) return;
    for (const link of shareLinks()) {
      if (link.profile_id === profileId && link.created_by === userId && link.revoked_at === null) {
        link.revoked_at = now().toISOString();
        audit(actor, profileId, "share_link.revoke_auto", `share_link:${link.id}`);
      }
    }
  };

  /**
   * profile_access 쓰기 정책(8.5): 그 프로필의 is_manager만. 바꿀 대상은 철회되지 않은 권한 행.
   * 정보주체 본인의 행은 본인만 바꾼다(F-07-R6, 보안 검토 S4-4): 공동 관리자가 정보주체를 낮추거나 거둘 수 없다.
   */
  const managedGrant = (profileId: string, userId: string) => {
    viewable(profileId);
    if (!isManager(profileId)) throw new DataAccessError("forbidden", "관리자만 가족 권한을 바꿀 수 있습니다.");
    const subject = store.profiles.find((p) => p.id === profileId)?.account_user_id;
    if (subject === userId && subject !== actor) {
      throw new DataAccessError("forbidden", "정보주체 본인의 권한은 본인만 바꿀 수 있습니다.");
    }
    const grant = activeGrant(profileId, userId);
    if (!grant) throw new DataAccessError("not_found", "가족을 찾을 수 없습니다.");
    return grant;
  };

  const invitations = (): Invitation[] => (store.invitations ??= []);
  const consents = (): DemoConsent[] => (store.consents ??= []);
  const consentRequests = (): ConsentRequest[] => (store.consent_requests ??= []);

  /** private.has_subject_consent: 본인 계정 프로필의 정보주체 본인이 준 유효 동의. */
  const hasSubjectConsent = (profileId: string, type: SubjectConsentType): boolean => {
    const subject = store.profiles.find((p) => p.id === profileId)?.account_user_id;
    return Boolean(subject) &&
      consents().some((c) => c.profile_id === profileId && c.type === type && c.granted_by_user_id === subject && c.withdrawn_at === null);
  };

  const subjectConsentOf = (profileId: string): SubjectConsent => ({
    sensitive: hasSubjectConsent(profileId, "sensitive"),
    overseas_transfer: hasSubjectConsent(profileId, "overseas_transfer"),
  });

  /** 정보주체 본인 명의 동의 넣기(이미 유효하면 건너뜀). */
  const grantAsSubject = (profileId: string, input: SubjectConsent) => {
    for (const type of ["sensitive", "overseas_transfer"] as const) {
      if (!input[type] || hasSubjectConsent(profileId, type)) continue;
      consents().push({
        id: `consent-${randomUUID()}`,
        profile_id: profileId,
        granted_by_user_id: actor,
        type,
        version: CONSENT_VERSIONS[type],
        granted_at: now().toISOString(),
        withdrawn_at: null,
      });
    }
  };

  /** 현재 사용자의 본인 프로필(삭제 요청 전). */
  const ownProfile = () => store.profiles.find((p) => p.account_user_id === actor && !p.deletion_requested_at);

  /** private.mark_profile_deletion: 접수 시각·링크 폐기(감사)·스냅샷 즉시 파기·그 프로필 알림 설정 끄기·감사. 이미 접수됐으면 아무것도 하지 않는다. */
  const markProfileDeletion = (p: Profile, scope: "account" | "profile", t: string) => {
    if (p.deletion_requested_at) return;
    p.deletion_requested_at = t;
    for (const link of shareLinks()) {
      if (link.profile_id !== p.id) continue;
      if (link.revoked_at === null) {
        link.revoked_at = t;
        audit(actor, p.id, "share_link.revoke_auto", `share_link:${link.id}`);
      }
      if (link.card_snapshot) {
        link.card_snapshot = null;
        link.snapshot_purged_at = t;
      }
    }
    for (const pref of store.notification_prefs ?? []) if (pref.profile_id === p.id) pref.enabled = false;
    audit(actor, p.id, "deletion.request", `scope:${scope}`);
  };

  /** private.invitation_status와 같은 판정. */
  const invitationStatus = (inv: Invitation): InvitationStatus => {
    if (inv.accepted_at) return "accepted";
    if (inv.rejected_at) return "rejected";
    if (Date.parse(inv.expires_at) <= now().getTime()) return "expired";
    if (store.profiles.find((p) => p.id === inv.profile_id)?.deletion_requested_at) return "invalid";
    if (!isManager(inv.profile_id, inv.created_by)) return "invalid";
    return "ok";
  };

  const findInvitation = (token: string): Invitation | undefined =>
    isTokenShaped(token) ? invitations().find((i) => i.token_hash === hashShareToken(token)) : undefined;

  const invitationSummary = (inv: Invitation): InvitationSummary => {
    const rest = { ...inv } as Partial<Invitation>;
    delete rest.token_hash;
    return rest as InvitationSummary;
  };

  const shareSummary = (link: ShareLink): ShareLinkSummary => {
    // 비밀 열(token_hash·pin_hash·card_snapshot)은 넘기지 않는다(DB 열 권한과 같다).
    const rest = { ...link } as Partial<ShareLink>;
    delete rest.token_hash;
    delete rest.pin_hash;
    delete rest.card_snapshot;
    return { ...(rest as ShareLinkSummary), has_pin: link.pin_hash !== null, created_by_name: userName(link.created_by) };
  };

  /** 매일 파기 작업(purge_snapshot)의 시연판: 읽을 때마다 기한이 지난 스냅샷을 지운다(F-04-R10). */
  const purgeSnapshots = () => {
    const at = now();
    for (const link of shareLinks()) {
      if (isSnapshotPurgeDue(link, at)) {
        link.card_snapshot = null;
        link.snapshot_purged_at = at.toISOString();
        changed();
      }
    }
  };

  /** drop_future_unchecked_doses와 같은 규칙: 취소되지 않은 체크가 없는 at 이후 dose를 지운다(취소된 체크 기록도 함께, AC-F05-12). */
  const dropFutureUncheckedDoses = (medicationId: string, at: Date): number => {
    const active = new Set(store.medication_logs.filter((l) => l.canceled_at === null).map((l) => l.dose_id));
    const drop = new Set(
      store.medication_doses
        .filter((d) => d.medication_id === medicationId && Date.parse(d.scheduled_at) >= at.getTime() && !active.has(d.id))
        .map((d) => d.id),
    );
    store.medication_logs = store.medication_logs.filter((l) => l.dose_id === null || !drop.has(l.dose_id));
    store.medication_doses = store.medication_doses.filter((d) => !drop.has(d.id));
    return drop.size;
  };

  /** 편집 권한이 있는 볼 수 있는 약(answer_medication_recheck·stop_medication 공통 검사). 끝난 약이면 invalid. */
  const openMedication = (medicationId: string) => {
    const med = store.medications.find((m) => m.id === medicationId);
    if (!med || !access(med.profile_id)) throw new DataAccessError("not_found", "약을 찾을 수 없습니다.");
    editable(med.profile_id);
    if (med.status !== "active" && med.status !== "unknown") throw new DataAccessError("invalid", "이미 끝난 약입니다.");
    return med;
  };

  const medAudit = (profileId: string, action: string, medicationId: string) =>
    (store.audit_logs ??= []).push({
      actor_user_id: actor,
      profile_id: profileId,
      action,
      target: `medication:${medicationId}`,
      created_at: now().toISOString(),
    });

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

    async listDocuments(profileId) {
      viewable(profileId);
      return store.documents
        .filter((d) => d.profile_id === profileId)
        .sort((a, b) => (b.issued_at ?? "9999").localeCompare(a.issued_at ?? "9999"));
    },

    async listRecords(profileId) {
      viewable(profileId);
      return store.records
        .filter((r) => r.profile_id === profileId && r.user_confirmed)
        .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
    },

    async getRecord(recordId) {
      const record = store.records.find((r) => r.id === recordId);
      if (!record || !access(record.profile_id)) throw new DataAccessError("not_found", "기록을 찾을 수 없습니다.");
      return {
        record,
        document: store.documents.find((d) => d.id === record.source_document_id) ?? null,
        medications: store.medications.filter((med) => med.source_record_ids.includes(record.id)),
        // can_view_page와 같은 조건: 숨김 아님, 가림 확인 끝.
        pages: pages()
          .filter((p) => p.document_id === record.source_document_id && p.hidden_at === null && p.masked_at !== null)
          .sort((a, b) => a.page_no - b.page_no)
          .map((p) => ({ id: p.id, page_no: p.page_no })),
      };
    },

    async listTimeline(profileId) {
      viewable(profileId);
      return {
        records: store.records
          .filter((r) => r.profile_id === profileId)
          .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on)),
        pending: store.documents.filter(
          (d) =>
            d.profile_id === profileId &&
            (d.status === "needs_review" || d.status === "manual" || (d.status === "failed" && d.failure_code === "extract_failed")),
        ),
      };
    },

    async setRecordDepartment(recordId, departmentCode) {
      const record = store.records.find((r) => r.id === recordId);
      if (!record || !access(record.profile_id)) throw new DataAccessError("not_found", "기록을 찾을 수 없습니다.");
      editable(record.profile_id);
      if (!isAssignableDepartment(departmentCode)) throw new DataAccessError("invalid", "기준표에 없는 진료과입니다.");
      if (record.department_code) throw new DataAccessError("invalid", "이미 진료과가 정해진 기록입니다.");
      record.department_code = departmentCode;
      record.department_source = "user";
      (store.audit_logs ??= []).push({
        actor_user_id: actor,
        profile_id: record.profile_id,
        action: "record_department_set",
        target: `record:${record.id}`,
        created_at: now().toISOString(),
      });
      changed();
      return record;
    },

    async listMedications(profileId) {
      viewable(profileId);
      return store.medications.filter((m) => m.profile_id === profileId);
    },

    async getMedication(medicationId) {
      const medication = store.medications.find((med) => med.id === medicationId);
      const a = medication && access(medication.profile_id);
      if (!medication || !a) throw new DataAccessError("not_found", "약을 찾을 수 없습니다.");
      return {
        medication,
        schedules: store.medication_schedules
          .filter((s) => s.medication_id === medicationId)
          .sort((x, y) => x.time_of_day.localeCompare(y.time_of_day)),
        can_edit: a.can_edit,
        prn_logs: store.medication_logs
          .filter((l) => l.medication_id === medicationId && l.dose_id === null && l.canceled_at === null)
          .sort((x, y) => y.taken_at.localeCompare(x.taken_at))
          .slice(0, 5)
          .map((l) => ({ ...l, checked_by_name: userName(l.checked_by) })),
      };
    },

    async setMedicationSchedule(medicationId, times, isPrn) {
      const med = store.medications.find((m) => m.id === medicationId);
      if (!med || !access(med.profile_id)) throw new DataAccessError("not_found", "약을 찾을 수 없습니다.");
      editable(med.profile_id);
      if (med.status !== "active") throw new DataAccessError("invalid", "복용 중인 약이 아닙니다.");
      // PRN 여부는 확정 때 저장된 값만 믿는다(S4-1 검토 반영)
      if (isPrn !== med.is_prn) throw new DataAccessError("invalid", "필요할 때 먹는 약인지가 저장된 값과 다릅니다.");
      const normalized = isPrn ? [] : normalizeScheduleTimes(times);
      if ((isPrn && times.length > 0) || normalized === null) throw new DataAccessError("invalid", "시각을 확인해 주세요.");
      const at = now();
      const audit = () =>
        (store.audit_logs ??= []).push({
          actor_user_id: actor,
          profile_id: med.profile_id,
          action: "medication_schedule_set",
          target: `medication:${med.id}`,
          created_at: at.toISOString(),
        });
      // set_medication_schedule과 같은 규칙(F-05-R3)
      if (isPastCourse(med, kstDate(at))) {
        med.status = "ended";
        audit();
        changed();
        return 0;
      }
      dropFutureUncheckedDoses(med.id, at);
      const kept = store.medication_schedules.filter((s) => s.medication_id === med.id && normalized.includes(s.time_of_day));
      const keptIds = new Set(kept.map((s) => s.id));
      store.medication_schedules = store.medication_schedules.filter((s) => s.medication_id !== med.id || keptIds.has(s.id));
      for (const d of store.medication_doses) {
        if (d.medication_id === med.id && d.schedule_id !== null && !keptIds.has(d.schedule_id)) d.schedule_id = null;
      }
      let created = 0;
      if (!isPrn) {
        const scheduleId = new Map(kept.map((s) => [s.time_of_day, s.id]));
        for (const time of normalized) {
          if (scheduleId.has(time)) continue;
          const id = `sch-${med.id}-${time.replace(":", "")}`;
          store.medication_schedules.push({ id, medication_id: med.id, time_of_day: time, activated_at: at.toISOString() });
          scheduleId.set(time, id);
        }
        const existing = new Set(store.medication_doses.filter((d) => d.medication_id === med.id).map((d) => Date.parse(d.scheduled_at)));
        for (const p of planDoses({ course_start: med.course_start, expected_end_date: med.expected_end_date, times: normalized }, at)) {
          if (existing.has(Date.parse(p.scheduled_at))) continue;
          store.medication_doses.push({
            id: `dose-${med.id}-${p.date}-${p.time.replace(":", "")}`,
            medication_id: med.id,
            schedule_id: scheduleId.get(p.time)!,
            scheduled_at: p.scheduled_at,
          });
          created += 1;
        }
      }
      audit();
      changed();
      return created;
    },

    async logPrnDose(medicationId) {
      const med = store.medications.find((m) => m.id === medicationId);
      if (!med || !access(med.profile_id)) throw new DataAccessError("not_found", "약을 찾을 수 없습니다.");
      editable(med.profile_id);
      if (!med.is_prn) throw new DataAccessError("invalid", "정해진 시각에 먹는 약은 예정 시각에 체크합니다.");
      const log: MedicationLog = {
        id: `log-${store.medication_logs.length + 1}-${now().getTime()}`,
        profile_id: med.profile_id,
        medication_id: med.id,
        dose_id: null,
        taken_at: now().toISOString(),
        checked_by: actor,
        canceled_at: null,
      };
      store.medication_logs.push(log);
      changed();
      return log;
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

    async listSelfReports(profileId) {
      viewable(profileId);
      return (store.self_reports ?? [])
        .filter((r) => r.profile_id === profileId)
        .sort((a, b) => b.reported_at.localeCompare(a.reported_at));
    },

    async listProfileMembers(profileId) {
      const { profile } = viewable(profileId);
      const members: ProfileMember[] = [];
      if (profile.account_user_id) {
        members.push({
          user_id: profile.account_user_id,
          display_name: userName(profile.account_user_id),
          is_subject: true,
          can_edit: true,
          is_manager: isManager(profileId, profile.account_user_id),
          relation_label: null,
        });
      }
      for (const a of store.profile_access) {
        if (a.profile_id !== profileId || !a.can_view || a.revoked_at || a.user_id === profile.account_user_id) continue;
        members.push({
          user_id: a.user_id,
          display_name: userName(a.user_id),
          is_subject: false,
          can_edit: a.can_edit,
          is_manager: a.is_manager,
          relation_label: a.relation_label,
        });
      }
      return members;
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
      // TR-7과 같은 규칙: 복용 중인 약만, 예정 2시간 전부터
      if (med.status !== "active") throw new DataAccessError("invalid", "복용 중인 약만 체크할 수 있습니다.");
      if (!isCheckOpen(dose.scheduled_at, now())) throw new DataAccessError("invalid", "예정 시각 2시간 전부터 체크할 수 있습니다.");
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
      // F-05-R3a·TR-7: 체크한 본인이 30분 안에만
      if (log.checked_by !== actor) throw new DataAccessError("forbidden", "체크한 사람만 취소할 수 있습니다.");
      if (!canCancelLog(log, actor, now())) throw new DataAccessError("invalid", "체크한 지 30분이 지나 취소할 수 없습니다.");
      log.canceled_at = now().toISOString();
      changed();
      return log;
    },

    async answerRecheck(medicationId, stillTaking) {
      const med = openMedication(medicationId);
      const at = now();
      const pastEnd = med.status === "unknown" || isPastCourse(med, kstDate(at));
      med.status_confirmed_at = at.toISOString();
      if (stillTaking) {
        med.status = "active";
        if (pastEnd) med.expected_end_date = null;
        // generate_doses와 같은 규칙: 활성 시각 규칙이 있으면 앞으로 30일치까지 채운다
        const times = store.medication_schedules.filter((s) => s.medication_id === med.id).map((s) => s.time_of_day);
        if (!med.is_prn && times.length > 0) {
          const existing = new Set(store.medication_doses.filter((d) => d.medication_id === med.id).map((d) => Date.parse(d.scheduled_at)));
          for (const p of planDoses({ course_start: med.course_start, expected_end_date: med.expected_end_date, times }, at)) {
            if (existing.has(Date.parse(p.scheduled_at))) continue;
            store.medication_doses.push({
              id: `dose-${med.id}-${p.date}-${p.time.replace(":", "")}`,
              medication_id: med.id,
              schedule_id: store.medication_schedules.find((s) => s.medication_id === med.id && s.time_of_day === p.time)?.id ?? null,
              scheduled_at: p.scheduled_at,
            });
          }
        }
      } else {
        med.status = pastEnd ? "ended" : "stopped_by_user";
        dropFutureUncheckedDoses(med.id, at);
      }
      medAudit(med.profile_id, stillTaking ? "medication_recheck_yes" : "medication_recheck_no", med.id);
      changed();
      return med;
    },

    async stopMedication(medicationId) {
      const med = openMedication(medicationId);
      const at = now();
      med.status = "stopped_by_user";
      med.status_confirmed_at = at.toISOString();
      dropFutureUncheckedDoses(med.id, at);
      medAudit(med.profile_id, "medication_stopped", med.id);
      changed();
      return med;
    },

    async addSymptom(profileId, input: NewSymptom) {
      editable(profileId);
      if (!input.body_part.trim()) throw new DataAccessError("invalid", "부위를 입력해 주세요.");
      if (!Number.isInteger(input.severity) || input.severity < 0 || input.severity > 10) {
        throw new DataAccessError("invalid", "강도는 0~10입니다.");
      }
      if (input.note.length > 1000) throw new DataAccessError("invalid", "메모는 1,000자 이하입니다.");
      const symptom: Symptom = { id: `sym-${store.symptoms.length + 1}-${now().getTime()}`, profile_id: profileId, ...input };
      store.symptoms.push(symptom);
      changed();
      return symptom;
    },

    async setSymptomInCard(symptomId, include) {
      const symptom = store.symptoms.find((s) => s.id === symptomId);
      if (!symptom || !access(symptom.profile_id)) throw new DataAccessError("not_found", "메모를 찾을 수 없습니다.");
      editable(symptom.profile_id);
      symptom.include_in_card = include;
      changed();
      return symptom;
    },

    async addSelfReport(profileId, input: NewSelfReport) {
      editable(profileId);
      const content = input.content.trim();
      if (!content || content.length > 500) throw new DataAccessError("invalid", "내용은 1~500자입니다.");
      if (!SELF_REPORT_CATEGORIES.has(input.category)) throw new DataAccessError("invalid", "알 수 없는 분류입니다.");
      const reports = (store.self_reports ??= []);
      const report: SelfReport = {
        id: `sr-${reports.length + 1}-${now().getTime()}`,
        profile_id: profileId,
        category: input.category,
        content,
        reported_by: actor,
        reported_at: kstIso(now()),
        include_in_card: input.include_in_card,
      };
      reports.push(report);
      changed();
      return report;
    },

    async setSelfReportInCard(selfReportId, include) {
      const report = (store.self_reports ?? []).find((r) => r.id === selfReportId);
      if (!report || !access(report.profile_id)) throw new DataAccessError("not_found", "자가 보고를 찾을 수 없습니다.");
      editable(report.profile_id);
      report.include_in_card = include;
      changed();
      return report;
    },

    async getCard(profileId, asOf) {
      viewable(profileId);
      return cardFor(profileId, asOf);
    },

    // ── 공유 링크(S3-2). DB 함수(create/resolve/revoke/unlock_share_link)와 같은 규칙 ──
    async createShareLink(profileId, { ttlHours, pin }) {
      editable(profileId);
      if (!isShareTtl(ttlHours)) throw new DataAccessError("invalid", "유효기간은 1·6·24시간 중 하나입니다.");
      if (pin !== null && !isValidPin(pin)) throw new DataAccessError("invalid", "PIN은 숫자 6자리입니다.");
      const at = now();
      const token = newShareToken();
      const card = cardFor(profileId, at);
      const profile = viewable(profileId).profile;
      const link: ShareLink = {
        id: `share-${randomUUID()}`,
        token_hash: hashShareToken(token),
        profile_id: profileId,
        created_by: actor,
        card_snapshot: {
          ...card,
          generated_at: kstIso(at),
          subject: { display_name: profile.display_name, age: ageOn(profile.birth_date, kstDate(at)) },
        },
        card_schema_version: card.card_schema_version,
        created_at: at.toISOString(),
        expires_at: new Date(at.getTime() + ttlHours * 3_600_000).toISOString(),
        revoked_at: null,
        snapshot_purged_at: null,
        pin_hash: pin === null ? null : hashPin(pin),
        pin_fail_count: 0,
        locked_at: null,
        max_views: null,
        view_count: 0,
      };
      shareLinks().push(link);
      audit(actor, profileId, "share_link.create", `share_link:${link.id}`);
      changed();
      return { link: shareSummary(link), token };
    },

    async listShareLinks(profileId) {
      purgeSnapshots();
      return shareLinks()
        .filter((l) => l.profile_id === profileId && canSeeShareLink(l))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(shareSummary);
    },

    async revokeShareLink(linkId) {
      const link = shareLinks().find((l) => l.id === linkId);
      if (!link || !canSeeShareLink(link)) throw new DataAccessError("forbidden", "폐기할 수 없는 링크입니다.");
      if (link.revoked_at) return;
      link.revoked_at = now().toISOString();
      audit(actor, link.profile_id, "share_link.revoke", `share_link:${link.id}`);
      changed();
    },

    async unlockShareLink(linkId) {
      const link = shareLinks().find((l) => l.id === linkId);
      // 생성자이고 지금도 편집 권한이 있을 때만(S4-4, S3-2 이월)
      if (!link || link.created_by !== actor || !canEditNow(link.profile_id)) {
        throw new DataAccessError("forbidden", "링크를 만든 사람만 잠금을 풀 수 있습니다.");
      }
      link.locked_at = null;
      link.pin_fail_count = 0;
      audit(actor, link.profile_id, "share_link.unlock", `share_link:${link.id}`);
      changed();
    },

    async resolveShareLink(tokenHash, pin) {
      purgeSnapshots();
      const link = /^[0-9a-f]{64}$/.test(tokenHash) ? shareLinks().find((l) => l.token_hash === tokenHash) : undefined;
      if (!link) return { status: "not_found", card: null };
      const deleting = Boolean(store.profiles.find((p) => p.id === link.profile_id)?.deletion_requested_at);
      const { status, patch } = decideShareAccess(link, pin, now(), deleting);
      Object.assign(link, patch);
      const by = `share_link:${link.id}`;
      if (status === "ok") audit(by, link.profile_id, "share_link.view", null);
      else audit(by, link.profile_id, "share_link.blocked", status);
      changed();
      return { status, card: status === "ok" ? link.card_snapshot : null };
    },

    async createInvitation(profileId, preset) {
      viewable(profileId);
      if (!isManager(profileId)) throw new DataAccessError("forbidden", "이 프로필에 가족을 초대할 권한이 없습니다.");
      if (preset !== "view" && preset !== "view_edit") throw new DataAccessError("invalid", "권한을 골라 주세요.");
      const at = now();
      const token = newShareToken();
      const inv: Invitation = {
        id: `inv-${randomUUID()}`,
        token_hash: hashShareToken(token),
        profile_id: profileId,
        kind: "access",
        preset,
        created_by: actor,
        created_at: at.toISOString(),
        expires_at: new Date(at.getTime() + INVITATION_TTL_MS).toISOString(),
        accepted_at: null,
        rejected_at: null,
      };
      invitations().push(inv);
      audit(actor, profileId, "invitation.create", `invitation:${inv.id}`);
      changed();
      return { invitation: invitationSummary(inv), token };
    },

    async listInvitations(profileId) {
      if (!access(profileId) || !isManager(profileId)) return [];
      return invitations()
        .filter((i) => i.profile_id === profileId && i.accepted_at === null && i.rejected_at === null)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(invitationSummary);
    },

    async cancelInvitation(invitationId) {
      const inv = invitations().find((i) => i.id === invitationId);
      if (!inv || !isManager(inv.profile_id)) throw new DataAccessError("not_found", "초대를 찾을 수 없습니다.");
      invitations().splice(invitations().indexOf(inv), 1);
      changed();
    },

    async getInvitation(token) {
      const inv = findInvitation(token);
      if (!inv) {
        return { status: "not_found", inviter_name: null, profile_display_name: null, preset: null, expires_at: null, subject_consent: null };
      }
      return {
        status: invitationStatus(inv),
        inviter_name: userName(inv.created_by),
        profile_display_name: store.profiles.find((p) => p.id === inv.profile_id)?.display_name ?? null,
        preset: inv.preset,
        expires_at: inv.expires_at,
        subject_consent: subjectConsentOf(inv.profile_id),
      };
    },

    async acceptInvitation(token) {
      const inv = findInvitation(token);
      if (!inv) throw new DataAccessError("not_found", "초대를 찾을 수 없습니다.");
      if (invitationStatus(inv) !== "ok") throw new DataAccessError("invalid", "수락할 수 없는 초대입니다.");
      if (store.profiles.some((p) => p.id === inv.profile_id && p.account_user_id === actor)) {
        throw new DataAccessError("invalid", "내 프로필의 초대는 수락할 수 없습니다.");
      }
      if (activeGrant(inv.profile_id, actor)?.can_view) throw new DataAccessError("invalid", "이미 이 프로필의 가족입니다.");
      const canEdit = inv.preset === "view_edit";
      const old = store.profile_access.find((a) => a.profile_id === inv.profile_id && a.user_id === actor);
      if (old) {
        Object.assign(old, { can_view: true, can_edit: canEdit, is_manager: false, revoked_at: null, granted_by: inv.created_by });
      } else {
        store.profile_access.push({
          profile_id: inv.profile_id,
          user_id: actor,
          can_view: true,
          can_edit: canEdit,
          is_manager: false,
          relation_label: null,
          revoked_at: null,
          granted_by: inv.created_by,
        });
      }
      inv.accepted_at = now().toISOString();
      audit(actor, inv.profile_id, "invitation.accept", `invitation:${inv.id}`);
      changed();
      return inv.profile_id;
    },

    async setMemberPreset(profileId, userId, preset) {
      const grant = managedGrant(profileId, userId);
      if (grant.is_manager) throw new DataAccessError("invalid", "관리자의 권한은 바꿀 수 없습니다.");
      const canEdit = preset === "view_edit";
      if (grant.can_edit === canEdit) return;
      grant.can_edit = canEdit;
      audit(actor, profileId, "profile_access.update", `user:${userId}`);
      if (!canEdit) revokeLinksOf(profileId, userId);
      changed();
    },

    async revokeMember(profileId, userId) {
      const grant = managedGrant(profileId, userId);
      // TR-1(AC-F07-4): 마지막 유효 관리자는 제거할 수 없다
      if (grant.is_manager && !store.profile_access.some((a) => a !== grant && a.profile_id === profileId && a.is_manager && !a.revoked_at)) {
        throw new DataAccessError("invalid", "마지막 관리자는 철회할 수 없습니다.");
      }
      grant.revoked_at = now().toISOString();
      audit(actor, profileId, "profile_access.revoke", `user:${userId}`);
      revokeLinksOf(profileId, userId);
      changed();
    },

    async getSubjectConsent(profileId) {
      viewable(profileId);
      return subjectConsentOf(profileId);
    },

    async grantSubjectConsent(profileId, input) {
      const { is_self } = viewable(profileId);
      if (!is_self) throw new DataAccessError("forbidden", "정보주체 본인만 동의할 수 있습니다.");
      if (input.overseas_transfer && !input.sensitive && !hasSubjectConsent(profileId, "sensitive")) {
        throw new DataAccessError("invalid", "민감정보 처리 동의가 먼저입니다.");
      }
      grantAsSubject(profileId, input);
      changed();
    },

    async requestSubjectConsent(profileId) {
      const { is_self, profile } = editable(profileId);
      if (is_self || !profile.account_user_id) throw new DataAccessError("invalid", "본인 계정이 있는 가족에게만 요청할 수 있습니다.");
      const types = (["sensitive", "overseas_transfer"] as const).filter((t) => !hasSubjectConsent(profileId, t));
      if (types.length === 0) throw new DataAccessError("invalid", "이미 동의를 받았습니다.");
      const pending = consentRequests().some((r) => r.profile_id === profileId && r.requested_by === actor && r.resolved_at === null);
      if (pending) return;
      consentRequests().push({
        id: `creq-${randomUUID()}`,
        profile_id: profileId,
        requested_by: actor,
        types,
        created_at: now().toISOString(),
        resolved_at: null,
        result: null,
      });
      changed();
    },

    async listMyConsentRequests() {
      const mine = new Set(store.profiles.filter((p) => p.account_user_id === actor).map((p) => p.id));
      return consentRequests()
        .filter((r) => mine.has(r.profile_id) && r.resolved_at === null)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((r) => ({ ...r, requested_by_name: userName(r.requested_by) }));
    },

    async resolveConsentRequest(requestId, input) {
      const req = consentRequests().find((r) => r.id === requestId);
      const isSubject = req && store.profiles.some((p) => p.id === req.profile_id && p.account_user_id === actor);
      if (!req || !isSubject) throw new DataAccessError("forbidden", "정보주체 본인만 처리할 수 있습니다.");
      if (req.resolved_at) throw new DataAccessError("invalid", "이미 처리한 요청입니다.");
      if (input.overseas_transfer && !input.sensitive && req.types.includes("sensitive")) {
        throw new DataAccessError("invalid", "민감정보 처리 동의가 먼저입니다.");
      }
      const chosen = { sensitive: input.sensitive && req.types.includes("sensitive"), overseas_transfer: input.overseas_transfer && req.types.includes("overseas_transfer") };
      const result = chosen.sensitive || chosen.overseas_transfer ? "granted" : "declined";
      grantAsSubject(req.profile_id, chosen);
      req.resolved_at = now().toISOString();
      req.result = result;
      audit(actor, req.profile_id, `consent_request.${result}`, `consent_request:${req.id}`);
      changed();
      return result;
    },

    async createUploadDocument(profileId, documentType) {
      editable(profileId);
      if (isConsentWithdrawn(store, profileId, "sensitive")) {
        throw new DataAccessError("forbidden", "민감정보 처리 동의가 철회되어 서류를 올릴 수 없습니다.");
      }
      const doc: HealthDocument = {
        id: `up-${now().getTime()}-${store.documents.length + 1}`,
        profile_id: profileId,
        document_type: documentType,
        document_type_source: "user",
        status: "uploaded",
        issued_at: null,
        institution_name: null,
        uploaded_by: actor,
        created_at: now().toISOString(),
      };
      store.documents.push(doc);
      changed();
      return doc;
    },

    async putDocumentPage(documentId, page: NewDocumentPage, jpeg) {
      const doc = ownUploadingDocument(documentId);
      if (!Number.isInteger(page.page_no) || page.page_no < 1 || page.page_no > MAX_PAGES) {
        throw new DataAccessError("forbidden", "페이지 번호는 1~10입니다.");
      }
      // 버킷 제한(allowed_mime_types = image/jpeg, file_size_limit = 20MB)
      if (jpeg.byteLength > MAX_FILE_BYTES) throw new DataAccessError("invalid", "파일이 20MB를 넘습니다.");
      if (sniffKind(jpeg.subarray(0, 16)) !== "jpeg") throw new DataAccessError("invalid", "JPEG만 올릴 수 있습니다.");
      if (pages().some((p) => p.document_id === documentId && p.page_no === page.page_no)) {
        throw new DataAccessError("invalid", "이미 올린 페이지입니다.");
      }
      const storagePath = documentObjectPath(doc.profile_id, doc.id, page.page_no);
      await objects.put(storagePath, jpeg);
      const confirmed = Boolean(page.mask_confirmed_at);
      const row: DocumentPage = {
        ...page,
        // DB 트리거 stamp_mask_confirmation과 같음: 보낸 시각은 버리고 서버 시각·로그인 사용자로 적는다.
        mask_confirmed_at: confirmed ? now().toISOString() : null,
        mask_confirmed_by: confirmed ? actor : null,
        id: `${doc.id}-p${page.page_no}`,
        document_id: doc.id,
        storage_path: storagePath,
        masked_at: null,
        hidden_at: null,
        created_at: now().toISOString(),
      };
      pages().push(row);
      changed();
      return row;
    },

    async enqueueMaskCheck(documentId, pageCount) {
      const doc = ownUploadingDocument(documentId);
      if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_PAGES) {
        throw new DataAccessError("invalid", "페이지 수는 1~10입니다.");
      }
      const docPages = pages().filter((p) => p.document_id === documentId);
      for (let n = 1; n <= pageCount; n += 1) {
        const p = docPages.find((x) => x.page_no === n);
        if (!p || p.storage_path !== documentObjectPath(doc.profile_id, doc.id, n) || !(await objects.has(p.storage_path))) {
          throw new DataAccessError("invalid", "페이지 행이나 이미지가 빠졌습니다.");
        }
      }
      if (docPages.length !== pageCount) throw new DataAccessError("invalid", "페이지 수가 맞지 않습니다.");
      if (docPages.some((p) => p.mask_regions.length === 0 && !p.no_identifier_confirmed)) {
        throw new DataAccessError("invalid", "가린 곳이 없는 페이지는 \"번호 없음\" 확인이 필요합니다.");
      }
      if (MASK_CONFIRM_REQUIRED && docPages.some((p) => !p.mask_confirmed_at)) {
        throw new DataAccessError("invalid", "모든 페이지에서 가린 곳 확인이 필요합니다.");
      }
      const jobs = (store.jobs ??= []);
      for (let n = 1; n <= pageCount; n += 1) {
        jobs.push({
          id: `job-${doc.id}-${n}`,
          kind: "mask_check",
          document_id: doc.id,
          page_no: n,
          status: "queued",
          attempts: 0,
          run_after: now().toISOString(),
          locked_until: null,
          last_error_code: null,
          created_at: now().toISOString(),
        });
      }
      doc.status = "verifying";
      changed();
      return doc;
    },

    async getUploadStatus(documentId) {
      const doc = store.documents.find((d) => d.id === documentId);
      if (!doc || !access(doc.profile_id)) throw new DataAccessError("not_found", "서류를 찾을 수 없습니다.");
      return { status: doc.status, failure_code: doc.failure_code ?? null };
    },

    async canViewPage(pageId) {
      const page = pages().find((p) => p.id === pageId);
      const doc = page && store.documents.find((d) => d.id === page.document_id);
      if (!page || !doc || !access(doc.profile_id)) return null;
      if (page.hidden_at !== null || page.masked_at === null) return null;
      // F-11-R5: sensitive 철회 뒤에는 서명 URL을 발급하지 않는다
      if (isConsentWithdrawn(store, doc.profile_id, "sensitive")) return null;
      return (await objects.has(page.storage_path)) ? page.storage_path : null;
    },

    async reportIssue(pageId, kind) {
      const page = pages().find((p) => p.id === pageId);
      const doc = page && store.documents.find((d) => d.id === page.document_id);
      if (!page || !doc || !access(doc.profile_id)) throw new DataAccessError("not_found", "페이지를 찾을 수 없습니다.");
      if (kind !== "masking_miss" && kind !== "extraction_error") throw new DataAccessError("invalid", "신고 유형이 없습니다.");
      const t = now().toISOString();
      const id = randomUUID();
      (store.issue_reports ??= []).push({
        id,
        document_id: doc.id,
        page_no: page.page_no,
        kind,
        reported_by: actor,
        created_at: t,
        resolved_at: null,
      });
      if (kind === "masking_miss" && page.hidden_at === null) page.hidden_at = t;
      (store.audit_logs ??= []).push({
        actor_user_id: actor,
        profile_id: doc.profile_id,
        action: "issue_reported",
        target: `issue_report:${id}`,
        created_at: t,
      });
      (store.ops_alerts ??= []).push({ id: `alert-${id}`, kind: "issue_reported", document_id: doc.id, created_at: t });
      changed();
    },

    async getReview(documentId) {
      const doc = store.documents.find((d) => d.id === documentId);
      const a = doc && access(doc.profile_id);
      if (!doc || !a) throw new DataAccessError("not_found", "서류를 찾을 수 없습니다.");
      // 가장 최근 done 추출(같은 시각이면 나중에 넣은 행).
      const extraction =
        (store.extractions ?? [])
          .filter((e) => e.document_id === documentId && e.status === "done")
          .reduce<DemoExtraction | null>((best, e) => (!best || e.created_at >= best.created_at ? e : best), null);
      const fields = extraction ? (store.extraction_fields ?? []).filter((f) => f.extraction_id === extraction.id) : [];
      const records = store.records.filter((r) => r.profile_id === doc.profile_id && r.user_confirmed);
      const rxRecordIds = new Set(
        records
          .filter((r) => store.documents.find((d2) => d2.id === r.source_document_id)?.document_type === "prescription")
          .map((r) => r.id),
      );
      const medications = store.medications.filter((m) => m.profile_id === doc.profile_id);
      return {
        document: doc,
        can_edit: a.can_edit,
        extraction,
        fields,
        pages: pages()
          .filter((p) => p.document_id === documentId && p.hidden_at === null && p.masked_at !== null)
          .sort((x, y) => x.page_no - y.page_no)
          .map((p) => ({ id: p.id, page_no: p.page_no })),
        medications,
        prescription_backed: Object.fromEntries(medications.map((m) => [m.id, m.source_record_ids.some((id) => rxRecordIds.has(id))])),
        records,
      };
    },

    async saveManualExtraction(documentId, rows, schemaVersion) {
      const doc = store.documents.find((d) => d.id === documentId);
      if (!doc || !access(doc.profile_id)) throw new DataAccessError("not_found", "서류를 찾을 수 없습니다.");
      editable(doc.profile_id);
      const allowed =
        doc.status === "manual" || doc.status === "needs_review" || (doc.status === "failed" && doc.failure_code === "extract_failed");
      if (!allowed) throw new DataAccessError("invalid", "수동 입력할 수 없는 상태입니다.");
      if (rows.length === 0) throw new DataAccessError("invalid", "필드가 없습니다.");
      const visible = new Set(pages().filter((p) => p.document_id === documentId && p.hidden_at === null).map((p) => p.page_no));
      if (rows.some((r) => !visible.has(r.source_page))) throw new DataAccessError("invalid", "출처 페이지가 맞지 않습니다.");
      const id = `ext-manual-${now().getTime()}-${(store.extractions ?? []).length + 1}`;
      (store.extractions ??= []).push({
        id,
        document_id: documentId,
        job_id: null,
        status: "done",
        provider: "manual",
        model_id: "manual",
        prompt_version: "manual",
        schema_version: schemaVersion,
        raw_json: null,
        validation_report: null,
        error_code: null,
        latency_ms: null,
        input_tokens: null,
        output_tokens: null,
        cost_usd: null,
        created_at: now().toISOString(),
      });
      const fields = (store.extraction_fields ??= []);
      rows.forEach((r, i) =>
        fields.push({
          id: `${id}-f${i}`,
          extraction_id: id,
          field_path: r.field_path,
          value_json: r.value_json,
          confirmed_value_json: null,
          absent_reason: r.absent_reason,
          confidence: 1,
          risk_tier: r.risk_tier,
          validation_status: r.validation_status,
          needs_attention: r.needs_attention,
          source_page: r.source_page,
          bbox: null,
        }),
      );
      changed();
      return id;
    },

    async confirmDocument({ document_id, extraction_id, values, plan }) {
      const doc = store.documents.find((d) => d.id === document_id);
      if (!doc || !access(doc.profile_id)) throw new DataAccessError("not_found", "서류를 찾을 수 없습니다.");
      editable(doc.profile_id);
      const allowed =
        doc.status === "manual" || doc.status === "needs_review" || (doc.status === "failed" && doc.failure_code === "extract_failed");
      if (!allowed) throw new DataAccessError("invalid", "확인할 수 없는 상태입니다.");
      const extraction = (store.extractions ?? []).find((e) => e.id === extraction_id);
      if (!extraction || extraction.document_id !== document_id || extraction.status !== "done") {
        throw new DataAccessError("invalid", "이 서류의 추출 결과가 아닙니다.");
      }
      if (plan.conflicts.length > 0 || plan.errors.length > 0) throw new DataAccessError("invalid", "확인이 끝나지 않았습니다.");
      const targets = new Map(store.medications.map((m) => [m.id, m]));
      for (const op of plan.medications) {
        if (op.op === "merge" && !["auto", "use_existing", "use_new"].includes(op.decision)) {
          throw new DataAccessError("invalid", "알 수 없는 약 처리입니다.");
        }
        const target = op.op === "merge" ? targets.get(op.medication_id) : op.separate_from ? targets.get(op.separate_from) : null;
        if ((op.op === "merge" || op.separate_from) && (!target || target.profile_id !== doc.profile_id || target.source_kind !== "document")) {
          throw new DataAccessError("invalid", "합칠 약이 이 프로필의 서류 약이 아닙니다.");
        }
      }

      const fields = (store.extraction_fields ?? []).filter((f) => f.extraction_id === extraction_id);
      for (const f of fields) f.confirmed_value_json = f.field_path in values ? values[f.field_path] : f.value_json;
      const fieldId = new Map(fields.map((f) => [f.field_path, f.id]));
      const stamp = now().getTime();
      const recordIds = new Map<number, string>();
      for (const r of plan.records) {
        const id = `rec-${stamp}-${store.records.length + 1}`;
        recordIds.set(r.key, id);
        store.records.push({
          id,
          profile_id: doc.profile_id,
          record_type: r.record_type,
          occurred_on: r.occurred_on,
          institution_name: r.institution_name ?? "",
          title: r.title,
          department_code: r.department_code,
          department_raw: r.department_raw,
          department_source: r.department_source,
          code_system: r.code_system,
          code: r.code,
          user_confirmed: true,
          source_document_id: doc.id,
          source_field_ids: r.source_field_paths.map((p) => fieldId.get(p)).filter((x): x is string => Boolean(x)),
        });
      }
      const audit = (action: string, target: string) =>
        (store.audit_logs ??= []).push({ actor_user_id: actor, profile_id: doc.profile_id, action, target, created_at: now().toISOString() });
      for (const op of plan.medications) {
        const recordId = recordIds.get(op.line.record_key);
        if (!recordId) throw new DataAccessError("invalid", "약의 출처 기록이 없습니다.");
        if (op.op === "merge") {
          const m = targets.get(op.medication_id)!;
          const stopped = m.status === "stopped_by_user";
          Object.assign(m, op.set);
          // 사용자가 그만둔 약은 병합으로 되살리지 않는다
          if (stopped) m.status = "stopped_by_user";
          m.status_confirmed_at = now().toISOString();
          if (!m.source_record_ids.includes(recordId)) m.source_record_ids.push(recordId);
          audit(op.decision === "auto" ? "medication_merged" : `medication_merged_${op.decision}`, `medication:${m.id}`);
        } else {
          const l = op.line;
          const id = `med-${stamp}-${store.medications.length + 1}`;
          store.medications.push({
            id,
            profile_id: doc.profile_id,
            source_record_ids: [recordId],
            source_kind: "document",
            drug_name_raw: l.drug_name_raw,
            drug_code: l.drug_code,
            dose_per_time: l.dose_per_time,
            dose_unit: l.dose_unit,
            times_per_day: l.times_per_day,
            total_days: l.total_days,
            instructions_raw: l.instructions_raw,
            is_prn: l.is_prn,
            course_start: l.course_start,
            expected_end_date: l.expected_end_date,
            status: l.status,
            status_confirmed_at: now().toISOString(),
          });
          if (op.separate_from) audit("medication_kept_separate", `medication:${id}`);
        }
      }
      doc.status = "confirmed";
      doc.failure_code = null;
      const issued = values.issued_at ?? fields.find((f) => f.field_path === "issued_at")?.value_json;
      const inst = values.institution ?? fields.find((f) => f.field_path === "institution")?.value_json;
      if (typeof issued === "string") doc.issued_at = issued;
      if (typeof inst === "string") doc.institution_name = inst;
      audit("document_confirmed", `document:${doc.id}`);
      changed();
    },

    // ── 알림(S4-5). 8.5 RLS와 같다: 구독·설정은 본인 것만, 설정은 볼 수 있는 프로필만 ──

    async getNotificationSettings() {
      const prefs = (store.notification_prefs ?? []).filter((p) => p.recipient_user_id === actor);
      const profiles = store.profiles.map((p) => access(p.id)).filter((a): a is AccessibleProfile => a !== null);
      profiles.sort((a, b) => Number(b.is_self) - Number(a.is_self));
      return {
        profiles: profiles.map((profile) => {
          const mine = prefs.filter((p) => p.profile_id === profile.profile.id);
          const of = (kind: NotificationKind) => mine.find((p) => p.kind === kind);
          return {
            profile,
            dose: of("dose")?.enabled ?? DEFAULT_ENABLED.dose,
            // 본인 프로필은 미복용 알림을 두지 않는다(F-15-R2 ②는 보호자에게)
            missed_dose: profile.is_self ? false : (of("missed_dose")?.enabled ?? DEFAULT_ENABLED.missed_dose),
            quiet_start: mine[0]?.quiet_start ?? DEFAULT_QUIET.start,
            quiet_end: mine[0]?.quiet_end ?? DEFAULT_QUIET.end,
            saved: mine.length > 0,
          };
        }),
        subscription_count: (store.push_subscriptions ?? []).filter((s) => s.user_id === actor).length,
      };
    },

    async saveNotificationPrefs(profileId, input) {
      const a = viewable(profileId);
      if (!isTimeOfDay(input.quiet_start) || !isTimeOfDay(input.quiet_end)) {
        throw new DataAccessError("invalid", "조용한 시간을 확인해 주세요.");
      }
      const prefs = (store.notification_prefs ??= []);
      for (const kind of NOTIFICATION_KINDS) {
        const enabled = kind === "missed_dose" && a.is_self ? false : input[kind];
        const row = prefs.find((p) => p.profile_id === profileId && p.recipient_user_id === actor && p.kind === kind);
        if (row) Object.assign(row, { enabled, quiet_start: input.quiet_start, quiet_end: input.quiet_end });
        else
          prefs.push({
            id: randomUUID(),
            profile_id: profileId,
            recipient_user_id: actor,
            kind,
            enabled,
            quiet_start: input.quiet_start,
            quiet_end: input.quiet_end,
          });
      }
      changed();
    },

    async addPushSubscription(input) {
      if (!isAllowedPushEndpoint(input.endpoint) || !input.p256dh || !input.auth) {
        throw new DataAccessError("invalid", "알림 구독 정보가 올바르지 않습니다.");
      }
      // unique(endpoint): 내 구독을 다시 하면 지우고 다시 넣는다. 다른 사용자의 같은 주소는 건드리지 않는다(RLS delete는 본인 것만).
      const all = (store.push_subscriptions ??= []);
      if (all.some((s) => s.endpoint === input.endpoint && s.user_id !== actor)) {
        throw new DataAccessError("invalid", "알림 구독 정보가 올바르지 않습니다.");
      }
      const subs = all.filter((s) => s.endpoint !== input.endpoint);
      // 사용자마다 구독 5개까지(DB 트리거)
      if (subs.filter((s) => s.user_id === actor).length >= MAX_PUSH_SUBSCRIPTIONS) {
        throw new DataAccessError("invalid", "알림을 받을 기기는 5개까지입니다.");
      }
      subs.push({ id: randomUUID(), user_id: actor, created_at: now().toISOString(), ...input });
      store.push_subscriptions = subs;
      changed();
    },

    async removePushSubscription(endpoint) {
      const before = store.push_subscriptions ?? [];
      store.push_subscriptions = before.filter((s) => !(s.endpoint === endpoint && s.user_id === actor));
      if (store.push_subscriptions.length !== before.length) changed();
    },

    // ── 동의 철회·삭제 요청(S5-2). DB의 동의 철회 트리거·request_deletion·my_deletion_requests와 같은 규칙 ──

    async listMyConsents() {
      const own = ownProfile();
      if (!own) return [];
      return MVP_CONSENT_TYPES.map((type) => {
        const rows = consents()
          .filter((c) => c.profile_id === own.id && c.type === type && c.granted_by_user_id === actor)
          .sort((a, b) => b.granted_at.localeCompare(a.granted_at));
        const row = rows.find((c) => c.withdrawn_at === null) ?? rows[0];
        return { type, current: row ? { version: row.version, granted_at: row.granted_at, withdrawn_at: row.withdrawn_at } : null };
      });
    },

    async withdrawConsent(type) {
      const own = ownProfile();
      if (!own) throw new DataAccessError("not_found", "본인 프로필이 없습니다.");
      const active = consents().filter(
        (c) => c.profile_id === own.id && c.type === type && c.granted_by_user_id === actor && c.withdrawn_at === null,
      );
      if (active.length === 0) throw new DataAccessError("invalid", "철회할 동의가 없습니다.");
      const t = now().toISOString();
      for (const c of active) {
        c.withdrawn_at = t;
        audit(actor, own.id, "consent.withdraw", `consent:${type}`);
      }
      // F-11-R5: sensitive 철회만 링크·초대 토큰을 즉시 무효화한다(overseas_transfer는 이후 추출만 멈춤)
      if (type === "sensitive") {
        for (const link of shareLinks()) {
          if (link.profile_id === own.id && link.revoked_at === null) {
            link.revoked_at = t;
            audit(actor, own.id, "share_link.revoke_auto", `share_link:${link.id}`);
          }
        }
        store.invitations = invitations().filter((i) => !(i.profile_id === own.id && i.accepted_at === null && i.rejected_at === null));
      }
      changed();
    },

    async requestDeletion(scope, profileId) {
      const t = now().toISOString();
      if (scope === "profile") {
        const p = store.profiles.find((x) => x.id === profileId);
        // can_manage_consent: 정보주체 본인 또는 관리 프로필의 is_manager
        if (!p || !(p.account_user_id === actor || (p.account_user_id === null && isManager(p.id)))) {
          throw new DataAccessError("forbidden", "이 프로필의 삭제는 정보주체 본인만 요청할 수 있습니다.");
        }
        markProfileDeletion(p, "profile", t);
        changed();
        return;
      }
      if (scope !== "account") throw new DataAccessError("invalid", "삭제 범위를 확인해 주세요.");
      // TR-1: 내가 마지막 관리자인 관리 프로필이 있으면 관리자 이전·프로필 삭제가 먼저다(F-11-R3)
      const lastManagerOf = store.profile_access.some(
        (a) =>
          a.user_id === actor &&
          !a.revoked_at &&
          a.is_manager &&
          store.profiles.some((p) => p.id === a.profile_id && p.account_user_id === null && !p.deletion_requested_at) &&
          !store.profile_access.some((o) => o !== a && o.profile_id === a.profile_id && o.is_manager && !o.revoked_at),
      );
      if (lastManagerOf) throw new DataAccessError("invalid", "관리하는 프로필의 관리자를 넘기거나 프로필 삭제를 먼저 요청해 주세요.");

      const own = store.profiles.find((p) => p.account_user_id === actor);
      if (own) markProfileDeletion(own, "account", t);
      for (const a of store.profile_access) {
        if (a.user_id === actor && !a.revoked_at) {
          a.revoked_at = t;
          audit(actor, a.profile_id, "profile_access.revoke", `user:${actor}`);
        }
      }
      for (const link of shareLinks()) {
        if (link.created_by === actor && link.revoked_at === null) {
          link.revoked_at = t;
          audit(actor, link.profile_id, "share_link.revoke_auto", `share_link:${link.id}`);
        }
      }
      for (const pref of store.notification_prefs ?? []) if (pref.recipient_user_id === actor) pref.enabled = false;
      store.push_subscriptions = (store.push_subscriptions ?? []).filter((s) => s.user_id !== actor);
      const jobs = (store.jobs ??= []);
      if (!jobs.some((j) => j.kind === "ban_user" && j.user_id === actor)) {
        jobs.push({
          id: `job-ban-${randomUUID()}`,
          kind: "ban_user",
          document_id: null,
          page_no: null,
          user_id: actor,
          status: "queued",
          attempts: 0,
          run_after: t,
          locked_until: null,
          last_error_code: null,
          created_at: t,
        });
      }
      changed();
    },

    async listDeletionRequests() {
      const banned = Boolean(store.users.find((u) => u.id === actor)?.banned_at);
      const accountRequested = (store.jobs ?? []).some((j) => j.kind === "ban_user" && j.user_id === actor);
      const out: DeletionRequest[] = [];
      for (const p of store.profiles) {
        const at = p.deletion_requested_at;
        if (!at || !(p.account_user_id === actor || isManager(p.id))) continue;
        const isSelf = p.account_user_id === actor;
        out.push({
          profile_id: p.id,
          display_name: p.display_name,
          is_self: isSelf,
          requested_at: at,
          purge_due_on: kstDate(new Date(Date.parse(at) + DELETION_RETENTION_DAYS * 86_400_000)),
          login_blocked: isSelf && accountRequested ? banned : null,
        });
      }
      return out.sort((a, b) => b.requested_at.localeCompare(a.requested_at));
    },
  };
}
