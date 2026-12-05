import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { AccountRepository } from '../../repositories/account.repository';
import { Account, AccountType } from '../../entities/account.entity';
import {
  TransactionType,
  TransactionStatus,
} from '../../entities/transaction.entity';
import { TransactionsService } from '../transactions/transactions.service';
import { CategoriesService } from '../categories/categories.service';
import { InvoicesService } from '../invoices/invoices.service';
import { InvoiceStatus } from '../../entities/invoice.entity';
import { AdjustAccountBalanceDto } from './dto/adjust-account-balance.dto';

/** class-validator already rejects strings and excess decimals; this guards
 * unsafe cent precision so unvalidated callers cannot round silently. */
const toCents = (value: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new BadRequestException('Balance must be a non-negative amount');
  }

  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents)) {
    throw new BadRequestException('Balance is too large');
  }
  // A displacement beyond floating-point noise means more than two decimals.
  if (Math.abs(value * 100 - cents) > 1e-6) {
    throw new BadRequestException('Balance must have at most two decimals');
  }

  return cents;
};

@Injectable()
export class AccountService {
  constructor(
    private readonly accountRepository: AccountRepository,
    @Inject(forwardRef(() => TransactionsService))
    private readonly transactionsService: TransactionsService,
    private readonly categoriesService: CategoriesService,
    private readonly invoicesService: InvoicesService
  ) {}

  async create(data: Partial<Account>) {
    const accountValues = {
      initialBalance: data.initialBalance * 100 || 0,
      creditLimit: data.creditLimit * 100 || 0,
    };
    return this.accountRepository.create({ ...data, ...accountValues });
  }

  async findAll() {
    return this.accountRepository.findAll();
  }

  async updateAccountBalance(accountId: string, amount: number): Promise<void> {
    if (!Number.isSafeInteger(amount)) {
      throw new BadRequestException(
        'Balance amount must be an integer in cents'
      );
    }

    const updated = await this.accountRepository.incrementBalance(
      accountId,
      amount
    );

    if (!updated) {
      // Distinguishes a missing account (findById throws 404) from the
      // conditional update rejecting a negative or overflowing balance.
      await this.findById(accountId);
      throw new Error(`Insufficient funds in account ID ${accountId}`);
    }
  }

