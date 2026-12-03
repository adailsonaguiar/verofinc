import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileUp, Loader2, Trash2, X } from 'lucide-react';
import { toast } from 'react-toastify';
import { categoryService } from '../services/categoryService';
import { transactionService } from '../services/transactionService';
import {
  Account,
  Category,
  CsvImportPreview,
  CsvImportRow,
  CategoryType,
  TransactionType,
} from '../types';

interface CsvImportModalProps {
  isOpen: boolean;
  accounts: Account[];
  onClose: () => void;
  onImported: () => Promise<void>;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  isOpen,
  accounts,
  onClose,
  onImported,
}) => {
  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [rows, setRows] = useState<CsvImportRow[]>([]);
  const [accountId, setAccountId] = useState('');
  const [updateBalance, setUpdateBalance] = useState(false);
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);

  const categoriesByType = useMemo(
    () => ({
      [TransactionType.INCOME]: categories.filter((item) => item.type === CategoryType.INCOME),
      [TransactionType.EXPENSE]: categories.filter((item) => item.type === CategoryType.EXPENSE),
    }),
    [categories]
  );

  useEffect(() => {
    if (!isOpen) return;
    setPreview(null);
    setRows([]);
    setAccountId(accounts[0]?._id ?? '');
    categoryService.getAll().then(setCategories).catch(() => toast.error('Não foi possível carregar as categorias.'));
  }, [isOpen, accounts]);

  useEffect(() => {
    if (!preview || categories.length === 0) return;
    setRows((current) =>
      current.map((row) => ({
        ...row,
        categoryId:
          row.categoryId || categoriesByType[row.type][0]?._id || '',
      }))
    );
  }, [preview, categories, categoriesByType]);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setLoading(true);
    try {
      const content = await file.text();
      const result = await transactionService.previewCsv(content);
      setPreview(result);
      setRows(
        result.rows.map((row) => ({
          ...row,
          categoryId: categoriesByType[row.type][0]?._id ?? '',
        }))
      );
    } catch {
      toast.error('Não foi possível ler este arquivo CSV.');
    } finally {
      setLoading(false);
      event.target.value = '';
    }
  };

  const setCategory = (index: number, categoryId: string) => {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, categoryId } : row
      )
    );
  };

  const removeRow = (indexToRemove: number) => {
    setRows((current) => current.filter((_, index) => index !== indexToRemove));
  };

  const handleImport = async () => {
    if (!accountId || rows.some((row) => !row.categoryId)) {
      toast.error('Selecione uma conta e uma categoria para cada lançamento.');
      return;
    }
    setLoading(true);
    try {
      const result = await transactionService.importCsv(accountId, rows, updateBalance);
      await onImported();
      toast.success(
        `${result.imported.length} lançamento(s) importado(s)${result.skipped ? `; ${result.skipped} duplicado(s) ignorado(s)` : ''}.`
      );
      onClose();
    } catch {
      toast.error('A importação não foi concluída.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto p-4">
      <div className="fixed inset-0 bg-black/60" onClick={onClose} />
      <div className="card relative z-10 max-h-[90vh] w-full max-w-5xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-bone-border px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-gold-400/20 text-gold-600">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg text-navy-900">Importar extrato CSV</h2>
              <p className="text-xs text-navy-500">Revise os lançamentos antes de confirmar.</p>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost !p-2" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[calc(90vh-150px)] space-y-4 overflow-y-auto p-6">
          <div className="grid gap-4 md:grid-cols-[1fr_auto]">
            <label className="label">
              Conta de destino
              <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="input mt-2">
                <option value="">Selecione uma conta</option>
                {accounts.map((account) => (
                  <option key={account._id} value={account._id}>{account.name}</option>
                ))}
              </select>
            </label>
            <label className="btn btn-outline mt-6 cursor-pointer">
              <FileUp className="h-4 w-4" />
              Escolher CSV
              <input type="file" accept=".csv,text/csv" onChange={handleFile} className="sr-only" />
            </label>
          </div>

          {preview && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-navy-50 px-4 py-3 text-sm">
                <span>{rows.length} lançamento(s) · {preview.period ?? 'período não informado'}</span>
                <label className="flex items-center gap-2 text-xs text-navy-600">
                  <input type="checkbox" checked={updateBalance} onChange={(event) => setUpdateBalance(event.target.checked)} />
                  Atualizar saldo da conta
                </label>
              </div>
              {preview.errors.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {preview.errors.join(' ')}
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border border-bone-border">
                <table className="w-full min-w-[700px] text-sm">
                  <thead className="bg-bone-soft text-left text-xs uppercase tracking-wider text-navy-500">
                    <tr><th className="px-3 py-3">Data</th><th className="px-3 py-3">Descrição</th><th className="px-3 py-3">Tipo</th><th className="px-3 py-3">Valor</th><th className="px-3 py-3">Categoria</th><th className="px-3 py-3 text-right">Ação</th></tr>
                  </thead>
                  <tbody className="divide-classic">
                    {rows.map((row, index) => (
                      <tr key={`${row.rowNumber}-${row.description}`}>
                        <td className="px-3 py-2 whitespace-nowrap">{row.date.split('-').reverse().join('/')}</td>
                        <td className="max-w-xs px-3 py-2">{row.description}</td>
                        <td className="px-3 py-2">{row.type === TransactionType.INCOME ? 'Entrada' : 'Saída'}</td>
                        <td className="num px-3 py-2 whitespace-nowrap">R$ {row.amount.toFixed(2).replace('.', ',')}</td>
                        <td className="px-3 py-2">
                          <select value={row.categoryId} onChange={(event) => setCategory(index, event.target.value)} className="input !py-1.5">
                            <option value="">Selecionar</option>
                            {categoriesByType[row.type].map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(index)}
                            className="btn btn-ghost !p-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            aria-label={`Excluir ${row.description}`}
                            title="Excluir lançamento da importação"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!preview && !loading && <p className="py-10 text-center text-sm text-navy-500">Escolha um extrato CSV para começar.</p>}
          {loading && <div className="flex items-center justify-center gap-2 py-10 text-sm text-navy-500"><Loader2 className="h-4 w-4 animate-spin" /> Processando arquivo...</div>}
        </div>
        <div className="flex justify-end gap-2 border-t border-bone-border px-6 py-4">
          <button onClick={onClose} className="btn btn-ghost">Cancelar</button>
          <button onClick={handleImport} className="btn btn-primary" disabled={!preview || loading || rows.length === 0}>
            <Check className="h-4 w-4" /> Confirmar importação
          </button>
        </div>
      </div>
    </div>
  );
};
