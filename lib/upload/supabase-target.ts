"use client";

import { ko } from "@/lib/copy/ko";
import type { UploadStatus } from "@/lib/data/types";
import { createClient } from "@/lib/supabase/client";
import { documentObjectPath, MAX_FILE_BYTES, MAX_PAGES } from "./limits";
import { pageMetaSchema } from "./page-meta";
import type { UploadTarget } from "./send";

export const supabaseUploadTarget: UploadTarget = {
  async createDocument(profileId, documentType) {
    const { data, error } = await createClient().from("documents")
      .insert({ profile_id: profileId, document_type: documentType, document_type_source: "user" })
      .select("id").single();
    if (error || !data) throw new Error(ko.home.uploadPermission);
    return data.id;
  },
  async putPage(documentId, pageNo, jpeg, meta) {
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > MAX_PAGES ||
        jpeg.type !== "image/jpeg" || jpeg.size === 0 || jpeg.size > MAX_FILE_BYTES ||
        !pageMetaSchema.safeParse(meta).success || !meta.maskConfirmed ||
        (meta.regions.length === 0 && !meta.noIdentifierConfirmed)) {
      throw new Error(ko.home.maskUploadFailed);
    }
    const client = createClient();
    const { data: doc, error } = await client.from("documents").select("profile_id")
      .eq("id", documentId).eq("status", "uploaded").single();
    if (error || !doc) throw new Error(ko.home.uploadPermission);
    const path = documentObjectPath(doc.profile_id, documentId, pageNo);
    const { error: uploadError } = await client.storage.from("documents").upload(path, jpeg, {
      contentType: "image/jpeg", upsert: false,
    });
    if (uploadError) throw new Error(ko.home.maskUploadFailed);
    const { error: pageError } = await client.from("document_pages").insert({
      document_id: documentId, page_no: pageNo, storage_path: path,
      mask_regions: meta.regions, template_id: meta.templateId,
      no_identifier_confirmed: meta.noIdentifierConfirmed,
      mask_confirmed_at: new Date().toISOString(), width_px: meta.width, height_px: meta.height,
    });
    if (pageError) throw new Error(ko.home.maskUploadFailed);
  },
  async enqueueMaskCheck(documentId, pageCount) {
    const { error } = await createClient().rpc("enqueue_mask_check", {
      p_document_id: documentId, p_page_count: pageCount,
    });
    if (error) throw new Error(ko.home.maskUploadFailed);
  },
  async getStatus(documentId) {
    const { data, error } = await createClient().from("documents")
      .select("status, failure_code").eq("id", documentId).single();
    if (error || !data) throw new Error(ko.home.loadFailed);
    return data as UploadStatus;
  },
};
