"use client";
// NFR-12 폴링 경로: 오늘의 복약 화면이 보이는 동안 3초마다 서버 화면을 다시 받아 다른 가족의 체크·취소를 반영한다.
// Realtime(postgres_changes)과 S-05는 Stage 1이라 MVP는 이 경로만 쓴다(간격 3초 + 요청 시간 < 5초).
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export const POLL_INTERVAL_MS = 3_000;

/** 화면이 보이고(visibilityState) 연결돼 있을 때만 refresh한다. 화면을 떠나면 멈춘다. */
export function startPolling(refresh: () => void, intervalMs: number = POLL_INTERVAL_MS): () => void {
  const id = setInterval(() => {
    if (document.visibilityState === "visible" && navigator.onLine) refresh();
  }, intervalMs);
  return () => clearInterval(id);
}

export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => startPolling(() => router.refresh()), [router]);
  return null;
}
