"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { urlBase64ToUint8Array } from "@/lib/push";
import { vapidPublicKey } from "@/lib/push-config";
import {
  buildLocalNotification,
  shouldShowPwaOnboarding,
  type NotificationState,
} from "@/lib/pwa-ui";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PwaControlsProps = {
  settingsOpen: boolean;
  onCloseSettings: () => boolean | void;
  settingsContent?: ReactNode;
  settingsFooter?: ReactNode;
};

function isStandalone() {
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || navigatorWithStandalone.standalone === true;
}

function isAppleMobile() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

async function saveSubscription(subscription: PushSubscription) {
  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(subscription),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error ?? "알림 등록에 실패했습니다.");
  }
}

export function PwaControls({ settingsOpen, onCloseSettings, settingsContent, settingsFooter }: PwaControlsProps) {
  const installPrompt = useRef<InstallPromptEvent | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [installed, setInstalled] = useState(false);
  const [canPromptInstall, setCanPromptInstall] = useState(false);
  const [appleMobile, setAppleMobile] = useState(false);
  const [notificationState, setNotificationState] = useState<NotificationState>("checking");
  const [message, setMessage] = useState("이 기기에서 알림 가능 여부를 확인하고 있습니다.");

  useEffect(() => {
    setInstalled(isStandalone());
    setAppleMobile(isAppleMobile());

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      installPrompt.current = event as InstallPromptEvent;
      setCanPromptInstall(true);
    };
    const onInstalled = () => {
      installPrompt.current = null;
      setCanPromptInstall(false);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    async function inspectNotificationState() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setNotificationState("unsupported");
        setMessage("이 브라우저에서는 앱 알림을 지원하지 않습니다.");
        return;
      }
      if (Notification.permission === "denied") {
        setNotificationState("denied");
        setMessage("휴대폰 설정에서 이 앱의 알림 권한을 허용해 주세요.");
        return;
      }

      try {
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await saveSubscription(subscription);
          setNotificationState("enabled");
          setMessage("알림이 켜져 있습니다. 새 브리핑이 게시되면 이 기기로 알려드립니다.");
        } else {
          setNotificationState("ready");
          setMessage("알림은 한 번만 허용하면 됩니다.");
        }
      } catch {
        setNotificationState("error");
        setMessage("알림 기능을 준비하지 못했습니다. 새로고침 후 다시 시도해 주세요.");
      }
    }

    void inspectNotificationState();
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (settingsOpen && !dialog.open) dialog.showModal();
    if (!settingsOpen && dialog.open) dialog.close();
  }, [settingsOpen]);
  useEffect(() => {
    if (!settingsOpen) return;
    const previous = document.documentElement.style.overflowY;
    document.documentElement.style.overflowY = 'hidden';
    return () => { document.documentElement.style.overflowY = previous; };
  }, [settingsOpen]);

  async function installApp() {
    if (!installPrompt.current) return;
    await installPrompt.current.prompt();
    const choice = await installPrompt.current.userChoice;
    installPrompt.current = null;
    setCanPromptInstall(false);
    if (choice.outcome === "accepted") setInstalled(true);
  }

  async function enableNotifications() {
    if (appleMobile && !isStandalone()) {
      setMessage("먼저 Safari 공유 메뉴에서 ‘홈 화면에 추가’를 선택한 뒤 설치된 앱에서 다시 눌러 주세요.");
      return;
    }

    setNotificationState("subscribing");
    setMessage("알림을 연결하고 있습니다.");
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNotificationState(permission === "denied" ? "denied" : "ready");
        setMessage(
          permission === "denied"
            ? "휴대폰 설정에서 이 앱의 알림 권한을 허용해 주세요."
            : "알림을 허용하지 않았습니다. 원할 때 다시 켤 수 있습니다.",
        );
        return;
      }

      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        }));
      await saveSubscription(subscription);
      setNotificationState("enabled");
      setMessage("알림이 켜졌습니다. 새 브리핑이 게시되면 이 기기로 알려드립니다.");
    } catch (error) {
      setNotificationState("error");
      setMessage(error instanceof Error ? error.message : "알림 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  async function testLocalNotification() {
    setMessage("휴대폰에 테스트 알림을 표시하고 있습니다.");
    try {
      const registration = await navigator.serviceWorker.ready;
      const notification = buildLocalNotification(window.location.pathname);
      await registration.showNotification(notification.title, notification.options);
      setMessage("테스트 알림을 요청했습니다. 알림창에 보이지 않으면 휴대폰의 앱 알림 설정을 확인해 주세요.");
    } catch {
      setMessage("테스트 알림을 표시하지 못했습니다. 휴대폰 설정에서 이 앱의 알림 권한을 확인해 주세요.");
    }
  }

  function requestDialogClose() {
    onCloseSettings();
  }

  const installHelp = appleMobile
    ? "Safari 공유 메뉴 → 홈 화면에 추가"
    : "브라우저 메뉴 → 홈 화면에 추가";

  function renderActions() {
    return (
      <>
        {!installed && canPromptInstall ? (
          <button type="button" onClick={installApp}>앱 설치</button>
        ) : !installed ? (
          <span className="install-help">{installHelp}</span>
        ) : (
          <span className="installed-state">홈 화면 설치됨</span>
        )}
        {notificationState !== "enabled" && notificationState !== "unsupported" && (
          <button
            type="button"
            onClick={enableNotifications}
            disabled={notificationState === "checking" || notificationState === "subscribing"}
          >
            {notificationState === "subscribing" ? "연결 중…" : "알림 켜기"}
          </button>
        )}
        {notificationState === "enabled" && (
          <>
            <span className="notification-enabled">알림 켜짐</span>
            <button type="button" onClick={testLocalNotification}>기기 알림 테스트</button>
          </>
        )}
      </>
    );
  }

  return (
    <>
      {shouldShowPwaOnboarding(notificationState) && (
        <section className="pwa-panel" aria-labelledby="pwa-onboarding-heading">
          <div className="pwa-copy">
            <h2 id="pwa-onboarding-heading">홈 화면에서 바로 받아보세요.</h2>
            <p>가입 없이 앱처럼 설치하고, 매일 뉴스 브리핑이 준비되면 알림을 받을 수 있습니다.</p>
          </div>
          <div className="pwa-actions">{renderActions()}</div>
          <p className={`pwa-message state-${notificationState}`} aria-live="polite">{message}</p>
        </section>
      )}

      <dialog
        ref={dialogRef}
        className="pwa-dialog"
        aria-labelledby="pwa-settings-heading"
        onClose={() => {
          if (settingsOpen && onCloseSettings() === false) dialogRef.current?.showModal();
        }}
        onCancel={(event) => {
          event.preventDefault();
          requestDialogClose();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) requestDialogClose();
        }}
      >
        <div className="pwa-dialog-sheet">
          <div className="pwa-dialog-header">
            <h2 id="pwa-settings-heading">이 기기 설정</h2>
            <button type="button" className="pwa-dialog-close" aria-label="설정 닫기" onClick={requestDialogClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div>
          <div className="settings-scroll">
          {settingsContent}
          <section className="notification-settings" aria-labelledby="notification-settings-heading">
            <h3 id="notification-settings-heading">4. 설치 및 알림</h3>
            <p className="pwa-dialog-intro">설치 상태와 알림 연결을 확인하거나 기기 표시를 직접 테스트할 수 있습니다.</p>
            <div className="pwa-actions">{renderActions()}</div>
            <p className={`pwa-message state-${notificationState}`} aria-live="polite">{message}</p>
          </section>
          </div>
          {settingsFooter && <footer className="settings-footer">{settingsFooter}</footer>}
        </div>
      </dialog>
    </>
  );
}
