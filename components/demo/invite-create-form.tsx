"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-17 초대 링크 만들기(F-07-R1·R2). 만든 주소(토큰)는 서버 동작의 응답으로만 받아
// 이 화면에 한 번 보여 준다. 앱은 문자·메일을 보내지 않고, 사용자가 복사해 직접 보낸다.
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

export type CreateInviteState = { url: string | null; error: string | null };
export type CreateInviteAction = (prev: CreateInviteState, formData: FormData) => Promise<CreateInviteState>;

const INITIAL: CreateInviteState = { url: null, error: null };
const PRESETS = ["view_edit", "view"] as const;

export function InviteCreateForm({ action, profileId }: { action: CreateInviteAction; profileId?: string }) {
  const t = ko.demo.family;
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [copied, setCopied] = useState(false);
  const inviteUrl = state.url?.startsWith("/") && typeof window !== "undefined"
    ? new URL(state.url, window.location.origin).href : state.url;
  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-lg border p-4" data-testid="invite-create">
      <input type="hidden" name="profileId" value={profileId} />
      <p className="text-muted-foreground">{t.inviteIntro}</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">{t.presetLabel}</legend>
        {PRESETS.map((p) => (
          <label key={p} className="flex min-h-12 items-start gap-3 rounded-lg border p-3">
            <input type="radio" name="preset" value={p} defaultChecked={p === "view_edit"} className="mt-1 size-5" />
            <span className="flex flex-col">
              <span className="font-semibold">{t.presets[p]}</span>
              <span className="text-sm text-muted-foreground">{t.presetHelp[p]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" disabled={pending}>
        {t.invite}
      </Button>
      {state.error && (
        <p role="alert" className="rounded-lg bg-warning p-3 text-warning-foreground">
          {state.error}
        </p>
      )}
      {state.url && (
        <div role="status" className="flex flex-col gap-2 rounded-lg bg-accent p-3 text-accent-foreground" data-testid="invite-created">
          <p>{t.inviteCreated}</p>
          <input
            readOnly
            value={inviteUrl ?? ""}
            aria-label={t.inviteLinkLabel}
            className="h-10 rounded-md border bg-background px-2 font-mono text-sm"
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(inviteUrl ?? "").then(() => setCopied(true));
            }}
          >
            {copied ? t.copied : t.copy}
          </Button>
        </div>
      )}
    </form>
  );
}
