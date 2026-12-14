// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한, SCR-19 설정, SCR-21 알림 설정.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, ProfileMember } from "@/lib/data/types";
import { Card, PageTitle, Section, SoonButton } from "../ui";

export function FamilyScreen({ selected, members }: { selected: AccessibleProfile; members: ProfileMember[] }) {
  return (
    <>
      <PageTitle title={ko.demo.family.title} />
      <Section id="family-members" title={ko.demo.family.members(selected.profile.display_name)}>
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center justify-between rounded-lg border p-3">
              <span className="font-semibold">
                {m.display_name}
                {m.is_subject ? ` · ${ko.demo.family.subject}` : m.relation_label ? ` · ${m.relation_label}` : ""}
              </span>
              <span className="text-muted-foreground">{m.can_edit ? ko.demo.canEdit : ko.demo.viewOnly}</span>
            </li>
          ))}
        </ul>
      </Section>
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.family.invite} variant="default" />
        <SoonButton label={ko.demo.family.revoke} />
      </div>
      <p className="text-muted-foreground">{ko.demo.family.seedHint}</p>
    </>
  );
}

export function SettingsScreen() {
  return (
    <>
      <PageTitle title={ko.demo.settings.title} back="/home" />
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.settings.consents} />
        <Button asChild variant="outline">
          <Link href="/notifications">{ko.demo.settings.notifications}</Link>
        </Button>
        <SoonButton label={ko.demo.settings.export} />
        <SoonButton label={ko.demo.settings.deletion} />
      </div>
      <Card>
        <p>{ko.demo.settings.demoData}</p>
      </Card>
    </>
  );
}

export function NotificationsScreen() {
  const toggles = [ko.demo.notifications.dose, ko.demo.notifications.missed, ko.demo.notifications.quiet];
  return (
    <>
      <PageTitle title={ko.demo.notifications.title} back="/settings" />
      <p>{ko.demo.notifications.intro}</p>
      <ul className="flex flex-col gap-2">
        {toggles.map((t) => (
          <li key={t} className="flex min-h-12 items-center justify-between rounded-lg border p-3">
            <span>{t}</span>
            <span className="text-muted-foreground">{ko.demo.soon}</span>
          </li>
        ))}
      </ul>
      <p className="rounded-lg bg-muted p-4 text-muted-foreground">{ko.demo.notifications.install}</p>
    </>
  );
}
