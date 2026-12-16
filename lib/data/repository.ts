// 저장소 인터페이스. 화면은 이 인터페이스로만 데이터를 읽고 쓴다(PRD 12장 "화면 먼저 개발과 시연 모드").
// 0a는 메모리 구현(lib/data/memory.ts), 이후 같은 인터페이스의 Supabase 구현으로 바꾼다.
import type { PreVisitCard } from "@/lib/card/aggregate";
import type { FieldRow } from "@/lib/extraction/validate";
import type { ConfirmationPlan } from "@/lib/records/confirm";
import type { MvpConsentType } from "@/lib/consent";
import type { SharedCard, ShareStatus } from "@/lib/share/link";
import type {
  AccessibleProfile,
  ConsentStatus,
  DeletionRequest,
  AccessPreset,
  InvitationSummary,
  InvitationView,
  PendingConsentRequest,
  SubjectConsent,
  DocumentPage,
  DocumentType,
  DoseWithLog,
  HealthDocument,
  HealthRecord,
  IssueKind,
  Medication,
  MedicationDetail,
  MedicationLog,
  NewDocumentPage,
  NewPushSubscription,
  NewSelfReport,
  NotificationPrefsInput,
  NotificationSettings,
  NewSymptom,
  ProfileMember,
  ReviewData,
  RecordDetail,
  TimelineData,
  UploadStatus,
  SelfReport,
  ShareLinkSummary,
  Symptom,
  UserAccount,
} from "./types";

export type DataErrorCode = "forbidden" | "not_found" | "already_checked" | "invalid";

