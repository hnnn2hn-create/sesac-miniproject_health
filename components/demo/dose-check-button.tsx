"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

function subscribe(refresh: () => void) {
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  return () => {
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
  };
}

export function DoseCheckButton({ disabled }: { disabled: boolean }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <>
      <Button type="submit" disabled={disabled || !online}>
        {ko.demo.dose.check}
      </Button>
      {!online && <span role="status">{ko.demo.dose.offline}</span>}
    </>
  );
}
