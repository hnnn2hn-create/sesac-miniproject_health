// [MVP 전용 — 0b B-0에서 삭제] 시연 화면 틀: 상단(보는 사람 바꾸기, 알림·설정), 본문, 하단 탭 4개(PRD 7.1).
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile } from "@/lib/data/types";

export type TabKey = "home" | "timeline" | "meds" | "family" | null;

const TABS: { key: Exclude<TabKey, null>; href: string }[] = [
  { key: "home", href: "/home" },
  { key: "timeline", href: "/timeline" },
  { key: "meds", href: "/meds" },
  { key: "family", href: "/family" },
];

export function profileLabel(p: AccessibleProfile): string {
  return p.is_self ? `${p.profile.display_name}(${ko.demo.self})` : `${p.profile.display_name}(${ko.demo.other})`;
}

type Props = {
  profiles: AccessibleProfile[];
  selected: AccessibleProfile;
  active: TabKey;
  /** 지금 화면 경로. 보는 사람을 바꾼 뒤 이 화면으로 돌아온다. */
  path: string;
  switchProfile: (formData: FormData) => Promise<void>;
  children: ReactNode;
};

export function AppShell({ profiles, selected, active, path, switchProfile, children }: Props) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col border-x bg-background">
      <header className="sticky top-0 z-10 flex flex-col gap-2 border-b bg-background px-4 py-3">
        <p className="rounded bg-secondary px-2 text-secondary-foreground">{ko.demo.banner}</p>
        <div className="flex items-center justify-between gap-2">
          <details className="relative">
            <summary className="flex h-12 cursor-pointer list-none items-center rounded-lg border px-4 font-semibold">
              {profileLabel(selected)} ▾<span className="sr-only"> · {ko.demo.switchProfile}</span>
            </summary>
            <div className="absolute left-0 mt-2 flex w-64 flex-col gap-2 rounded-lg border bg-popover p-3 shadow-lg">
              <p className="font-semibold">{ko.demo.profiles}</p>
              {profiles.map((p) => (
                <form key={p.profile.id} action={switchProfile}>
                  <input type="hidden" name="profileId" value={p.profile.id} />
                  <input type="hidden" name="back" value={path} />
                  <Button
                    type="submit"
                    className="w-full justify-start"
                    variant={p.profile.id === selected.profile.id ? "default" : "outline"}
                    aria-current={p.profile.id === selected.profile.id ? "true" : undefined}
                  >
                    {profileLabel(p)}
                  </Button>
                </form>
              ))}
            </div>
          </details>
          <nav aria-label="메뉴" className="flex gap-1">
            <Button asChild variant="ghost" size="sm">
              <Link href="/notifications">{ko.demo.menu.notifications}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings">{ko.demo.menu.settings}</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-6 px-4 py-5">{children}</main>

      <nav aria-label="하단 탭" className="sticky bottom-0 grid grid-cols-4 border-t bg-background">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={active === t.key ? "page" : undefined}
            className={
              active === t.key
                ? "flex h-14 items-center justify-center bg-secondary font-bold text-secondary-foreground"
                : "flex h-14 items-center justify-center font-semibold"
            }
          >
            {ko.demo.tabs[t.key]}
          </Link>
        ))}
      </nav>
    </div>
  );
}
