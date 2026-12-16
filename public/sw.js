// 건강내비 서비스 워커(F-15 웹 푸시). 서버가 보낸 알림(제목·본문·이동 주소)을 띄우고, 누르면 그 화면을 연다.
// 알림 내용은 lib/notify/rules.ts buildPayload가 만든다(약 이름·건강정보 값 없음). 캐시·오프라인 기능은 없다.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null;
  }
  const title = data && typeof data.title === "string" ? data.title : "건강내비";
  const body = data && typeof data.body === "string" ? data.body : "";
  const url = data && typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/home";
  const tag = data && typeof data.tag === "string" ? data.tag : undefined;
  event.waitUntil(self.registration.showNotification(title, { body, tag, data: { url }, icon: "/icon.svg" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/home";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
