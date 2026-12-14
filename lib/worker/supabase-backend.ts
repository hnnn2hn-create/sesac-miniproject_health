// 워커 저장소의 Supabase 구현. RLS 우회(service_role) 키를 쓰는 허용 경로(NFR-04: lib/worker/)다.
// 작업 상태 변경은 모두 DB 함수(supabase/migrations/20261215120000_s1_4_jobs_worker.sql)로 하고,
// 객체 읽기·삭제는 Storage API로 한다(SQL로 storage.objects를 지우지 않는다).
// 실제 프로젝트 연결 확인(S-01)은 클라우드 연결 증분에서 한다.
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { FailureCode } from "./mask-check";
import type { ClaimedJob, MaskCheckContext, WorkerBackend, WorkerKind } from "./run";

const BUCKET = "documents";

function adminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("워커 서버 설정이 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 오류 메시지에 값이 섞일 수 있어 코드만 남긴다(NFR-07). */
function fail(step: string): never {
  throw new Error(`worker_db_${step}`);
}

export function createSupabaseWorkerBackend(client: SupabaseClient = adminClient()): WorkerBackend {
  return {
    async claimJobs(limit, kinds: readonly WorkerKind[]): Promise<ClaimedJob[]> {
      const { data, error } = await client.rpc("claim_jobs", { p_limit: limit, p_kinds: kinds });
      if (error) fail("claim");
      return (data ?? []) as ClaimedJob[];
    },

    async maskCheckContext(documentId, pageNo): Promise<MaskCheckContext | null> {
      const { data: doc, error } = await client
        .from("documents")
        .select("profile_id, status")
        .eq("id", documentId)
        .maybeSingle();
      if (error) fail("document");
      if (!doc) return null;
      const { data: pages, error: pagesError } = await client
        .from("document_pages")
        .select("page_no, storage_path, mask_regions, template_id, no_identifier_confirmed, width_px, height_px")
        .eq("document_id", documentId);
      if (pagesError) fail("pages");
      const list = pages ?? [];
      return {
        profile_id: doc.profile_id,
        document_status: doc.status,
        page_count: list.length,
        page: list.find((p) => p.page_no === pageNo) ?? null,
      };
    },

    async readObject(path) {
      const { data, error } = await client.storage.from(BUCKET).download(path);
      if (error) {
        // 없는 객체는 null(파일 검사 실패), 그 밖의 오류는 던져서 재시도한다.
        const status = (error as { status?: number; statusCode?: string | number }).status ??
          Number((error as { statusCode?: string | number }).statusCode);
        if (status === 400 || status === 404) return null;
        fail("download");
      }
      return new Uint8Array(await data.arrayBuffer());
    },

    async removeObjects(paths) {
      if (paths.length === 0) return;
      const { error } = await client.storage.from(BUCKET).remove(paths);
      if (error) fail("remove");
    },

    async passMaskCheck(jobId) {
      const { error } = await client.rpc("mask_check_pass", { p_job_id: jobId });
      if (error) fail("pass");
    },

    async rejectMaskCheck(jobId, code: FailureCode) {
      const { error } = await client.rpc("mask_check_reject", { p_job_id: jobId, p_code: code });
      if (error) fail("reject");
    },

    async completeJob(jobId) {
      const { error } = await client.rpc("complete_job", { p_job_id: jobId });
      if (error) fail("complete");
    },

    async failJob(jobId, errorCode) {
      const { data, error } = await client.rpc("fail_job", { p_job_id: jobId, p_error_code: errorCode });
      if (error) fail("fail");
      return (data as string | null) ?? null;
    },

    async staleUploads() {
      const { data, error } = await client.rpc("stale_uploads");
      if (error) fail("stale");
      return (data ?? []) as { document_id: string; profile_id: string }[];
    },

    async deleteStaleUpload(documentId) {
      const { data, error } = await client.rpc("delete_stale_upload", { p_document_id: documentId });
      if (error) fail("delete");
      return data === true;
    },
  };
}
