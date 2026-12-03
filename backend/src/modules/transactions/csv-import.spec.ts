import { describe, expect, it } from 'vitest';
import { TransactionType } from '../../entities/transaction.entity';
import { parseBankStatementCsv } from './csv-import';

describe('parseBankStatementCsv', () => {
  it('parses Brazilian bank statements with metadata and signed BRL values', () => {
    const result = parseBankStatementCsv(
      [
        'Extrato de conta corrente',
        'Conta;02.030093.4',
        'Período do extrato;27/11/2026 a 03/12/2026',
        '',
        'Lançamentos:',
        'Data;Descrição;Detalhe;Valor;Saldo',
        '03/12/2026;Pix enviado;João; -R$ 175,00;R$ 355,29',
        '01/12/2026;Pix recebido;Maria;R$ 700,00;R$ 812,72',
      ].join('\n')
    );

    expect(result.errors).toEqual([]);
    expect(result.accountNumber).toBe('02.030093.4');
    expect(result.rows).toEqual([
      expect.objectContaining({
        date: '2026-12-03',
        description: 'Pix enviado — João',
        amount: 175,
        type: TransactionType.EXPENSE,
      }),
      expect.objectContaining({
        date: '2026-12-01',
        amount: 700,
        type: TransactionType.INCOME,
      }),
    ]);
  });

  it('reports malformed rows without dropping valid rows', () => {
    const result = parseBankStatementCsv(
      'Data;Descrição;Detalhe;Valor;Saldo\n03/12/2026;Pix enviado;;valor;R$ 1,00\n'
    );
    expect(result.rows).toHaveLength(0);
    expect(result.errors).toContain(
      'Linha 2: data, descrição ou valor inválido.'
    );
  });
});
