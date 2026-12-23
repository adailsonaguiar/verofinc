import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { TransactionRepository } from '../../repositories/transaction.repository';
import { AccountService } from '../accounts/account.service';
import { AccountRepository } from '../../repositories/account.repository';
import {
  TransactionType,
  TransactionStatus,
} from '../../entities/transaction.entity';
import { AccountType } from '../../entities/account.entity';
import { InvoicesService } from '../invoices/invoices.service';
import { Types } from 'mongoose';
import { describe, it, expect, beforeEach, vi, Mock, afterEach } from 'vitest';

describe('TransactionsService', () => {
  let service: TransactionsService;
  let transactionRepo: {
    create: Mock;
    delete: Mock;
    update: Mock;
    findById: Mock;
    findWithFilters: Mock;
    findAll: Mock;
    findByDescription: Mock;
    findByAccount: Mock;
    findByCategory: Mock;
    findByStatus: Mock;
    findByDateRange: Mock;
    findByMonth: Mock;
    getAvailableMonths: Mock;
    reorder: Mock;
    findMaxSortOrderForMonth: Mock;
    findImportDuplicate: Mock;
  };
  let accountService: {
    updateAccountBalance: Mock;
  };
  let accountRepo: { findAll: Mock; findById: Mock; update: Mock };
  let invoicesService: {
    getOrCreateInvoice: Mock;
    findById: Mock;
    incrementTotal: Mock;
    decrementTotal: Mock;
  };

  const makeId = () => new Types.ObjectId();
  const makeCheckingAccount = (overrides: any = {}) => ({
    _id: makeId(),
    type: AccountType.CHECKING,
    name: 'Conta',
    ...overrides,
  });
  const makeCreditCard = (overrides: any = {}) => ({
    _id: makeId(),
    type: AccountType.CREDIT_CARD,
    name: 'Visa',
    ...overrides,
  });
  const makeTx = (overrides: any = {}) => ({
    _id: makeId(),
    description: 'Aluguel',
    amount: 150000,
    date: new Date('2026-05-01T12:00:00'),
    type: TransactionType.EXPENSE,
    status: TransactionStatus.PAID,
    account: makeId(),
    ...overrides,
  });

  beforeEach(async () => {
    transactionRepo = {
      create: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
      findById: vi.fn(),
      findWithFilters: vi.fn(),
      findAll: vi.fn(),
      findByDescription: vi.fn(),
      findByAccount: vi.fn(),
      findByCategory: vi.fn(),
      findByStatus: vi.fn(),
      findByDateRange: vi.fn(),
      findByMonth: vi.fn(),
      getAvailableMonths: vi.fn(),
      reorder: vi.fn(),
      findMaxSortOrderForMonth: vi.fn().mockResolvedValue(0),
      findImportDuplicate: vi.fn().mockResolvedValue(null),
    };
    accountService = {
      updateAccountBalance: vi.fn().mockResolvedValue(undefined),
    };
    accountRepo = {
      findAll: vi.fn(),
      findById: vi.fn(),
      update: vi.fn(),
    };

    invoicesService = {
      getOrCreateInvoice: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue({ status: 'open', paidAmount: 0 }),
      incrementTotal: vi.fn().mockResolvedValue(undefined),
      decrementTotal: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        { provide: TransactionRepository, useValue: transactionRepo },
        { provide: AccountService, useValue: accountService },
        { provide: AccountRepository, useValue: accountRepo },
        { provide: InvoicesService, useValue: invoicesService },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should multiply amount by 100 before saving', async () => {
      const mockAccount = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
        name: 'Conta',
      };
      accountRepo.findById.mockResolvedValue(mockAccount);

      const createdTx = {
        _id: new Types.ObjectId(),
        amount: 2500, // 25 * 100
        type: TransactionType.EXPENSE,
        status: TransactionStatus.UNPAID,
        account: mockAccount._id,
      };
      transactionRepo.create.mockResolvedValue(createdTx);

      await service.create({
        description: 'Test',
        amount: 25,
        date: '2026-05-01',
        type: TransactionType.EXPENSE,
        categoryId: new Types.ObjectId().toString(),
        status: TransactionStatus.UNPAID,
        account: mockAccount._id.toString(),
      });

      expect(transactionRepo.create).toHaveBeenCalled();
      const createArgs = transactionRepo.create.mock.calls[0][0];
      expect(createArgs.amount).toBe(2500); // 25 * 100
    });

    it('should update the account balance if status is PAID and rollback if balance update throws', async () => {
      const mockAccount = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
        name: 'Conta',
      };
      accountRepo.findById.mockResolvedValue(mockAccount);

      const createdTx = {
        _id: new Types.ObjectId(),
        amount: 3000,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.PAID,
        account: mockAccount._id,
        description: 'Test Balance Rollback',
      };

      transactionRepo.create.mockResolvedValue(createdTx);

      // Simulate balance error (e.g. insufficient funds)
      accountService.updateAccountBalance.mockRejectedValue(
        new Error('Insufficient funds')
      );

      await expect(
        service.create({
          description: 'Test Balance Rollback',
          amount: 30,
          date: '2026-05-01',
          type: TransactionType.EXPENSE,
          categoryId: new Types.ObjectId().toString(),
          status: TransactionStatus.PAID,
          account: mockAccount._id.toString(),
        })
      ).rejects.toThrow('Insufficient funds');

      expect(accountService.updateAccountBalance).toHaveBeenCalledWith(
        mockAccount._id.toString(),
        -3000
      );
      // Ensure transaction was deleted
      expect(transactionRepo.delete).toHaveBeenCalledWith(
        createdTx._id.toString()
      );
    });

    it('should automatically create future duplicates if isFixed is true', async () => {
      const mockAccount = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
        name: 'Conta',
      };
      accountRepo.findById.mockResolvedValue(mockAccount);

      const createdTx = {
        _id: new Types.ObjectId(),
        amount: 5000,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.UNPAID,
        account: mockAccount._id,
        date: new Date('2026-05-01T12:00:00'),
      };

      transactionRepo.create.mockResolvedValue(createdTx);

      await service.create({
        description: 'Fixed expense',
        amount: 50,
        date: '2026-05-01',
        type: TransactionType.EXPENSE,
        categoryId: new Types.ObjectId().toString(),
        status: TransactionStatus.UNPAID,
        account: mockAccount._id.toString(),
        isFixed: true,
      });

      // 1 base + 11 future
      expect(transactionRepo.create).toHaveBeenCalledTimes(12);
    });

    it('should assign sortOrder as maxSortOrderForMonth + 1 on creation', async () => {
      const mockAccount = makeCheckingAccount();
      accountRepo.findById.mockResolvedValue(mockAccount);
      // Existing transactions have sortOrder 0..n-1; max = n-1.
      // The new transaction should get max+1 = n, placing it at the top.
      transactionRepo.findMaxSortOrderForMonth.mockResolvedValue(4);
      const createdTx = makeTx({ status: TransactionStatus.UNPAID });
      transactionRepo.create.mockResolvedValue(createdTx);

      await service.create({
        description: 'Test sortOrder',
        amount: 10,
        date: '2026-05-01',
        type: TransactionType.EXPENSE,
        categoryId: new Types.ObjectId().toString(),
        status: TransactionStatus.UNPAID,
        account: mockAccount._id.toString(),
      });

      const createArgs = transactionRepo.create.mock.calls[0][0];
      expect(createArgs.sortOrder).toBe(5); // 4 + 1 = 5, above maximum of 4
    });
  });

  describe('importTransactions', () => {
    it('imports valid rows and skips matching duplicates', async () => {
      const account = makeCheckingAccount();
      accountRepo.findById.mockResolvedValue(account);
      transactionRepo.findImportDuplicate
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeTx());
      transactionRepo.create.mockResolvedValue(
        makeTx({ status: TransactionStatus.PAID })
      );

      const result = await service.importTransactions({
        accountId: account._id.toString(),
        rows: [
          {
            description: 'Pix enviado — João',
            amount: 25,
            date: '2026-05-01',
            type: TransactionType.EXPENSE,
            categoryId: new Types.ObjectId().toString(),
          },
          {
            description: 'Pix enviado — João',
            amount: 25,
            date: '2026-05-02',
            type: TransactionType.EXPENSE,
            categoryId: new Types.ObjectId().toString(),
          },
        ],
        updateBalance: false,
      });

      expect(result.imported).toHaveLength(1);
      expect(result.skipped).toBe(1);
      expect(accountService.updateAccountBalance).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('adjusts the invoice total when an existing card purchase amount changes', async () => {
      const card = makeCreditCard();
      const invoiceId = makeId();
      const purchase = makeTx({ account: card._id, invoice: invoiceId, amount: 10000 });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findById.mockResolvedValue(purchase);
      transactionRepo.update.mockResolvedValue({ ...purchase, amount: 14176 });

      await service.update(purchase._id.toString(), { amount: 141.76 });

      expect(invoicesService.incrementTotal).toHaveBeenCalledWith(
        invoiceId.toString(),
        4176
      );
      expect(invoicesService.decrementTotal).not.toHaveBeenCalled();
    });

    it('decreases the invoice total when a card purchase amount is reduced', async () => {
      const card = makeCreditCard();
      const invoiceId = makeId();
      const purchase = makeTx({ account: card._id, invoice: invoiceId, amount: 10000 });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findById.mockResolvedValue(purchase);
      transactionRepo.update.mockResolvedValue({ ...purchase, amount: 5824 });

      await service.update(purchase._id.toString(), { amount: 58.24 });

      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(
        invoiceId.toString(),
        4176
      );
      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
    });

    it('does not change invoice totals for a description-only edit', async () => {
      const card = makeCreditCard();
      const purchase = makeTx({ account: card._id, invoice: makeId() });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findById.mockResolvedValue(purchase);
      transactionRepo.update.mockResolvedValue(purchase);

      await service.update(purchase._id.toString(), { description: 'Compra corrigida' });

      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
      expect(invoicesService.decrementTotal).not.toHaveBeenCalled();
    });

    it('persists the new date when the transaction date is changed', async () => {
      const account = makeCheckingAccount();
      const originalDate = new Date('2026-05-01T12:00:00');
      const purchase = makeTx({ account: account._id, date: originalDate });
      const expectedDate = new Date(2026, 6, 15, 10, 30, 0, 0);

      vi.useFakeTimers();
      vi.setSystemTime(expectedDate);
      try {
        accountRepo.findById.mockResolvedValue(account);
        transactionRepo.findById.mockResolvedValue(purchase);
        transactionRepo.update.mockResolvedValue({
          ...purchase,
          date: expectedDate,
        });

        await service.update(purchase._id.toString(), { date: '2026-07-20' });

        expect(transactionRepo.update).toHaveBeenCalledWith(
          purchase._id.toString(),
          expect.objectContaining({
            date: new Date(2026, 6, 20, 10, 30, 0, 0),
          })
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('rejects changing the amount of a settled purchase', async () => {
      const card = makeCreditCard();
      const purchase = makeTx({ account: card._id, invoice: makeId(), amount: 10000 });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findById.mockResolvedValue(purchase);
      invoicesService.findById.mockResolvedValue({ status: 'paid', paidAmount: 10000 });

      await expect(service.update(purchase._id.toString(), { amount: 141.76 }))
        .rejects.toThrow(BadRequestException);
      expect(transactionRepo.update).not.toHaveBeenCalled();
      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
    });

    it('should correctly calculate net difference if updating amount in the same account', async () => {
      const mockAccount = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
      };
      accountRepo.findById.mockResolvedValue(mockAccount);

      const oldTx = {
        _id: new Types.ObjectId().toString(),
        amount: 10000, // 100 * 100
        type: TransactionType.EXPENSE,
        status: TransactionStatus.PAID,
        account: mockAccount._id,
      };

      transactionRepo.findById.mockResolvedValue(oldTx);
      transactionRepo.update.mockResolvedValue(oldTx); // return updated

      await service.update(oldTx._id, {
        amount: 150, // becomes 15000
      });

      expect(transactionRepo.update).toHaveBeenCalledWith(
        oldTx._id,
        expect.objectContaining({ amount: 15000 })
      );
      expect(accountService.updateAccountBalance).toHaveBeenCalledTimes(1);
      const balanceArgs = accountService.updateAccountBalance.mock.calls[0];
      // Old was 10000 (expense is negated so -10000)
      // New is 15000 (expense is negated so -15000)
      // Difference -> -15000 - (-10000) = -5000.
      expect(balanceArgs).toEqual([mockAccount._id.toString(), -5000]);
    });

    it('should fully process a cross-account transfer update safely', async () => {
      const mockAccountOld = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
        name: 'Old',
      };
      const mockAccountNew = {
        _id: new Types.ObjectId(),
        type: AccountType.CHECKING,
        name: 'New',
      };

      accountRepo.findById.mockImplementation((id) => {
        if (id === mockAccountOld._id.toString()) return mockAccountOld;
        if (id === mockAccountNew._id.toString()) return mockAccountNew;
        return null;
      });

      const oldTx = {
        _id: new Types.ObjectId().toString(),
        amount: 2000, // 20
        type: TransactionType.INCOME,
        status: TransactionStatus.PAID,
        account: mockAccountOld._id,
      };

      transactionRepo.findById.mockResolvedValue(oldTx);
      transactionRepo.update.mockResolvedValue({
        ...oldTx,
        account: mockAccountNew._id,
      });

      await service.update(oldTx._id, {
        account: mockAccountNew._id.toString(),
      });

      // It should revert the old account and apply to the new account
      expect(accountService.updateAccountBalance).toHaveBeenCalledTimes(2);

      const calls = accountService.updateAccountBalance.mock.calls;

      // the revert on the old account
      expect(
        calls.some(
          ([accountId, amount]) =>
            accountId === mockAccountOld._id.toString() && amount === -2000
        )
      ).toBe(true);
      // the application on the new account
      expect(
        calls.some(
          ([accountId, amount]) =>
            accountId === mockAccountNew._id.toString() && amount === 2000
        )
      ).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // create – credit card validations
  // ---------------------------------------------------------------------------
  describe('create – credit card validations', () => {
    it('should throw NotFoundException when account does not exist', async () => {
      accountRepo.findById.mockResolvedValue(null);

      await expect(
        service.create({
          description: 'Test',
          amount: 10,
          date: '2026-05-01',
          type: TransactionType.EXPENSE,
          categoryId: makeId().toString(),
          status: TransactionStatus.UNPAID,
          account: makeId().toString(),
        })
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when creating UNPAID on credit card', async () => {
      accountRepo.findById.mockResolvedValue(makeCreditCard());

      await expect(
        service.create({
          description: 'Test',
          amount: 10,
          date: '2026-05-01',
          type: TransactionType.EXPENSE,
          categoryId: makeId().toString(),
          status: TransactionStatus.UNPAID,
          account: makeId().toString(),
        })
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when creating INCOME on credit card without bypass', async () => {
      accountRepo.findById.mockResolvedValue(makeCreditCard());

      await expect(
        service.create({
          description: 'Test',
          amount: 10,
          date: '2026-05-01',
          type: TransactionType.INCOME,
          categoryId: makeId().toString(),
          status: TransactionStatus.PAID,
          account: makeId().toString(),
        })
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow INCOME on credit card when byPassCreditInvoiceCheck=true', async () => {
      const card = makeCreditCard();
      accountRepo.findById.mockResolvedValue(card);
      const tx = makeTx({
        type: TransactionType.INCOME,
        status: TransactionStatus.PAID,
      });
      transactionRepo.create.mockResolvedValue(tx);

      await expect(
        service.create(
          {
            description: 'Invoice payment',
            amount: 10,
            date: '2026-05-01',
            type: TransactionType.INCOME,
            categoryId: makeId().toString(),
            status: TransactionStatus.PAID,
            account: card._id.toString(),
          },
          true
        )
      ).resolves.not.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // create – invoice assignment
  // ---------------------------------------------------------------------------
  describe('create – invoice assignment', () => {
    it('links a credit-card expense to an invoice and increments its total', async () => {
      const card = makeCreditCard({ closingDay: 10, dueDay: 17 });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findMaxSortOrderForMonth.mockResolvedValue(0);

      const invoice = { _id: makeId() };
      invoicesService.getOrCreateInvoice.mockResolvedValue(invoice);

      const createdTx = makeTx({
        account: card._id,
        status: TransactionStatus.PAID,
        amount: 5000,
      });
      transactionRepo.create.mockResolvedValue(createdTx);

      await service.create({
        description: 'Compra',
        amount: 50,
        date: '2026-09-05',
        type: TransactionType.EXPENSE,
        categoryId: makeId().toString(),
        status: TransactionStatus.PAID,
        account: card._id.toString(),
      });

      const createArgs = transactionRepo.create.mock.calls[0][0];
      expect(createArgs.invoice.toString()).toBe(invoice._id.toString());
      expect(invoicesService.incrementTotal).toHaveBeenCalledWith(
        invoice._id.toString(),
        createdTx.amount
      );
    });

    it('does not link a credit-card income (invoice payment receipt) to an invoice', async () => {
      const card = makeCreditCard({ closingDay: 10, dueDay: 17 });
      accountRepo.findById.mockResolvedValue(card);
      transactionRepo.findMaxSortOrderForMonth.mockResolvedValue(0);
      transactionRepo.create.mockResolvedValue(
        makeTx({ status: TransactionStatus.PAID })
      );

      await service.create(
        {
          description: 'Pagamento fatura',
          amount: 50,
          date: '2026-09-05',
          type: TransactionType.INCOME,
          categoryId: makeId().toString(),
          status: TransactionStatus.PAID,
          account: card._id.toString(),
          isPayment: true,
        },
        true
      );

      expect(invoicesService.getOrCreateInvoice).not.toHaveBeenCalled();
      const createArgs = transactionRepo.create.mock.calls[0][0];
      expect(createArgs.invoice).toBeUndefined();
    });

    it('does not link an invoice for a checking account expense', async () => {
      const checking = makeCheckingAccount();
      accountRepo.findById.mockResolvedValue(checking);
      transactionRepo.findMaxSortOrderForMonth.mockResolvedValue(0);
      transactionRepo.create.mockResolvedValue(
        makeTx({ status: TransactionStatus.UNPAID })
      );

      await service.create({
        description: 'Aluguel',
        amount: 100,
        date: '2026-09-05',
        type: TransactionType.EXPENSE,
        categoryId: makeId().toString(),
        status: TransactionStatus.UNPAID,
        account: checking._id.toString(),
      });

      expect(invoicesService.getOrCreateInvoice).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // findWithFilters
  // ---------------------------------------------------------------------------
  describe('findWithFilters', () => {
    it('should return filtered and sorted transactions', async () => {
      const accId = makeId();
      const checkingAcc = makeCheckingAccount({ _id: accId });
      const txs = [
        makeTx({ account: accId, date: new Date('2026-05-01') }),
        makeTx({ account: accId, date: new Date('2026-04-01') }),
      ];
      accountRepo.findAll.mockResolvedValue([checkingAcc]);
      transactionRepo.findWithFilters.mockResolvedValue(txs);

      const result = await service.findWithFilters({});

      expect(transactionRepo.findWithFilters).toHaveBeenCalledWith({});
      // Sorted descending by date
      expect(new Date(result[0].date).getTime()).toBeGreaterThan(
        new Date(result[1].date).getTime()
      );
    });

    it('should skip credit-card INCOME filter when withCreditCardFilter=true', async () => {
      const cardId = makeId();
      const card = makeCreditCard({ _id: cardId });
      const incomeTx = makeTx({
        account: cardId,
        type: TransactionType.INCOME,
        status: TransactionStatus.PAID,
      });
      accountRepo.findAll.mockResolvedValue([card]);
      transactionRepo.findWithFilters.mockResolvedValue([incomeTx]);

      const result = await service.findWithFilters({
        withCreditCardFilter: true,
      });

      // Should NOT call findAll (no filtering)
      expect(accountRepo.findAll).not.toHaveBeenCalled();
      expect(result).toHaveLength(1);
    });

    it('should filter out credit-card INCOME transactions when withCreditCardFilter is absent', async () => {
      const cardId = makeId();
      const card = makeCreditCard({ _id: cardId });
      const incomeTx = makeTx({
        account: cardId,
        type: TransactionType.INCOME,
      });
      const expenseTx = makeTx({
        account: cardId,
        type: TransactionType.EXPENSE,
      });
      accountRepo.findAll.mockResolvedValue([card]);
      transactionRepo.findWithFilters.mockResolvedValue([incomeTx, expenseTx]);

      const result = await service.findWithFilters({});

      expect(result.every((t) => t.type !== TransactionType.INCOME)).toBe(true);
      expect(result).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------
  // findOne
  // ---------------------------------------------------------------------------
  describe('findOne', () => {
    it('should return the transaction when found', async () => {
      const tx = makeTx();
      transactionRepo.findById.mockResolvedValue(tx);

      const result = await service.findOne(tx._id.toString());

      expect(result).toEqual(tx);
    });

    it('should throw NotFoundException when transaction does not exist', async () => {
      transactionRepo.findById.mockResolvedValue(null);

      await expect(service.findOne('nonexistent')).rejects.toThrow(
        NotFoundException
      );
    });
  });

  // ---------------------------------------------------------------------------
  // update – validations
  // ---------------------------------------------------------------------------
  describe('update – validations', () => {
    it('should throw NotFoundException when transaction to update does not exist', async () => {
      transactionRepo.findById.mockResolvedValue(null);

      await expect(service.update('bad-id', { amount: 10 })).rejects.toThrow(
        NotFoundException
      );
    });

    it('should throw NotFoundException when account does not exist during update', async () => {
      const tx = makeTx({ status: TransactionStatus.UNPAID });
      transactionRepo.findById.mockResolvedValue(tx);
      accountRepo.findById.mockResolvedValue(null);

      await expect(
        service.update(tx._id.toString(), { description: 'X' })
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when setting UNPAID on credit card', async () => {
      const card = makeCreditCard();
      const tx = makeTx({
        account: card._id,
        status: TransactionStatus.PAID,
        type: TransactionType.EXPENSE,
      });
      transactionRepo.findById.mockResolvedValue(tx);
      accountRepo.findById.mockResolvedValue(card);

      await expect(
        service.update(tx._id.toString(), { status: TransactionStatus.UNPAID })
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when setting INCOME type on credit card', async () => {
      const card = makeCreditCard();
      const tx = makeTx({
        account: card._id,
        status: TransactionStatus.PAID,
        type: TransactionType.EXPENSE,
      });
      transactionRepo.findById.mockResolvedValue(tx);
      accountRepo.findById.mockResolvedValue(card);

      await expect(
        service.update(tx._id.toString(), { type: TransactionType.INCOME })
      ).rejects.toThrow(BadRequestException);
    });

    it('should rollback to original when balance update throws', async () => {
      const acc = makeCheckingAccount();
      const originalTx = makeTx({
        account: acc._id,
        status: TransactionStatus.PAID,
        type: TransactionType.EXPENSE,
        amount: 10000,
      });
      transactionRepo.findById.mockResolvedValue(originalTx);
      accountRepo.findById.mockResolvedValue(acc);
      transactionRepo.update.mockResolvedValue({
        ...originalTx,
        amount: 20000,
      });
      accountService.updateAccountBalance.mockRejectedValue(
        new Error('balance fail')
      );

      await expect(
        service.update(originalTx._id.toString(), { amount: 200 })
      ).rejects.toThrow('balance fail');

      // Should have called update again to restore original
      expect(transactionRepo.update).toHaveBeenCalledTimes(2);
      const rollbackArgs = transactionRepo.update.mock.calls[1];
      expect(rollbackArgs[1]).toEqual(expect.objectContaining({
        amount: originalTx.amount,
        account: originalTx.account,
        invoice: null,
      }));
    });
  });

  describe('update – invoice reassignment', () => {
    const transactionId = '000000000000000000000001';
    const checkingId = '000000000000000000000002';
    const cardId = '000000000000000000000003';
    const sourceId = '000000000000000000000004';
    const targetId = '000000000000000000000005';
    const date = new Date('2026-05-01T12:00:00Z');
    const purchase = {
      description: 'Compra',
      amount: 10000,
      date,
      type: TransactionType.EXPENSE,
      status: TransactionStatus.PAID,
      account: new Types.ObjectId(checkingId),
      category: new Types.ObjectId('000000000000000000000006'),
      isPayment: false,
      isReversal: false,
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(date);
      transactionRepo.findById.mockResolvedValue({ ...purchase });
      transactionRepo.update.mockImplementation(async (_id, data) => data);
      accountRepo.findById.mockResolvedValue({
        _id: new Types.ObjectId(cardId),
        type: AccountType.CREDIT_CARD,
      });
      invoicesService.getOrCreateInvoice.mockResolvedValue({
        _id: new Types.ObjectId(targetId),
        status: 'open',
        paidAmount: 0,
      });
    });

    afterEach(() => vi.useRealTimers());

    it('links a checking expense to the card invoice and transfers its balance effect', async () => {
      const updated = await service.update(transactionId, { account: cardId });

      expect(updated.invoice?.toString()).toBe(targetId);
      expect(invoicesService.getOrCreateInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ type: AccountType.CREDIT_CARD }), date
      );
      expect(invoicesService.incrementTotal).toHaveBeenCalledWith(targetId, 10000);
      expect(invoicesService.decrementTotal).not.toHaveBeenCalled();
      expect(accountService.updateAccountBalance.mock.calls).toEqual([
        [cardId, -10000], [checkingId, 10000],
      ]);
    });

    it('moves the original and final amounts between invoices when changing cards', async () => {
      transactionRepo.findById.mockResolvedValue({
        ...purchase, invoice: new Types.ObjectId(sourceId),
      });

      await service.update(transactionId, { account: cardId, amount: 125.50 });

      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(sourceId, 10000);
      expect(invoicesService.incrementTotal).toHaveBeenCalledWith(targetId, 12550);
    });

    it('unlinks an expense moved back to checking', async () => {
      transactionRepo.findById.mockResolvedValue({
        ...purchase, account: new Types.ObjectId(cardId),
        invoice: new Types.ObjectId(sourceId),
      });
      accountRepo.findById.mockResolvedValue({ type: AccountType.CHECKING });

      const updated = await service.update(transactionId, { account: checkingId });

      expect(updated.invoice).toBeNull();
      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(sourceId, 10000);
      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
      expect(invoicesService.getOrCreateInvoice).not.toHaveBeenCalled();
    });

    it('reassigns a purchase when its date moves to another cycle', async () => {
      transactionRepo.findById.mockResolvedValue({
        ...purchase, account: new Types.ObjectId(cardId),
        invoice: new Types.ObjectId(sourceId),
      });

      await service.update(transactionId, { date: '2026-06-15' });

      expect(invoicesService.getOrCreateInvoice).toHaveBeenCalledWith(
        expect.anything(), new Date(2026, 5, 15, date.getHours())
      );
      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(sourceId, 10000);
      expect(invoicesService.incrementTotal).toHaveBeenCalledWith(targetId, 10000);
      expect(accountService.updateAccountBalance).not.toHaveBeenCalled();
    });

    it('does not adjust totals when a date changes within the same invoice', async () => {
      transactionRepo.findById.mockResolvedValue({
        ...purchase, account: new Types.ObjectId(cardId),
        invoice: new Types.ObjectId(targetId),
      });

      await service.update(transactionId, { date: '2026-05-02' });

      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
      expect(invoicesService.decrementTotal).not.toHaveBeenCalled();
    });

    it.each(['closed', 'paid', 'partially_paid'])(
      'rejects moving a purchase out of a %s invoice', async (status) => {
        transactionRepo.findById.mockResolvedValue({
          ...purchase, invoice: new Types.ObjectId(sourceId),
        });
        invoicesService.findById.mockResolvedValue({ status, paidAmount: 0 });

        await expect(service.update(transactionId, { account: cardId }))
          .rejects.toThrow(BadRequestException);

        expect(transactionRepo.update).not.toHaveBeenCalled();
        expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
      }
    );

    it.each([
      { status: 'closed', paidAmount: 0 },
      { status: 'paid', paidAmount: 10000 },
      { status: 'partially_paid', paidAmount: 100 },
      { status: 'open', paidAmount: 100 },
    ])('rejects a protected target invoice: %j', async (state) => {
      invoicesService.getOrCreateInvoice.mockResolvedValue({
        _id: new Types.ObjectId(targetId), ...state,
      });

      await expect(service.update(transactionId, { account: cardId }))
        .rejects.toThrow(BadRequestException);

      expect(transactionRepo.update).not.toHaveBeenCalled();
    });

    it.each(['isPayment', 'isReversal'])('does not invoice a %s transaction', async (flag) => {
      transactionRepo.findById.mockResolvedValue({ ...purchase, [flag]: true });

      const updated = await service.update(transactionId, { account: cardId });

      expect(updated.invoice).toBeNull();
      expect(invoicesService.getOrCreateInvoice).not.toHaveBeenCalled();
      expect(invoicesService.incrementTotal).not.toHaveBeenCalled();
    });

    it('restores invoice totals and the original link when a total update fails', async () => {
      transactionRepo.findById.mockResolvedValue({
        ...purchase, invoice: new Types.ObjectId(sourceId),
      });
      invoicesService.incrementTotal.mockRejectedValueOnce(new Error('invoice failure'));

      await expect(service.update(transactionId, { account: cardId }))
        .rejects.toThrow('invoice failure');

      expect(invoicesService.incrementTotal).toHaveBeenLastCalledWith(sourceId, 10000);
      expect(transactionRepo.update).toHaveBeenLastCalledWith(transactionId,
        expect.objectContaining({ account: purchase.account, invoice: new Types.ObjectId(sourceId) }));
      expect(accountService.updateAccountBalance).not.toHaveBeenCalled();
    });

    it('restores both balance effects, totals and the absent link on balance failure', async () => {
      accountService.updateAccountBalance
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('balance failure'));

      await expect(service.update(transactionId, { account: cardId }))
        .rejects.toThrow('balance failure');

      expect(accountService.updateAccountBalance.mock.calls).toEqual([
        [cardId, -10000], [checkingId, 10000], [cardId, 10000],
      ]);
      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(targetId, 10000);
      expect(transactionRepo.update).toHaveBeenLastCalledWith(transactionId,
        expect.objectContaining({ account: purchase.account, invoice: null }));
    });
  });

  // ---------------------------------------------------------------------------
  // remove
  // ---------------------------------------------------------------------------
  describe('remove', () => {
    it('should delete a PAID transaction and reverse its balance', async () => {
      const acc = makeCheckingAccount();
      const tx = makeTx({
        account: acc._id,
        status: TransactionStatus.PAID,
        type: TransactionType.EXPENSE,
        amount: 5000,
      });
      transactionRepo.findById.mockResolvedValue(tx);
      transactionRepo.delete.mockResolvedValue(tx);

      await service.remove(tx._id.toString());

      expect(transactionRepo.delete).toHaveBeenCalledWith(tx._id.toString());
      expect(accountService.updateAccountBalance).toHaveBeenCalledTimes(1);
      // expense reversal: positive amount
      expect(accountService.updateAccountBalance).toHaveBeenCalledWith(
        acc._id.toString(),
        5000
      );
    });

    it('should delete an UNPAID transaction without changing the balance', async () => {
      const tx = makeTx({ status: TransactionStatus.UNPAID });
      transactionRepo.findById.mockResolvedValue(tx);
      transactionRepo.delete.mockResolvedValue(tx);

      await service.remove(tx._id.toString());

      expect(transactionRepo.delete).toHaveBeenCalled();
      expect(accountService.updateAccountBalance).not.toHaveBeenCalled();
    });

    it('should decrement the invoice total when removing an invoiced expense', async () => {
      const invoiceId = makeId();
      const tx = makeTx({
        status: TransactionStatus.UNPAID,
        type: TransactionType.EXPENSE,
        amount: 3000,
        invoice: invoiceId,
      });
      transactionRepo.findById.mockResolvedValue(tx);
      transactionRepo.delete.mockResolvedValue(tx);

      await service.remove(tx._id.toString());

      expect(invoicesService.decrementTotal).toHaveBeenCalledWith(
        invoiceId.toString(),
        3000
      );
    });

    it('should throw NotFoundException when transaction does not exist', async () => {
      transactionRepo.findById.mockResolvedValue(null);

      await expect(service.remove('nonexistent')).rejects.toThrow(
        NotFoundException
      );
    });

    it('should rollback (re-create) transaction if balance update throws after deletion', async () => {
      const tx = makeTx({
        status: TransactionStatus.PAID,
        type: TransactionType.EXPENSE,
      });
      transactionRepo.findById.mockResolvedValue(tx);
      transactionRepo.delete.mockResolvedValue(tx);
      transactionRepo.create.mockResolvedValue(tx);
      accountService.updateAccountBalance.mockRejectedValue(
        new Error('balance fail')
      );

      await expect(service.remove(tx._id.toString())).rejects.toThrow(
        'balance fail'
      );

      expect(transactionRepo.create).toHaveBeenCalledWith(tx);
    });
  });

  // ---------------------------------------------------------------------------
  // buildDateWithCurrentTime
  // ---------------------------------------------------------------------------
  describe('buildDateWithCurrentTime', () => {
    const FIXED_NOW = new Date('2026-05-07T17:30:45.123Z');

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(FIXED_NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should preserve the date portion and inject the current time (string input)', () => {
      const input = '2026-03-15';
      const result = (service as any).buildDateWithCurrentTime(input);

      // A date-only string must be interpreted in local time (not UTC), so the
      // day is preserved regardless of the machine timezone.
      expect(result.getFullYear()).toBe(2026);
      expect(result.getMonth()).toBe(2);
      expect(result.getDate()).toBe(15);
      expect(result.getHours()).toBe(FIXED_NOW.getHours());
      expect(result.getMinutes()).toBe(FIXED_NOW.getMinutes());
      expect(result.getSeconds()).toBe(FIXED_NOW.getSeconds());
      expect(result.getMilliseconds()).toBe(FIXED_NOW.getMilliseconds());
    });

    it('should preserve the date portion and inject the current time (Date object input)', () => {
      const input = new Date('2025-12-01T08:00:00');
      const result = (service as any).buildDateWithCurrentTime(input);

      expect(result.getFullYear()).toBe(input.getFullYear());
      expect(result.getMonth()).toBe(input.getMonth());
      expect(result.getDate()).toBe(input.getDate());
      expect(result.getHours()).toBe(FIXED_NOW.getHours());
      expect(result.getMinutes()).toBe(FIXED_NOW.getMinutes());
      expect(result.getSeconds()).toBe(FIXED_NOW.getSeconds());
      expect(result.getMilliseconds()).toBe(FIXED_NOW.getMilliseconds());
    });

    it('should inject current time when creating a transaction', async () => {
      const acc = makeCheckingAccount();
      accountRepo.findById.mockResolvedValue(acc);
      let capturedDate: Date | undefined;
      transactionRepo.create.mockImplementation((tx: any) => {
        capturedDate = tx.date;
        return { ...tx, _id: makeId(), status: TransactionStatus.UNPAID };
      });

      await service.create({
        description: 'Test',
        amount: 10,
        date: '2026-01-20',
        type: TransactionType.EXPENSE,
        categoryId: makeId().toString(),
        status: TransactionStatus.UNPAID,
        account: acc._id.toString(),
      });

      const expectedBase = new Date(2026, 0, 20);
      expect(capturedDate!.getFullYear()).toBe(expectedBase.getFullYear());
      expect(capturedDate!.getMonth()).toBe(expectedBase.getMonth());
      expect(capturedDate!.getDate()).toBe(expectedBase.getDate());
      expect(capturedDate!.getHours()).toBe(FIXED_NOW.getHours());
      expect(capturedDate!.getMinutes()).toBe(FIXED_NOW.getMinutes());
      expect(capturedDate!.getSeconds()).toBe(FIXED_NOW.getSeconds());
      expect(capturedDate!.getMilliseconds()).toBe(FIXED_NOW.getMilliseconds());
    });
  });

  // ---------------------------------------------------------------------------
  // getAvailableMonths
  // ---------------------------------------------------------------------------
  describe('getAvailableMonths', () => {
    it('should delegate to transactionRepository.getAvailableMonths', async () => {
      const months = [
        { year: 2026, month: 5 },
        { year: 2026, month: 4 },
      ];
      transactionRepo.getAvailableMonths.mockResolvedValue(months);

      const result = await service.getAvailableMonths();

      expect(transactionRepo.getAvailableMonths).toHaveBeenCalledTimes(1);
      expect(result).toEqual(months);
    });
  });

  // ---------------------------------------------------------------------------
  // reorder
  // ---------------------------------------------------------------------------
  describe('reorder', () => {
    it('should delegate to transactionRepository.reorder', async () => {
      const ids = [
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
      ];
      transactionRepo.reorder.mockResolvedValue(undefined);

      await service.reorder(ids);

      expect(transactionRepo.reorder).toHaveBeenCalledOnce();
      expect(transactionRepo.reorder).toHaveBeenCalledWith(ids);
    });

    it('should pass an empty array when ids is empty', async () => {
      transactionRepo.reorder.mockResolvedValue(undefined);

      await service.reorder([]);

      expect(transactionRepo.reorder).toHaveBeenCalledWith([]);
    });
  });

  // ---------------------------------------------------------------------------
  // sortTransactionsByDate (sortOrder-aware)
  // ---------------------------------------------------------------------------
  describe('sortTransactionsByDate (via findWithFilters)', () => {
    it('should return items ordered by sortOrder DESC when sortOrder differs', async () => {
      const account = makeCheckingAccount();
      accountRepo.findAll.mockResolvedValue([account]);

      const accId = account._id;
      const txA = makeTx({
        account: accId,
        sortOrder: 1,
        date: new Date('2026-05-01'),
      });
      const txB = makeTx({
        account: accId,
        sortOrder: 5,
        date: new Date('2026-05-01'),
      });
      const txC = makeTx({
        account: accId,
        sortOrder: 3,
        date: new Date('2026-05-01'),
      });

      // repo returns them in arbitrary order; service must sort
      transactionRepo.findWithFilters.mockResolvedValue([txA, txC, txB]);

      const result = await service.findWithFilters({});

      expect(result[0].sortOrder).toBe(5);
      expect(result[1].sortOrder).toBe(3);
      expect(result[2].sortOrder).toBe(1);
    });

    it('should fall back to date DESC when sortOrder is equal', async () => {
      const account = makeCheckingAccount();
      accountRepo.findAll.mockResolvedValue([account]);

      const accId = account._id;
      const older = makeTx({
        account: accId,
        sortOrder: 0,
        date: new Date('2026-04-01'),
      });
      const newer = makeTx({
        account: accId,
        sortOrder: 0,
        date: new Date('2026-05-15'),
      });

      transactionRepo.findWithFilters.mockResolvedValue([older, newer]);

      const result = await service.findWithFilters({});

      expect(new Date(result[0].date).getTime()).toBeGreaterThan(
        new Date(result[1].date).getTime()
      );
    });

    it('should place higher sortOrder before newer date', async () => {
      const account = makeCheckingAccount();
      accountRepo.findAll.mockResolvedValue([account]);

      const accId = account._id;
      // txOld has higher sortOrder and an older date — should still come first
      const txOld = makeTx({
        account: accId,
        sortOrder: 10,
        date: new Date('2025-01-01'),
      });
      // txNew has lower sortOrder and a newer date
      const txNew = makeTx({
        account: accId,
        sortOrder: 1,
        date: new Date('2026-05-01'),
      });

      transactionRepo.findWithFilters.mockResolvedValue([txNew, txOld]);

      const result = await service.findWithFilters({});

      expect(result[0].sortOrder).toBe(10);
      expect(result[1].sortOrder).toBe(1);
    });
  });
});
