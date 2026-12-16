"use client";
// [MVP 전용 — 0b B-0에서 삭제] F-07-R9 정보주체 본인 동의(SCR-18 형식). AC-F07-15: sensitive·overseas_transfer를
// 따로 체크하고, sensitive를 체크하기 전에는 진행 버튼이 꺼져 있다. 동의는 지금 사용하는 사람(정보주체 본인) 명의로 저장된다.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { SubjectConsent } from "@/lib/data/types";

type Action = (formData: FormData) => void | Promise<void>;

export function SubjectConsentForm({
  action,
  current,
  hidden = {},
  declinable = false,
  allowOverseas = true,
}: {
  action: Action;
  /** 이미 받은 동의(그 항목은 체크된 채 바꿀 수 없음). */
  current: SubjectConsent;
  hidden?: Record<string, string>;
  /** 동의 요청 처리면 "거절" 버튼을 보인다. */
  declinable?: boolean;
  allowOverseas?: boolean;
}) {
  const t = ko.demo.subjectConsent;
  const [sensitive, setSensitive] = useState(current.sensitive);
  const box = "flex min-h-12 items-start gap-3 rounded-lg border p-3";
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="subject-consent">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <p className="text-muted-foreground">{allowOverseas ? t.intro : t.localIntro}</p>
      <label className={box}>
        <input
          type="checkbox"
          name="sensitive"
          className="mt-1 size-5"
          checked={sensitive}
          disabled={current.sensitive}
          onChange={(e) => setSensitive(e.currentTarget.checked)}
        />
        <span>{t.sensitive}</span>
      </label>
      {allowOverseas && <label className={box}>
        <input
          type="checkbox"
          name="overseas_transfer"
          className="mt-1 size-5"
          defaultChecked={current.overseas_transfer}
          disabled={current.overseas_transfer}
        />
        <span>{t.overseas}</span>
      </label>}
      {/* 이미 받은 sensitive는 체크 칸이 꺼져 전송되지 않으므로 값을 따로 보낸다 */}
      {current.sensitive && <input type="hidden" name="sensitive" value="on" />}
      <Button type="submit" disabled={!sensitive}>
        {t.submit}
      </Button>
      {declinable && (
        <Button type="submit" name="decline" value="1" variant="outline">
          {t.decline}
        </Button>
      )}
    </form>
  );
}
