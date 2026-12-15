// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 웹 푸시 시험용 서비스 워커(PRD 9.2 S-07).
// 알림을 띄우고, 받은 시각과 서버 발송 시각의 차이를 Cache 저장소에 기록한다(시험 화면이 표로 읽는다).
const LOG_CACHE = "push-spike-log";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const receivedAt = Date.now();
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null;
  }
  const n = data && typeof data.n === "number" ? data.n : 0;
  const total = data && typeof data.total === "number" ? data.total : 0;
  const sentAt = data && typeof data.sentAt === "number" ? data.sentAt : receivedAt;
  const runId = data && typeof data.runId === "string" ? data.runId : "unknown";
  const delaySec = ((receivedAt - sentAt) / 1000).toFixed(1);

  const record = { runId, n, total, sentAt, receivedAt };
  const save = caches
    .open(LOG_CACHE)
    .then((cache) =>
      cache.put(
        new Request(`/push-spike-log/${runId}/${n}`),
        new Response(JSON.stringify(record), { headers: { "content-type": "application/json" } }),
      ),
    );
  const show = self.registration.showNotification(`웹 푸시 시험 ${n}/${total}`, {
    body: `${delaySec}초 걸림 (시계 보정 전)`,
    tag: `push-spike-${runId}-${n}`,
  });
  event.waitUntil(Promise.all([save, show]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/dev/push"));
});
