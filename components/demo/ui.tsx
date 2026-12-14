// [MVP 전용 — 0b B-0에서 삭제] 시연 화면 공통 부품.
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

export function PageTitle({ title, back }: { title: string; back?: string }) {
  return (
    <div className="flex items-center gap-2">
      {back && (
        <Button asChild variant="ghost" size="icon" aria-label={ko.demo.back}>
          <Link href={back}>←</Link>
        </Button>
      )}
      <h1 className="text-2xl font-bold">{title}</h1>
    </div>
  );
}

export function Section({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** 아직 동작이 정해지지 않은 버튼. 누를 수 없고 "준비 중"을 붙인다. */
export function SoonButton({ label, variant = "outline" }: { label: string; variant?: "outline" | "default" | "secondary" }) {
  return (
    <Button variant={variant} disabled aria-disabled title={ko.demo.soon}>
      {label} · {ko.demo.soon}
    </Button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-muted p-4 text-muted-foreground">{children}</p>;
}

export function Notice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="status" className="rounded-lg bg-accent p-4 text-accent-foreground">
      {message}
    </p>
  );
}

export function ViewOnlyHint({ canEdit }: { canEdit: boolean }) {
  if (canEdit) return null;
  return <p className="rounded-lg bg-warning p-4 text-warning-foreground">{ko.demo.viewOnlyHint}</p>;
}

export function MissingStore() {
  return (
    <main className="mx-auto max-w-lg px-5 py-10">
      <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
        {ko.demo.missingStore}
      </p>
    </main>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border p-4">{children}</div>;
}
