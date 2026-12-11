export type NotificationState =
  | "checking"
  | "ready"
  | "subscribing"
  | "enabled"
  | "denied"
  | "unsupported"
  | "error";

export function shouldShowPwaOnboarding(state: NotificationState): boolean {
  return state !== "enabled";
}

export function buildLocalNotification(url: string) {
  return {
    title: "알림 표시 테스트",
    options: {
      body: "이 알림이 보이면 휴대폰의 알림 표시 설정은 정상입니다.",
      icon: "/icons/app-icon-v2-192.png",
      badge: "/icons/app-icon-v2-192.png",
      tag: "news-digest-local-test",
      renotify: true,
      data: { url },
    },
  };
}
