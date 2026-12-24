import type { Choice } from "../components/ui/form";
import type { Category } from "./refData";

export interface CategoryRow {
  category: Category;
  depth: number;
}

/** The categories as a tree read from top to bottom: each one right under its parent. */
export function categoryTree(categories: Category[]): CategoryRow[] {
  const ids = new Set(categories.map((c) => c.id));
  const children = new Map<string | null, Category[]>();
  for (const c of categories) {
    const parent = c.parent && ids.has(c.parent) ? c.parent : null;
    children.set(parent, [...(children.get(parent) ?? []), c]);
  }
  const walk = (parent: string | null, depth: number): CategoryRow[] =>
    (children.get(parent) ?? []).flatMap((category) => [{ category, depth }, ...walk(category.id, depth + 1)]);
  return walk(null, 0);
}

/** Choices for a select. Closed categories are left out, except the one that is already chosen. */
export function categoryChoices(categories: Category[], chosen = ""): Choice[] {
  return categoryTree(categories)
    .filter(({ category }) => category.is_active || category.id === chosen)
    .map(({ category, depth }) => ({ value: category.id, label: "\u2003".repeat(depth) + category.name }));
}
