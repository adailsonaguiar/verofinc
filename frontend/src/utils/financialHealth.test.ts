import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Account, Invoice, ScheduledPayment, Transaction } from '../types';
import { financialHealth } from './financialHealth.ts';

const account = (balance: number): Account => ({ _id: 'a', name: 'Conta', type: 'checking', initialBalance: balance });
const payment = (id: string, date: string, amount: number, type: 'income' | 'expense' = 'expense') =>
  ({ _id: id, dueDate: date, amount, type, status: 'pending', description: id } as ScheduledPayment);
const invoice = (overrides: Partial<Invoice> = {}) => ({
  invoice: { _id: 'i', dueDate: '2026-05-18', status: 'partially_paid', totalAmount: 150000, paidAmount: 30000, ...overrides } as Invoice,
  transactions: [] as Transaction[],
  cardName: 'Cartão',
});

test('identifica falta de caixa antes de entrada mesmo com saldo final positivo', () => {
  const result = financialHealth([account(200000)], [
    payment('conta', '2026-05-10', 115000),
    payment('salário', '2026-05-20', 300000, 'income'),
    payment('aluguel', '2026-05-25', 150000),
  ], [invoice()], '2026-05-01', '2026-05-31');
  assert.equal(result.minimum, -35000);
  assert.equal(result.minimumDate, '2026-05-18');
  assert.equal(result.projectedBalance, 115000);
});

test('vencidos entram imediatamente, receitas atrasadas não entram e saídas precedem entradas', () => {
  const result = financialHealth([account(10000)], [
    payment('vencido', '2026-04-30', 4000),
    payment('receita antiga', '2026-04-29', 99999, 'income'),
    payment('receita', '2026-05-02', 10000, 'income'),
    payment('saída', '2026-05-02', 8000),
  ], [], '2026-05-01', '2026-05-31');
  assert.equal(result.minimum, -2000);
  assert.equal(result.minimumDate, '2026-05-02');
  assert.equal(result.overdue.length, 1);
  assert.equal(result.projectedBalance, 8000);
});

test('não presume saldo sem conta e exclui pagamentos vinculados e fora do período', () => {
  const linked = { ...payment('vinculado', '2026-05-02', 2000), transaction: 'tx' };
  const result = financialHealth([], [linked, payment('futuro', '2026-06-01', 1000)], [], '2026-05-01', '2026-05-31');
  assert.equal(result.balance, null);
  assert.equal(result.minimum, null);
  assert.equal(result.events.length, 0);
});

test('fatura aberta usa compras vinculadas e fatura paga não gera saída', () => {
  const open = invoice({ status: 'open' as Invoice['status'], totalAmount: 0, paidAmount: 0 });
  open.transactions = [{ type: 'expense', amount: 5000 } as Transaction, { type: 'expense', amount: 1000, isPayment: true } as Transaction];
  const paid = invoice({ _id: 'p', status: 'paid' as Invoice['status'] });
  const result = financialHealth([account(10000)], [], [open, paid], '2026-05-01', '2026-05-31');
  assert.equal(result.expenses, 5000);
  assert.equal(result.events.length, 1);
});
