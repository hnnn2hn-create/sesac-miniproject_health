"use client";
// SCR-21 "이 기기에서 받기"(F-15-R1, Q-34): 권한 요청 → 서비스 워커(/sw.js) 등록 → 웹 푸시 구독 → 서버에 저장.
// 차단됨이면 브라우저 설정에서 허용하는 방법을, 아이폰 브라우저 탭이면 홈 화면 설치 방법을 보여 준다.
import { useCallback, useEffect, useState } from "react";
import { subscribePushAction, unsubscribePushAction } from "@/app/notifications/actions";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

const t = ko.demo.notifications;
const SW_URL = "/sw.js";

type DeviceState = {
  supported: boolean;
  standalone: boolean;
  ios: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
};

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function readState(): Promise<DeviceState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const reg = supported ? await navigator.serviceWorker.getRegistration("/") : undefined;
  const subscribed = Boolean(await reg?.pushManager.getSubscription());
  return { supported, standalone, ios, permission: "Notification" in window ? Notification.permission : "unsupported", subscribed };
}

export function PushDevice({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<DeviceState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => setState(await readState()), []);

  useEffect(() => {
    let stopped = false;
    void readState().then((s) => {
      if (!stopped) setState(s);
    });
    return () => {
      stopped = true;
    };
  }, []);

  async function run(task: () => Promise<string>) {
    setBusy(true);
    try {
      setMessage(await task());
    } catch {
      setMessage(t.failed);
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const subscribe = () =>
    run(async () => {
      if (!publicKey) return t.notConfigured;
      // 아이폰은 버튼을 누른 그 순간에 권한을 물어야 한다.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return t.blocked;
      await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }));
      const result = await subscribePushAction(sub.toJSON());
      return result.ok ? t.deviceOn : t.failed;
    });

  const unsubscribe = () =>
    run(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint);
        await sub.unsubscribe();
      }
      return t.deviceOff;
    });

  if (!state) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="push-device">
      {state.standalone && <p className="text-muted-foreground">{t.installed}</p>}
      {!state.standalone && <p className="rounded-lg bg-muted p-4">{t.install}</p>}
      {!publicKey && <p className="rounded-lg bg-warning p-4 text-warning-foreground">{t.notConfigured}</p>}
      {!state.supported ? (
        <p className="rounded-lg bg-warning p-4 text-warning-foreground">{t.unsupported}</p>
      ) : (
        <>
          {state.permission === "denied" && <p className="rounded-lg bg-warning p-4 text-warning-foreground">{t.blocked}</p>}
          <p>{state.subscribed ? t.deviceOn : t.deviceOff}</p>
          {state.subscribed ? (
            <Button variant="outline" onClick={unsubscribe} disabled={busy}>
              {t.unsubscribe}
            </Button>
          ) : (
            <Button onClick={subscribe} disabled={busy || !publicKey}>
              {t.subscribe}
            </Button>
          )}
        </>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-accent p-4 text-accent-foreground">
          {message}
        </p>
      )}
    </div>
  );
}

/** [MVP 전용 — 0b B-0에서 삭제] 시연 모드 알림 판정 버튼(매분 예약 작업 대신). */
export function DemoNotifyRun({ run }: { run: (mode: "now" | "missed") => Promise<{ sent: number; gone: number } | null> }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (mode: "now" | "missed") => {
    setBusy(true);
    try {
      const result = await run(mode);
      setMessage(result ? t.demoRunResult(result.sent, result.gone) : t.notConfigured);
    } catch {
      setMessage(t.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground">{t.demoRunHint}</p>
      <Button variant="outline" onClick={() => void go("now")} disabled={busy}>
        {t.demoRunNow}
      </Button>
      <Button variant="outline" onClick={() => void go("missed")} disabled={busy}>
        {t.demoRunMissed}
      </Button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
