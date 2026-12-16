// 화면이 쓰는 도메인 타입. 열 이름은 PRD 8.2와 같게 둔다(나중에 Supabase 구현으로 바꿀 때 그대로 쓰기 위함).
import type { SharedCard } from "@/lib/share/link";

export type UserAccount = {
  id: string;
  display_name: string;
  /** [시연] ban_user 작업이 끝난 시각(S5-2). 실제는 Supabase Auth의 차단이다. */
  banned_at?: string | null;
};

export type Profile = {
  id: string;
  account_user_id: string | null;
  display_name: string;
  birth_date: string;
  /** 삭제 요청 접수 시각(F-11-R4). 설정되면 누구에게도 보이지 않는다. */
  deletion_requested_at?: string | null;
};

export type ProfileAccess = {
  profile_id: string;
  user_id: string;
  can_view: boolean;
  can_edit: boolean;
  is_manager: boolean;
  /** 시연 데이터의 호칭(딸, 아들 등). PRD 8.2에는 없고 화면 표시용이다. */
  relation_label: string | null;
  /** 권한 철회 시각(S4-4). 설정되면 이 권한은 없는 것으로 보고, 다시 초대를 수락하면 null로 살린다. */
  revoked_at?: string | null;
  /** 권한을 준 사람(초대한 관리자). */
  granted_by?: string | null;
};

/** 권한 프리셋 2개(F-07-R2): 보기 = can_view, 보기+편집 = can_view·can_edit. */
export type AccessPreset = "view" | "view_edit";

/** PRD 8.2 invitations(0a는 kind = access만). 토큰 원문은 저장하지 않는다(F-07-R1). */
export type Invitation = {
  id: string;
  token_hash: string;
  profile_id: string;
  kind: "access";
  preset: AccessPreset;
  created_by: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  rejected_at: string | null;
};

/** 가족·권한 화면용(token_hash 없음. DB 열 권한과 같다). */
export type InvitationSummary = Omit<Invitation, "token_hash">;

/** get_invitation 상태(SCR-18). invalid = 만든 사람이 더는 관리자가 아님. */
export type InvitationStatus = "ok" | "expired" | "accepted" | "rejected" | "invalid" | "not_found";

/** 정보주체 본인이 준 유효 동의(TR-5 기준). */
export type SubjectConsent = { sensitive: boolean; overseas_transfer: boolean };

/** 초대 수락 화면(SCR-18) 재료. 건강정보는 없다. */
export type InvitationView = {
  status: InvitationStatus;
  inviter_name: string | null;
  profile_display_name: string | null;
  preset: AccessPreset | null;
  expires_at: string | null;
  /** 정보주체 본인 동의 상태(F-07-R9). */
  subject_consent: SubjectConsent | null;
};

export type SubjectConsentType = "sensitive" | "overseas_transfer";

/** PRD 8.2 consents(시연 저장소). */
export type DemoConsent = {
  id: string;
  profile_id: string;
  granted_by_user_id: string;
  type: SubjectConsentType | "terms";
  version: string;
  granted_at: string;
  withdrawn_at: string | null;
};

/** 동의 상태 화면(SCR-19, F-11-R1): 항목별 가장 최근 동의 행. 받은 적이 없으면 null. */
export type ConsentStatus = {
  type: DemoConsent["type"];
  current: Pick<DemoConsent, "version" | "granted_at" | "withdrawn_at"> | null;
};

/** 삭제 진행 상태(F-11-R4). purge_due_on은 접수 + 30일(Q-24 기본값)의 KST 날짜. */
export type DeletionRequest = {
  profile_id: string;
  display_name: string;
  is_self: boolean;
  requested_at: string;
  purge_due_on: string;
  /** 계정 삭제를 요청한 본인 프로필 행만: ban_user 작업이 끝나 로그인이 막혔는지. 그 밖에는 null. */
  login_blocked: boolean | null;
};

