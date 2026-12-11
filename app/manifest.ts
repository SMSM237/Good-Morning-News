import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "오늘의 뉴스 브리핑",
    short_name: "뉴스 브리핑",
    description: "뉴스·쇼핑·자동차를 한곳에서 보는 개인 브리핑",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f9fd",
    theme_color: "#f7f9fd",
    lang: "ko",
    icons: [
      { src: "/icons/app-icon-v3-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/app-icon-v3-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/app-icon-maskable-v3-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
