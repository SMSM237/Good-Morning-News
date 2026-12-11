import { describe, expect, it } from "vitest";

import { buildLocalNotification, shouldShowPwaOnboarding } from "./pwa-ui";

describe("shouldShowPwaOnboarding", () => {
  it("hides the inline setup panel after notifications are enabled", () => {
    expect(shouldShowPwaOnboarding("enabled")).toBe(false);
  });

  it("keeps setup visible while notification activation still needs attention", () => {
    expect(shouldShowPwaOnboarding("ready")).toBe(true);
    expect(shouldShowPwaOnboarding("denied")).toBe(true);
    expect(shouldShowPwaOnboarding("error")).toBe(true);
  });
});

describe("buildLocalNotification", () => {
  it("builds a visible local diagnostic notification for the current page", () => {
    expect(buildLocalNotification("/digest/2026-08-13")).toEqual({
      title: "알림 표시 테스트",
      options: {
        body: "이 알림이 보이면 휴대폰의 알림 표시 설정은 정상입니다.",
        icon: "/icons/app-icon-v2-192.png",
        badge: "/icons/app-icon-v2-192.png",
        tag: "news-digest-local-test",
        renotify: true,
        data: { url: "/digest/2026-08-13" },
      },
    });
  });
});
