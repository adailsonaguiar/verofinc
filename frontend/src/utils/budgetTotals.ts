import type { BudgetCategoryItem } from '../types';

export function budgetTotals(items: BudgetCategoryItem[], totalSpent: number) {
  return items.reduce(
    (totals, item) => ({
      goals: totals.goals + (item.limit ?? 0),
      adjusted: totals.adjusted + Math.max((item.limit ?? 0) - item.spent, 0),
    }),
    { goals: 0, adjusted: totalSpent }
  );
}
