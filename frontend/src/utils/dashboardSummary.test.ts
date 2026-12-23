import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Account, BudgetOverview, Invoice, Transaction } from '../types';
import { checkingBalance, dashboardBudgetSummary, invoiceTotal } from './dashboardSummary.ts';

test('compara projeções e metas sem limitar o gasto', () => {
  const budget = {
    totalSpent: 14000, items: [{ limit: 10000, spent: 12000 }, { limit: 5000, spent: 2000 }],
    incomePlan: 20000, incomeProjection: 22000,
  } as BudgetOverview;
  assert.deepEqual(dashboardBudgetSummary(budget), {
    goals: 15000, expenses: 17000, expenseDifference: 2000,
    incomeProjection: 22000, incomeDifference: 2000, projectedBalance: 5000,
  });
  assert.equal(dashboardBudgetSummary({ ...budget, incomePlan: null }).incomeDifference, null);
  const cachedBudget = { ...budget, incomeProjection: undefined } as unknown as BudgetOverview;
  assert.equal(dashboardBudgetSummary(cachedBudget).projectedBalance, null);
});

test('soma saldos atuais de contas ativas e não trata saldo ausente como zero', () => {
  const account = (type: string, initialBalance?: number, active = true) => ({ type, initialBalance, active } as Account);
  assert.equal(checkingBalance([account('checking', 100), account('checking', -20), account('credit_card', 900), account('checking', 90, false)]), 80);
  assert.equal(checkingBalance([]), null);
  assert.equal(checkingBalance([account('checking')]), null);
});

test('fatura aberta usa compras e fatura paga preserva valor total mesmo após pagamento', () => {
  const transactions = [{ type: 'expense', amount: 12000 }, { type: 'expense', amount: 100, isPayment: true }] as Transaction[];
  const invoice = { status: 'open', totalAmount: 10000, paidAmount: 0 } as Invoice;
  assert.equal(invoiceTotal(invoice, transactions), 12000);
  assert.equal(invoiceTotal({ ...invoice, status: 'paid', paidAmount: 10000 } as Invoice, transactions), 10000);
});
