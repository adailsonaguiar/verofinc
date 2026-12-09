import type { Account, Invoice, ScheduledPayment, Transaction } from '../types';
import { getInvoiceSummary } from './invoiceSummary.ts';

export interface CashEvent {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  source: 'scheduled' | 'invoice';
  overdue: boolean;
  balance: number;
}

export interface InvoiceWithTransactions {
  invoice: Invoice;
  transactions: Transaction[];
  cardName: string;
}

export function financialHealth(
  accounts: Account[],
  payments: ScheduledPayment[],
  invoices: InvoiceWithTransactions[],
  today: string,
  endDate: string
) {
  const checking = accounts.filter((account) => account.type === 'checking' && account.active !== false);
  const hasBalance = checking.length > 0 && checking.every((account) => typeof account.initialBalance === 'number' && Number.isFinite(account.initialBalance));
  const balance = hasBalance ? checking.reduce((sum, account) => sum + account.initialBalance!, 0) : null;
  const entries: Omit<CashEvent, 'balance'>[] = [];

  for (const payment of payments) {
    const date = payment.dueDate.slice(0, 10);
    if (payment.status !== 'pending' || date > endDate || payment.transaction) continue;
    // Overdue income is not assumed to have been received.
    if (payment.type === 'income' && date < today) continue;
    entries.push({
      id: payment._id, date, description: payment.description,
      amount: payment.amount, type: payment.type, source: 'scheduled',
      overdue: date < today && payment.type === 'expense',
    });
  }

  for (const { invoice, transactions, cardName } of invoices) {
    const date = invoice.dueDate.slice(0, 10);
    if (date > endDate || invoice.status === 'paid') continue;
    const expenses = transactions
      .filter((transaction) => transaction.type === 'expense' && !transaction.isPayment)
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    const remaining = getInvoiceSummary(invoice, expenses, 0, true).amount;
    if (remaining <= 0) continue;
    entries.push({
      id: invoice._id, date, description: `Fatura · ${cardName}`,
      amount: remaining, type: 'expense', source: 'invoice', overdue: date < today,
    });
  }

  // Overdue expenses are due immediately; same-day expenses precede income.
  entries.sort((a, b) => {
    const dateA = a.date < today ? today : a.date;
    const dateB = b.date < today ? today : b.date;
    return dateA.localeCompare(dateB) ||
      (a.type === b.type ? 0 : a.type === 'expense' ? -1 : 1) ||
      a.id.localeCompare(b.id);
  });
  let current = balance ?? 0;
  let minimum = balance;
  let minimumDate = today;
  const events = entries.map((entry) => {
    current += entry.type === 'income' ? entry.amount : -entry.amount;
    if (minimum !== null && current < minimum) {
      minimum = current;
      minimumDate = entry.date < today ? today : entry.date;
    }
    return { ...entry, balance: current };
  });
  return {
    balance, minimum, minimumDate, events,
    projectedBalance: balance === null ? null : current,
    overdue: events.filter((event) => event.overdue),
    expenses: events.filter((event) => event.type === 'expense').reduce((sum, event) => sum + event.amount, 0),
    income: events.filter((event) => event.type === 'income').reduce((sum, event) => sum + event.amount, 0),
  };
}
