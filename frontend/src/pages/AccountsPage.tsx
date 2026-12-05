import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { toast } from 'react-toastify';
import { accountService } from '../services/accountService';
import { transactionService } from '../services/transactionService';
import { queryKeys } from '../lib/queryKeys';
import { Account, AdjustAccountBalanceDto, Transaction } from '../types';
import { TransactionCard } from '../components/TransactionCard';
import { MonthSelector } from '../components/MonthSelector';
import { SectionTitle } from '../components/SectionTitle';
import { SparklineChart } from '../components/SparklineChart';
import { EmptyState } from '../components/EmptyState';
import { PageHeading } from '../components/PageHeading';
import { AccountBalanceAdjustmentForm } from '../components/AccountBalanceAdjustmentForm';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Deterministic palette: the backend has no per-bank color field. */
const ACCOUNT_COLORS = [
  '#d7f36b',
  '#ca7251',
  '#7790d5',
  '#a98fd0',
  '#9cc16d',
  '#cb777b',
];

export const AccountsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Account | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null
  );
  /** Snapshot of the account whose balance is being adjusted. */
  const [balanceTarget, setBalanceTarget] = useState<Account | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth() + 1);

  const adjustmentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  /** Element to refocus when the adjustment form closes. */
  const adjustTriggerRef = useRef<HTMLButtonElement | null>(null);

  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts.byType('checking'),
    queryFn: () => accountService.getByType('checking'),
  });

  const availableMonthsQuery = useQuery({
    queryKey: queryKeys.transactions.availableMonths,
    queryFn: () => transactionService.getAvailableMonths(),
  });

  const historyQuery = useQuery({
    queryKey: queryKeys.transactions.lastMonths(6),
    queryFn: () => transactionService.getLastMonths(6),
  });

  const transactionsQuery = useQuery({
    queryKey: queryKeys.transactions.list({
      year: currentYear,
      month: currentMonth,
      account: selectedAccountId ?? undefined,
    }),
    queryFn: () =>
      transactionService.getFiltered({
        year: currentYear,
        month: currentMonth,
        account: selectedAccountId ?? undefined,
      }),
    enabled: Boolean(selectedAccountId),
  });

  const accounts = useMemo(
    () => accountsQuery.data ?? [],
    [accountsQuery.data]
  );
  const loading =
    accountsQuery.isPending ||
    availableMonthsQuery.isPending ||
    historyQuery.isPending;
  const error =
    accountsQuery.isError && !accountsQuery.data
      ? 'Erro ao carregar contas.'
      : null;
  const transactions: Transaction[] = transactionsQuery.data ?? [];
  const loadingTransactions = transactionsQuery.isLoading;

  const availableMonths = useMemo(
    () =>
      (availableMonthsQuery.data ?? []).map((m) => ({
        year: m.year,
        month: m.month,
        label: format(new Date(m.year, m.month - 1), 'MMMM yyyy', {
          locale: ptBR,
        }),
      })),
    [availableMonthsQuery.data]
  );

  const { nets, monthKeys } = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    const keys = new Set<string>();

    (historyQuery.data ?? [])
      .filter((t) => !t.isPayment)
      .forEach((t) => {
        const [year, month] = t.date.split('T')[0].split('-');
        const monthKey = `${year}-${month}`;
        keys.add(monthKey);
        if (!t.account) return;
        if (!map[t.account]) map[t.account] = {};
        const signed = t.type === 'income' ? t.amount : -t.amount;
        map[t.account][monthKey] = (map[t.account][monthKey] ?? 0) + signed;
      });

    return { nets: map, monthKeys: Array.from(keys).sort() };
  }, [historyQuery.data]);

  useEffect(() => {
    if (accounts.length === 0) {
      if (selectedAccountId) setSelectedAccountId(null);
      return;
    }
    if (!accounts.some((account) => account._id === selectedAccountId)) {
      setSelectedAccountId(accounts[0]._id);
    }
  }, [accounts, selectedAccountId]);

  // Derive from the latest query data so refreshes never leave a stale
  // snapshot in the statement header.
  const selectedAccount = useMemo(
    () => accounts.find((account) => account._id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await accountService.update(editing._id, { name });
      } else {
        await accountService.create({ name, type: 'checking' });
      }
      setName('');
      setEditing(null);
      setShowForm(false);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.accounts.all,
      });
    } catch {
      alert('Erro ao salvar conta.');
    }
  };

  const handleEdit = (acc: Account) => {
    setEditing(acc);
    setName(acc.name);
    setShowForm(true);
  };

  const handleDelete = async (acc: Account) => {
    if (!window.confirm('Remover esta conta?')) return;
    try {
      await accountService.delete(acc._id);
      if (selectedAccountId === acc._id) setSelectedAccountId(null);
      if (balanceTarget?._id === acc._id) closeAdjustment();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.accounts.all,
      });
    } catch {
      alert('Erro ao remover conta.');
    }
  };

  const handlePreviousMonth = () => {
    const index = availableMonths.findIndex(
      (m) => m.year === currentYear && m.month === currentMonth
    );
    if (index < availableMonths.length - 1) {
      const prevMonth = availableMonths[index + 1];
      setCurrentYear(prevMonth.year);
      setCurrentMonth(prevMonth.month);
    }
  };

  const handleNextMonth = () => {
    const index = availableMonths.findIndex(
      (m) => m.year === currentYear && m.month === currentMonth
    );
    if (index > 0) {
      const nextMonth = availableMonths[index - 1];
      setCurrentYear(nextMonth.year);
      setCurrentMonth(nextMonth.month);
    }
  };

  const openStatement = (acc: Account) => {
    setSelectedAccountId(acc._id);
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  };

  const openAdjustment = (
    acc: Account,
    trigger: HTMLButtonElement | null
  ) => {
    adjustTriggerRef.current = trigger;
    setBalanceTarget(acc);
    setBalanceError(null);
    // Wait for the form to mount before moving focus to it.
    requestAnimationFrame(() => {
      adjustmentRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  };

  const closeAdjustment = () => {
    setBalanceTarget(null);
    setBalanceError(null);
    const trigger = adjustTriggerRef.current;
    adjustTriggerRef.current = null;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
      else headingRef.current?.focus();
    });
  };

  // A deleted account leaves no trigger to focus; fall back to the heading.
  useEffect(() => {
    if (
      balanceTarget &&
      !accountsQuery.isPending &&
      !accounts.some((account) => account._id === balanceTarget._id)
    ) {
      closeAdjustment();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountsQuery.isPending, accounts, balanceTarget?._id]);

  const adjustmentMutation = useMutation({
    mutationFn: ({
      accountId,
      data,
    }: {
      accountId: string;
      data: AdjustAccountBalanceDto;
    }) => accountService.adjustBalance(accountId, data),
    retry: false,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.accounts.all,
      });
      closeAdjustment();
      toast.success('Saldo atualizado.');
    },
    onError: (error) => {
      const status =
        (error as { response?: { status?: number } })?.response?.status ?? 0;
      if (status === 409) {
        setBalanceError(
          'O saldo mudou. Reabra o ajuste para conferir o valor atualizado.'
        );
        // Refresh the cards so the retry starts from the current value.
        void accountsQuery.refetch();
        return;
      }
      if (status === 400) {
        setBalanceError('Revise o saldo informado e tente novamente.');
        return;
      }
      if (status === 404) {
        setBalanceError('Esta conta não foi encontrada.');
        return;
      }
      setBalanceError(
        'Não foi possível atualizar o saldo. Verifique a conexão e tente novamente.'
      );
    },
  });

  const handleAdjustSubmit = async (data: AdjustAccountBalanceDto) => {
    if (!balanceTarget || adjustmentMutation.isPending) return;
    setBalanceError(null);
    try {
      await adjustmentMutation.mutateAsync({
        accountId: balanceTarget._id,
        data,
      });
    } catch {
      // Errors are surfaced by the mutation's onError; keep the form open.
    }
  };

  const totalBalance = accounts.reduce(
    (sum, acc) => sum + (acc.initialBalance || 0),
    0
  );

  const currentIndex = availableMonths.findIndex(
    (m) => m.year === currentYear && m.month === currentMonth
  );
  const hasPrevious = currentIndex < availableMonths.length - 1;
  const hasNext = currentIndex > 0;
  const currentMonthLabel =
    availableMonths.find(
      (m) => m.year === currentYear && m.month === currentMonth
    )?.label || '';

  // Rebuild each monthly balance by walking backwards from the current balance
  const trends = useMemo(() => {
    const result: Record<string, number[]> = {};
    accounts.forEach((acc) => {
      let running = acc.initialBalance || 0;
      const points: number[] = [];
      for (let i = monthKeys.length - 1; i >= 0; i--) {
        points.push(running / 100);
        running -= nets[acc._id]?.[monthKeys[i]] ?? 0;
      }
      result[acc._id] = points.reverse();
    });
    return result;
  }, [accounts, monthKeys, nets]);

  if (loading && accounts.length === 0) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex flex-col items-center">
          <Loader2 className="w-8 h-8 animate-spin text-navy-700 mb-3" />
          <p className="text-sm text-navy-500">Carregando contas...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 pb-8 pt-8 md:px-[50px] md:pt-12">
      <div
        ref={headingRef}
        tabIndex={-1}
        className="outline-none"
        aria-live="polite"
      >
        <PageHeading
          title="Contas"
          subtitle="Saldo consolidado e extrato por conta corrente."
          actions={
            <button
              onClick={() => {
                setShowForm(true);
                setEditing(null);
                setName('');
              }}
              className="btn btn-primary"
            >
              <Plus className="w-4 h-4" />
              Nova conta
            </button>
          }
        />
      </div>

      {balanceTarget && (
        <div ref={adjustmentRef}>
          <AccountBalanceAdjustmentForm
            key={balanceTarget._id}
            account={balanceTarget}
            pending={adjustmentMutation.isPending}
            error={balanceError}
            onSubmit={handleAdjustSubmit}
            onCancel={closeAdjustment}
          />
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="card p-6">
          <label className="label">Nome da conta</label>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Ex: Banco XPTO"
          />
          <div className="flex gap-3 mt-5">
            <button type="submit" className="btn btn-primary flex-1">
              {editing ? 'Salvar' : 'Criar'}
            </button>
            <button
              type="button"
              className="btn btn-ghost flex-1"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
                setName('');
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {error && <div className="card p-5 text-sm text-rose-700">{error}</div>}

      <div className="rounded-xl border border-[#3d4722] bg-gradient-to-br from-[#1c1f13] to-[#121214] p-6">
        <div className="text-[0.68rem] uppercase tracking-[0.14em] text-navy-500">
          Saldo consolidado
        </div>
        <div className="num text-4xl mt-2 text-navy-900">{brl(totalBalance)}</div>
        <div className="text-sm text-navy-500 mt-1">
          {accounts.length} conta(s) ativa(s) · atualizado agora
        </div>
      </div>

      {accounts.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Wallet className="w-6 h-6" />}
            title="Nenhuma conta cadastrada"
            description="Crie sua primeira conta corrente para começar."
          />
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {accounts.map((acc, index) => {
            const color = ACCOUNT_COLORS[index % ACCOUNT_COLORS.length];
            const trend = trends[acc._id] ?? [];
            return (
              <div key={acc._id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ background: color }}
                      />
                      <span className="font-display text-lg text-navy-900 truncate">
                        {acc.name}
                      </span>
                    </div>
                    <div className="text-xs text-navy-500 mt-0.5">
                      Conta Corrente
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="chip bg-navy-100 text-navy-800">
                      {acc.active === false ? 'Inativa' : 'Ativa'}
                    </span>
                    <button
                      onClick={() => handleEdit(acc)}
                      className="p-2 rounded-lg text-navy-300 hover:text-navy-700 hover:bg-navy-100 transition-colors"
                      title="Editar conta"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(acc)}
                      className="p-2 rounded-lg text-navy-300 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                      title="Excluir conta"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="num text-2xl mt-4 text-navy-900">
                  {brl(acc.initialBalance || 0)}
                </div>

                {monthKeys.length > 1 && trend.length > 1 && (
                  <div className="mt-3">
                    <SparklineChart data={trend} color={color} />
                  </div>
                )}

                <div className="flex gap-2 mt-4">
                  <button
                    onClick={() => openStatement(acc)}
                    className="btn btn-outline flex-1 text-xs"
                  >
                    Extrato
                  </button>
                  <button
                    onClick={() => navigate('/transactions?new=1')}
                    className="btn btn-primary flex-1 text-xs"
                  >
                    Nova transação
                  </button>
                </div>
                {acc.active !== false && (
                  <button
                    type="button"
                    onClick={(event) =>
                      openAdjustment(acc, event.currentTarget)
                    }
                    className="mt-2 w-full text-center text-xs text-navy-500 underline-offset-4 transition-colors hover:text-gold-600 hover:underline"
                  >
                    Ajustar saldo
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selectedAccount && (
        <div className="card">
          <div className="p-4 border-b border-bone-divider flex flex-col md:flex-row md:items-center justify-between gap-3">
            <SectionTitle
              title={`Extrato — ${selectedAccount.name}`}
              subtitle={currentMonthLabel}
            />
            <MonthSelector
              label={currentMonthLabel}
              hasPrevious={hasPrevious}
              hasNext={hasNext}
              onPrevious={handlePreviousMonth}
              onNext={handleNextMonth}
            />
          </div>

          {loadingTransactions ? (
            <div className="py-12 text-center text-sm text-navy-500">
              Carregando extrato...
            </div>
          ) : transactions.length === 0 ? (
            <div className="py-12 text-center text-sm text-navy-500">
              Nenhuma transação neste mês
            </div>
          ) : (
            <div className="divide-classic">
              {transactions.map((transaction) => (
                <TransactionCard
                  key={transaction._id}
                  transaction={transaction}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
