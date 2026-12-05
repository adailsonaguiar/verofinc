import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { AccountService } from './account.service';
import { AccountRepository } from '../../repositories/account.repository';
import { TransactionsService } from '../transactions/transactions.service';
import { CategoriesService } from '../categories/categories.service';
import { InvoicesService } from '../invoices/invoices.service';
import { AccountType } from '../../entities/account.entity';
import {
  TransactionType,
  TransactionStatus,
} from '../../entities/transaction.entity';
import { Types } from 'mongoose';
import { describe, it, expect, beforeEach, afterEach, vi, Mock } from 'vitest';

describe('AccountService', () => {
  let service: AccountService;
  let accountRepo: {
    create: Mock;
    findAll: Mock;
    findById: Mock;
    update: Mock;
    delete: Mock;
    setBalanceIfUnchanged: Mock;
    incrementBalance: Mock;
  };
  let transactionsService: { create: Mock; findWithFilters: Mock };
  let categoriesService: { findByType: Mock; create: Mock };
  let invoicesService: {
    markPaidByReferenceMonth: Mock;
    getOrCreateInvoice: Mock;
    reconcileAccountInvoices: Mock;
  };

  const makeId = () => new Types.ObjectId();

  beforeEach(async () => {
    accountRepo = {
      create: vi.fn(),
      findAll: vi.fn(),
      findById: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      setBalanceIfUnchanged: vi.fn(),
      incrementBalance: vi.fn(),
    };

    transactionsService = {
      create: vi.fn(),
      findWithFilters: vi.fn().mockResolvedValue([]),
    };

    categoriesService = {
      findByType: vi.fn(),
      create: vi.fn(),
    };

    invoicesService = {
      markPaidByReferenceMonth: vi.fn().mockResolvedValue(null),
      reconcileAccountInvoices: vi.fn().mockResolvedValue(undefined),
      getOrCreateInvoice: vi.fn().mockResolvedValue({
        _id: makeId(),
        referenceMonth: '2026-05',
        startDate: new Date(2026, 3, 11),
        closingDate: new Date(2026, 4, 10),
        dueDate: new Date(2026, 4, 17),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountService,
        { provide: AccountRepository, useValue: accountRepo },
        { provide: TransactionsService, useValue: transactionsService },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: InvoicesService, useValue: invoicesService },
      ],
    }).compile();

    service = module.get<AccountService>(AccountService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ---------------------------------------------------------------------------
  // create
  // ---------------------------------------------------------------------------
  describe('create', () => {
    it('should multiply initialBalance and creditLimit by 100 before saving', async () => {
      const payload = {
        name: 'Conta Corrente',
        type: AccountType.CHECKING,
        initialBalance: 500,
        creditLimit: 0,
      };
      const created = {
        _id: makeId(),
        ...payload,
        initialBalance: 50000,
        creditLimit: 0,
      };
      accountRepo.create.mockResolvedValue(created);

      const result = await service.create(payload);

      expect(accountRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ initialBalance: 50000, creditLimit: 0 })
      );
      expect(result).toEqual(created);
    });

    it('should default amounts to 0 when not provided', async () => {
      const payload = { name: 'Sem saldo', type: AccountType.CHECKING };
      accountRepo.create.mockResolvedValue({
        _id: makeId(),
        ...payload,
        initialBalance: 0,
        creditLimit: 0,
      });

      await service.create(payload);

      const args = accountRepo.create.mock.calls[0][0];
      expect(args.initialBalance).toBe(0);
      expect(args.creditLimit).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  // findAll
  // ---------------------------------------------------------------------------
  describe('findAll', () => {
    it('should return all accounts', async () => {
      const accounts = [
        { _id: makeId(), name: 'A' },
        { _id: makeId(), name: 'B' },
      ];
      accountRepo.findAll.mockResolvedValue(accounts);

      const result = await service.findAll();

      expect(result).toEqual(accounts);
      expect(accountRepo.findAll).toHaveBeenCalledTimes(1);
    });
  });

  // ---------------------------------------------------------------------------
  // findById
  // ---------------------------------------------------------------------------
  describe('findById', () => {
    it('should return the account when found', async () => {
      const id = makeId().toString();
      const account = { _id: id, name: 'Conta' };
      accountRepo.findById.mockResolvedValue(account);

      const result = await service.findById(id);

      expect(result).toEqual(account);
    });

    it('should throw NotFoundException when account is not found', async () => {
      accountRepo.findById.mockResolvedValue(null);

      await expect(service.findById('nonexistent-id')).rejects.toThrow(
        NotFoundException
      );
    });
  });

  // ---------------------------------------------------------------------------
  // updateAccountBalance (atomic increment)
  // ---------------------------------------------------------------------------
  describe('updateAccountBalance', () => {
    it('should apply a positive amount through an atomic increment', async () => {
      const id = makeId().toString();
      accountRepo.incrementBalance.mockResolvedValue({
        _id: id,
        initialBalance: 15000,
      });

      await service.updateAccountBalance(id, 5000);

      expect(accountRepo.incrementBalance).toHaveBeenCalledWith(id, 5000);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should apply a negative amount through an atomic increment', async () => {
      const id = makeId().toString();
      accountRepo.incrementBalance.mockResolvedValue({
        _id: id,
        initialBalance: 6000,
      });

      await service.updateAccountBalance(id, -4000);

      expect(accountRepo.incrementBalance).toHaveBeenCalledWith(id, -4000);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should increment the adjusted balance instead of rewriting a stale snapshot', async () => {
      const id = makeId().toString();
      const current = {
        _id: id,
        type: AccountType.CHECKING,
        active: true,
        initialBalance: 0,
      };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue({
        ...current,
        initialBalance: 5000,
      });
      accountRepo.incrementBalance.mockResolvedValue({
        _id: id,
        initialBalance: 7500,
      });

      await service.adjustBalance(id, {
        balance: 50,
        expectedBalance: 0,
      });
      await service.updateAccountBalance(id, 2500);

      expect(accountRepo.incrementBalance).toHaveBeenCalledWith(id, 2500);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should throw when the resulting balance would be negative', async () => {
      const id = makeId().toString();
      accountRepo.incrementBalance.mockResolvedValue(null);
      accountRepo.findById.mockResolvedValue({ _id: id, initialBalance: 1000 });

      await expect(service.updateAccountBalance(id, -2000)).rejects.toThrow(
        `Insufficient funds in account ID ${id}`
      );
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when the account does not exist', async () => {
      accountRepo.incrementBalance.mockResolvedValue(null);
      accountRepo.findById.mockResolvedValue(null);

      await expect(
        service.updateAccountBalance('nonexistent-id', 5000)
      ).rejects.toThrow(NotFoundException);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should reject non-integer cent amounts without touching the database', async () => {
      await expect(
        service.updateAccountBalance(makeId().toString(), 0.5)
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.incrementBalance).not.toHaveBeenCalled();
    });
  });
  // ---------------------------------------------------------------------------
  // adjustBalance
  // ---------------------------------------------------------------------------
  describe('adjustBalance', () => {
    const checkingAccount = (overrides: Record<string, unknown> = {}) => ({
      _id: makeId().toString(),
      name: 'Conta Corrente',
      type: AccountType.CHECKING,
      active: true,
      initialBalance: 100000,
      ...overrides,
    });
    it('should increase the balance and convert reais to cents once', async () => {
      const current = checkingAccount();
      const updated = { ...current, initialBalance: 123456 };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(updated);

      const result = await service.adjustBalance(current._id, {
        balance: 1234.56,
        expectedBalance: 1000,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        100000,
        123456
      );
      expect(result).toEqual(updated);
      expect(transactionsService.create).not.toHaveBeenCalled();
      expect(invoicesService.reconcileAccountInvoices).not.toHaveBeenCalled();
    });

    it('should decrease the balance', async () => {
      const current = checkingAccount({ initialBalance: 50000 });
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue({
        ...current,
        initialBalance: 0,
      });

      await service.adjustBalance(current._id, {
        balance: 0,
        expectedBalance: 500,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        50000,
        0
      );
    });

    it('should convert values with two decimals exactly', async () => {
      const current = checkingAccount({ initialBalance: 0 });
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(current);

      await service.adjustBalance(current._id, {
        balance: 0.29,
        expectedBalance: 0,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        0,
        29
      );
    });

    it('should accept setting the same balance', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(current);

      await service.adjustBalance(current._id, {
        balance: 1000,
        expectedBalance: 1000,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        100000,
        100000
      );
    });

    it('should treat a missing legacy balance as zero', async () => {
      const current = checkingAccount({ initialBalance: undefined });
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(current);

      await service.adjustBalance(current._id, {
        balance: 10,
        expectedBalance: 0,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        0,
        1000
      );
    });

    it('should reject an invalid id without querying the database', async () => {
      await expect(
        service.adjustBalance('not-an-id', { balance: 10, expectedBalance: 0 })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.findById).not.toHaveBeenCalled();
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when the account does not exist', async () => {
      accountRepo.findById.mockResolvedValue(null);

      await expect(
        service.adjustBalance(makeId().toString(), {
          balance: 10,
          expectedBalance: 0,
        })
      ).rejects.toThrow(NotFoundException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should reject credit cards', async () => {
      const card = checkingAccount({ type: AccountType.CREDIT_CARD });
      accountRepo.findById.mockResolvedValue(card);

      await expect(
        service.adjustBalance(card._id, { balance: 10, expectedBalance: 0 })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should reject explicitly inactive accounts', async () => {
      const inactive = checkingAccount({ active: false });
      accountRepo.findById.mockResolvedValue(inactive);

      await expect(
        service.adjustBalance(inactive._id, { balance: 10, expectedBalance: 0 })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should defend against unvalidated invalid precision', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);

      await expect(
        service.adjustBalance(current._id, {
          balance: 1.234,
          expectedBalance: 0,
        })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should defend against unvalidated invalid expected precision', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);

      await expect(
        service.adjustBalance(current._id, {
          balance: 10,
          expectedBalance: 0.001,
        })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should reject negative and non-finite values defensively', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);

      await expect(
        service.adjustBalance(current._id, { balance: -1, expectedBalance: 0 })
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.adjustBalance(current._id, {
          balance: Infinity,
          expectedBalance: 0,
        })
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject values whose cents exceed the safe integer range', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);

      await expect(
        service.adjustBalance(current._id, {
          balance: Number.MAX_SAFE_INTEGER,
          expectedBalance: 0,
        })
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.setBalanceIfUnchanged).not.toHaveBeenCalled();
    });

    it('should use the client expected balance as the concurrency condition', async () => {
      const current = checkingAccount({ initialBalance: 100000 });
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue({
        ...current,
        initialBalance: 150000,
      });

      await service.adjustBalance(current._id, {
        balance: 1500,
        expectedBalance: 1000,
      });

      expect(accountRepo.setBalanceIfUnchanged).toHaveBeenCalledWith(
        current._id,
        100000,
        150000
      );
    });

    it('should report a conflict when the balance changed concurrently', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValueOnce(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(null);
      accountRepo.findById.mockResolvedValueOnce({
        ...current,
        initialBalance: 1000,
      });

      await expect(
        service.adjustBalance(current._id, {
          balance: 2000,
          expectedBalance: 1000,
        })
      ).rejects.toThrow(ConflictException);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should report NotFound when the account is removed during the adjustment', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValueOnce(current);
      accountRepo.setBalanceIfUnchanged.mockResolvedValue(null);
      accountRepo.findById.mockResolvedValueOnce(null);

      await expect(
        service.adjustBalance(current._id, {
          balance: 2000,
          expectedBalance: 1000,
        })
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate repository errors', async () => {
      const current = checkingAccount();
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.setBalanceIfUnchanged.mockRejectedValue(new Error('db down'));

      await expect(
        service.adjustBalance(current._id, {
          balance: 2000,
          expectedBalance: 1000,
        })
      ).rejects.toThrow('db down');
    });
  });

  // ---------------------------------------------------------------------------
  // update
  // ---------------------------------------------------------------------------
  describe('update', () => {
    it('should update account without multiplying amounts when isFromApi is false (default)', async () => {
      const id = makeId().toString();
      const current = { _id: id, name: 'Conta', type: AccountType.CHECKING };
      const updated = { _id: id, name: 'Novo Nome', initialBalance: 10000 };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.update.mockResolvedValue(updated);

      const result = await service.update(id, {
        name: 'Novo Nome',
        initialBalance: 10000,
      });

      const args = accountRepo.update.mock.calls[0][1];
      expect(args.initialBalance).toBe(10000); // não multiplicado
      expect(result).toEqual(updated);
      expect(invoicesService.reconcileAccountInvoices).not.toHaveBeenCalled();
    });

    it('should multiply initialBalance and creditLimit by 100 when isFromApi is true', async () => {
      const id = makeId().toString();
      const current = { _id: id, name: 'Conta', type: AccountType.CHECKING };
      const updated = { _id: id, initialBalance: 20000, creditLimit: 50000 };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.update.mockResolvedValue(updated);

      await service.update(id, { initialBalance: 200, creditLimit: 500 }, true);

      const args = accountRepo.update.mock.calls[0][1];
      expect(args.initialBalance).toBe(20000);
      expect(args.creditLimit).toBe(50000);
      expect(invoicesService.reconcileAccountInvoices).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when account does not exist', async () => {
      accountRepo.findById.mockResolvedValue(null);

      await expect(
        service.update('bad-id', { name: 'X' }, true)
      ).rejects.toThrow(NotFoundException);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('should reconcile invoices when a credit card closing or due day changes', async () => {
      const id = makeId().toString();
      const current = {
        _id: id,
        name: 'Cartão',
        type: AccountType.CREDIT_CARD,
        closingDay: 10,
        dueDay: 20,
      };
      const updated = { ...current, closingDay: 30, dueDay: 4 };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.update.mockResolvedValue(updated);

      await service.update(id, { closingDay: 30, dueDay: 4 }, true);

      expect(invoicesService.reconcileAccountInvoices).toHaveBeenCalledWith(
        updated
      );
    });

    it('should not reconcile invoices when the credit card cycle is unchanged', async () => {
      const id = makeId().toString();
      const current = {
        _id: id,
        name: 'Cartão',
        type: AccountType.CREDIT_CARD,
        closingDay: 30,
        dueDay: 4,
      };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.update.mockResolvedValue({ ...current, name: 'Novo nome' });

      await service.update(id, { name: 'Novo nome' }, true);

      expect(invoicesService.reconcileAccountInvoices).not.toHaveBeenCalled();
    });

    it('should not reconcile invoices for a checking account', async () => {
      const id = makeId().toString();
      const current = {
        _id: id,
        name: 'Conta',
        type: AccountType.CHECKING,
        closingDay: 10,
        dueDay: 20,
      };
      accountRepo.findById.mockResolvedValue(current);
      accountRepo.update.mockResolvedValue({ ...current, closingDay: 30 });

      await service.update(id, { closingDay: 30 }, true);

      expect(invoicesService.reconcileAccountInvoices).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // delete
  // ---------------------------------------------------------------------------
  describe('delete', () => {
    it('should delete and return the account', async () => {
      const id = makeId().toString();
      const deleted = { _id: id, name: 'Deletada' };
      accountRepo.delete.mockResolvedValue(deleted);

      const result = await service.delete(id);

      expect(result).toEqual(deleted);
    });

    it('should throw NotFoundException when account does not exist', async () => {
      accountRepo.delete.mockResolvedValue(null);

      await expect(service.delete('nonexistent')).rejects.toThrow(
        NotFoundException
      );
    });
  });

  // ---------------------------------------------------------------------------
  // findByType
  // ---------------------------------------------------------------------------
  describe('findByType', () => {
    it('should return only accounts matching the given type', async () => {
      const checking = {
        _id: makeId(),
        name: 'Corrente',
        type: AccountType.CHECKING,
      };
      const creditCard = {
        _id: makeId(),
        name: 'Visa',
        type: AccountType.CREDIT_CARD,
      };
      accountRepo.findAll.mockResolvedValue([checking, creditCard]);

      const result = await service.findByType(AccountType.CHECKING);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(checking);
    });

    it('should return empty array when no accounts match the type', async () => {
      accountRepo.findAll.mockResolvedValue([
        { _id: makeId(), type: AccountType.CHECKING },
      ]);

      const result = await service.findByType(AccountType.CREDIT_CARD);

      expect(result).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // payInvoice
  // ---------------------------------------------------------------------------
  describe('payInvoice', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const buildCreditCard = (overrides = {}) => ({
      _id: makeId(),
      name: 'Visa Gold',
      type: AccountType.CREDIT_CARD,
      creditLimit: 100000, // R$ 1.000,00 in cents
      initialBalance: 60000, // R$ 600,00 in cents (= R$ 400 spent → invoice R$ 400)
      ...overrides,
    });

    const buildCheckingAccount = (overrides = {}) => ({
      _id: makeId(),
      name: 'Nubank',
      type: AccountType.CHECKING,
      initialBalance: 500000,
      creditLimit: 0,
      ...overrides,
    });

    it('should throw NotFoundException when credit card is not found', async () => {
      accountRepo.findById.mockResolvedValueOnce(null);

      await expect(
        service.payInvoice('cc-id', 'check-id', 2026, 5)
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when first account is not a credit card', async () => {
      const notACard = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(notACard);

      await expect(
        service.payInvoice(notACard._id.toString(), 'check-id', 2026, 5)
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when checking account is not found', async () => {
      const card = buildCreditCard();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(null);

      await expect(
        service.payInvoice(card._id.toString(), 'check-id', 2026, 5)
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when second account is not a checking account', async () => {
      const card = buildCreditCard();
      const anotherCard = buildCreditCard({ name: 'Mastercard' });
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(anotherCard);

      await expect(
        service.payInvoice(
          card._id.toString(),
          anotherCard._id.toString(),
          2026,
          5
        )
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when there is no invoice to pay (no expenses in month)', async () => {
      // findWithFilters returns no transactions → invoiceAmount = 0
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([]);

      await expect(
        service.payInvoice(
          card._id.toString(),
          checking._id.toString(),
          2026,
          5
        )
      ).rejects.toThrow(BadRequestException);
    });

    it('should reuse existing "Pagamento de Fatura" category when available', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 10000 },
      ]);

      const existingCategory = {
        _id: makeId(),
        name: 'Pagamento de Fatura',
        type: 'expense',
      };
      categoriesService.findByType.mockResolvedValue([existingCategory]);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      expect(categoriesService.create).not.toHaveBeenCalled();
    });

    it('should create "Pagamento de Fatura" category when it does not exist', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 10000 },
      ]);

      categoriesService.findByType.mockResolvedValue([]);
      const newCategory = {
        _id: makeId(),
        name: 'Pagamento de Fatura',
        type: 'expense',
      };
      categoriesService.create.mockResolvedValue(newCategory);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      expect(categoriesService.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Pagamento de Fatura' })
      );
    });

    it('should create two transactions (expense on checking, income on card) with correct amount', async () => {
      const card = buildCreditCard({
        creditLimit: 100000,
        initialBalance: 60000,
      });
      // month has 40000 cents in expenses → invoiceAmount = 40000 / 100 = 400
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 40000 },
      ]);

      const category = {
        _id: makeId(),
        name: 'Pagamento de Fatura',
        type: 'expense',
      };
      categoriesService.findByType.mockResolvedValue([category]);
      transactionsService.create.mockResolvedValue({});

      const result = await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      expect(transactionsService.create).toHaveBeenCalledTimes(2);

      const calls = transactionsService.create.mock.calls;
      const expenseTx = calls[0][0];
      const incomeTx = calls[1][0];

      // First call: expense on checking account
      expect(expenseTx.type).toBe(TransactionType.EXPENSE);
      expect(expenseTx.account).toBe(checking._id.toString());
      expect(expenseTx.amount).toBe(400);
      expect(expenseTx.status).toBe(TransactionStatus.PAID);
      expect(expenseTx.isPayment).toBe(true);

      // Second call: income on credit card (bypass flag = true)
      expect(incomeTx.type).toBe(TransactionType.INCOME);
      expect(incomeTx.account).toBe(card._id.toString());
      expect(incomeTx.amount).toBe(400);
      expect(calls[1][1]).toBe(true); // byPassCreditInvoiceCheck

      expect(result.invoiceAmount).toBe(400);
      expect(result.creditCardName).toBe(card.name);
      expect(result.checkingAccountName).toBe(checking.name);
    });

    it('should date both payment transactions with the current payment date', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 4, 20, 12, 0, 0));

      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 40000 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      const calls = transactionsService.create.mock.calls;
      expect(calls[0][0].date).toBe('2026-05-20');
      expect(calls[1][0].date).toBe('2026-05-20');
    });

    it('should use the local payment day even when UTC would shift the date', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 4, 20, 0, 30, 0));

      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 40000 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      const calls = transactionsService.create.mock.calls;
      expect(calls[0][0].date).toBe('2026-05-20');
      expect(calls[1][0].date).toBe('2026-05-20');
    });

    it('should query transactions within invoice period using closing day and create invoice if needed', async () => {
      const card = buildCreditCard({ closingDay: 10, dueDay: 17 });
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);

      const invoiceMock = {
        _id: makeId(),
        referenceMonth: '2026-05',
        startDate: new Date(2026, 3, 11),
        closingDate: new Date(2026, 4, 10),
        dueDate: new Date(2026, 4, 17),
      };
      invoicesService.getOrCreateInvoice.mockResolvedValueOnce(invoiceMock);

      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 25000 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      expect(invoicesService.getOrCreateInvoice).toHaveBeenCalledWith(
        card,
        new Date(2026, 4, 1)
      );

      const expectedEndDate = new Date(2026, 4, 10);
      expectedEndDate.setHours(23, 59, 59, 999);

      expect(transactionsService.findWithFilters).toHaveBeenCalledWith({
        account: card._id.toString(),
        startDate: invoiceMock.startDate,
        endDate: expectedEndDate,
        withCreditCardFilter: true,
      });
    });

    it('should throw BadRequestException when getOrCreateInvoice returns null', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      invoicesService.getOrCreateInvoice.mockResolvedValueOnce(null);

      await expect(
        service.payInvoice(
          card._id.toString(),
          checking._id.toString(),
          2026,
          5
        )
      ).rejects.toThrow(BadRequestException);
    });

    it('should mark the invoice of the reference month as paid', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById.mockResolvedValueOnce(card);
      accountRepo.findById.mockResolvedValueOnce(checking);
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, isPayment: false, amount: 40000 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        5
      );

      expect(invoicesService.markPaidByReferenceMonth).toHaveBeenCalledWith(
        card._id.toString(),
        '2026-05',
        40000
      );
    });

    it('ignores a previous invoice payment inside the current period', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById
        .mockResolvedValueOnce(card)
        .mockResolvedValueOnce(checking);
      invoicesService.getOrCreateInvoice.mockResolvedValueOnce({
        _id: makeId(),
        referenceMonth: '2026-11',
        startDate: new Date(2026, 9, 11),
        closingDate: new Date(2026, 10, 13),
        totalAmount: 233519,
        paidAmount: 0,
        status: 'open',
      });
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, amount: 237695 },
        { type: TransactionType.INCOME, isPayment: true, amount: 394778 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      const result = await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        11
      );

      expect(result.invoiceAmount).toBe(2376.95);
      expect(invoicesService.markPaidByReferenceMonth).toHaveBeenCalledWith(
        card._id.toString(),
        '2026-11',
        237695
      );
    });

    it('pays only the remaining balance of a partially paid invoice', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById
        .mockResolvedValueOnce(card)
        .mockResolvedValueOnce(checking);
      invoicesService.getOrCreateInvoice.mockResolvedValueOnce({
        _id: makeId(),
        referenceMonth: '2026-11',
        startDate: new Date(2026, 9, 11),
        closingDate: new Date(2026, 10, 10),
        totalAmount: 20000,
        paidAmount: 5000,
        status: 'partially_paid',
      });
      transactionsService.findWithFilters.mockResolvedValueOnce([
        { type: TransactionType.EXPENSE, amount: 20000 },
        { type: TransactionType.INCOME, isPayment: true, amount: 5000 },
      ]);
      categoriesService.findByType.mockResolvedValue([
        { _id: makeId(), name: 'Pagamento de Fatura', type: 'expense' },
      ]);
      transactionsService.create.mockResolvedValue({});

      const result = await service.payInvoice(
        card._id.toString(),
        checking._id.toString(),
        2026,
        11
      );

      expect(result.invoiceAmount).toBe(150);
      expect(invoicesService.markPaidByReferenceMonth).toHaveBeenCalledWith(
        card._id.toString(),
        '2026-11',
        20000
      );
    });

    it('rejects paying an invoice that is already paid', async () => {
      const card = buildCreditCard();
      const checking = buildCheckingAccount();
      accountRepo.findById
        .mockResolvedValueOnce(card)
        .mockResolvedValueOnce(checking);
      invoicesService.getOrCreateInvoice.mockResolvedValueOnce({
        status: 'paid',
        referenceMonth: '2026-11',
        totalAmount: 20000,
        paidAmount: 20000,
      });

      await expect(
        service.payInvoice(
          card._id.toString(),
          checking._id.toString(),
          2026,
          11
        )
      ).rejects.toThrow(BadRequestException);
      expect(transactionsService.create).not.toHaveBeenCalled();
    });
  });
});
