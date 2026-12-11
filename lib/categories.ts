export const categoryCatalog = [
  {
    key: "biotechnology",
    label: "바이오·제약",
    shortLabel: "바이오",
    catalog: "CATALOG B",
    color: "var(--blue)",
  },
  {
    key: "stocks",
    label: "국내증시",
    shortLabel: "주식",
    catalog: "CATALOG S",
    color: "var(--yellow)",
  },
  {
    key: "international_affairs",
    label: "국제정세",
    shortLabel: "국제",
    catalog: "CATALOG W",
    color: "var(--red)",
  },
  {
    key: "ai_semiconductors",
    label: "AI·반도체",
    shortLabel: "AI",
    catalog: "CATALOG A",
    color: "var(--cyan)",
  },
  {
    key: "economy_finance",
    label: "경제·금융",
    shortLabel: "경제",
    catalog: "CATALOG E",
    color: "var(--green)",
  },
  {
    key: "real_estate",
    label: "부동산",
    shortLabel: "부동산",
    catalog: "CATALOG R",
    color: "var(--orange)",
  },
  {
    key: "science_space",
    label: "과학·우주",
    shortLabel: "과학",
    catalog: "CATALOG C",
    color: "var(--violet)",
  },
  {
    key: "society_policy",
    label: "사회·정책",
    shortLabel: "사회",
    catalog: "CATALOG P",
    color: "var(--magenta)",
  },
] as const;

export type CategoryKey = (typeof categoryCatalog)[number]["key"];

export const categoryKeys = categoryCatalog.map((category) => category.key) as CategoryKey[];
export const defaultCategoryKeys: CategoryKey[] = [
  "biotechnology",
  "stocks",
  "international_affairs",
];
export const articlesPerCategory = 10;
export const maxDigestArticles = categoryKeys.length * articlesPerCategory;

export const categoryMeta = Object.fromEntries(
  categoryCatalog.map((category) => [category.key, category]),
) as Record<CategoryKey, (typeof categoryCatalog)[number]>;

export function isCategoryKey(value: unknown): value is CategoryKey {
  return typeof value === "string" && categoryKeys.includes(value as CategoryKey);
}

export function normalizeCategoryCounts(
  value: Partial<Record<CategoryKey, number>> | null | undefined,
): Record<CategoryKey, number> {
  return Object.fromEntries(
    categoryKeys.map((category) => [category, Number(value?.[category] ?? 0)]),
  ) as Record<CategoryKey, number>;
}
