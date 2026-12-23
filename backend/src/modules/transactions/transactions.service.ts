import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { TransactionRepository } from '../../repositories/transaction.repository';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../../entities/transaction.entity';
import { AccountService } from '../accounts/account.service';
import { AccountRepository } from '../../repositories/account.repository';
import { AccountType } from '@/entities/account.entity';
import { InvoicesService } from '../invoices/invoices.service';
import { InvoiceStatus } from '../../entities/invoice.entity';
import { ImportTransactionsDto } from './dto/import-transactions.dto';
import { CsvParseResult, parseBankStatementCsv } from './csv-import';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly transactionRepository: TransactionRepository,
    @Inject(forwardRef(() => AccountService))
    private readonly accountService: AccountService,
    private readonly accountRepository: AccountRepository,
    private readonly invoicesService: InvoicesService
  ) {}

  private async filterIncomeCreditCardTransactionsToShow(
    transactions: Transaction[]
  ): Promise<Transaction[]> {
    const accounts = await this.accountRepository.findAll();
    console.log({ accounts });
    return transactions.filter((tx) => {
      const account = accounts.find(
        (acc) => (acc as any)._id.toString() === (tx.account as any).toString()
      );
      if (!account) return false;
      if (
        account.type === AccountType.CREDIT_CARD &&
        tx.type === TransactionType.INCOME
      )
        return false;
      return true;
    });
  }

  private buildDateWithCurrentTime(date: string | Date): Date {
    const dateNow = new Date();
    let year: number;
    let month: number;
    let day: number;

    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date)) {
      // Date-only strings ("YYYY-MM-DD") are parsed as UTC by `new Date`,
      // which shifts the day in negative-offset timezones. Read the parts
      // explicitly and build a local date instead.
      const [y, m, d] = date.split('T')[0].split('-').map(Number);
      year = y;
      month = m - 1;
      day = d;
    } else {
      const parsed = new Date(date as any);
      year = parsed.getFullYear();
      month = parsed.getMonth();
      day = parsed.getDate();
    }

    return new Date(
      year,
      month,
      day,
      dateNow.getHours(),
      dateNow.getMinutes(),
      dateNow.getSeconds(),
      dateNow.getMilliseconds()
    );
  }

  private sortTransactionsByDate(transactions: Transaction[]): Transaction[] {
    return transactions.sort((a, b) => {
      const orderA = (a as any).sortOrder ?? 0;
      const orderB = (b as any).sortOrder ?? 0;
      if (orderA !== orderB) return orderB - orderA; // sortOrder DESC
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      return dateB - dateA; // date DESC as tiebreaker
    });
  }

  async findWithFilters(filters: any): Promise<Transaction[]> {
    const transactions =
      await this.transactionRepository.findWithFilters(filters);
    let filtered = transactions;

    if (!filters?.withCreditCardFilter) {
      filtered =
        await this.filterIncomeCreditCardTransactionsToShow(transactions);
    }

    return this.sortTransactionsByDate(filtered);
  }

  async findByDescription(description: string): Promise<Transaction[]> {
    return this.transactionRepository.findByDescription(description);
  }

  async findByAccount(accountId: string): Promise<Transaction[]> {
    return this.transactionRepository.findByAccount(accountId);
  }

  async create(
    createTransactionDto: CreateTransactionDto,
    byPassCreditInvoiceCheck = false,
    options: { updateBalance?: boolean } = {}
  ): Promise<Transaction> {
    createTransactionDto.amount = createTransactionDto.amount * 100;

    // Buscar conta para validar tipo
    const account = await this.accountRepository.findById(
      createTransactionDto.account.toString()
    );
    if (!account) {
      throw new NotFoundException(
        `Account with ID ${createTransactionDto.account} not found`
      );
    }

    // Validações para cartão de crédito
    if (account.type === 'credit_card') {
      if (createTransactionDto.status === TransactionStatus.UNPAID) {
        throw new BadRequestException(
          'Transações em cartão de crédito não podem ter status pendente'
        );
      }
      if (
        createTransactionDto.type === TransactionType.INCOME &&
        !byPassCreditInvoiceCheck
      ) {
        throw new BadRequestException(
          'Transações em cartão de crédito não podem ser do tipo receita'
        );
      }
    }

    const transactionDate = this.buildDateWithCurrentTime(
      createTransactionDto.date
    );

    const txDate = new Date(createTransactionDto.date);
    const txYear = txDate.getUTCFullYear();
    const txMonth = txDate.getUTCMonth() + 1;
    const maxSortOrder =
      await this.transactionRepository.findMaxSortOrderForMonth(
        txYear,
        txMonth
      );

    const shouldLinkInvoice =
      account.type === AccountType.CREDIT_CARD &&
      createTransactionDto.type === TransactionType.EXPENSE &&
      !createTransactionDto.isPayment;

    const invoice = shouldLinkInvoice
      ? await this.invoicesService.getOrCreateInvoice(account, transactionDate)
      : null;

    const transaction: any = {
      description: createTransactionDto.description,
      amount: createTransactionDto.amount,
      date: transactionDate,
      type: createTransactionDto.type,
      category: new Types.ObjectId(createTransactionDto.categoryId),
      status: createTransactionDto.status,
      account: createTransactionDto.account,
      invoice: invoice ? new Types.ObjectId((invoice as any)._id) : undefined,
      isFixed: createTransactionDto.isFixed || false,
      isPayment: createTransactionDto.isPayment || false,
      sortOrder: maxSortOrder + 1,
    };

    const created = await this.transactionRepository.create(transaction);

    if (invoice) {
      await this.invoicesService.incrementTotal(
        (invoice as any)._id.toString(),
        created.amount
      );
    }

    if (
      created.status === TransactionStatus.PAID &&
      options.updateBalance !== false
    ) {
      try {
        await this.accountService.updateAccountBalance(
          created.account.toString(),
          created.type === TransactionType.EXPENSE
            ? -created.amount
            : created.amount
        );
      } catch (error) {
        await this.transactionRepository.delete(
          (created as any)._id.toString()
        );
        throw error;
      }
    }

    if (createTransactionDto.isFixed) {
      for (let i = 1; i <= 11; i++) {
        const nextDate = new Date(transactionDate);
        const targetMonth = nextDate.getMonth() + i;
        nextDate.setMonth(targetMonth);

        // Previne pular para o próximo mês se o dia for > 28-30 e o mês-alvo for mais curto
        if (nextDate.getMonth() !== ((targetMonth % 12) + 12) % 12) {
          nextDate.setDate(0);
        }

        const nextStatus =
          account.type === 'credit_card'
            ? TransactionStatus.PAID
            : TransactionStatus.UNPAID;

        const nextInvoice = shouldLinkInvoice
          ? await this.invoicesService.getOrCreateInvoice(account, nextDate)
          : null;

        const nextTransaction: any = {
          ...transaction,
          date: nextDate,
          status: nextStatus,
          isPayment: transaction.isPayment,
          invoice: nextInvoice
            ? new Types.ObjectId((nextInvoice as any)._id)
            : undefined,
        };

        const nextCreated =
          await this.transactionRepository.create(nextTransaction);

        if (nextInvoice) {
          await this.invoicesService.incrementTotal(
            (nextInvoice as any)._id.toString(),
            nextCreated.amount
          );
        }

        if (nextCreated.status === TransactionStatus.PAID) {
          try {
            await this.accountService.updateAccountBalance(
              nextCreated.account.toString(),
              nextCreated.type === TransactionType.EXPENSE
                ? -nextCreated.amount
                : nextCreated.amount
            );
          } catch (error) {
            await this.transactionRepository.delete(
              (nextCreated as any)._id.toString()
            );
            throw error;
          }
        }
      }
    }

    return created;
  }

  parseCsv(content: string): CsvParseResult {
    return parseBankStatementCsv(content);
  }

  async importTransactions(
    importDto: ImportTransactionsDto
  ): Promise<{ imported: Transaction[]; skipped: number }> {
    const account = await this.accountRepository.findById(importDto.accountId);
    if (!account) {
      throw new NotFoundException(
        `Account with ID ${importDto.accountId} not found`
      );
    }

    const imported: Transaction[] = [];
    let skipped = 0;
    for (const row of importDto.rows) {
      const transactionData: CreateTransactionDto = {
        ...row,
        account: importDto.accountId,
        status: TransactionStatus.PAID,
        type: row.type,
        amount: Math.abs(row.amount),
      };
      const duplicate = await this.transactionRepository.findImportDuplicate(
        importDto.accountId,
        new Date(row.date),
        transactionData.amount * 100,
        transactionData.type,
        row.description
      );
      if (duplicate) {
        skipped += 1;
        continue;
      }

      imported.push(
        await this.create(transactionData, false, {
          updateBalance: importDto.updateBalance,
        })
      );
    }
    return { imported, skipped };
  }

  async findAll(): Promise<Transaction[]> {
    return this.transactionRepository.findAll({ isReversal: { $ne: true } });
  }

  async findOne(id: string): Promise<Transaction> {
    const transaction = await this.transactionRepository.findById(id);
    if (!transaction) {
      throw new NotFoundException(`Transaction with ID ${id} not found`);
    }
    return transaction;
  }

  private async handleBalanceUpdatesOnTransactionUpdate(
    original: Transaction,
    updateData: any
  ): Promise<void> {
    const originalAccountId = original.account.toString();
    const newAccountId = updateData.account
      ? updateData.account.toString()
      : originalAccountId;

    // Caso 1: PAID -> UNPAID (reverter lançamento)
    if (
      original.status === TransactionStatus.PAID &&
      updateData.status === TransactionStatus.UNPAID
    ) {
      await this.accountService.updateAccountBalance(
        originalAccountId,
        original.type === TransactionType.EXPENSE
          ? original.amount
          : -original.amount
      );
      return;
    }

    // Caso 2: PAID -> PAID (atualizar valores)
    if (
      original.status === TransactionStatus.PAID &&
      updateData.status === TransactionStatus.PAID
    ) {
      if (originalAccountId === newAccountId) {
        const originalEffect =
          original.type === TransactionType.EXPENSE
            ? -original.amount
            : original.amount;
        const newEffect =
          updateData.type === TransactionType.EXPENSE
            ? -updateData.amount
            : updateData.amount;
        const netChange = newEffect - originalEffect;

        if (netChange !== 0) {
          await this.accountService.updateAccountBalance(
            newAccountId,
            netChange
          );
        }
      } else {
        const originalRevertValue =
          original.type === TransactionType.EXPENSE
            ? original.amount
            : -original.amount;
        const newApplyValue =
          updateData.type === TransactionType.EXPENSE
            ? -updateData.amount
            : updateData.amount;

        const changes = [
          { account: originalAccountId, amount: originalRevertValue },
          { account: newAccountId, amount: newApplyValue },
        ];
        if (newApplyValue < 0) changes.reverse();
        await this.accountService.updateAccountBalance(
          changes[0].account,
          changes[0].amount
        );
        try {
          await this.accountService.updateAccountBalance(
            changes[1].account,
            changes[1].amount
          );
        } catch (error) {
          await this.accountService.updateAccountBalance(
            changes[0].account,
            -changes[0].amount
          );
          throw error;
        }
      }
      return;
    }

    // Caso 3: UNPAID -> PAID (criar lançamento)
    if (
      original.status === TransactionStatus.UNPAID &&
      updateData.status === TransactionStatus.PAID
    ) {
      await this.accountService.updateAccountBalance(
        newAccountId,
        updateData.type === TransactionType.EXPENSE
          ? -updateData.amount
          : updateData.amount
      );
    }
  }

  async update(
    id: string,
    updateTransactionDto: UpdateTransactionDto
  ): Promise<Transaction> {
    if (updateTransactionDto.amount !== undefined) {
      updateTransactionDto.amount = Math.round(
        updateTransactionDto.amount * 100
      );
    }
    const original = await this.transactionRepository.findById(id);
    if (!original)
      throw new NotFoundException(`Transaction with ID ${id} not found`);

    const updateData: any = {
      description: updateTransactionDto.description || original.description,
      amount:
        updateTransactionDto.amount !== undefined
          ? updateTransactionDto.amount
          : original.amount,
      date:
        updateTransactionDto.date !== undefined
          ? this.buildDateWithCurrentTime(updateTransactionDto.date)
          : original.date,
      type: updateTransactionDto.type || original.type,
      category: updateTransactionDto.categoryId
        ? new Types.ObjectId(updateTransactionDto.categoryId)
        : original.category,
      status: updateTransactionDto.status || original.status,
      account: updateTransactionDto.account || original.account,
    };

    // Buscar conta para validar tipo
    const account = await this.accountRepository.findById(
      updateData.account.toString()
    );
    if (!account) {
      throw new NotFoundException(
        `Account with ID ${updateData.account} not found`
      );
    }

    // Validações para cartão de crédito
    if (account.type === 'credit_card') {
      if (updateData.status === TransactionStatus.UNPAID) {
        throw new BadRequestException(
          'Transações em cartão de crédito não podem ter status pendente'
        );
      }
      if (updateData.type === TransactionType.INCOME) {
        throw new BadRequestException(
          'Transações em cartão de crédito não podem ser do tipo receita'
        );
      }
    }

    const financialChange =
      updateData.amount !== original.amount ||
      updateData.account.toString() !== original.account.toString() ||
      updateData.type !== original.type ||
      new Date(updateData.date).toDateString() !==
        new Date(original.date).toDateString();

    if (original.invoice && financialChange) {
      const invoice = await this.invoicesService.findById(
        original.invoice.toString()
      );
      if (
        invoice.paidAmount > 0 ||
        invoice.status === InvoiceStatus.PAID ||
        invoice.status === InvoiceStatus.CLOSED ||
        invoice.status === InvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException('Cannot edit a settled invoice purchase');
      }
    }

    const shouldLinkInvoice =
      account.type === AccountType.CREDIT_CARD &&
      updateData.type === TransactionType.EXPENSE &&
      !original.isPayment &&
      !original.isReversal;
    let targetInvoiceId = shouldLinkInvoice
      ? original.invoice?.toString()
      : undefined;

    if (shouldLinkInvoice && (financialChange || !original.invoice)) {
      const targetInvoice = await this.invoicesService.getOrCreateInvoice(
        account,
        updateData.date
      );
      if (targetInvoice) {
        if (
          targetInvoice.paidAmount > 0 ||
          targetInvoice.status === InvoiceStatus.PAID ||
          targetInvoice.status === InvoiceStatus.CLOSED ||
          targetInvoice.status === InvoiceStatus.PARTIALLY_PAID
        ) {
          throw new BadRequestException('Cannot edit a settled invoice purchase');
        }
        targetInvoiceId = targetInvoice._id.toString();
      }
    }

    updateData.invoice = targetInvoiceId
      ? new Types.ObjectId(targetInvoiceId)
      : null;
    const originalInvoiceId = original.invoice?.toString();
    const invoiceChanges: { id: string; amount: number }[] = [];
    if (originalInvoiceId === targetInvoiceId) {
      if (targetInvoiceId && updateData.amount !== original.amount) {
        invoiceChanges.push({
          id: targetInvoiceId,
          amount: updateData.amount - original.amount,
        });
      }
    } else {
      if (originalInvoiceId) {
        invoiceChanges.push({ id: originalInvoiceId, amount: -original.amount });
      }
      if (targetInvoiceId) {
        invoiceChanges.push({ id: targetInvoiceId, amount: updateData.amount });
      }
    }

    const updated = await this.transactionRepository.update(id, updateData);
    const appliedChanges: { id: string; amount: number }[] = [];
    try {
      for (const change of invoiceChanges) {
        if (change.amount > 0) {
          await this.invoicesService.incrementTotal(change.id, change.amount);
        } else {
          await this.invoicesService.decrementTotal(change.id, -change.amount);
        }
        appliedChanges.push(change);
      }
      await this.handleBalanceUpdatesOnTransactionUpdate(original, updateData);
    } catch (err) {
      for (const change of appliedChanges.reverse()) {
        if (change.amount > 0) {
          await this.invoicesService.decrementTotal(change.id, change.amount);
        } else {
          await this.invoicesService.incrementTotal(change.id, -change.amount);
        }
      }
      await this.transactionRepository.update(id, {
        description: original.description,
        amount: original.amount,
        date: original.date,
        type: original.type,
        category: original.category,
        status: original.status,
        account: original.account,
        invoice: original.invoice ?? null,
      });
      throw err;
    }

    return updated;
  }

  async remove(id: string): Promise<void> {
    const original = await this.transactionRepository.findById(id);
    if (!original)
      throw new NotFoundException(`Transaction with ID ${id} not found`);

    await this.transactionRepository.delete(id);

    if (original.invoice && original.type === TransactionType.EXPENSE) {
      await this.invoicesService.decrementTotal(
        original.invoice.toString(),
        original.amount
      );
    }

    if (original.status === TransactionStatus.PAID) {
      try {
        await this.accountService.updateAccountBalance(
          original.account.toString(),
          original.type === TransactionType.EXPENSE
            ? original.amount
            : -original.amount
        );
      } catch (err) {
        await this.transactionRepository.create(original);
        throw err;
      }
    }
  }

  async findByCategory(category: string): Promise<Transaction[]> {
    return this.transactionRepository.findByCategory(category);
  }

  async findByStatus(status: string): Promise<Transaction[]> {
    return this.transactionRepository.findByStatus(status);
  }

  async findByDateRange(
    startDate: string,
    endDate: string
  ): Promise<Transaction[]> {
    return this.transactionRepository.findByDateRange(
      new Date(startDate),
      new Date(endDate)
    );
  }

  async findByMonth(year: number, month: number): Promise<Transaction[]> {
    return this.transactionRepository.findByMonth(year, month);
  }

  async getAvailableMonths(): Promise<{ year: number; month: number }[]> {
    return this.transactionRepository.getAvailableMonths();
  }

  async reorder(ids: string[]): Promise<void> {
    await this.transactionRepository.reorder(ids);
  }
}
