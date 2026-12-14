"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-03·04 시연 화면: 실제 업로드 흐름(components/upload)에 시연 업로드 대상(내 컴퓨터 폴더)을 연결한다.
import { UploadFlow } from "@/components/upload/upload-flow";
import { ko } from "@/lib/copy/ko";
import { demoUploadTarget } from "@/lib/upload/demo-target";
import { PageTitle, ViewOnlyHint } from "../ui";

export function UploadScreen({ profileId, profileName, canEdit }: { profileId: string; profileName: string; canEdit: boolean }) {
  return (
    <>
      <PageTitle title={ko.demo.upload.title} back="/home" />
      <ViewOnlyHint canEdit={canEdit} />
      <UploadFlow profileId={profileId} profileName={profileName} canEdit={canEdit} target={demoUploadTarget} />
    </>
  );
}
