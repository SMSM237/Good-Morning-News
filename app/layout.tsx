import type { Metadata, Viewport } from "next";

import "./globals.css";
import "./device-settings.css";

export const metadata: Metadata = {
  title: "오늘의 뉴스 브리핑",
  description: "뉴스·쇼핑·자동차를 한곳에서 보는 개인 브리핑",
  applicationName: "뉴스 브리핑",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "뉴스 브리핑",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/app-icon-v3-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/app-icon-v3-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/app-icon-apple-v3-180.png", sizes: "180x180", type: "image/png" }],
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f7f9fd",
  colorScheme: "light",
};

const designContract = `<!-- DESIGN LOCK: approved B daily-sheet composition; light modern-tech, news-first, no archive control, uniform article typography, exact non-modal guide geometry. -->`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <template data-design-contract dangerouslySetInnerHTML={{ __html: designContract }} />
        {children}
      </body>
    </html>
  );
}