/** documents 버킷 저장(시연: 내 컴퓨터 폴더, 이후 Supabase Storage). 버킷 제한·정책 검사는 저장소가 먼저 한다. */
export interface ObjectStore {
  put(path: string, bytes: Uint8Array): Promise<void>;
  has(path: string): Promise<boolean>;
  /** 워커 전용(가림 확인 읽기). 없으면 null. */
  get(path: string): Promise<Uint8Array | null>;
  /** 워커 전용(거부·정리). 없는 경로는 무시한다. */
  remove(path: string): Promise<void>;
}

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
  /** 서류 목록(상태 포함), 최근 발행일 먼저. 홈의 "확인 필요 서류" 수에 쓴다. */
  listDocuments(profileId: string): Promise<HealthDocument[]>;
  /** 확정 기록만, 최근 날짜 먼저. */
  listRecords(profileId: string): Promise<HealthRecord[]>;
  /** 기록 1건(미확인 포함)과 출처 서류, 그 기록에서 나온 약, 볼 수 있는 원본 페이지. 볼 수 없으면 not_found. */
  getRecord(recordId: string): Promise<RecordDetail>;
  /**
   * 타임라인(F-03): 기록 전부(user_confirmed = false 포함, 최근 날짜 먼저)와 확인 대기 서류
   * (needs_review·manual·failed(extract_failed)). 볼 수 없으면 not_found.
   */
  listTimeline(profileId: string): Promise<TimelineData>;
  /**
   * set_record_department(DEP-5): 미분류 기록에 기준표 코드를 정한다(department_source = user, 감사 1건).
   * can_edit 필요. 이미 진료과가 있으면 invalid, 기준표에 없는 코드면 invalid.
   */
  setRecordDepartment(recordId: string, departmentCode: string): Promise<HealthRecord>;
  listMedications(profileId: string): Promise<Medication[]>;
  /** 약 1개와 복약 시각 규칙. 볼 수 없으면 not_found. */
  getMedication(medicationId: string): Promise<MedicationDetail>;
  /** KST 날짜(YYYY-MM-DD)의 예정 복약과 체크 상태, 시각 순. */
  listDosesOn(profileId: string, date: string): Promise<DoseWithLog[]>;
  listSymptoms(profileId: string): Promise<Symptom[]>;
  /** 알레르기·과거력 등 자가 보고, 최근 것 먼저. */
  listSelfReports(profileId: string): Promise<SelfReport[]>;
  /** 이 프로필에 권한을 가진 사람: 정보주체 본인이 먼저, 그다음 가족(권한 철회된 사람 제외). */
  listProfileMembers(profileId: string): Promise<ProfileMember[]>;
  /**
   * can_edit 필요. 이미 체크된 예정 시각이면 already_checked(F-05 더블체크).
   * 복용 중(active)인 약만, 예정 2시간 전부터(DB TR-7과 같음). 아니면 invalid.
   */
  checkDose(doseId: string): Promise<MedicationLog>;
  /** can_edit 필요. 체크한 본인이 30분 안에만, canceled_at = 지금(F-05-R3a, TR-7). 아니면 forbidden·invalid. */
  cancelDoseLog(logId: string): Promise<MedicationLog>;
  /**
   * answer_medication_recheck(F-05-R4·R7): "아직 복용 중인가요?" 답하기. can_edit 필요.
   * 예: active, status_confirmed_at = 지금, 종료 예정일이 지났으면 expected_end_date = null(장기 복용)과 dose 채우기.
   * 아니오: 종료 예정일이 지났으면 ended, 아니면 stopped_by_user, 체크 없는 미래 dose 삭제. 끝난 약이면 invalid.
   */
  answerRecheck(medicationId: string, stillTaking: boolean): Promise<Medication>;
  /** stop_medication(AC-F05-12): 복용 그만두기. stopped_by_user, 체크 없는 미래 dose 삭제. can_edit 필요. */
  stopMedication(medicationId: string): Promise<Medication>;
  /**
   * set_medication_schedule(F-05-R3): 일정 미리보기 확인·시각 바꾸기. can_edit 필요.
   * isPrn은 약에 저장된 is_prn(확정 때 M-06 파서가 정함)과 같아야 한다(다르면 invalid).
   * isPrn이면 times는 비어 있어야 하고 dose를 만들지 않는다(F-05-R2). 체크 없는 미래 dose를 지우고 새 시각으로 다시 만든다.
   * 종료 예정일이 오늘(KST)보다 앞이면 dose 없이 ended. 반환: 새로 만든 dose 수.
   */
  setMedicationSchedule(medicationId: string, times: string[], isPrn: boolean): Promise<number>;
  /** PRN 약의 복용 수동 기록(dose 없음, 중복 제한 없음). can_edit 필요. */
  logPrnDose(medicationId: string): Promise<MedicationLog>;
  /** can_edit 필요. */
  addSymptom(profileId: string, input: NewSymptom): Promise<Symptom>;
  /** 증상 메모의 "요약 카드에 포함" 바꾸기(F-02-R2). can_edit 필요. */
  setSymptomInCard(symptomId: string, include: boolean): Promise<Symptom>;
  /** 알레르기·과거력 자가 보고 적기(reported_by = 현재 사용자). can_edit 필요(TR-5 동의 검사는 DB에서). */
  addSelfReport(profileId: string, input: NewSelfReport): Promise<SelfReport>;
  /** 자가 보고의 카드 포함 바꾸기. can_edit 필요. */
  setSelfReportInCard(selfReportId: string, include: boolean): Promise<SelfReport>;
  /**
   * 진료 전 요약 카드(build_card, F-04). 기준 시각 asOf(F-04-R1a)로 결정적 집계(lib/card/aggregate.ts)를 한다.
   * can_view면 볼 수 있다(F-04-R11 보기 전용도 미리보기). 볼 수 없으면 not_found.
   */
  getCard(profileId: string, asOf: Date): Promise<PreVisitCard>;

  // ── 공유 링크(S3-2, F-04-R5·R6·R7·R14, 8.4) ──
  /**
   * create_share_link: can_edit 필요(AC-F04-8). ttlHours는 1·6·24, pin은 숫자 6자리(선택).
   * 스냅샷은 지금 시각 기준으로 집계해 고정한다(F-04-R12). 토큰 원문은 이때만 돌려준다(저장은 해시만).
   */
  createShareLink(profileId: string, input: { ttlHours: number; pin: string | null }): Promise<{ link: ShareLinkSummary; token: string }>;
  /** 생성자·정보주체 본인·is_manager가 볼 수 있는 이 프로필의 링크(최근 것 먼저). 그 밖에는 빈 배열. */
  listShareLinks(profileId: string): Promise<ShareLinkSummary[]>;
  /** revoke_share_link: 생성자·정보주체 본인·is_manager. 그 밖에는 forbidden. 폐기한 사람을 감사에 남긴다. */
  revokeShareLink(linkId: string): Promise<void>;
  /** unlock_share_link: 생성자만. locked_at·pin_fail_count만 초기화. */
  unlockShareLink(linkId: string): Promise<void>;
  /**
   * resolve_share_link(F-04-R7): 익명 열람. 현재 사용자와 상관없이 토큰 해시로만 찾는다(열람 주체 구분 R7a는 0b B-5).
   * 차단·PIN 오답은 예외 없이 상태값으로 돌려주고, ok일 때만 스냅샷을 준다.
   */
  resolveShareLink(tokenHash: string, pin: string | null): Promise<{ status: ShareStatus; card: SharedCard | null }>;

  // ── 가족 초대·권한(S4-4, F-07-R1·R2·R4·R5·R9, 8.4·8.5, TR-1·TR-2) ──
  /** create_invitation: 그 프로필의 is_manager만(아니면 forbidden). 72시간 만료. 토큰 원문은 이때만 돌려준다(저장은 해시만). */
  createInvitation(profileId: string, preset: AccessPreset): Promise<{ invitation: InvitationSummary; token: string }>;
  /** 이 프로필의 대기 중 초대(수락·거절 전, 최근 것 먼저). is_manager가 아니면 빈 배열. */
  listInvitations(profileId: string): Promise<InvitationSummary[]>;
  /** 대기 중 초대 지우기(is_manager만). */
  cancelInvitation(invitationId: string): Promise<void>;
  /** get_invitation(SCR-18): 토큰으로 초대 내용을 본다. 없으면 status = not_found. */
  getInvitation(token: string): Promise<InvitationView>;
  /**
   * accept_invitation(AC-F07-1): 만료·수락·무효 초대는 invalid, 없는 토큰은 not_found, 정보주체 본인·이미 가족이면 invalid.
   * 철회된 권한 행이 있으면 살린다. 반환: 프로필 ID.
   */
  acceptInvitation(token: string): Promise<string>;
  /** 프리셋 바꾸기(is_manager만, 관리자 행·정보주체는 invalid). 편집을 잃으면 TR-2로 그 사람의 링크를 폐기한다. */
  setMemberPreset(profileId: string, userId: string, preset: AccessPreset): Promise<void>;
  /** 권한 철회(is_manager만). 마지막 관리자는 invalid(TR-1, AC-F07-4). TR-2로 그 사람의 링크를 폐기한다(AC-F07-3). */
  revokeMember(profileId: string, userId: string): Promise<void>;
  /** 정보주체 본인 동의 상태(F-07-R9). 볼 수 있는 프로필만. */
  getSubjectConsent(profileId: string): Promise<SubjectConsent>;
  /** 정보주체 본인이 자기 프로필에 동의(consents insert, granted_by = 본인). 본인이 아니면 forbidden. sensitive 없이 overseas만은 invalid. */
  grantSubjectConsent(profileId: string, input: SubjectConsent): Promise<void>;
  /** consent_requests insert: 편집 가능한 남의 본인 계정 프로필에 없는 동의 항목을 요청. 대기 중 요청이 있으면 그대로 둔다. */
  requestSubjectConsent(profileId: string): Promise<void>;
  /** 내가 정보주체인 프로필에 온 대기 중 동의 요청. */
  listMyConsentRequests(): Promise<PendingConsentRequest[]>;
  /** resolve_consent_request(AC-F07-15): 정보주체 본인만. 고른 항목만 동의, 하나도 없으면 거절. */
  resolveConsentRequest(requestId: string, input: SubjectConsent): Promise<"granted" | "declined">;

  // ── 업로드(F-01-R13 순서: 서류 행 → 페이지 이미지·좌표 → enqueueMaskCheck) ──
  /** documents insert(status = uploaded). can_edit 필요(TR-5 동의 검사는 DB에서). */
  createUploadDocument(profileId: string, documentType: DocumentType): Promise<HealthDocument>;
  /**
   * 칠한 JPEG 1장을 documents 버킷 경로에 올리고 document_pages 행을 넣는다.
   * Storage 정책(8.5)과 같은 조건: 올린 사람 본인, 서류가 uploaded, 페이지 1~10. 버킷 제한: JPEG, 20MB 이하.
   */
  putDocumentPage(documentId: string, page: NewDocumentPage, jpeg: Uint8Array): Promise<DocumentPage>;
  /**
   * enqueue_mask_check(8.4): 페이지가 빠짐없고 가린 곳 0개 페이지는 "번호 없음" 확인(E1).
   * 확인 필수 동안(MASK_CONFIRM_REQUIRED)은 모든 페이지에 가린 곳 확인 기록(mask_confirmed_at)이 있어야 한다. status = verifying.
   */
  enqueueMaskCheck(documentId: string, pageCount: number): Promise<HealthDocument>;
  /** 업로드한 서류의 상태와 실패 사유(볼 수 있는 프로필만). 화면이 가림 확인 결과를 기다릴 때 쓴다. */
  getUploadStatus(documentId: string): Promise<UploadStatus>;
  /** can_view_page(8.5): 볼 수 있고 숨김이 아니며 가림 확인이 끝난 페이지의 storage_path, 아니면 null. */
  canViewPage(pageId: string): Promise<string | null>;
  /**
   * report_issue(8.4, F-13): 볼 수 있는 프로필의 페이지를 신고한다(보기 전용도 가능). 신고·감사·운영자 경보 각 1건(값 없음).
   * masking_miss면 같은 쓰기에서 hidden_at = 지금 → 그 뒤 canViewPage는 누구에게도 null(0a, 재가리기는 Stage 1).
   * 볼 수 없거나 없는 페이지면 not_found.
   */
  reportIssue(pageId: string, kind: IssueKind): Promise<void>;

  // ── 확인과 수동 입력(S2-2, F-01-R6·R7, 8.6·8.7) ──
  /** 확인 화면 재료. 볼 수 없으면 not_found. */
  getReview(documentId: string): Promise<ReviewData>;
  /**
   * save_manual_extraction(F-01-R7): 수동 입력 필드 행(서버가 M-04로 계산한 것)을 provider = manual 행으로 저장한다.
   * 편집 권한, 서류 상태(manual·needs_review·failed(extract_failed)), 출처 페이지(이 서류의 숨기지 않은 쪽)를 검사한다.
   */
  saveManualExtraction(documentId: string, rows: FieldRow[], schemaVersion: string): Promise<string>;
  /**
   * confirm_document: 서버가 만든 확인 계획(planConfirmation)을 한 번에 저장한다. 확정 기록(user_confirmed)·약(병합 포함)·
   * 필드 확인 값·서류 confirmed. 충돌·오류가 남은 계획, 다른 프로필 약 병합은 invalid.
   */
  confirmDocument(input: ConfirmInput): Promise<void>;

  // ── 알림(S4-5, F-15, 8.5 push_subscriptions·notification_prefs) ──
  /** 현재 사용자가 볼 수 있는 프로필마다 본인의 알림 설정(저장 전이면 F-15-R2 기본값)과 본인 구독 수. */
  getNotificationSettings(): Promise<NotificationSettings>;
  /** 수신자 = 현재 사용자. can_view 필요(볼 수 없으면 not_found). 시각은 HH:MM(아니면 invalid). 두 종류 행을 함께 저장한다. */
  saveNotificationPrefs(profileId: string, input: NotificationPrefsInput): Promise<void>;
  /** 본인 구독 추가. 같은 endpoint가 있으면 지우고 다시 넣는다(update 없음, 8.5). https 주소만(아니면 invalid). */
  addPushSubscription(input: NewPushSubscription): Promise<void>;
  /** 본인 구독만 지운다(없으면 아무 일 없음). */
  removePushSubscription(endpoint: string): Promise<void>;

  // ── 동의 철회·삭제 요청(S5-2, F-11-R1·R3·R4·R5, 8.4 request_deletion) ──
  /** 내 본인 프로필의 MVP 동의 3종 상태(정보주체 본인이 준 가장 최근 행). 본인 프로필이 없으면 빈 배열. */
  listMyConsents(): Promise<ConsentStatus[]>;
  /**
   * 항목별 동의 철회(정보주체 본인만, withdrawn_at = 지금, 감사 1건). 유효 동의가 없으면 invalid.
   * sensitive 철회면 그 프로필의 유효 공유 링크 폐기(링크마다 감사)와 대기 중 초대 삭제(F-11-R5). 이후 업로드·추출은 막힌다(AC-F11-1).
   */
  withdrawConsent(type: MvpConsentType): Promise<void>;
  /**
   * request_deletion: profile은 정보주체 본인(관리 프로필이면 is_manager), account는 현재 사용자.
   * 접수 즉시 그 프로필을 누구에게도 보이지 않게 하고 링크 폐기·스냅샷 파기·알림 설정 끄기.
   * account면 현재 사용자의 권한 전부 회수, 그 사용자가 만든 링크 폐기, 구독 삭제, ban_user 작업 1건(AC-F11-3·8).
   */
  requestDeletion(scope: "account" | "profile", profileId?: string): Promise<void>;
  /** 내가 정보주체이거나 is_manager인 삭제 요청 프로필(진행 상태, F-11-R4). */
  listDeletionRequests(): Promise<DeletionRequest[]>;
}

export type ConfirmInput = {
  document_id: string;
  extraction_id: string;
  /** 확인된 값(field_path → 값). 이 추출의 필드만 반영한다. */
  values: Record<string, unknown>;
  plan: ConfirmationPlan;
};
