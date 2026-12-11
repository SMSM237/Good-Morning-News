export type BriefingKind = "news" | "shopping" | "automotive";

export type BriefingItem = {
  id: string;
  type: BriefingKind;
  category: string;
  title: string;
  summary?: string | null;
  publisher?: string;
  sourceUrl: string;
  publishedAt?: string | null;
};

export type Feed = {
  kind: "automotive" | "shopping";
  generatedAt: string;
  status: "ready" | "partial";
  items: BriefingItem[];
};

export const shoppingInterestCatalog = [
  { key: "digital", label: "디지털", keywords: ["무선 키보드", "노이즈 캔슬링 이어폰"] },
  { key: "living", label: "생활", keywords: ["데스크 정리함", "수납 아이디어"] },
  { key: "car_goods", label: "자동차용품", keywords: ["차량용 휴대폰 거치대", "차량 정리용품"] },
  { key: "fashion", label: "패션", keywords: ["데일리 가방", "편한 운동화"] },
  { key: "beauty", label: "뷰티", keywords: ["선케어", "보습 케어"] },
  { key: "sports", label: "스포츠", keywords: ["홈트레이닝 용품", "러닝 용품"] },
  { key: "travel", label: "여행", keywords: ["여행 수납", "휴대용 여행용품"] },
  { key: "hobby", label: "취미", keywords: ["취미 키트", "독서 용품"] },
] as const;

export type ShoppingInterest = (typeof shoppingInterestCatalog)[number]["key"];

export const automotiveCategoryCatalog = [
  { key: "new_cars", label: "신차" },
  { key: "ev_charging", label: "전기차·충전" },
  { key: "policy", label: "법규·정책" },
  { key: "safety_recalls", label: "리콜·안전" },
  { key: "motorsport", label: "모터스포츠" },
  { key: "events", label: "대회·행사" },
  { key: "industry", label: "산업" },
] as const;

export type AutomotiveCategory = (typeof automotiveCategoryCatalog)[number]["key"];
