import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BudgetCategoryItem } from '../types';
import { budgetTotals } from './budgetTotals.ts';

const item = (limit: number | null, spent: number): BudgetCategoryItem =>
  ({ limit, spent } as BudgetCategoryItem);

test('soma metas e considera o gasto integral quando ultrapassam a meta', () => {
  assert.deepEqual(
    budgetTotals([item(100000, 120000), item(50000, 20000)], 140000),
    { goals: 150000, adjusted: 170000 }
  );
});

test('inclui gastos sem meta e gastos não representados na lista de categorias', () => {
  assert.deepEqual(
    budgetTotals([item(null, 30000), item(50000, 20000)], 60000),
    { goals: 50000, adjusted: 90000 }
  );
});

test('não inventa metas ou gastos quando não há categorias', () => {
  assert.deepEqual(budgetTotals([], 0), { goals: 0, adjusted: 0 });
});
