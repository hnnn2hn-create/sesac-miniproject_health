// 화면이 쓰는 도메인 타입. 열 이름은 PRD 8.2와 같게 둔다(나중에 Supabase 구현으로 바꿀 때 그대로 쓰기 위함).

export type UserAccount = { id: string; display_name: string };

export type Profile = {
  id: string;
  account_user_id: string | null;
  display_name: string;
  birth_date: string;
};

export type ProfileAccess = {
  profile_id: string;
  user_id: string;
  can_view: boolean;
  can_edit: boolean;
  is_manager: boolean;
  /** 시연 데이터의 호칭(딸, 아들 등). PRD 8.2에는 없고 화면 표시용이다. */
  relation_label: string | null;
};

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
  /** 워커 가림 확인 통과 시각(S1-4). */
  masked_at: string | null;
  hidden_at: string | null;
  created_at: string;
};

export type NewDocumentPage = Pick<
  DocumentPage,
  "page_no" | "mask_regions" | "template_id" | "no_identifier_confirmed" | "sha256" | "width_px" | "height_px"
>;

/** PRD 8.2 jobs(값·본문 없음). 시연 저장소가 넣고 lib/worker가 처리한다. S1-3 상태 파일에는 뒤 4개 열이 없을 수 있다. */
export type DemoJob = {
  id: string;
  kind: "mask_check" | "extract" | "purge_stale_upload";
  document_id: string | null;
  page_no: number | null;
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
  department_raw: string | null;
  department_source: "document" | null;
  user_confirmed: boolean;
  source_document_id: string;
};

export type MedicationStatus = "active" | "ended" | "stopped_by_user" | "unknown";

export type Medication = {
  id: string;
  profile_id: string;
  source_record_ids: string[];
  source_kind: "document";
  drug_name_raw: string;
  dose_per_time: number;
  dose_unit: string;
  times_per_day: number;
  total_days: number;
  instructions_raw: string;
  is_prn: boolean;
  course_start: string;
  expected_end_date: string;
  status: MedicationStatus;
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
  schedule_id: string;
  /** timestamptz(+09:00). */
  scheduled_at: string;
};

export type MedicationLog = {
  id: string;
  profile_id: string;
  medication_id: string;
  dose_id: string;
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
  relation_label: string | null;
};

export type RecordDetail = {
  record: HealthRecord;
  document: HealthDocument | null;
  medications: Medication[];
};

export type MedicationDetail = {
  medication: Medication;
  schedules: MedicationSchedule[];
  can_edit: boolean;
};

export type NewSymptom = Pick<Symptom, "body_part" | "severity" | "started_on" | "note" | "include_in_card">;