/** PRD 8.2 consent_requests: 편집자가 정보주체 본인에게 보낸 동의 요청(F-01-R10, F-07-R9). */
export type ConsentRequest = {
  id: string;
  profile_id: string;
  requested_by: string;
  types: SubjectConsentType[];
  created_at: string;
  resolved_at: string | null;
  result: "granted" | "declined" | null;
};

/** 정보주체 화면용: 요청한 사람 이름을 붙인 대기 중 요청. */
export type PendingConsentRequest = ConsentRequest & { requested_by_name: string };

export type DocumentType =
  | "medical_receipt"
  | "itemized_bill"
  | "prescription"
  | "pharmacy_receipt"
  | "diagnosis_certificate"
  | "other";

export type HealthDocument = {
  id: string;
  profile_id: string;
  document_type: DocumentType;
  /** PRD 8.2 documents.status. 시드는 confirmed만 만들고, 업로드한 서류는 uploaded → verifying으로 간다. */
  status: "uploaded" | "verifying" | "extracting" | "needs_review" | "confirmed" | "failed" | "manual";
  /** 추출 전(업로드 직후)에는 null. */
  issued_at: string | null;
  institution_name: string | null;
  /** 올린 사람. 시드 서류는 없음. */
  uploaded_by?: string | null;
  document_type_source?: "model" | "user" | null;
  /** failed 사유(8.2). 워커만 쓴다. */
  failure_code?: DocumentFailureCode | null;
  /** 모든 페이지가 가림 확인을 통과했을 때만 true(TR-4). 워커만 쓴다. */
  identifier_masked?: boolean;
  /** 업로드한 서류만(미완료 업로드 정리 기준). */
  created_at?: string;
};

export type DocumentFailureCode = "mask_check_failed" | "identifier_detected" | "file_check_failed" | "extract_failed";

/** 화면이 조회하는 업로드 상태(F-01-R13: 화면은 documents.status만 본다). */
export type UploadStatus = { status: HealthDocument["status"]; failure_code: DocumentFailureCode | null };

/** PRD 8.2 document_pages. 기기에서 칠한 이미지 1장 = 1행. */
export type StoredRegion = { kind: "rrn" | "name" | "manual"; x: number; y: number; w: number; h: number };

export type DocumentPage = {
  id: string;
  document_id: string;
  page_no: number;
  /** documents 버킷 경로 {profile_id}/{document_id}/{page}.jpg */
  storage_path: string;
  mask_regions: StoredRegion[];
  template_id: string | null;
  no_identifier_confirmed: boolean;
  sha256: string;
  width_px: number;
  height_px: number;
  /**
   * 업로더의 가린 곳 확인 시각·확인한 사람(직접 가리기 확인 필수, 2026-12-16). 저장소가 서버 시각·로그인 사용자로 적는다.
   * 이 결정 전에 만든 시연 상태 파일·고정 데이터에는 없을 수 있다.
   */
  mask_confirmed_at?: string | null;
  mask_confirmed_by?: string | null;
  /** 워커 가림 확인 통과 시각(S1-4). */
  masked_at: string | null;
  hidden_at: string | null;
  created_at: string;
};

/** F-13 신고 유형(8.2 issue_kind). */
export type IssueKind = "masking_miss" | "extraction_error";

/** F-13-R3 신고: 유형·서류·쪽·신고자·시각만(값·자유 텍스트 없음). */
export type IssueReport = {
  id: string;
  document_id: string;
  page_no: number;
  kind: IssueKind;
  reported_by: string;
  created_at: string;
  resolved_at: string | null;
};

export type NewDocumentPage = Pick<
  DocumentPage,
  "page_no" | "mask_regions" | "template_id" | "no_identifier_confirmed" | "mask_confirmed_at" | "sha256" | "width_px" | "height_px"
>;

