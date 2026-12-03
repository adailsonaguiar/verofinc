import {
  TransactionStatus,
  TransactionType,
} from '../../entities/transaction.entity';

export interface ParsedCsvTransaction {
  rowNumber: number;
  description: string;
  amount: number;
  date: string;
  type: TransactionType;
  status: TransactionStatus;
  isPayment: boolean;
  balance?: number;
}

export interface CsvParseResult {
  accountNumber?: string;
  period?: string;
  rows: ParsedCsvTransaction[];
  errors: string[];
}

function splitLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ';' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }

  cells.push(current.trim());
  return cells;
}

function parseAmount(value: string): number | undefined {
  const normalized = value
    .replace(/\s/g, '')
    .replace(/^-?R\$/i, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.abs(amount) : undefined;
}

function parseDate(value: string): string | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return undefined;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function parseBankStatementCsv(content: string): CsvParseResult {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const result: CsvParseResult = { rows: [], errors: [] };
  const headerIndex = lines.findIndex((line) =>
    line.trim().toLowerCase().startsWith('data;descrição;')
  );

  if (headerIndex < 0) {
    return { ...result, errors: ['Cabeçalho de lançamentos não encontrado.'] };
  }

  lines.slice(0, headerIndex).forEach((line) => {
    const [key, value] = splitLine(line);
    if (key.toLowerCase() === 'conta') result.accountNumber = value;
    if (key.toLowerCase() === 'período do extrato') result.period = value;
  });

  lines.slice(headerIndex + 1).forEach((line, index) => {
    if (!line.trim()) return;
    const rowNumber = headerIndex + index + 2;
    const [dateValue, title, detail, amountValue, balanceValue] =
      splitLine(line);
    const date = parseDate(dateValue);
    const amount = parseAmount(amountValue);

    if (!date || amount === undefined || !amountValue.trim() || !title) {
      result.errors.push(`Linha ${rowNumber}: data, descrição ou valor inválido.`);
      return;
    }

    const isIncome = !amountValue.trim().startsWith('-');
    const description = [title, detail].filter(Boolean).join(' — ');
    result.rows.push({
      rowNumber,
      description,
      amount,
      date,
      type: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
      status: TransactionStatus.PAID,
      isPayment: /pagamento\s+cart[aã]o\s+credito/i.test(title),
      balance: parseAmount(balanceValue),
    });
  });

  return result;
}
