"use client";
// PUB-01 공개 요약 카드(/s/[token]). 첫 GET 화면은 "요약 카드 보기" 버튼만 있다(F-04-R7b, 미리보기 봇은 조회·기록에 안 잡힘).
// 버튼을 누르면 서버 동작(POST)이 resolve_share_link를 부르고, ok일 때만 스냅샷을 그린다.
// 차단(만료·폐기·잠김·없음) 화면에는 카드·이름·생성자를 보이지 않는다. 원본 서류 링크는 없다(F-04-R8).
import { useActionState } from "react";
import { CardView } from "@/components/demo/screens/card-view";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { SharedCard, ShareStatus } from "@/lib/share/link";

export type PublicCardState = { status: ShareStatus | null; card: SharedCard | null };
export type OpenSharedCardAction = (prev: PublicCardState, formData: FormData) => Promise<PublicCardState>;

const INITIAL: PublicCardState = { status: null, card: null };

/** 열람 결과 화면. 서버 렌더링 시험에서도 쓴다. */
export function PublicCardView({ state, token, formAction, pending = false }: {
  state: PublicCardState;
  token: string;
  formAction?: (formData: FormData) => void;
  pending?: boolean;
}) {
  const t = ko.publicCard;
  const c = ko.demo.card;
  if (state.status === "ok" && state.card) {
    const card = state.card;
    return (
      <div className="flex flex-col gap-4" data-testid="public-card">
        <h1 className="text-2xl font-bold">{`${c.title} · ${card.subject.display_name} · ${c.age(card.subject.age)}`}</h1>
        <p className="text-muted-foreground">
          {c.asOf(card.as_of)} · {c.generatedAt(card.generated_at)}
        </p>
        <CardView card={card} linked={false} />
        <p className="text-sm text-muted-foreground">{c.madeWith}</p>
      </div>
    );
  }
  const blocked = state.status && t.blocked[state.status];
  if (blocked) {
    return (
      <div className="flex flex-col gap-3" data-testid="public-blocked">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
          {blocked}
        </p>
        <p className="text-muted-foreground">{t.blockedHint}</p>
      </div>
    );
  }
  const askPin = state.status === "pin_required" || state.status === "pin_wrong";
  return (
    <form action={formAction} className="flex flex-col gap-4" data-testid="public-gate">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p>{t.intro}</p>
      <input type="hidden" name="token" value={token} />
      {askPin && (
        <label className="flex flex-col gap-1">
          <span>{state.status === "pin_wrong" ? t.pinWrong : t.pinRequired}</span>
          <input
            name="pin"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoComplete="off"
            aria-label={t.pinLabel}
            className="h-12 rounded-md border bg-background px-3 text-lg tracking-widest"
          />
        </label>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {t.open}
      </Button>
    </form>
  );
}

export function PublicCardGate({ token, action }: { token: string; action: OpenSharedCardAction }) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  return <PublicCardView state={state} token={token} formAction={formAction} pending={pending} />;
}