/** PRD 8.2 jobs(값·본문 없음). 시연 저장소가 넣고 lib/worker가 처리한다. S1-3 상태 파일에는 뒤 4개 열이 없을 수 있다. */
export type DemoJob = {
  id: string;
  kind: "mask_check" | "extract" | "purge_stale_upload" | "notify" | "ban_user";
  document_id: string | null;
  page_no: number | null;
  /** ban_user 작업의 대상 사용자(S5-2). */
  user_id?: string | null;
  status: "queued" | "running" | "done" | "failed";
  attempts?: number;
  run_after?: string;
  locked_until?: string | null;
  last_error_code?: string | null;
  created_at: string;
};

/** PRD 8.2 extractions(시연 저장소). 원가 계측 열 포함(NFR-18). */
export type DemoExtraction = {
  id: string;
  document_id: string;
  job_id: string | null;
  status: "pending" | "done" | "failed";
  provider: string;
  model_id: string;
  prompt_version: string;
  schema_version: string;
  raw_json: unknown;
  validation_report: unknown;
  error_code: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  created_at: string;
};

/** PRD 8.2 extraction_fields(시연 저장소). 값 열 이름은 DB와 같다. */
export type DemoExtractionField = {
  id: string;
  extraction_id: string;
  field_path: string;
  value_json: unknown;
  confirmed_value_json: unknown;
  absent_reason: "not_on_document" | "unreadable" | "masked" | null;
  confidence: number;
  risk_tier: "critical" | "standard";
  validation_status: "pass" | "fail" | "not_applicable";
  needs_attention: boolean;
  source_page: number;
  bbox: [number, number, number, number] | null;
};

export type RecordType = "visit" | "prescription" | "diagnosis" | "surgery" | "test";

export type HealthRecord = {
  id: string;
  profile_id: string;
  record_type: RecordType;
  occurred_on: string;
  institution_name: string;
  title: string;
  /** 진료과 기준표 코드(D-09, null = 미분류). S2-2에서 추가, 시드 기록에는 없을 수 있다. */
  department_code?: string | null;
  department_raw: string | null;
  department_source: "document" | "same_day_visit" | "institution_name" | "user" | null;
  code_system?: "KCD" | null;
  code?: string | null;
  user_confirmed: boolean;
  source_document_id: string;
  /** 근거 extraction_fields id. */
  source_field_ids?: string[];
};

export type MedicationStatus = "active" | "ended" | "stopped_by_user" | "unknown";

export type Medication = {
  id: string;
  profile_id: string;
  source_record_ids: string[];
  source_kind: "document" | "self_report";
  drug_name_raw: string;
  drug_code?: string | null;
  /** 약봉투(조제 영수증)에는 1회량·횟수가 없어 null일 수 있다(8.6). */
  dose_per_time: number | null;
  dose_unit: string | null;
  times_per_day: number | null;
  total_days: number | null;
  instructions_raw: string | null;
  is_prn: boolean;
  course_start: string;
  /** 총 일수를 모르면 null. */
  expected_end_date: string | null;
  status: MedicationStatus;
  /** 등록·재확인 시각(F-05-R7 30일 판정, F-04-R1 ③). S3-1에서 추가: 예전 시연 상태 파일에는 없을 수 있다(없으면 처방일로 본다). */
  status_confirmed_at?: string;
  /** 직접 등록 약(self_report, F-12 Stage 1)의 카드 포함. 서류 약은 보지 않는다. */
  include_in_card?: boolean;
};

export type MedicationSchedule = {
  id: string;
  medication_id: string;
  time_of_day: string;
  activated_at: string;
};

export type MedicationDose = {
  id: string;
  medication_id: string;
  /** 시각을 바꾼 뒤 남은(체크된) dose는 null일 수 있다(S4-1). */
  schedule_id: string | null;
  /** timestamptz(+09:00). */
  scheduled_at: string;
};

export type MedicationLog = {
  id: string;
  profile_id: string;
  medication_id: string;
  /** null = 필요할 때 먹는 약(PRN) 수동 기록(F-05-R2). */
  dose_id: string | null;
  taken_at: string;
  checked_by: string;
  canceled_at: string | null;
};

