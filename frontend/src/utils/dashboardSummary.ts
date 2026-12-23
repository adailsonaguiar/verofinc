import type { Account, BudgetOverview, Invoice, Transaction } from '../types';
import { budgetTotals } from './budgetTotals.ts';
import { getInvoiceSummary } from './invoiceSummary.ts';

export function dashboardBudgetSummary(budget: BudgetOverview) {
  const { goals, adjusted } = budgetTotals(budget.items, budget.totalSpent);
  const incomePlan = budget.incomePlan ?? null;
  const incomeProjection = Number.isFinite(budget.incomeProjection) ? budget.incomeProjection : null;
  return {
    goals,
    expenses: adjusted,
    expenseDifference: adjusted - goals,
    incomeProjection,
    incomeDifference: incomePlan == null || incomeProjection == null ? null : incomeProjection - incomePlan,
    projectedBalance: incomeProjection == null ? null : incomeProjection - adjusted,
  };
}

export function checkingBalance(accounts: Account[]): number | null {
  const checking = accounts.filter((account) => account.type === 'checking' && account.active !== false);
  if (!checking.length || checking.some((account) => !Number.isFinite(account.initialBalance))) return null;
  return checking.reduce((sum, account) => sum + account.initialBalance!, 0);
}

export function invoiceTotal(invoice: Invoice, transactions: Transaction[]): number {
  const expenses = transactions
    .filter((transaction) => transaction.type === 'expense' && !transaction.isPayment)
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  return getInvoiceSummary(invoice, expenses, 0, true).total;
}

export function invoicesForClosingMonth(invoices: Invoice[], month: string): Invoice[] {
  return invoices.filter((invoice) => invoice.referenceMonth === month);
}