  /**
   * Replaces the current balance of a checking account without creating a
   * transaction. The write only succeeds while the account still holds the
   * balance the client displayed, so concurrent movements are never lost.
   */
  async adjustBalance(
    id: string,
    data: AdjustAccountBalanceDto
  ): Promise<Account> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid account ID');
    }

    const expectedCents = toCents(data?.expectedBalance);
    const balanceCents = toCents(data?.balance);

    const account = await this.findById(id);
    if (account.type !== AccountType.CHECKING) {
      throw new BadRequestException(
        'Only checking accounts have an adjustable balance'
      );
    }
    if (account.active === false) {
      throw new BadRequestException('Inactive accounts cannot be adjusted');
    }

    const updated = await this.accountRepository.setBalanceIfUnchanged(
      id,
      expectedCents,
      balanceCents
    );
    if (updated) return updated;

    const stillExists = await this.accountRepository.findById(id);
    if (!stillExists) {
      throw new NotFoundException(`Account with ID ${id} not found`);
    }
    throw new ConflictException(
      'Account balance changed since it was read. Reload and try again.'
    );
  }

  async findById(id: string) {
    const account = await this.accountRepository.findById(id);
    if (!account)
      throw new NotFoundException(`Account with ID ${id} not found`);
    return account;
  }

  async update(id: string, data: Partial<Account>, isFromApi: boolean = false) {
    const current = await this.accountRepository.findById(id);
    if (!current)
      throw new NotFoundException(`Account with ID ${id} not found`);

    const updatePayload: any = { ...data };
    if (isFromApi) {
      if (updatePayload.initialBalance !== undefined) {
        updatePayload.initialBalance *= 100;
      }
      if (updatePayload.creditLimit !== undefined) {
        updatePayload.creditLimit *= 100;
      }
    }

    const account = await this.accountRepository.update(id, updatePayload);
    if (!account)
      throw new NotFoundException(`Account with ID ${id} not found`);

    const cycleChanged =
      current.type === AccountType.CREDIT_CARD &&
      account.type === AccountType.CREDIT_CARD &&
      ((data.closingDay !== undefined &&
        data.closingDay !== current.closingDay) ||
        (data.dueDay !== undefined && data.dueDay !== current.dueDay));

    if (cycleChanged) {
      await this.invoicesService.reconcileAccountInvoices(account);
    }

    return account;
  }

  async delete(id: string) {
    const account = await this.accountRepository.delete(id);
    if (!account)
      throw new NotFoundException(`Account with ID ${id} not found`);
    return account;
  }

  async findByType(type: AccountType | string) {
    return this.accountRepository
      .findAll()
      .then((accounts) => accounts.filter((acc) => acc.type === type));
  }

  async payInvoice(
    creditCardId: string,
    checkingAccountId: string,
    year: number,
    month: number
  ) {
    // Buscar cartão de crédito
    const creditCard = await this.accountRepository.findById(creditCardId);
    if (!creditCard) {
      throw new NotFoundException(
        `Credit card with ID ${creditCardId} not found`
      );
    }
    if (creditCard.type !== AccountType.CREDIT_CARD) {
      throw new BadRequestException('Account must be a credit card');
    }

    // Buscar conta corrente
    const checkingAccount =
      await this.accountRepository.findById(checkingAccountId);
    if (!checkingAccount) {
      throw new NotFoundException(
        `Checking account with ID ${checkingAccountId} not found`
      );
    }
    if (checkingAccount.type !== AccountType.CHECKING) {
      throw new BadRequestException('Account must be a checking account');
    }

    // Obter ou criar fatura do período com base no dia de fechamento
    const invoice = await this.invoicesService.getOrCreateInvoice(
      creditCard,
      new Date(year, month - 1, 1)
    );
    if (!invoice) {
      throw new BadRequestException(
        'Unable to resolve invoice for this period'
      );
    }
    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestException('Invoice is already paid');
    }

    const startDate = invoice.startDate;
    const endDate = new Date(invoice.closingDate);
    endDate.setHours(23, 59, 59, 999);

    // Calcular fatura do período com base nas transações da fatura
    const monthTransactions = await this.transactionsService.findWithFilters({
      account: creditCardId,
      startDate,
      endDate,
      withCreditCardFilter: true,
    });

    const monthExpenses = monthTransactions
      .filter((t) => t.type === TransactionType.EXPENSE && !t.isPayment)
      .reduce((sum, t) => sum + t.amount, 0);

    // Payment receipts in this date range may belong to an earlier invoice.
    const invoiceTotal =
      invoice.paidAmount > 0 || invoice.status === InvoiceStatus.CLOSED
        ? invoice.totalAmount
        : monthExpenses;
    const invoiceAmount = (invoiceTotal - (invoice.paidAmount ?? 0)) / 100;

    if (invoiceAmount <= 0) {
      throw new BadRequestException('No invoice to pay for this month');
    }

    // Buscar ou criar categoria do sistema "Pagamento de Fatura"
    let sysCategory = null;
    const allExpCategories = await this.categoriesService.findByType('expense');
    sysCategory = allExpCategories.find(
      (c) =>
        c.name === 'Pagamento de Fatura' || c.name === 'Pagamento de fatura'
    );

    if (!sysCategory) {
      sysCategory = await this.categoriesService.create({
        name: 'Pagamento de Fatura',
        type: 'expense' as any,
        active: true,
        icon: '💳',
      });
    }

    const magicCategoryId = (sysCategory as any)._id.toString();
    // Data do pagamento = dia em que o pagamento é registrado
    const now = new Date();
    const paymentDate = `${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Criar transação de pagamento na conta corrente (despesa)
    await this.transactionsService.create({
      description: `Pagamento fatura ${creditCard.name} ${String(month).padStart(2, '0')}/${year}`,
      amount: invoiceAmount,
      date: paymentDate,
      type: TransactionType.EXPENSE,
      categoryId: magicCategoryId,
      status: TransactionStatus.PAID,
      account: checkingAccountId,
      isPayment: true,
    });

    // Criar transação de recebimento no cartão (receita)
    await this.transactionsService.create(
      {
        description: `Pagamento fatura ${creditCard.name} ${String(month).padStart(2, '0')}/${year}`,
        amount: invoiceAmount,
        date: paymentDate,
        type: TransactionType.INCOME,
        categoryId: magicCategoryId,
        status: TransactionStatus.PAID,
        account: creditCardId,
        isPayment: true,
      },
      true
    ); // byPassCreditInvoiceCheck = true

    await this.invoicesService.markPaidByReferenceMonth(
      creditCardId,
      invoice.referenceMonth,
      invoiceTotal
    );

    return {
      creditCardId,
      checkingAccountId,
      invoiceAmount,
      year,
      month,
      creditCardName: creditCard.name,
      checkingAccountName: checkingAccount.name,
      message: 'Invoice payment processed successfully',
    };
  }
}