export type Symptom = {
  id: string;
  profile_id: string;
  body_part: string;
  severity: number;
  started_on: string;
  note: string;
  include_in_card: boolean;
};

export type SelfReportCategory = "allergy" | "past_history" | "surgery_history" | "other";

export type SelfReport = {
  id: string;
  profile_id: string;
  category: SelfReportCategory;
  content: string;
  reported_by: string;
  reported_at: string;
  include_in_card: boolean;
};

/** 공유 링크(8.2 share_links, S3-2). 토큰 원문은 저장하지 않는다(F-04-R5). */
export type ShareLink = {
  id: string;
  token_hash: string;
  profile_id: string;
  created_by: string;
  /** 생성 순간의 카드(F-04-R12). 만료·폐기 뒤 파기하면 null(F-04-R10). */
  card_snapshot: SharedCard | null;
  card_schema_version: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  snapshot_purged_at: string | null;
  /** '소금$해시'. 없으면 PIN 없는 링크. */
  pin_hash: string | null;
  pin_fail_count: number;
  locked_at: string | null;
  max_views: number | null;
  view_count: number;
};

/** 공유 관리 화면용(token_hash·pin_hash·card_snapshot 없음. DB 열 권한과 같다). */
export type ShareLinkSummary = Omit<ShareLink, "token_hash" | "pin_hash" | "card_snapshot"> & {
  has_pin: boolean;
  created_by_name: string;
};

/** 메모리 저장소의 전체 상태. `npm run seed`가 seed/demo.json에서 만든다. */
export type DemoStore = {
  format: 1;
  generated_on: string;
  current_user_id: string;
  users: UserAccount[];
  profiles: Profile[];
  profile_access: ProfileAccess[];
  documents: HealthDocument[];
  records: HealthRecord[];
  medications: Medication[];
  medication_schedules: MedicationSchedule[];
  medication_doses: MedicationDose[];
  medication_logs: MedicationLog[];
  symptoms: Symptom[];
  self_reports: SelfReport[];
  /** S1-3에서 추가. 예전 상태 파일에는 없을 수 있다. */
  document_pages?: DocumentPage[];
  jobs?: DemoJob[];
  /** S2-1에서 추가. */
  extractions?: DemoExtraction[];
  extraction_fields?: DemoExtractionField[];
  /** 운영자 경보(값 없음). */
  ops_alerts?: { id: string; kind: string; document_id: string | null; created_at: string }[];
  /** S2-2에서 추가: 감사 기록(행위·대상만, 값 없음). 시연 저장소는 가명 대신 사용자 ID를 둔다. */
  audit_logs?: { actor_user_id: string; profile_id: string; action: string; target: string | null; created_at: string }[];
  /** S3-2에서 추가: 공유 링크. 열람 감사의 주체는 사람이 아니라 `share_link:<링크 ID>`로 남긴다. */
  share_links?: ShareLink[];
  /** S4-4에서 추가: 가족 초대·정보주체 동의·동의 요청. */
  invitations?: Invitation[];
  consents?: DemoConsent[];
  consent_requests?: ConsentRequest[];
  /** S5-1에서 추가: 신고(F-13). */
  issue_reports?: IssueReport[];
  /** S4-5에서 추가: 웹 푸시 구독·알림 설정·발송 기록(F-15). 발송 기록에 약 이름·본문은 없다. */
  push_subscriptions?: PushSubscriptionRow[];
  notification_prefs?: NotificationPref[];
  notification_deliveries?: NotificationDelivery[];
};

/** PRD 8.2 push_subscriptions. 재구독은 삭제 후 추가(update 없음). */
export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent_family: string | null;
  created_at: string;
};

export type NewPushSubscription = Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth" | "user_agent_family">;

export type NotificationKindName = "dose" | "missed_dose";

