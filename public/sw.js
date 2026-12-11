const DEFAULT_NOTIFICATION = {
  title: "오늘의 뉴스 브리핑",
  body: "새 뉴스 브리핑이 도착했습니다.",
  url: "/",
  tag: "news-digest",
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = DEFAULT_NOTIFICATION;
  try {
    data = { ...DEFAULT_NOTIFICATION, ...event.data?.json() };
  } catch {
    // The default message is still useful when a push service omits its payload.
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/app-icon-v3-192.png",
      badge: "/icons/app-icon-v3-192.png",
      tag: data.tag,
      renotify: false,
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  if (target.origin !== self.location.origin) target.pathname = "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const matchingClient = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (matchingClient) {
        matchingClient.navigate(target.href);
        return matchingClient.focus();
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
