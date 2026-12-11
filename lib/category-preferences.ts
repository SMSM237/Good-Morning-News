import {
  categoryKeys,
  defaultCategoryKeys,
  isCategoryKey,
  type CategoryKey,
} from "./categories";

export const categoryPreferenceStorageKey = "newsDigest.selectedCategories.v1";
export const displayedCategoryCount = 3;
export const categoryPageSize = 3;

export function normalizeCategorySelection(value: unknown): CategoryKey[] {
  if (!Array.isArray(value)) return [...defaultCategoryKeys];

  const selected = value.filter(isCategoryKey);
  if (selected.length !== displayedCategoryCount || new Set(selected).size !== displayedCategoryCount) {
    return [...defaultCategoryKeys];
  }

  const selectedSet = new Set(selected);
  return categoryKeys.filter((category) => selectedSet.has(category));
}

export function addDraftCategory(current: CategoryKey[], category: CategoryKey): CategoryKey[] {
  if (current.includes(category) || current.length >= displayedCategoryCount) return current;
  return [...current, category];
}

export function removeDraftCategory(current: CategoryKey[], category: CategoryKey): CategoryKey[] {
  return current.filter((item) => item !== category);
}

export function isCompleteCategorySelection(value: CategoryKey[]): boolean {
  return value.length === displayedCategoryCount && new Set(value).size === displayedCategoryCount;
}

export function buildCategoryPages(
  selected: CategoryKey[],
  pageSize = categoryPageSize,
): CategoryKey[][] {
  const priority = normalizeCategorySelection(selected);
  const prioritySet = new Set(priority);
  const ordered = [...priority, ...categoryKeys.filter((category) => !prioritySet.has(category))];
  const safePageSize = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : categoryPageSize;

  return Array.from(
    { length: Math.ceil(ordered.length / safePageSize) },
    (_, index) => ordered.slice(index * safePageSize, (index + 1) * safePageSize),
  );
}