/** PRD 8.2 notification_prefs. 수신자 본인이 프로필·종류별로 정한다(F-15-R3). quiet는 KST HH:MM. */
export type NotificationPref = {
  id: string;
  profile_id: string;
  recipient_user_id: string;
  kind: NotificationKindName;
  enabled: boolean;
  quiet_start: string;
  quiet_end: string;
};

/** PRD 8.2 notification_deliveries. 시연 저장소는 가명 대신 사용자 ID를 recipient_ref에 둔다. */
export type NotificationDelivery = {
  id: string;
  dose_id: string;
  kind: NotificationKindName;
  recipient_ref: string;
  channel: "web_push";
  template_id: string;
  status: "pending" | "sent" | "failed" | "gone";
  scheduled_for: string;
  sent_at: string | null;
  latency_ms: number | null;
};

/** 알림 설정 화면(SCR-21) 재료: 볼 수 있는 프로필마다 설정(저장 전이면 기본값). */
export type NotificationSettings = {
  profiles: {
    profile: AccessibleProfile;
    dose: boolean;
    missed_dose: boolean;
    quiet_start: string;
    quiet_end: string;
    saved: boolean;
  }[];
  subscription_count: number;
};

export type NotificationPrefsInput = { dose: boolean; missed_dose: boolean; quiet_start: string; quiet_end: string };

/** 확인 화면(SCR-05)이 읽는 서류 1건의 추출 결과와 판정 재료. */
export type ReviewData = {
  document: HealthDocument;
  can_edit: boolean;
  /** 가장 최근 done 추출(수동 입력 포함). 없으면 null. */
  extraction: DemoExtraction | null;
  fields: DemoExtractionField[];
  /** 볼 수 있는(가림 확인 통과, 숨기지 않은) 페이지. */
  pages: { id: string; page_no: number }[];
  /** 같은 프로필의 약(병합 판정 MG-1~5). */
  medications: Medication[];
  /** 약 id → 출처 기록 중 처방전 서류가 있는지(MG-2). */
  prescription_backed: Record<string, boolean>;
  /** 같은 프로필의 확정 기록(M-07 ② 같은 날 visit). */
  records: HealthRecord[];
};

/** 현재 사용자가 볼 수 있는 프로필과 그 권한. */
export type AccessibleProfile = {
  profile: Profile;
  is_self: boolean;
  can_edit: boolean;
  relation_label: string | null;
};

export type DoseWithLog = {
  dose: MedicationDose;
  medication: Medication;
  log: (MedicationLog & { checked_by_name: string }) | null;
};

/** 한 프로필에 권한을 가진 사람(가족·권한 화면). */
export type ProfileMember = {
  user_id: string;
  display_name: string;
  is_subject: boolean;
  can_edit: boolean;
  /** 이 프로필의 관리자(S4-4). 마지막 관리자는 철회할 수 없다(TR-1). */
  is_manager: boolean;
  relation_label: string | null;
};

export type RecordDetail = {
  record: HealthRecord;
  document: HealthDocument | null;
  medications: Medication[];
  /** 출처 서류의 볼 수 있는 페이지(숨김 아님·가림 확인 끝). 원본 이동(F-03-R2)은 페이지 id로 30초 URL을 받는다. */
  pages: { id: string; page_no: number }[];
};

/** 타임라인(SCR-06, F-03) 재료: 기록 전부(미확인 포함, 최근 먼저)와 확인 대기 서류. */
export type TimelineData = {
  records: HealthRecord[];
  pending: HealthDocument[];
};

export type MedicationDetail = {
  medication: Medication;
  schedules: MedicationSchedule[];
  can_edit: boolean;
  /** PRN 수동 기록(취소 안 된 것, 최근 먼저 최대 5건). */
  prn_logs: (MedicationLog & { checked_by_name: string })[];
};

export type NewSymptom = Pick<Symptom, "body_part" | "severity" | "started_on" | "note" | "include_in_card">;

export type NewSelfReport = Pick<SelfReport, "category" | "content" | "include_in_card">;
