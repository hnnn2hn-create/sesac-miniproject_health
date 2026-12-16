"use client";
import { UploadFlow } from "@/components/upload/upload-flow";
import { ko } from "@/lib/copy/ko";
import { supabaseUploadTarget } from "@/lib/upload/supabase-target";
import { PageTitle, ViewOnlyHint } from "../ui";

export function UploadScreen({ profileId, profileName, canEdit }: { profileId: string; profileName: string; canEdit: boolean }) {
  return (
    <>
      <PageTitle title={ko.demo.upload.title} back="/home" />
      <ViewOnlyHint canEdit={canEdit} />
      <UploadFlow profileId={profileId} profileName={profileName} canEdit={canEdit} target={supabaseUploadTarget} />
    </>
  );
}
