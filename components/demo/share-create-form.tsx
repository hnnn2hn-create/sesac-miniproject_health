"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-09 링크 만들기 폼. 만든 주소(토큰)는 서버 동작의 응답으로만 받아 이 화면에 한 번 보여 준다.
// 토큰을 주소창·쿠키·저장소에 남기지 않는다(DB에는 해시만, F-04-R5).
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

export type CreateShareState = { url: string | null; error: string | null };
export type CreateShareAction = (prev: CreateShareState, formData: FormData) => Promise<CreateShareState>;

const INITIAL: CreateShareState = { url: null, error: null };

export function ShareCreateForm({
  action,
  profileId,
  ttlOptions,
  defaultTtl,
  canEdit,
}: {
  action: CreateShareAction;
  profileId: string;
  ttlOptions: readonly number[];
  defaultTtl: number;
  canEdit: boolean;
}) {
  const t = ko.demo.share;
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [copied, setCopied] = useState(false);
  const shareUrl = state.url?.startsWith("/") && typeof window !== "undefined"
    ? new URL(state.url, window.location.origin).href : state.url;
  const field = "h-10 rounded-md border bg-background px-2";
  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-lg border p-4" data-testid="share-create">
      <input type="hidden" name="profileId" value={profileId} />
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">{t.ttl}</span>
        <select name="ttl" defaultValue={String(defaultTtl)} className={field} disabled={!canEdit}>
          {ttlOptions.map((h) => (
            <option key={h} value={h}>
              {t.ttlOption(h)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">{t.pin}</span>
        <input
          name="pin"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          autoComplete="off"
          className={field}
          disabled={!canEdit}
        />
        <span className="text-sm text-muted-foreground">{t.pinHint}</span>
      </label>
      <Button type="submit" disabled={!canEdit || pending}>
        {t.create}
      </Button>
      {!canEdit && <p className="text-muted-foreground">{t.viewOnly}</p>}
      {state.error && (
        <p role="alert" className="rounded-lg bg-warning p-3 text-warning-foreground">
          {state.error}
        </p>
      )}
      {state.url && (
        <div role="status" className="flex flex-col gap-2 rounded-lg bg-accent p-3 text-accent-foreground" data-testid="share-created">
          <p>{t.created}</p>
          <input readOnly value={shareUrl ?? ""} className={`${field} font-mono text-sm`} aria-label={t.issued} onFocus={(e) => e.currentTarget.select()} />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(shareUrl ?? "").then(() => setCopied(true));
            }}
          >
            {copied ? t.copied : t.copy}
          </Button>
        </div>
      )}
    </form>
  );
}
