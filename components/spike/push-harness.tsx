"use client";
// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 웹 푸시 시험 화면(PRD 9.2 S-07).
// 1) 알림 켜기: 권한 요청 → 서비스 워커 등록 → 구독  2) 5번 보내기: 서버가 10초 뒤부터 10초 간격으로 보냄
// 3) 구독 끊고 410 확인. 받은 기록은 서비스 워커가 Cache 저장소에 적고, 이 화면이 표로 보여 준다.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

const t = ko.devPush;
const SW_URL = "/push-spike-sw.js";
const SW_SCOPE = "/dev/push";
const LOG_CACHE = "push-spike-log";
const PASSWORD_KEY = "push-spike-password";
const OFFSET_PREFIX = "push-spike-offset-";

type LogRow = { runId: string; n: number; total: number; sentAt: number; receivedAt: number };
type Env = { supported: boolean; standalone: boolean; permission: string };

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function readEnv(): Env {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return { supported, standalone, permission: "Notification" in window ? Notification.permission : "unsupported" };
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
  return navigator.serviceWorker.ready;
}

async function readLog(): Promise<LogRow[]> {
  const cache = await caches.open(LOG_CACHE);
  const rows: LogRow[] = [];
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    if (response) rows.push((await response.json()) as LogRow);
  }
  return rows.sort((a, b) => a.sentAt - b.sentAt);
}

type Snapshot = { env: Env; savedPassword: string; rows: LogRow[]; subscribed: boolean };

async function snapshot(): Promise<Snapshot> {
  const rows = "caches" in window ? await readLog() : [];
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration(SW_SCOPE) : undefined;
  const subscribed = Boolean(await reg?.pushManager.getSubscription());
  return { env: readEnv(), savedPassword: localStorage.getItem(PASSWORD_KEY) ?? "", rows, subscribed };
}

const newRunId =() => Math.random().toString(36).slice(2, 10).padEnd(6, "0");

/** 휴대폰 시계 - 서버 시계(ms). 요청 왕복의 가운데 시각을 서버 시각과 맞춘다. */
const clockOffset = (before: number, after: number, serverNow: number) => Math.round((before + after) / 2 - serverNow);

export function PushHarness({ publicKey }: { publicKey: string }) {
  const [env, setEnv] = useState<Env | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<LogRow[]>([]);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((s: Snapshot) => {
    setEnv(s.env);
    setPassword((current) => current || s.savedPassword);
    setRows(s.rows);
    setSubscribed(s.subscribed);
  }, []);

  const refresh = useCallback(async () => apply(await snapshot()), [apply]);

  // 처음 열 때와, 앱을 닫았다가 다시 열 때(알림을 받은 뒤) 기록을 다시 읽는다.
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const s = await snapshot();
      if (!stopped) apply(s);
    };
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [apply]);

  async function post(mode: "five" | "once", subscription: PushSubscriptionJSON, runId: string) {
    localStorage.setItem(PASSWORD_KEY, password);
    const before = Date.now();
    const response = await fetch("/api/dev/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password, mode, runId, subscription }),
    });
    const after = Date.now();
    const body = (await response.json().catch(() => ({}))) as {
      serverNow?: number;
      results?: { statusCode: number | null; error?: string }[];
      error?: { code: string };
    };
    if (!response.ok) throw new Error(body.error?.code ?? String(response.status));
    if (typeof body.serverNow === "number") {
      localStorage.setItem(OFFSET_PREFIX + runId, String(clockOffset(before, after, body.serverNow)));
    }
    return body;
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch (error) {
      setMessage(t.failed(error instanceof Error ? error.message : "unknown"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const subscribe = () =>
    run(async () => {
      // 아이폰은 버튼을 누른 그 순간에 권한을 물어야 한다.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMessage(t.denied);
        return;
      }
      const reg = await registration();
      const existing = await reg.pushManager.getSubscription();
      if (!existing) {
        await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
      }
      setMessage(t.subscribed);
    });

  const sendFive = () =>
    run(async () => {
      const reg = await registration();
      const subscription = await reg.pushManager.getSubscription();
      if (!subscription) throw new Error("not_subscribed");
      await post("five", subscription.toJSON(), newRunId());
      setMessage(t.scheduled);
    });

  const checkGone = () =>
    run(async () => {
      const reg = await registration();
      const subscription = await reg.pushManager.getSubscription();
      if (!subscription) throw new Error("not_subscribed");
      const json = subscription.toJSON();
      await subscription.unsubscribe();
      const body = await post("once", json, newRunId());
      setMessage(t.goneResult(String(body.results?.[0]?.statusCode ?? body.results?.[0]?.error ?? "null")));
    });

  const clearLog = () =>
    run(async () => {
      await caches.delete(LOG_CACHE);
      for (const key of Object.keys(localStorage)) if (key.startsWith(OFFSET_PREFIX)) localStorage.removeItem(key);
    });

  const offsetOf = (runId: string) => Number(localStorage.getItem(OFFSET_PREFIX + runId) ?? 0);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p>{t.intro}</p>
      {env && (
        <section aria-label={t.env} className="rounded-md border p-3 text-sm">
          <p>{env.standalone ? t.standalone : t.browser}</p>
          <p>{t.permission(env.permission)}</p>
          <p>{subscribed ? t.subscribed : t.notSubscribed}</p>
          <p className="break-all text-muted-foreground">{navigator.userAgent}</p>
          {!env.supported && <p className="font-semibold text-destructive">{t.unsupported}</p>}
        </section>
      )}
      <label className="flex flex-col gap-1">
        <span>{t.password}</span>
        <input
          type="password"
          autoComplete="off"
          className="rounded-md border px-3 py-2"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={subscribe} disabled={busy || !env?.supported}>
          {t.subscribe}
        </Button>
        <Button onClick={sendFive} disabled={busy || !subscribed || !password}>
          {t.sendFive}
        </Button>
        <Button variant="outline" onClick={checkGone} disabled={busy || !subscribed || !password}>
          {t.gone}
        </Button>
      </div>
      {message && (
        <p role="status" className="rounded-md bg-muted p-3">
          {message}
        </p>
      )}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t.logTitle}</h2>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              {t.refresh}
            </Button>
            <Button size="sm" variant="ghost" onClick={clearLog} disabled={busy}>
              {t.clear}
            </Button>
          </div>
        </div>
        {rows.length === 0 ? (
          <p>{t.logEmpty}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th>{t.columns.run}</th>
                <th>{t.columns.n}</th>
                <th>{t.columns.raw}</th>
                <th>{t.columns.corrected}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const raw = row.receivedAt - row.sentAt;
                return (
                  <tr key={`${row.runId}-${row.n}`}>
                    <td>{row.runId}</td>
                    <td>
                      {row.n}/{row.total}
                    </td>
                    <td>{(raw / 1000).toFixed(1)}s</td>
                    <td>{((raw - offsetOf(row.runId)) / 1000).toFixed(1)}s</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
