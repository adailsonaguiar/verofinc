import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Wallet } from 'lucide-react';
import { Account, AdjustAccountBalanceDto } from '../types';
import { parseBalanceInput } from '../utils/parseBalanceInput';

interface AccountBalanceAdjustmentFormProps {
  /** Snapshot of the account when the user opened the form. */
  account: Account;
  pending: boolean;
  error: string | null;
  onSubmit: (data: AdjustAccountBalanceDto) => Promise<void>;
  onCancel: () => void;
}

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const AccountBalanceAdjustmentForm: React.FC<
  AccountBalanceAdjustmentFormProps
> = ({ account, pending, error, onSubmit, onCancel }) => {
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const currentCents = account.initialBalance || 0;
  // Freeze the value the form opened with; silent refetches must not rewrite it.
  const [expectedReais] = useState(() => currentCents / 100);
  const [value, setValue] = useState(() =>
    (currentCents / 100).toFixed(2).replace('.', ',')
  );

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const parsed = parseBalanceInput(value);
  const diffCents = parsed.ok ? parsed.cents - currentCents : null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!parsed.ok || pending) return;
    await onSubmit({ balance: parsed.reais, expectedBalance: expectedReais });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="card border-gold-600/40 p-5 md:p-6"
      aria-labelledby={`${inputId}-heading`}
      noValidate
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gold-100 text-gold-400">
          <Wallet className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2
            id={`${inputId}-heading`}
            className="font-display text-lg text-navy-900"
          >
            Ajustar saldo — {account.name}
          </h2>
          <p className="mt-0.5 text-xs text-navy-500">
            Saldo atual:{' '}
            <span className="num text-navy-800">{brl(currentCents)}</span>
          </p>
        </div>
      </div>

      <div className="mt-5 max-w-sm">
        <label htmlFor={inputId} className="label">
          Novo saldo
        </label>
        <input
          ref={inputRef}
          id={inputId}
          className="input num"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={pending}
          aria-describedby={error ? `${helpId} ${errorId}` : helpId}
          aria-invalid={!parsed.ok || Boolean(error)}
          placeholder="0,00"
        />
        <div id={helpId} className="mt-2 text-xs text-navy-500">
          Substitui o saldo atual sem criar movimentação no extrato. O
          histórico estimado dos gráficos também será recalculado.
        </div>

        {parsed.ok && diffCents !== null && diffCents !== 0 && (
          <div className="mt-2 text-xs text-navy-700">
            Diferença:{' '}
            <span
              className={`num ${
                diffCents > 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {diffCents > 0 ? '+' : '−'}
              {brl(Math.abs(diffCents))}
            </span>
          </div>
        )}
      </div>

      {!parsed.ok && (
        <p
          id={errorId}
          role="alert"
          className="mt-3 flex items-center gap-1.5 text-xs text-rose-700"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {parsed.error}
        </p>
      )}
      {parsed.ok && error && (
        <p
          id={errorId}
          role="alert"
          className="mt-3 flex items-center gap-1.5 text-xs text-rose-700"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-bone-divider pt-4">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCancel}
          disabled={pending}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={pending || !parsed.ok}
        >
          {pending ? 'Salvando...' : 'Salvar saldo'}
        </button>
      </div>
    </form>
  );
};
