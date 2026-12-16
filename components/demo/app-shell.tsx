// [MVP 전용 — 0b B-0에서 삭제] 공통 화면 틀과 프로필 전환.
import { Activity, Bell, ChevronDown, Clock, House, Pill, Settings, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile } from "@/lib/data/types";

export type TabKey = "home" | "timeline" | "meds" | "family" | null;

const TABS = [
  { key: "home", href: "/home", icon: House },
  { key: "timeline", href: "/timeline", icon: Clock },
  { key: "meds", href: "/meds", icon: Pill },
  { key: "family", href: "/family", icon: Users },
] as const;

export function profileLabel(p: AccessibleProfile): string {
  return p.is_self ? `${p.profile.display_name}(${ko.demo.self})` : `${p.profile.display_name}(${ko.demo.other})`;
}

type Props = {
  profiles: AccessibleProfile[];
  selected: AccessibleProfile;
  active: TabKey;
  path: string;
  switchProfile: (formData: FormData) => Promise<void>;
  children: ReactNode;
  coreOnly?: boolean;
};

export function AppShell({ profiles, selected, active, path, switchProfile, children, coreOnly = false }: Props) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#f4f6f2]">
      <header className="border-b border-primary/15 bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-7">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <Link href="/home" className="inline-flex min-h-11 items-center gap-2.5 rounded-lg text-lg font-bold tracking-tight text-primary">
              <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
                <Activity aria-hidden="true" className="size-5" />
              </span>
              {ko.appName}
            </Link>
            {!coreOnly && <p className="text-sm text-muted-foreground">{ko.demo.banner}</p>}
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
            <details className="relative z-20 max-w-full">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full bg-secondary px-3.5 font-semibold text-secondary-foreground [&::-webkit-details-marker]:hidden">
                <span className="break-all">{profileLabel(selected)}</span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                <span className="sr-only"> · {ko.demo.switchProfile}</span>
              </summary>
              <div className="absolute left-0 mt-2 flex w-60 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-2xl border border-primary/20 bg-popover p-3 shadow-lg">
                <p className="font-semibold">{ko.demo.profiles}</p>
                {profiles.map((p) => (
                  <form key={p.profile.id} action={switchProfile}>
                    <input type="hidden" name="profileId" value={p.profile.id} />
                    <input type="hidden" name="back" value={path} />
                    <Button
                      type="submit"
                      className="h-auto min-h-11 w-full justify-start whitespace-normal break-all"
                      variant={p.profile.id === selected.profile.id ? "default" : "outline"}
                      aria-current={p.profile.id === selected.profile.id ? "true" : undefined}
                    >
                      {profileLabel(p)}
                    </Button>
                  </form>
                ))}
              </div>
            </details>
            <nav aria-label="메뉴" className="flex gap-0.5">
              {!coreOnly && <Button asChild variant="ghost" size="icon" aria-label={ko.demo.menu.notifications}>
                <Link href="/notifications"><Bell aria-hidden="true" /></Link>
              </Button>}
              <Button asChild variant="ghost" size="icon" aria-label={ko.demo.menu.settings}>
                <Link href="/settings"><Settings aria-hidden="true" /></Link>
              </Button>
            </nav>
          </div>
        </div>
      </header>

      <main className={`mx-auto flex w-full flex-1 flex-col gap-6 px-4 py-6 sm:px-7 sm:py-8 ${path === "/home" ? "max-w-6xl" : "max-w-3xl"}`}>
        {children}
      </main>

      <nav aria-label="하단 탭" className="sticky bottom-0 z-10 border-t border-primary/15 bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-3xl grid-cols-4 gap-1 px-2 py-1.5 sm:px-7">
          {TABS.map(({ key, href, icon: Icon }) => coreOnly && key !== "home" && key !== "timeline" ? (
            <span key={key} aria-disabled="true" className="flex min-h-12 flex-col items-center justify-center gap-0.5 text-sm font-semibold text-muted-foreground">
              <Icon aria-hidden="true" className="size-4.5" />
              {ko.demo.tabs[key]}
            </span>
          ) : (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? "page" : undefined}
              className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-center text-sm font-semibold leading-tight text-muted-foreground hover:bg-muted aria-[current=page]:bg-secondary aria-[current=page]:text-secondary-foreground"
            >
              <Icon aria-hidden="true" className="size-4.5 shrink-0" />
              {ko.demo.tabs[key]}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
