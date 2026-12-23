import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Loader2,
  Pencil,
  Plus,
  Target,
  Trash2,
  TrendingDown,
  X,
} from 'lucide-react';
import { budgetService } from '../services/budgetService';
import { queryKeys } from '../lib/queryKeys';
import type { BudgetCategoryItem } from '../types';
import { formatCurrency } from '../utils/transactions';
import { budgetTotals } from '../utils/budgetTotals';
import { MonthSelector } from '../components/MonthSelector';
import { EmptyState } from '../components/EmptyState';
import { BudgetProgressBar } from '../components/BudgetProgressBar';
import { Button } from '../components/Button';
import { PageHeading } from '../components/PageHeading';

const brl = (cents: number) => formatCurrency(cents);

const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const shiftMonth = (month: string, delta: number): string => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return format(new Date(y, m - 1), 'MMMM yyyy', { locale: ptBR });
};

function moneyToInput(cents: number | null): string {
  if (cents == null || cents === 0) return '';
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatMoneyInput(digits: string): string {
  const number = Number(digits) / 100;
  return number.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function parseMoneyInput(value: string): number {
  return Number(value.replace(/\D/g, '')) / 100;
}

interface LimitEditorProps {
  initial: number | null;
  onSave: (limit: number) => Promise<void>;
  onRemove?: () => Promise<void>;
  onCancel: () => void;
  label?: string;
  allowZero?: boolean;
}

const LimitEditor: React.FC<LimitEditorProps> = ({
  initial,
  onSave,
  onRemove,
  onCancel,
  label = 'Valor do limite',
  allowZero = false,
}) => {
  const [value, setValue] = useState(
    allowZero && initial === 0 ? formatMoneyInput('0') : moneyToInput(initial)
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
    setValue(formatMoneyInput(digits));
  };

  const handleSave = async () => {
    const limit = parseMoneyInput(value);
    if (!value || (!allowZero && limit <= 0)) return;
    setSaving(true);
    setSaveError(false);
    try {
      await onSave(limit);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
    <div className="flex flex-wrap items-center gap-2">
      <input
        autoFocus
        value={value}
        onChange={handleChange}
        onKeyDown={(e) => e.key === 'Enter' && handleSave()}
        inputMode="numeric"
        placeholder="R$ 0,00"
        className="input num !w-40 !py-2"
        aria-label={label}
      />
      <button
        onClick={handleSave}
        disabled={saving || !value || (!allowZero && !parseMoneyInput(value))}
        className="btn btn-primary !px-3 !py-2 text-xs"
      >
        Salvar
      </button>
      {onRemove && (
        <button
          onClick={onRemove}
          className="p-2 rounded-lg text-navy-300 hover:text-rose-700 hover:bg-rose-50 transition-colors"
          title="Remover limite"
          aria-label="Remover limite"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
      <button
        onClick={onCancel}
        className="p-2 rounded-lg text-navy-300 hover:text-navy-700 hover:bg-navy-100 transition-colors"
        title="Cancelar"
        aria-label="Cancelar"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
    {saveError && <p role="alert" className="mt-2 text-sm text-rose-700">Não foi possível salvar. Tente novamente.</p>}
    </div>
  );
};

export const BudgetsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonthKey());
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingIncome, setEditingIncome] = useState(false);

  const budgetQuery = useQuery({
    queryKey: queryKeys.budgets.overview(month),
    queryFn: () => budgetService.getOverview(month),
    placeholderData: keepPreviousData,
  });

  const overview = budgetQuery.data ?? null;
  const loading = budgetQuery.isPending;
  const error =
    budgetQuery.isError && !budgetQuery.data
      ? 'Erro ao carregar o orçamento.'
      : null;

  const invalidateBudget = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.budgets.all });

  const resetEditing = () => {
    setEditingCategoryId(null);
    setEditingIncome(false);
  };

  const handleSaveCategory = async (categoryId: string, limit: number) => {
    await budgetService.upsert(month, categoryId, limit);
    resetEditing();
    await invalidateBudget();
  };

  const handleRemoveCategory = async (categoryId: string) => {
    await budgetService.remove(month, categoryId);
    resetEditing();
    await invalidateBudget();
  };

  const totalSpent = overview?.totalSpent ?? 0;
  const incomePlan = overview?.incomePlan ?? null;
  const incomeReceived = overview?.incomeReceived ?? 0;
  const incomeProjection = overview?.incomeProjection ?? 0;

  const categoryTotals = useMemo(
    () => budgetTotals(overview?.items ?? [], totalSpent),
    [overview?.items, totalSpent]
  );

  const sortedItems = useMemo(
    () =>
      [...(overview?.items ?? [])].sort((a, b) => {
        if (a.limit == null && b.limit != null) return 1;
        if (a.limit != null && b.limit == null) return -1;
        if (a.limit != null && b.limit != null && a.limit !== b.limit) {
          return b.limit - a.limit;
        }
        return a.category.name.localeCompare(b.category.name);
      }),
    [overview?.items]
  );

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex flex-col items-center">
          <Loader2 className="w-8 h-8 animate-spin text-navy-700 mb-3" />
          <p className="text-sm text-navy-500">Organizando seu orçamento...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 md:p-8">
        <div className="card p-8 max-w-md">
          <h3 className="font-display text-lg text-navy-900 mb-2">
            Ops, algo deu errado
          </h3>
          <p className="text-sm text-navy-500 mb-6">{error}</p>
          <Button onClick={() => budgetQuery.refetch()}>
            Tentar novamente
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 pb-8 pt-8 md:px-[50px] md:pt-12">
      <PageHeading
        title="Orçamento"
        subtitle="Planeje receitas e despesas e acompanhe seu progresso."
        actions={
          <MonthSelector
            label={monthLabel(month)}
            hasPrevious
            hasNext
            onPrevious={() => {
              resetEditing();
              setMonth(shiftMonth(month, -1));
            }}
            onNext={() => {
              resetEditing();
              setMonth(shiftMonth(month, 1));
            }}
          />
        }
      />

      <section className="card p-5" aria-labelledby="income-heading">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="income-heading" className="font-display text-lg text-navy-900">Receitas do mês</h2>
            <p className="mt-0.5 text-xs text-navy-500">Informe quanto espera receber neste mês.</p>
          </div>
          {!editingIncome && (
            <button
              className="btn btn-outline !px-3 !py-1.5 text-xs"
              disabled={budgetQuery.isPlaceholderData}
              onClick={() => { resetEditing(); setEditingIncome(true); }}
            >
              {incomePlan == null ? <Plus className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
              {incomePlan == null ? 'Informar valor' : 'Ajustar valor'}
            </button>
          )}
        </div>
        {editingIncome && (
          <div className="mt-4">
            <LimitEditor
              initial={incomePlan}
              label="Valor previsto de receitas"
              allowZero
              onCancel={resetEditing}
              onSave={async (amount) => {
                await budgetService.upsertIncomePlan(month, amount);
                resetEditing();
                await invalidateBudget();
              }}
            />
          </div>
        )}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="stat-label">Valor informado</div>
            <div className="num text-lg text-navy-900 mt-1">{incomePlan == null ? 'Não informado' : brl(incomePlan)}</div>
          </div>
          <div>
            <div className="stat-label">Recebido no mês</div>
            <div className="num text-lg text-navy-900 mt-1">{brl(incomeReceived)}</div>
          </div>
          <div>
            <div className="stat-label">Projeção de receitas do mês</div>
            <div className="num text-lg text-navy-900 mt-1">{brl(incomeProjection)}</div>
          </div>
        </div>
        <p className="mt-4 text-xs text-navy-500">
          A projeção considera o maior valor entre o informado e o recebido. Apenas receitas pagas, sem estornos, são consideradas recebidas.
        </p>
      </section>

      {/* Per-category limits */}
      <div className="card">
        <div className="px-5 py-4 border-b border-bone-divider">
          <div className="font-display text-lg text-navy-900">
            Limites por categoria
          </div>
          <div className="text-xs text-navy-500 mt-0.5">
            Gastos por categoria neste mês
          </div>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div className="stat-label">Total orçado</div>
              <div className="num text-lg text-navy-900 mt-1">{brl(categoryTotals.goals)}</div>
            </div>
            <div>
              <div className="stat-label">Gasto real no mês</div>
              <div className="num text-lg text-navy-900 mt-1">{brl(totalSpent)}</div>
            </div>
            <div>
              <div className="stat-label">Projeção de despesas do mês</div>
              <div className="num text-lg text-navy-900 mt-1">{brl(categoryTotals.adjusted)}</div>
            </div>
          </div>
          <p className="mt-4 text-xs text-navy-500">
            A projeção soma as metas, substituindo-as pelo gasto quando ultrapassadas, e inclui gastos sem meta.
            Não inclui gastos futuros ainda não registrados.
          </p>
        </div>

        {sortedItems.length > 0 ? (
          <div className="divide-classic px-5">
            {sortedItems.map((item: BudgetCategoryItem) => {
              const isEditing = editingCategoryId === item.category._id;
              const pct =
                item.limit != null
                  ? Math.round((item.spent / item.limit) * 100)
                  : null;

              return (
                <div key={item.category._id} className="py-4">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-lg bg-rose-100 text-rose-700 grid place-items-center shrink-0">
                      {item.category.icon ? (
                        <span className="text-base leading-none">
                          {item.category.icon}
                        </span>
                      ) : (
                        <TrendingDown className="w-4 h-4" />
                      )}
                    </span>

                    <div className="flex-1 min-w-0">
                      <span className="text-sm text-navy-900 truncate block">
                        {item.category.name}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="num text-sm text-navy-900">
                        {brl(item.spent)}
                        {item.limit != null && (
                          <span className="text-navy-300"> / {brl(item.limit)}</span>
                        )}
                      </div>
                      {!isEditing && (
                        <button
                          onClick={() => setEditingCategoryId(item.category._id)}
                          className="text-xs text-navy-500 hover:text-navy-700 mt-0.5 inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          {item.limit != null ? 'Ajustar limite' : 'Definir limite'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="mt-3 pl-12">
                      <LimitEditor
                        initial={item.limit}
                        onSave={(limit) =>
                          handleSaveCategory(item.category._id, limit)
                        }
                        onRemove={
                          item.limit != null
                            ? () => handleRemoveCategory(item.category._id)
                            : undefined
                        }
                        onCancel={resetEditing}
                      />
                    </div>
                  ) : (
                    <div className="mt-3 pl-12">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs text-navy-500">
                          {pct != null ? `${pct}%` : 'sem limite'}
                        </span>
                        {pct != null && pct >= 100 && (
                          <span className="chip bg-rose-100 text-rose-800">
                            acima do limite
                          </span>
                        )}
                      </div>
                      <BudgetProgressBar pct={pct} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Target className="w-6 h-6" />}
            title="Nenhuma categoria de despesa"
            description="Crie categorias do tipo despesa para começar a planejar seu orçamento mensal."
            action={
              <Link to="/categories" className="btn btn-primary">
                <Plus className="w-4 h-4" />
                Criar categoria
              </Link>
            }
          />
        )}
      </div>
    </div>
  );
};
